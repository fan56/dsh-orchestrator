/**
 * The planner's on-disk record
 * (`<cwd>/.orchestrator/planner/<sanitized session id>/<seq>/`): the numbered
 * per-plan directory, directory creation, plan persistence, per-round review
 * conclusions, and the fail-open degrade when the filesystem refuses the
 * write. The loop itself is driven through the real handoff tool and the real
 * turn-stopping listener on a real session store, exactly like
 * orchestrator.test.ts.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { HANDOFF, ROUTE } from '../index.js'
import { makeFakeAgent, mountRealSessionOrchestrator, createSession } from './harness.js'
import {
  SESSION_DIR_MAX_CHARS,
  nextPlanSeq,
  openPlannerPlanDir,
  planFileName,
  plannerPlanDir,
  plannerSessionDirName,
  plannerStoreDir,
  reviewFileName,
  writePlannerArtifact,
} from '../planner-store.js'

type Env = Awaited<ReturnType<typeof mountRealSessionOrchestrator>>

const PLAN = '# Plan\n\n## Steps\n1. Do it\n2. Verify it'

/** A workspace the store writes into, cleaned up with the test. */
function makeWorkspace(): string {
  return mkdtempSync(join(tmpdir(), 'planner-store-'))
}

/** The numbered directory of the session's plan `seq`. */
function planDirOf(cwd: string, sessionId: string, seq = 0): string {
  return plannerPlanDir(plannerStoreDir(cwd, sessionId), seq)
}

/** Mount the loop with the workingDirectory service pointing at `cwd`. */
async function mountWithWorkspace(cwd: string, services: Parameters<typeof mountRealSessionOrchestrator>[1] = {}) {
  return mountRealSessionOrchestrator({}, { workingDirectory: { get: () => cwd }, ...services })
}

/** A real session + fake agent running the virtual route (same as activateReal). */
async function activate(env: Env, id: string) {
  const session = await createSession(env, id)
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
  append.call(session, [['todo/write', { todos: [{ content: 'Do it', status: 'completed' }], }]])
}

const userMsg = (text: string) => ({ source: { kind: 'user' }, content: [{ type: 'text', text }] })

/**
 * Start a SECOND plan on the same session: a user turn resets the loop
 * (`plan` → null, round → 0), which is exactly what used to make the second
 * plan overwrite the first plan's files.
 */
async function startNewUserTurn(env: Env, session: Parameters<typeof plannerSays>[0], agent: unknown): Promise<void> {
  const preStep = env.listeners.get('agent/pre-step')?.[0]
  assert.ok(preStep)
  await (preStep as (...args: unknown[]) => Promise<unknown>)(
    { agent, messages: [userMsg('next task')], signal: new AbortController().signal },
    async () => ({ kind: 'enter', messages: [] }),
  )
  ;(session.append as unknown as (inputs: unknown) => unknown).call(
    session,
    [['user/message', userMsg('next task'), { surfaceOp: 'append' }]],
  )
  await new Promise(resolve => setImmediate(resolve))
}

test('planner store: the plan lands in a numbered per-plan directory on the first handoff', async () => {
  const cwd = makeWorkspace()
  const env = await mountWithWorkspace(cwd)
  try {
    const { session, agent } = await activate(env, 's-store-plan')
    const handoff = env.tools.get(HANDOFF)
    assert.ok(handoff)
    const result = await handoff.execute({ plan: PLAN }, { agent }) as { reviewRound: number, truncated: boolean }
    assert.equal(result.reviewRound, 0)

    const dir = planDirOf(cwd, 's-store-plan')
    assert.ok(existsSync(dir), 'the per-plan directory was created')
    assert.equal(statSync(dir).isDirectory(), true)
    assert.equal(readFileSync(join(dir, planFileName(0)), 'utf8'), PLAN, 'the handed-off plan is on disk')
    assert.equal(existsSync(join(dir, reviewFileName(0))), false, 'no review conclusion before a round ends')
    assert.equal(readFileSync(join(plannerStoreDir(cwd, 's-store-plan'), '.gitignore'), 'utf8'), '*\n', 'the store never pollutes the user git workspace')
    assert.equal(env.orchestrator.state(session).role, 'executor', 'the handoff itself is unaffected')
  } finally {
    await env.dispose()
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('planner store: a second plan of the same session gets the next seq, never overwrites the first', async () => {
  const cwd = makeWorkspace()
  const env = await mountWithWorkspace(cwd)
  try {
    const { session, agent } = await activate(env, 's-two-plans')
    const handoff = env.tools.get(HANDOFF)
    assert.ok(handoff)
    const stop = turnStopping(env)

    // First plan: hand off, execute, close the round as done.
    const planA = '# Plan A\n\n## Steps\n1. Do it\n2. Verify it'
    await handoff.execute({ plan: planA }, { agent })
    stop(agent)
    finishPlanTodos(session)
    plannerSays(session, '已完成全部验证，测试全绿。')
    stop(agent)
    assert.equal(env.orchestrator.state(session).reason, 'done')
    const first = planDirOf(cwd, 's-two-plans', 0)
    assert.equal(readFileSync(join(first, planFileName(0)), 'utf8'), planA)
    assert.equal(readFileSync(join(first, reviewFileName(0)), 'utf8'), '已完成全部验证，测试全绿。')

    // A new user turn clears the plan; the second handoff must claim seq 1.
    await startNewUserTurn(env, session, agent)
    assert.equal(env.orchestrator.state(session).plan, null, 'the user turn reset the plan')
    const planB = '# Plan B\n\n## Steps\n1. Do the other thing'
    const result = await handoff.execute({ plan: planB }, { agent }) as { reviewRound: number }
    assert.equal(result.reviewRound, 0, 'the second plan starts at round 0 again')

    const second = planDirOf(cwd, 's-two-plans', 1)
    assert.equal(readFileSync(join(second, planFileName(0)), 'utf8'), planB, 'plan B lives in its own directory')
    assert.equal(readFileSync(join(first, planFileName(0)), 'utf8'), planA, 'plan A was not overwritten')
    assert.equal(readFileSync(join(first, reviewFileName(0)), 'utf8'), '已完成全部验证，测试全绿。', 'plan A\'s review kept its conclusion')
    assert.equal(existsSync(join(first, planFileName(1))), false, 'no orphan files in the first plan\'s directory')
  } finally {
    await env.dispose()
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('planner store: a mid-plan cd cannot split one plan across working directories', async () => {
  const cwdA = makeWorkspace()
  const cwdB = makeWorkspace()
  let current = cwdA
  const env = await mountRealSessionOrchestrator({}, { workingDirectory: { get: () => current } })
  try {
    const { session, agent } = await activate(env, 's-midplan-cd')
    const handoff = env.tools.get(HANDOFF)
    assert.ok(handoff)
    const stop = turnStopping(env)

    await handoff.execute({ plan: PLAN }, { agent })
    assert.equal(readFileSync(join(planDirOf(cwdA, 's-midplan-cd'), planFileName(0)), 'utf8'), PLAN)
    stop(agent) // executor → review: the send-back handoff speaks as the planner

    // The planner `cd`s to another workspace before the send-back.
    current = cwdB
    const revised = '# Plan v2\n\n## Steps\n1. Do it right'
    const result = await handoff.execute({ plan: revised, notes: 'step 2 is missing' }, { agent }) as { reviewRound: number }
    assert.equal(result.reviewRound, 1)

    // Re-plans, reviews and the accepted conclusion all stay in the FIRST
    // workspace, in the directory bound to this plan.
    const dir = planDirOf(cwdA, 's-midplan-cd')
    assert.equal(readFileSync(join(dir, reviewFileName(0)), 'utf8'), 'step 2 is missing')
    assert.equal(readFileSync(join(dir, planFileName(1)), 'utf8'), revised)

    stop(agent)
    finishPlanTodos(session)
    plannerSays(session, '已完成全部验证，测试全绿。')
    stop(agent)
    assert.equal(env.orchestrator.state(session).reason, 'done')
    assert.equal(readFileSync(join(dir, reviewFileName(1)), 'utf8'), '已完成全部验证，测试全绿。')
    assert.equal(existsSync(join(cwdB, '.orchestrator')), false, 'nothing leaked into the new working directory')
  } finally {
    await env.dispose()
    rmSync(cwdA, { recursive: true, force: true })
    rmSync(cwdB, { recursive: true, force: true })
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
    const dir = planDirOf(cwd, 's-store-review')
    assert.equal(readFileSync(join(dir, reviewFileName(0)), 'utf8'), 'step 2 is missing', 'the send-back notes are round 0\'s conclusion')
    assert.equal(readFileSync(join(dir, planFileName(1)), 'utf8'), revised, 'the amended plan is round 1\'s plan')

    // Accept: the planner closes the round; its full reply is round 1's conclusion.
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

test('planner store: the accepted conclusion keeps the full reply text, not the truncated card summary', async () => {
  const cwd = makeWorkspace()
  const env = await mountWithWorkspace(cwd)
  try {
    const { session, agent } = await activate(env, 's-store-fulltext')
    const handoff = env.tools.get(HANDOFF)
    assert.ok(handoff)
    await handoff.execute({ plan: PLAN }, { agent })
    const stop = turnStopping(env)
    stop(agent)
    finishPlanTodos(session)
    const long = '验证结论：'.padEnd(4200, 'x') // beyond the 4000-char card summary cap
    plannerSays(session, long)
    stop(agent)
    assert.equal(env.orchestrator.state(session).reason, 'done')
    const onDisk = readFileSync(join(planDirOf(cwd, 's-store-fulltext'), reviewFileName(0)), 'utf8')
    assert.equal(onDisk, long, 'the review file holds the untruncated text')
    assert.ok(onDisk.length > 4000)
  } finally {
    await env.dispose()
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('planner store: a send-back without notes still writes the review file', async () => {
  const cwd = makeWorkspace()
  const env = await mountWithWorkspace(cwd)
  try {
    const { session, agent } = await activate(env, 's-store-nonotes')
    const handoff = env.tools.get(HANDOFF)
    assert.ok(handoff)
    const stop = turnStopping(env)

    await handoff.execute({ plan: PLAN }, { agent })
    stop(agent)

    // Send-back #1: no notes, but the planner said WHY — the step text stands in.
    plannerSays(session, '第 2 步缺少验证命令，请补充。')
    const revised = '# Plan v2\n\n## Steps\n1. Do it right'
    const first = await handoff.execute({ plan: revised }, { agent }) as { reviewRound: number }
    assert.equal(first.reviewRound, 1)
    const dir = planDirOf(cwd, 's-store-nonotes')
    assert.equal(readFileSync(join(dir, reviewFileName(0)), 'utf8'), '第 2 步缺少验证命令，请补充。', 'the step text is the fallback verdict')

    // Send-back #2: no notes and nothing said — the file still appears.
    stop(agent)
    const second = await handoff.execute({ plan: '# Plan v3\n\n## Steps\n1. Do it' }, { agent }) as { reviewRound: number }
    assert.equal(second.reviewRound, 2)
    assert.equal(readFileSync(join(dir, reviewFileName(1)), 'utf8'), '(empty)', 'an empty verdict degrades to a placeholder')
  } finally {
    await env.dispose()
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('planner store: the Guard-2 automatic resume handoff persists like a model-driven one', async () => {
  const cwd = makeWorkspace()
  const env = await mountWithWorkspace(cwd)
  try {
    const { session, agent } = await activate(env, 's-store-guard2')
    const handoff = env.tools.get(HANDOFF)
    assert.ok(handoff)
    const stop = turnStopping(env)

    await handoff.execute({ plan: PLAN }, { agent })
    stop(agent) // executor → review
    assert.equal(env.orchestrator.state(session).reason, 'review')

    // Neither a handoff nor a delivery, and todos are open: the guard resumes.
    plannerSays(session, '审查通过，继续执行。')
    stop(agent)
    assert.equal(env.orchestrator.state(session).role, 'executor', 'the guard resumed the executor')
    assert.equal(env.orchestrator.state(session).reason, 'handoff')

    const dir = planDirOf(cwd, 's-store-guard2')
    assert.equal(readFileSync(join(dir, planFileName(1)), 'utf8'), PLAN, 'the resumed plan is persisted')
    assert.equal(readFileSync(join(dir, reviewFileName(0)), 'utf8'), '审查通过，继续执行。', 'the review that triggered the resume is persisted')
  } finally {
    await env.dispose()
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('planner store: a read-only sandbox skips every write with one warning', async () => {
  const cwd = makeWorkspace()
  const env = await mountWithWorkspace(cwd, { sandboxPolicy: { resolve: () => ({ mode: 'read-only' }) } })
  const warnings: unknown[][] = []
  env.ctx.logger.warn = ((...args: unknown[]) => { warnings.push(args) }) as typeof env.ctx.logger.warn
  try {
    const { session, agent } = await activate(env, 's-store-readonly')
    const handoff = env.tools.get(HANDOFF)
    assert.ok(handoff)
    const stop = turnStopping(env)

    const result = await handoff.execute({ plan: PLAN }, { agent }) as { reviewRound: number }
    assert.equal(result.reviewRound, 0, 'the handoff itself is unaffected')
    stop(agent)
    finishPlanTodos(session)
    plannerSays(session, '已完成全部验证，测试全绿。')
    stop(agent)
    assert.equal(env.orchestrator.state(session).reason, 'done', 'the loop runs to completion without the store')

    assert.equal(existsSync(join(cwd, '.orchestrator')), false, 'nothing was written')
    const readOnlyWarns = warnings.filter(args => String(args[0]).includes('read-only sandbox'))
    assert.equal(readOnlyWarns.length, 1, 'exactly one warning per session, not one per write')
  } finally {
    await env.dispose()
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('planner store: a workspace-write sandbox writes as usual', async () => {
  const cwd = makeWorkspace()
  const env = await mountWithWorkspace(cwd, { sandboxPolicy: { resolve: () => ({ mode: 'workspace-write' }) } })
  try {
    const { agent } = await activate(env, 's-store-writable')
    const handoff = env.tools.get(HANDOFF)
    assert.ok(handoff)
    await handoff.execute({ plan: PLAN }, { agent })
    assert.equal(readFileSync(join(planDirOf(cwd, 's-store-writable'), planFileName(0)), 'utf8'), PLAN)
  } finally {
    await env.dispose()
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('planner store: a failed write degrades to a warning without breaking the loop and never reaches the model', async () => {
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
    assert.ok(warnings.some(args => String(args.join(' ')).match(/ENOTDIR|not a directory/)), 'the warn carries the filesystem error, not a swallowed code')
    assert.equal(existsSync(join(cwd, '.orchestrator', 'planner')), false, 'nothing was written')

    // The failure is logged ONLY: the next pre-step injects no error notice.
    const preStep = env.listeners.get('agent/pre-step')?.[0]
    assert.ok(preStep)
    const decision = await (preStep as (...args: unknown[]) => Promise<{ kind: string, messages: Array<{ content: Array<{ text: string }> }> }>)(
      { agent, messages: [], signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [] }),
    )
    assert.equal(decision.kind, 'enter')
    assert.equal(
      decision.messages.some(m => m.content.some(c => /planner store/i.test(c.text))),
      false,
      'the store failure never becomes a model-facing notice',
    )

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

test('planner store: a very long session id truncates instead of failing every write', async () => {
  const cwd = makeWorkspace()
  const longId = `s-${'x'.repeat(300)}`
  const env = await mountWithWorkspace(cwd)
  try {
    const { agent } = await activate(env, longId)
    const handoff = env.tools.get(HANDOFF)
    assert.ok(handoff)
    const result = await handoff.execute({ plan: PLAN }, { agent }) as { reviewRound: number }
    assert.equal(result.reviewRound, 0, 'the handoff reports normally')

    const dir = planDirOf(cwd, longId)
    assert.equal(plannerSessionDirName(longId).length <= SESSION_DIR_MAX_CHARS, true, 'the session directory name is capped')
    assert.equal(readFileSync(join(dir, planFileName(0)), 'utf8'), PLAN, 'the write went through the truncated name')
  } finally {
    await env.dispose()
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('planner store: session ids sanitize to one stable, contained, capped directory name', () => {
  assert.equal(plannerSessionDirName('s-plain_id.1'), 's-plain_id.1')
  assert.equal(plannerSessionDirName('a/b c'), 'a-b-c', 'path separators cannot escape the store root')
  assert.equal(plannerSessionDirName('..'), 'session', 'a dot-only id cannot point at the parent')
  assert.equal(plannerSessionDirName(''), 'session')
  assert.equal(plannerSessionDirName('x'.repeat(200)), 'x'.repeat(SESSION_DIR_MAX_CHARS), 'over-long names are truncated')
  assert.equal(plannerStoreDir('/workspace', 's1'), join('/workspace', '.orchestrator', 'planner', 's1'))

  const base = mkdtempSync(join(tmpdir(), 'planner-store-unit-'))
  try {
    assert.deepEqual(writePlannerArtifact(join(base, 'ok'), 'plan-0.md', PLAN), { ok: true })
    assert.equal(readFileSync(join(base, 'ok', 'plan-0.md'), 'utf8'), PLAN)
    writeFileSync(join(base, 'blocker'), 'a file')
    const blocked = writePlannerArtifact(join(base, 'blocker', 'sub'), 'plan-0.md', PLAN)
    assert.equal(blocked.ok, false, 'a failing write reports failure instead of throwing')
    assert.match(blocked.ok ? '' : blocked.error, /ENOTDIR/, 'the failure carries the filesystem code')
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test('planner store: nextPlanSeq and openPlannerPlanDir number plans restart-safely', () => {
  const base = mkdtempSync(join(tmpdir(), 'planner-store-seq-'))
  const root = join(base, 'workspace')
  mkdirSync(root, { recursive: true })
  try {
    const sessionDir = plannerStoreDir(root, 's-seq')
    assert.equal(nextPlanSeq(sessionDir), 0, 'no directory yet → the first plan is 0')

    const first = openPlannerPlanDir(root, 's-seq')
    assert.deepEqual(first, { ok: true, dir: plannerPlanDir(sessionDir, 0), seq: 0 })
    assert.equal(readFileSync(join(sessionDir, '.gitignore'), 'utf8'), '*\n', 'the session store seeds its own .gitignore')

    // A legacy flat file from the pre-<seq> layout: left alone, never counted.
    writeFileSync(join(sessionDir, 'plan-0.md'), 'legacy')
    assert.equal(nextPlanSeq(sessionDir), 1, 'only numeric directories count')

    assert.deepEqual(openPlannerPlanDir(root, 's-seq'), { ok: true, dir: plannerPlanDir(sessionDir, 1), seq: 1 }, 'each open claims a fresh number — restart-safe by scan')

    // Unrelated entries do not disturb the numbering.
    mkdirSync(join(sessionDir, 'not-numeric'), { recursive: true })
    writeFileSync(join(sessionDir, '12'), 'a file, not a directory')
    assert.equal(nextPlanSeq(sessionDir), 2)
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test('planner store: a session directory that is a symlink outside the workspace is refused', () => {
  const base = mkdtempSync(join(tmpdir(), 'planner-store-symlink-'))
  const root = join(base, 'workspace')
  mkdirSync(root, { recursive: true })
  const outside = join(base, 'outside')
  mkdirSync(outside, { recursive: true })
  try {
    const sessionDir = plannerStoreDir(root, 's-escape')
    mkdirSync(join(sessionDir, '..'), { recursive: true })
    symlinkSync(outside, sessionDir, 'dir')
    const opened = openPlannerPlanDir(root, 's-escape')
    assert.equal(opened.ok, false, 'the symlinked store is refused')
    assert.match(opened.ok ? '' : opened.error, /refusing/, 'the refusal names the reason')
    assert.equal(existsSync(join(outside, '.gitignore')), false, 'nothing was claimed through the link (the mkdir happened, the seed did not)')
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})
