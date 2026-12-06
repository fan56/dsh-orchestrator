/**
 * The planner's on-disk record (`<cwd>/.orchestrator/planner/<session>/`):
 * directory creation, plan persistence, per-round review conclusions, and the
 * fail-open degrade when the filesystem refuses the write. The loop itself is
 * driven through the real handoff tool and the real turn-stopping listener on
 * a real session store, exactly like orchestrator.test.ts.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { HANDOFF, ROUTE } from '../index.js'
import { makeFakeAgent, mountRealSessionOrchestrator } from './harness.js'
import { planFileName, plannerSessionDirName, plannerStoreDir, reviewFileName, writePlannerArtifact } from '../planner-store.js'

type Env = Awaited<ReturnType<typeof mountRealSessionOrchestrator>>

const PLAN = '# Plan\n\n## Steps\n1. Do it\n2. Verify it'

/** A workspace the store writes into, cleaned up with the test. */
function makeWorkspace(): string {
  return mkdtempSync(join(tmpdir(), 'planner-store-'))
}

/** Mount the loop with the workingDirectory service pointing at `cwd`. */
async function mountWithWorkspace(cwd: string): Promise<Env> {
  return mountRealSessionOrchestrator({}, { workingDirectory: { get: () => cwd } })
}

/** A real session + fake agent running the virtual route (same as activateReal). */
async function activate(env: Env, id: string) {
  const session = env.ctx.sessions.create(id as never)
  const agent = makeFakeAgent(session, { provider: 'zai', model: 'glm-5.4' })
  env.agents.set(session.header.id, agent)
  agent.model.select({ provider: ROUTE, model: 'orchestrator' })
  await new Promise(resolve => setImmediate(resolve))
  return { session, agent }
}

/** The turn-stopping listener, the loop's real executor → review → done driver. */
function turnStopping(env: Env): (agent: unknown) => void {
  const hook = env.listeners.get('agent/turn-stopping')?.[0]
  assert.ok(hook)
  return agent => hook({ agent, signal: new AbortController().signal })
}

/** Append one planner assistant message: the step text the done path reads. */
function plannerSays(session: { append: (...args: never[]) => unknown }, text: string): void {
  const append = session.append as unknown as (inputs: unknown) => unknown
  append.call(session, [['assistant/message', { message: { role: 'assistant', content: [{ type: 'text', text }] } }, { surfaceOp: 'append' }]])
}

/** Mark the plan's todos completed so the stop guard lets the round close. */
function finishPlanTodos(session: { append: (...args: never[]) => unknown }): void {
  const append = session.append as unknown as (inputs: unknown) => unknown
  append.call(session, [['todo/write', { todos: [{ content: 'Do it', status: 'completed' }] }]])
}

test('planner store: the session directory is created on the first handoff and the plan is persisted', async () => {
  const cwd = makeWorkspace()
  const env = await mountWithWorkspace(cwd)
  try {
    const { session, agent } = await activate(env, 's-store-plan')
    const handoff = env.tools.get(HANDOFF)
    assert.ok(handoff)
    const result = await handoff.execute({ plan: PLAN }, { agent }) as { reviewRound: number, truncated: boolean }
    assert.equal(result.reviewRound, 0)

    const dir = plannerStoreDir(cwd, 's-store-plan')
    assert.ok(existsSync(dir), 'the session directory was created')
    assert.equal(statSync(dir).isDirectory(), true)
    assert.equal(readFileSync(join(dir, planFileName(0)), 'utf8'), PLAN, 'the handed-off plan is on disk')
    assert.equal(existsSync(join(dir, reviewFileName(0))), false, 'no review conclusion before a round ends')
    assert.equal(env.orchestrator.state(session).role, 'executor', 'the handoff itself is unaffected')
  } finally {
    await env.dispose()
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('planner store: send-back notes and the accepted summary persist per review round', async () => {
  const cwd = makeWorkspace()
  const env = await mountWithWorkspace(cwd)
  try {
    const { session, agent } = await activate(env, 's-store-review')
    const handoff = env.tools.get(HANDOFF)
    assert.ok(handoff)
    await handoff.execute({ plan: PLAN }, { agent })
    const stop = turnStopping(env)
    stop(agent) // executor → review (round 0's work is in)

    // Send-back: the notes are round 0's review conclusion, the plan is round 1's.
    const revised = '# Plan v2\n\n## Steps\n1. Do it right'
    const result = await handoff.execute({ plan: revised, notes: 'step 2 is missing' }, { agent }) as { reviewRound: number }
    assert.equal(result.reviewRound, 1)
    const dir = plannerStoreDir(cwd, 's-store-review')
    assert.equal(readFileSync(join(dir, reviewFileName(0)), 'utf8'), 'step 2 is missing', 'the send-back notes are round 0\'s conclusion')
    assert.equal(readFileSync(join(dir, planFileName(1)), 'utf8'), revised, 'the amended plan is round 1\'s plan')

    // Accept: the planner closes the round; its reply is round 1's conclusion.
    stop(agent) // executor → review again
    finishPlanTodos(session)
    const delivery = '已全部完成并通过验证。'
    plannerSays(session, delivery)
    stop(agent)
    assert.equal(env.orchestrator.state(session).reason, 'done')
    assert.equal(readFileSync(join(dir, reviewFileName(1)), 'utf8'), delivery, 'the accepted round keeps its conclusion')
    assert.deepEqual(
      existsSync(join(dir, reviewFileName(2))) || existsSync(join(dir, planFileName(2))),
      false,
    )
  } finally {
    await env.dispose()
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('planner store: a failed write degrades to a warning without breaking the loop', async () => {
  const cwd = makeWorkspace()
  // `.orchestrator` exists as a FILE: every mkdir/write underneath must fail.
  writeFileSync(join(cwd, '.orchestrator'), 'not a directory')
  const env = await mountWithWorkspace(cwd)
  const warnings: unknown[][] = []
  env.ctx.logger.warn = ((...args: unknown[]) => { warnings.push(args) }) as typeof env.ctx.logger.warn
  try {
    const { session, agent } = await activate(env, 's-store-degrade')
    const handoff = env.tools.get(HANDOFF)
    assert.ok(handoff)

    // The handoff still succeeds and reports normally.
    const result = await handoff.execute({ plan: PLAN }, { agent }) as { reviewRound: number, truncated: boolean }
    assert.deepEqual(result, { reviewRound: 0, truncated: false })
    assert.equal(env.orchestrator.state(session).role, 'executor')
    assert.ok(warnings.some(args => String(args[0]).includes('planner store write failed')), 'the failure is observable in the log')
    assert.equal(existsSync(join(cwd, '.orchestrator', 'planner')), false, 'nothing was written')

    // And the loop still runs to a normal completion.
    const stop = turnStopping(env)
    stop(agent)
    finishPlanTodos(session)
    plannerSays(session, '已完成全部验证，测试全绿。')
    stop(agent)
    assert.equal(env.orchestrator.state(session).reason, 'done', 'the round closes normally despite the failed writes')
  } finally {
    await env.dispose()
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('planner store: session ids sanitize to one stable, contained directory name', () => {
  assert.equal(plannerSessionDirName('s-plain_id.1'), 's-plain_id.1')
  assert.equal(plannerSessionDirName('a/b c'), 'a-b-c', 'path separators cannot escape the store root')
  assert.equal(plannerSessionDirName('..'), 'session', 'a dot-only id cannot point at the parent')
  assert.equal(plannerSessionDirName(''), 'session')
  assert.equal(plannerStoreDir('/workspace', 's1'), join('/workspace', '.orchestrator', 'planner', 's1'))

  const base = mkdtempSync(join(tmpdir(), 'planner-store-unit-'))
  try {
    assert.equal(writePlannerArtifact(join(base, 'ok'), 'plan-0.md', PLAN), true)
    assert.equal(readFileSync(join(base, 'ok', 'plan-0.md'), 'utf8'), PLAN)
    writeFileSync(join(base, 'blocker'), 'a file')
    assert.equal(writePlannerArtifact(join(base, 'blocker', 'sub'), 'plan-0.md', PLAN), false, 'a failing write reports failure instead of throwing')
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})
