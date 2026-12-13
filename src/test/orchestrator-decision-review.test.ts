import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { ROUTE } from '../index.js'
import type Orchestrator from '../index.js'
import { makeFakeAgent, mountRealSessionOrchestrator, createSession } from './harness.js'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

/** A review verdict the strict validator accepts. */
function reviewBody(choice: 'accept' | 'send-back' | 'user-needed', confidence: number, criteria = 0.8) {
  const rest = (1 - confidence) / 2
  const probabilities: Record<string, number> = {
    accept: choice === 'accept' ? confidence : rest,
    'send-back': choice === 'send-back' ? confidence : rest,
    'user-needed': choice === 'user-needed' ? confidence : rest,
  }
  return {
    model: 'jev-1.13.0',
    answers: {
      verdict: { type: 'choice', choice, confidence, probabilities },
      criteria_met: { type: 'noul', noul: criteria },
    },
  }
}

/**
 * The env var the `native` backend reads its key from (`backends.ts`).
 *
 * Arming only `decisionApiKeyOverride` is not enough: `caller.ts` consults the
 * `keyOk` gate *before* the key, and `keyOk` falls through to
 * `isDecisionConfigured()` (env → credential ref → macOS keychain). A developer
 * machine with a `typesafe.ai` keychain item therefore passed while CI, with no
 * keychain, skipped every call as `no-key`. Answering the env leg makes the gate
 * machine-independent.
 */
const KEY_ENV = 'TYPESAFE_API_KEY'
const savedKeyEnv = process.env[KEY_ENV]
after(() => {
  if (savedKeyEnv === undefined) delete process.env[KEY_ENV]
  else process.env[KEY_ENV] = savedKeyEnv
})

function arm(env: { orchestrator: Orchestrator }, fetchImpl: typeof fetch, apiKey = 'test-key') {
  const target = env.orchestrator as unknown as { decisionFetchImpl?: typeof fetch, decisionApiKeyOverride?: string }
  target.decisionFetchImpl = fetchImpl
  target.decisionApiKeyOverride = apiKey
  // `''` is the "no key at all" case: it must not inherit a usable env var.
  if (apiKey === '') delete process.env[KEY_ENV]
  else process.env[KEY_ENV] = 'test-key'
}

/**
 * The summary is frozen onto the `'done'` ROLE EVENT, not the folded state
 * (`RoleUnitState` has no summary field). Tests read it from the appended
 * record.
 */
function doneSummaryOf(appended: Array<{ type: string, data: unknown }>): string | undefined {
  for (let index = appended.length - 1; index >= 0; index -= 1) {
    const record = appended[index]!
    const data = record.data as { reason?: string, summary?: string } | undefined
    if (data?.reason === 'done') return data.summary
  }
  return undefined
}

async function activateReal(
  env: Awaited<ReturnType<typeof mountRealSessionOrchestrator>>,
  id: string,
  initial = { provider: 'zai', model: 'glm-5.4' },
) {
  const session = await createSession(env, id)
  const agent = makeFakeAgent(session, initial)
  env.agents.set(session.header.id, agent)
  agent.model.select({ provider: ROUTE, model: 'orchestrator' })
  await new Promise(resolve => setImmediate(resolve))
  return { session, agent }
}

/**
 * Append the executor's report as a real `assistant/message` event.
 *
 * The decision layer reads the report from `activeCard.replies`, which the
 * projection fills from these events — `state.lastStepText` is planner-only and
 * stays empty during the executor phase, in a live session as much as here. A
 * real turn always produces this message; the fake agent does not, so the test
 * has to emit it.
 */
function appendExecutorReport(session: { append: (...args: never[]) => unknown }, text: string) {
  session.append([[
    'assistant/message',
    { message: { role: 'assistant', content: [{ type: 'text', text }] } },
    { surfaceOp: 'append' },
  ]] as never)
}

const EXECUTOR_REPORT = 'Done: the thing works. Verified by running `pnpm test` (358 passing). Acceptance criteria met.'

/**
 * Drive one full executor→planner review round: activate, hand off, write the
 * executor's report, then fire turn-stopping so the loop hands back for review.
 */
async function intoReview(env: Awaited<ReturnType<typeof mountRealSessionOrchestrator>>, id: string) {
  const { session, agent } = await activateReal(env, id)
  // Role records are written through `appendPluginRecord`, not `session.append`,
  // so the host's own `session/event` stream is the place to observe them.
  const appended: Array<{ type: string, data: unknown }> = []
  env.ctx.on('session/event', (_session: unknown, event: { type: string, data: unknown }) => {
    appended.push(event)
  })
  await env.tools.get('orchestrator_handoff')!.execute({
    plan: '# Plan\n## Goal\nship it\n## Steps\n1. do the thing\n## Acceptance criteria\n- thing works',
  }, { agent })
  appendExecutorReport(session, EXECUTOR_REPORT)
  await new Promise(resolve => setImmediate(resolve))
  const stop = env.listeners.get('agent/turn-stopping')?.[0]
  assert.ok(stop)
  await (stop as (...args: unknown[]) => Promise<void>)({ agent, signal: new AbortController().signal })
  return { session, agent, appended }
}

test('review off: no decision call and the loop behaves exactly as before', async () => {
  const env = await mountRealSessionOrchestrator({ decisionEnabled: true, decisionReview: false })
  let calls = 0
  arm(env, (async () => { calls += 1; return jsonResponse(reviewBody('accept', 0.95)) }) as unknown as typeof fetch)
  try {
    const { session, agent } = await intoReview(env, 's-review-off')
    assert.equal(calls, 0, 'a disabled site never reaches the network')
    assert.equal(env.orchestrator.state(session).role, 'planner')
    assert.equal(env.orchestrator.state(session).reason, 'review')
    assert.ok(agent.steered.length > 0, 'the normal review steer still fires')
  } finally {
    await env.dispose()
  }
})

test('hint mode: the verdict reaches the next planner prompt, and the control flow is untouched', async () => {
  const env = await mountRealSessionOrchestrator({
    decisionEnabled: true,
    decisionReview: true,
    decisionReviewMode: 'hint',
  })
  arm(env, (async () => jsonResponse(reviewBody('send-back', 0.88))) as unknown as typeof fetch)
  try {
    const { session, agent } = await intoReview(env, 's-review-hint')
    // Hint mode never gates: the round is still open for the planner.
    assert.equal(env.orchestrator.state(session).role, 'planner')
    assert.equal(env.orchestrator.state(session).reason, 'review')
    // System prompt stays cache-invariant (never carries ### Decision layer).
    assert.doesNotMatch(env.roleSectionText(agent), /### Decision layer/)
    const steerText = JSON.stringify(agent.steered.at(-1) ?? '')
    assert.match(steerText, /### Decision layer/)
    assert.match(steerText, /send-back \(confidence 0\.88\)/)
    assert.match(steerText, /advisory/)
  } finally {
    await env.dispose()
  }
})

test('gate mode + accept + high confidence: the round closes as done without another review round', async () => {
  const env = await mountRealSessionOrchestrator({
    decisionEnabled: true,
    decisionReview: true,
    decisionReviewMode: 'gate',
    decisionReviewThreshold: 0.7,
  })
  arm(env, (async () => jsonResponse(reviewBody('accept', 0.93))) as unknown as typeof fetch)
  try {
    const { session, agent, appended } = await intoReview(env, 's-review-gate-accept')
    const state = env.orchestrator.state(session)
    assert.equal(state.role, 'planner', 'the planner role is unchanged')
    assert.equal(state.reason, 'done', 'the gate closed the round')
    assert.match(doneSummaryOf(appended) ?? '', /\[decision gate: accept 0\.93\]/)
    assert.equal(agent.steered.filter(m => String(JSON.stringify(m)).includes('review')).length, 0,
      'no review steer was queued: the guards were skipped')
  } finally {
    await env.dispose()
  }
})

test('gate mode + accept: the verdict is persisted as the round review-N.md beside the plan', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'decision-review-store-'))
  const env = await mountRealSessionOrchestrator({
    decisionEnabled: true,
    decisionReview: true,
    decisionReviewMode: 'gate',
    decisionReviewThreshold: 0.7,
  }, { workingDirectory: { get: () => cwd } })
  arm(env, (async () => jsonResponse(reviewBody('accept', 0.93))) as unknown as typeof fetch)
  try {
    const { session } = await intoReview(env, 's-review-gate-store')
    assert.equal(env.orchestrator.state(session).reason, 'done')
    const dir = join(cwd, '.orchestrator', 'planner', 's-review-gate-store', '0')
    const onDisk = readFileSync(join(dir, 'review-0.md'), 'utf8')
    assert.match(onDisk, /\[decision gate: accept 0\.93\]/, 'the verdict heads the conclusion')
    assert.ok(onDisk.includes(EXECUTOR_REPORT), 'the executor report is kept in full, not the card truncation')
    assert.equal(existsSync(join(dir, 'plan-0.md')), true, 'the plan it judged is beside it')
  } finally {
    await env.dispose()
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('gate mode + accept + low confidence: identical to the switch being off', async () => {
  const env = await mountRealSessionOrchestrator({
    decisionEnabled: true,
    decisionReview: true,
    decisionReviewMode: 'gate',
    decisionReviewThreshold: 0.7,
  })
  arm(env, (async () => jsonResponse(reviewBody('accept', 0.61))) as unknown as typeof fetch)
  try {
    const { session, agent, appended } = await intoReview(env, 's-review-gate-lowconf')
    const state = env.orchestrator.state(session)
    assert.equal(state.role, 'planner')
    assert.equal(state.reason, 'review', 'a shaky accept is not a gate')
    assert.equal(doneSummaryOf(appended), undefined)
    assert.ok(agent.steered.length > 0, 'the normal review steer fires')
  } finally {
    await env.dispose()
  }
})

test('gate mode + send-back: identical to the switch being off', async () => {
  const env = await mountRealSessionOrchestrator({
    decisionEnabled: true,
    decisionReview: true,
    decisionReviewMode: 'gate',
    decisionReviewThreshold: 0.7,
  })
  arm(env, (async () => jsonResponse(reviewBody('send-back', 0.95))) as unknown as typeof fetch)
  try {
    const { session, agent, appended } = await intoReview(env, 's-review-gate-sendback')
    const state = env.orchestrator.state(session)
    assert.equal(state.role, 'planner')
    assert.equal(state.reason, 'review')
    assert.equal(doneSummaryOf(appended), undefined)
    assert.ok(agent.steered.length > 0)
  } finally {
    await env.dispose()
  }
})

test('gate mode + user-needed: identical to the switch being off', async () => {
  const env = await mountRealSessionOrchestrator({
    decisionEnabled: true,
    decisionReview: true,
    decisionReviewMode: 'gate',
    decisionReviewThreshold: 0.7,
  })
  arm(env, (async () => jsonResponse(reviewBody('user-needed', 0.96))) as unknown as typeof fetch)
  try {
    const { session, appended } = await intoReview(env, 's-review-gate-user')
    const state = env.orchestrator.state(session)
    assert.equal(state.reason, 'review')
    assert.equal(doneSummaryOf(appended), undefined)
  } finally {
    await env.dispose()
  }
})

test('a failing review call never breaks the turn: the loop reviews as usual', async () => {
  const env = await mountRealSessionOrchestrator({
    decisionEnabled: true,
    decisionReview: true,
    decisionReviewMode: 'gate',
  })
  arm(env, (async () => { throw new TypeError('fetch failed') }) as unknown as typeof fetch)
  try {
    const { session, appended } = await intoReview(env, 's-review-fail')
    const state = env.orchestrator.state(session)
    assert.equal(state.reason, 'review', 'a failed screen is not an accept')
    assert.equal(doneSummaryOf(appended), undefined)
  } finally {
    await env.dispose()
  }
})

test('a main switch off keeps the review site silent even with its own switch on', async () => {
  const env = await mountRealSessionOrchestrator({ decisionEnabled: false, decisionReview: true })
  let calls = 0
  arm(env, (async () => { calls += 1; return jsonResponse(reviewBody('accept', 0.99)) }) as unknown as typeof fetch)
  try {
    await intoReview(env, 's-review-master-off')
    assert.equal(calls, 0)
  } finally {
    await env.dispose()
  }
})

test('gate mode yields to an armed goal: the verdict becomes a hint, the round stays open', async () => {
  const env = await mountRealSessionOrchestrator({
    decisionEnabled: true,
    decisionReview: true,
    decisionReviewMode: 'gate',
    decisionReviewThreshold: 0.7,
  })
  // An armed, active goal means the host's goal-round-driver owns continuation:
  // writing `done` here would strand the next round as a read-only planner.
  env.ctx.provide('goals', { get: () => ({ phase: 'active', activation: 'armed' }) } as never)
  arm(env, (async () => jsonResponse(reviewBody('accept', 0.97))) as unknown as typeof fetch)
  try {
    const { session, agent, appended } = await intoReview(env, 's-review-gate-armed')
    const state = env.orchestrator.state(session)
    assert.equal(state.role, 'planner')
    assert.equal(state.reason, 'review', 'an armed goal keeps the round open')
    assert.equal(doneSummaryOf(appended), undefined, 'no done record was written')
    assert.ok(agent.steered.length > 0, 'the normal review steer still fires')
    // The verdict is not lost: it rides the tail review steer notice instead of
    // mutating the system prompt (keeping the KV-cache prefix invariant).
    assert.doesNotMatch(env.roleSectionText(agent), /### Decision layer/)
    const steerText = JSON.stringify(agent.steered.at(-1) ?? '')
    assert.match(steerText, /### Decision layer/)
    assert.match(steerText, /accept \(confidence 0\.97\)/)
  } finally {
    await env.dispose()
  }
})

test('gate mode still gates a disarmed goal: nobody else will continue the round', async () => {
  const env = await mountRealSessionOrchestrator({
    decisionEnabled: true,
    decisionReview: true,
    decisionReviewMode: 'gate',
    decisionReviewThreshold: 0.7,
  })
  env.ctx.provide('goals', { get: () => ({ phase: 'active', activation: 'disarmed' }) } as never)
  arm(env, (async () => jsonResponse(reviewBody('accept', 0.97))) as unknown as typeof fetch)
  try {
    const { session, appended } = await intoReview(env, 's-review-gate-disarmed')
    const state = env.orchestrator.state(session)
    assert.equal(state.reason, 'done', 'a disarmed goal leaves continuation to the plan rules, so the gate applies')
    assert.match(doneSummaryOf(appended) ?? '', /\[decision gate: accept 0\.97\]/)
  } finally {
    await env.dispose()
  }
})

test('gate mode still gates a paused goal', async () => {
  const env = await mountRealSessionOrchestrator({
    decisionEnabled: true,
    decisionReview: true,
    decisionReviewMode: 'gate',
    decisionReviewThreshold: 0.7,
  })
  env.ctx.provide('goals', { get: () => ({ phase: 'paused', activation: 'armed' }) } as never)
  arm(env, (async () => jsonResponse(reviewBody('accept', 0.97))) as unknown as typeof fetch)
  try {
    const { session } = await intoReview(env, 's-review-gate-paused')
    assert.equal(env.orchestrator.state(session).reason, 'done', 'a paused goal is not a live continuation owner')
  } finally {
    await env.dispose()
  }
})
