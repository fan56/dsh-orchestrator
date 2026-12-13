import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { ROUTE } from '../index.js'
import type Orchestrator from '../index.js'
import { makeFakeAgent, mountRealSessionOrchestrator, createSession } from './harness.js'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

/** A goal-shaped answer: needs_goal high, looks_complete low. */
const GOAL_WANTS = {
  model: 'jev-1.13.0',
  answers: {
    needs_goal: { type: 'noul', noul: 0.87 },
    looks_complete: { type: 'noul', noul: 0.12 },
  },
}

const GOAL_NOT_NEEDED = {
  model: 'jev-1.13.0',
  answers: {
    needs_goal: { type: 'noul', noul: 0.09 },
    looks_complete: { type: 'noul', noul: 0.08 },
  },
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
 * A user message with a stable `id`. `id` is the dedupe key: the goal site asks
 * about a message at most once, so tests that drive the same step twice must
 * reuse the same value.
 */
const userMsg = (text: string, id = 'm-1', kind = 'user') => ({
  id,
  source: { kind },
  content: [{ type: 'text', text }],
})

async function activated(overrides: Record<string, unknown> = {}, id = 's-goal') {
  const env = await mountRealSessionOrchestrator(overrides)
  const session = await createSession(env, id)
  const agent = makeFakeAgent(session, { provider: 'zai', model: 'glm-5.4' })
  env.agents.set(session.header.id, agent)
  agent.model.select({ provider: ROUTE, model: 'orchestrator' })
  await new Promise(resolve => setImmediate(resolve))
  return { env, session, agent }
}

/** A pre-step decision, with the messages it enters the step carrying. */
interface StepDecision {
  kind: string
  messages?: { content: { type: string, text: string }[] }[]
}

async function preStep(
  env: Awaited<ReturnType<typeof mountRealSessionOrchestrator>>,
  agent: unknown,
  messages: unknown[],
  signal: AbortSignal = new AbortController().signal,
): Promise<StepDecision> {
  const listener = env.listeners.get('agent/pre-step')?.[0]
  assert.ok(listener)
  return await (listener as (...args: unknown[]) => Promise<StepDecision>)(
    { agent, messages, signal },
    async () => ({ kind: 'enter', messages: [] }),
  )
}

/**
 * Only the decision layer's own notices. The pre-step also injects skill bodies
 * for the planner, so "no notices" is the wrong assertion — what matters is
 * that the DECISION layer added nothing. A notice, not a prompt section, is how
 * both hints reach the model: the host assembles the system prompt BEFORE
 * `pre-step` runs, so a WeakMap written here could never appear in this step.
 */
function decisionNotices(decision: StepDecision): string[] {
  return (decision.messages ?? [])
    .flatMap(message => message.content.filter(part => part.type === 'text').map(part => part.text))
    .filter(text => text.includes('Decision layer'))
}

test('goal off: zero fetch calls', async () => {
  const { env, agent } = await activated({ decisionEnabled: true, decisionGoal: false })
  let calls = 0
  arm(env, (async () => { calls += 1; return jsonResponse(GOAL_WANTS) }) as unknown as typeof fetch)
  try {
    await preStep(env, agent, [userMsg('build a big multi-step thing')])
    assert.equal(calls, 0)
  } finally {
    await env.dispose()
  }
})

test('after /orchestrator off, the goal site is silent and costs no decision call', async () => {
  const { env, session, agent } = await activated({ decisionEnabled: true, decisionGoal: true })
  let calls = 0
  arm(env, (async () => { calls += 1; return jsonResponse(GOAL_WANTS) }) as unknown as typeof fetch)
  try {
    const cmd = env.commands.get('orchestrator')
    assert.ok(cmd)
    const off = await cmd({ agent, rawInput: 'off', signal: new AbortController().signal }) as { kind: string }
    assert.equal(off.kind, 'success')
    assert.equal(env.orchestrator.state(session).role, null)
    const decision = await preStep(env, agent, [userMsg('build a big multi-step thing', 'm-goal-off')])
    assert.equal(calls, 0, 'a closed session never asks the goal site')
    assert.equal(decisionNotices(decision).length, 0, 'and gets no goal hint')
  } finally {
    await env.dispose()
  }
})

test('master switch off keeps the goal site silent', async () => {
  const { env, agent } = await activated({ decisionEnabled: false, decisionGoal: true })
  let calls = 0
  arm(env, (async () => { calls += 1; return jsonResponse(GOAL_WANTS) }) as unknown as typeof fetch)
  try {
    await preStep(env, agent, [userMsg('build a big multi-step thing')])
    assert.equal(calls, 0)
  } finally {
    await env.dispose()
  }
})

test('a first pass with a high needs_goal verdict rides the step as a notice', async () => {
  const { env, agent } = await activated({ decisionEnabled: true, decisionGoal: true })
  const bodies: string[] = []
  arm(env, (async (_url: string, init?: RequestInit) => {
    bodies.push(String(init?.body))
    return jsonResponse(GOAL_WANTS)
  }) as unknown as typeof fetch)
  try {
    const decision = await preStep(env, agent, [userMsg('build a big multi-step thing')])
    assert.equal(decision.kind, 'enter')
    assert.equal(bodies.length, 1)
    assert.match(bodies[0] ?? '', /build a big multi-step thing/)
    const notices = decisionNotices(decision)
    assert.equal(notices.length, 1)
    assert.match(notices[0] ?? '', /needs a session goal/)
  } finally {
    await env.dispose()
  }
})

test('a re-presented step for the SAME message id never asks twice', async () => {
  const { env, agent } = await activated({ decisionEnabled: true, decisionGoal: true })
  let calls = 0
  arm(env, (async () => { calls += 1; return jsonResponse(GOAL_WANTS) }) as unknown as typeof fetch)
  try {
    const message = userMsg('build a big multi-step thing', 'm-resume')
    const first = await preStep(env, agent, [message])
    assert.equal(calls, 1)
    assert.equal(decisionNotices(first).length, 1)
    // The host can present the same step again (resume, re-entry). A notice is
    // per-step, so the second one is empty — and crucially it is not re-billed.
    const second = await preStep(env, agent, [message])
    assert.equal(calls, 1, 'a re-entered step must not pay for the goal verdict twice')
    assert.equal(decisionNotices(second).length, 0)
    // A genuinely newer message gets its own verdict.
    const third = await preStep(env, agent, [userMsg('and now the next thing', 'm-next')])
    assert.equal(calls, 2)
    assert.equal(decisionNotices(third).length, 1)
  } finally {
    await env.dispose()
  }
})

test('an aborted step buys no verdict', async () => {
  const { env, agent } = await activated({ decisionEnabled: true, decisionGoal: true })
  let calls = 0
  arm(env, (async () => { calls += 1; return jsonResponse(GOAL_WANTS) }) as unknown as typeof fetch)
  try {
    const controller = new AbortController()
    controller.abort()
    const decision = await preStep(env, agent, [userMsg('build a big multi-step thing', 'm-abort')], controller.signal)
    assert.equal(calls, 0, 'an aborted step reaches no network')
    assert.equal(decisionNotices(decision).length, 0)
    // The message was never marked asked, so a live presentation still works.
    const live = await preStep(env, agent, [userMsg('build a big multi-step thing', 'm-abort')])
    assert.equal(calls, 1, 'the aborted attempt did not burn the message id')
    assert.equal(decisionNotices(live).length, 1)
  } finally {
    await env.dispose()
  }
})

test('a low needs_goal verdict says so explicitly instead of staying silent', async () => {
  const { env, agent } = await activated({ decisionEnabled: true, decisionGoal: true })
  arm(env, (async () => jsonResponse(GOAL_NOT_NEEDED)) as unknown as typeof fetch)
  try {
    const decision = await preStep(env, agent, [userMsg('fix this one typo')])
    const notices = decisionNotices(decision)
    assert.equal(notices.length, 1)
    assert.match(notices[0] ?? '', /does NOT need a session goal/)
  } finally {
    await env.dispose()
  }
})

test('a review pass never asks the goal question', async () => {
  const { env, agent } = await activated({ decisionEnabled: true, decisionGoal: true })
  let calls = 0
  arm(env, (async () => { calls += 1; return jsonResponse(GOAL_WANTS) }) as unknown as typeof fetch)
  try {
    // Put the session into a review round: hand off, then stop as the executor.
    await env.tools.get('orchestrator_handoff')!.execute({ plan: '# Plan\n## Goal\nx' }, { agent })
    const session = agent.session as { append: (...args: never[]) => unknown }
    session.append([[
      'assistant/message',
      { message: { role: 'assistant', content: [{ type: 'text', text: 'Done: verified.' }] } },
      { surfaceOp: 'append' },
    ]] as never)
    await new Promise(resolve => setImmediate(resolve))
    const stop = env.listeners.get('agent/turn-stopping')?.[0]
    await (stop as (...args: unknown[]) => Promise<void>)({ agent, signal: new AbortController().signal })
    const before = calls
    await preStep(env, agent, [userMsg('Executor stopped. Review.', 'm-review', 'steering')])
    assert.equal(calls, before, 'a review pass has a plan, so the goal site stays out')
  } finally {
    await env.dispose()
  }
})

test('a fetch failure leaves the step untouched', async () => {
  const { env, agent } = await activated({ decisionEnabled: true, decisionGoal: true })
  arm(env, (async () => { throw new TypeError('fetch failed') }) as unknown as typeof fetch)
  try {
    const decision = await preStep(env, agent, [userMsg('build a big multi-step thing')])
    assert.equal(decisionNotices(decision).length, 0)
  } finally {
    await env.dispose()
  }
})

test('a missing key costs no request and injects nothing', async () => {
  const { env, agent } = await activated({ decisionEnabled: true, decisionGoal: true })
  let calls = 0
  arm(env, (async () => { calls += 1; return jsonResponse(GOAL_WANTS) }) as unknown as typeof fetch, '')
  try {
    const decision = await preStep(env, agent, [userMsg('build a big multi-step thing')])
    assert.equal(calls, 0)
    assert.equal(decisionNotices(decision).length, 0)
  } finally {
    await env.dispose()
  }
})

test('the goal state text is capped so a huge message cannot blow the budget', async () => {
  const { env, agent } = await activated({ decisionEnabled: true, decisionGoal: true })
  let sent = ''
  arm(env, (async (_url: string, init?: RequestInit) => {
    sent = String(init?.body)
    return jsonResponse(GOAL_WANTS)
  }) as unknown as typeof fetch)
  try {
    await preStep(env, agent, [userMsg('x'.repeat(5000))])
    assert.ok(sent.length < 4000, 'the 2000-char cap kept the body small')
  } finally {
    await env.dispose()
  }
})
