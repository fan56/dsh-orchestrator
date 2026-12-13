import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { ROUTE } from '../index.js'
import type Orchestrator from '../index.js'
import { makeFakeAgent, mountRealSessionOrchestrator, createSession } from './harness.js'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

/** A classify-shaped answer the strict validator accepts. */
const CLASSIFY_OK = {
  model: 'jev-1.13.0',
  answers: {
    kind: {
      type: 'choice',
      choice: 'request',
      confidence: 0.88,
      probabilities: { request: 0.88, change: 0.03, unrelated: 0.03, status: 0.03, cancel: 0.03 },
    },
    multi: { type: 'noul', noul: 0.08 },
  },
}

/**
 * The env var the `native` backend reads its key from (`backends.ts`).
 *
 * These tests used to arm only `decisionApiKeyOverride`, which is consulted
 * *after* the `keyOk` gate (`caller.ts`: `keyOk` first, then `apiKey`). `keyOk`
 * falls through to `isDecisionConfigured()`, whose chain is env → credential ref
 * → macOS keychain. Locally the developer's keychain holds a `typesafe.ai`
 * item, so `keyOk` was true and the tests passed; on CI (no keychain) it was
 * false, every call was skipped as `no-key`, and 12 tests failed.
 *
 * Setting the env var makes the first leg of that chain answer, so the gate no
 * longer depends on whose machine runs the suite.
 */
const KEY_ENV = 'TYPESAFE_API_KEY'
const savedKeyEnv = process.env[KEY_ENV]
const restoreKeyEnv = (): void => {
  if (savedKeyEnv === undefined) delete process.env[KEY_ENV]
  else process.env[KEY_ENV] = savedKeyEnv
}
after(restoreKeyEnv)

/** Wire the test overrides onto the mounted orchestrator. */
function armDecision(env: { orchestrator: Orchestrator }, fetchImpl: typeof fetch, apiKey: string | undefined = 'test-key') {
  const target = env.orchestrator as unknown as {
    decisionFetchImpl?: typeof fetch
    decisionApiKeyOverride?: string
  }
  target.decisionFetchImpl = fetchImpl
  target.decisionApiKeyOverride = apiKey
  // `''` is the "no key at all" case the caller must reject before fetching, so
  // it must not inherit a usable env var.
  if (apiKey === '') delete process.env[KEY_ENV]
  else process.env[KEY_ENV] = 'test-key'
}

/**
 * A user message with a stable `id`.
 *
 * `UserMessage` carries `id` and no `seq` (dsh-llm's `MessageBase`), and the
 * classifier dedupes on that id — the host re-presents the same message on
 * resume/re-entry, so identity, not arrival order, is what "already classified"
 * means.
 */
function userMessage(text: string, id: string) {
  return { id, source: { kind: 'user' }, content: [{ type: 'text', text }] }
}

/** Run one pre-step and return the decision the host would enter with. */
async function preStep(
  env: Awaited<ReturnType<typeof mountRealSessionOrchestrator>>,
  agent: unknown,
  messages: unknown[],
  signal: AbortSignal = new AbortController().signal,
) {
  const listener = env.listeners.get('agent/pre-step')?.[0]
  assert.ok(listener, 'the orchestrator registered a pre-step listener')
  return await (listener as (...args: unknown[]) => Promise<{ kind: string, messages: { content: { type: string, text: string }[] }[] }>)(
    { agent, messages, signal },
    async () => ({ kind: 'enter', messages: [] }),
  )
}

/** Every notice text in a pre-step decision. */
function noticeTexts(decision: { messages: { content: { type: string, text: string }[] }[] }): string[] {
  return decision.messages.flatMap(message => message.content.filter(part => part.type === 'text').map(part => part.text))
}

/**
 * Only the decision layer's own notices. The pre-step also injects skill bodies
 * for the planner, so "no notices" is the wrong assertion — what matters is
 * that the DECISION layer added nothing.
 */
function decisionNotices(decision: { messages: { content: { type: string, text: string }[] }[] }): string[] {
  return noticeTexts(decision).filter(text => text.includes('Decision layer'))
}

/** A mounted, activated planner session with an agent registered in the store. */
async function activated(overrides: Record<string, unknown> = {}) {
  const env = await mountRealSessionOrchestrator(overrides)
  const session = await createSession(env, 's-decision-classify')
  const agent = makeFakeAgent(session, { provider: 'zai', model: 'glm-5.4' })
  env.agents.set(session.header.id, agent)
  agent.model.select({ provider: ROUTE, model: 'orchestrator' })
  await new Promise(resolve => setImmediate(resolve))
  return { env, session, agent }
}

test('classify off: zero fetch calls and no notice', async () => {
  const { env, agent } = await activated({ decisionEnabled: true, decisionClassify: false })
  let calls = 0
  armDecision(env, (async () => { calls += 1; return jsonResponse(CLASSIFY_OK) }) as unknown as typeof fetch)
  try {
    const decision = await preStep(env, agent, [userMessage('please fix the bug', 'm-1')])
    assert.equal(decision.kind, 'enter')
    assert.equal(calls, 0, 'a disabled call site never reaches the network')
    assert.equal(decisionNotices(decision).length, 0, 'and never injects anything')
  } finally {
    await env.dispose()
  }
})

test('master switch off: classify stays silent even with its own switch on', async () => {
  const { env, agent } = await activated({ decisionEnabled: false, decisionClassify: true })
  let calls = 0
  armDecision(env, (async () => { calls += 1; return jsonResponse(CLASSIFY_OK) }) as unknown as typeof fetch)
  try {
    const decision = await preStep(env, agent, [userMessage('please fix the bug', 'm-1')])
    assert.equal(calls, 0)
    assert.equal(decisionNotices(decision).length, 0)
  } finally {
    await env.dispose()
  }
})

test('classify on: the model is called and its verdict is injected as a notice', async () => {
  const { env, agent } = await activated({ decisionEnabled: true, decisionClassify: true })
  const bodies: string[] = []
  armDecision(env, (async (_url: string, init?: RequestInit) => {
    bodies.push(String(init?.body))
    return jsonResponse(CLASSIFY_OK)
  }) as unknown as typeof fetch)
  try {
    const decision = await preStep(env, agent, [userMessage('please fix the bug', 'm-1')])
    assert.equal(decision.kind, 'enter')
    assert.equal(bodies.length, 1)
    assert.match(bodies[0] ?? '', /please fix the bug/, 'the user text is the state')
    const texts = decisionNotices(decision)
    assert.equal(texts.length, 1)
    assert.match(texts[0] ?? '', /Decision layer classified this message: request/)
    assert.match(texts[0] ?? '', /confidence 0\.88/)
  } finally {
    await env.dispose()
  }
})

test('a fetch failure leaves the pre-step decision exactly as it was', async () => {
  const { env, agent } = await activated({ decisionEnabled: true, decisionClassify: true })
  armDecision(env, (async () => { throw new TypeError('fetch failed') }) as unknown as typeof fetch)
  try {
    const decision = await preStep(env, agent, [userMessage('please fix the bug', 'm-1')])
    assert.equal(decision.kind, 'enter', 'the step still enters')
    assert.equal(decisionNotices(decision).length, 0, 'no notice on failure')
  } finally {
    await env.dispose()
  }
})

test('a missing key leaves the decision untouched and costs no request', async () => {
  const { env, agent } = await activated({ decisionEnabled: true, decisionClassify: true })
  let calls = 0
  armDecision(env, (async () => { calls += 1; return jsonResponse(CLASSIFY_OK) }) as unknown as typeof fetch, '')
  try {
    const decision = await preStep(env, agent, [userMessage('please fix the bug', 'm-1')])
    assert.equal(calls, 0, 'no key means no call')
    assert.equal(decisionNotices(decision).length, 0)
  } finally {
    await env.dispose()
  }
})

test('the same message id is classified once, however many times the step is presented', async () => {
  const { env, agent } = await activated({ decisionEnabled: true, decisionClassify: true })
  let calls = 0
  armDecision(env, (async () => { calls += 1; return jsonResponse(CLASSIFY_OK) }) as unknown as typeof fetch)
  try {
    const message = userMessage('please fix the bug', 'm-7')
    const first = await preStep(env, agent, [message])
    assert.equal(calls, 1)
    assert.equal(decisionNotices(first).length, 1)
    // The host can present the same step again (resume/re-entry): no re-bill,
    // no second notice.
    const second = await preStep(env, agent, [message])
    assert.equal(calls, 1, 'a re-entered step must not classify twice')
    assert.equal(decisionNotices(second).length, 0)
    // A genuinely newer message is classified.
    const third = await preStep(env, agent, [userMessage('now also add a test', 'm-8')])
    assert.equal(calls, 2)
    assert.equal(decisionNotices(third).length, 1)
  } finally {
    await env.dispose()
  }
})

test('an aborted step is never classified, and the message stays eligible', async () => {
  const { env, agent } = await activated({ decisionEnabled: true, decisionClassify: true })
  let calls = 0
  armDecision(env, (async () => { calls += 1; return jsonResponse(CLASSIFY_OK) }) as unknown as typeof fetch)
  try {
    const controller = new AbortController()
    controller.abort()
    const aborted = await preStep(env, agent, [userMessage('please fix the bug', 'm-abort')], controller.signal)
    assert.equal(calls, 0, 'an aborted step reaches no network')
    assert.equal(decisionNotices(aborted).length, 0)
    // The abort must not burn the id: a live presentation still classifies.
    const live = await preStep(env, agent, [userMessage('please fix the bug', 'm-abort')])
    assert.equal(calls, 1, 'the aborted attempt did not suppress the retry')
    assert.equal(decisionNotices(live).length, 1)
  } finally {
    await env.dispose()
  }
})

test('a non-user source kind is never classified', async () => {
  const { env, agent } = await activated({ decisionEnabled: true, decisionClassify: true })
  let calls = 0
  armDecision(env, (async () => { calls += 1; return jsonResponse(CLASSIFY_OK) }) as unknown as typeof fetch)
  try {
    const goalMessage = { id: 'm-goal-3', source: { kind: 'goal' }, content: [{ type: 'text', text: 'continue the goal round' }] }
    const decision = await preStep(env, agent, [goalMessage])
    assert.equal(calls, 0, 'a goal continuation is not a new user ask')
    assert.equal(decisionNotices(decision).length, 0)
  } finally {
    await env.dispose()
  }
})

test('a response the strict validator rejects is a silent failure, not a notice', async () => {
  const { env, agent } = await activated({ decisionEnabled: true, decisionClassify: true })
  armDecision(env, (async () => jsonResponse({
    model: 'jev-1.13.0',
    answers: {
      // Claims `request` while `change` holds the mass: the argmax rule fires.
      kind: {
        type: 'choice',
        choice: 'request',
        probabilities: { request: 0.1, change: 0.6, unrelated: 0.1, status: 0.1, cancel: 0.1 },
      },
      multi: { type: 'noul', noul: 0.1 },
    },
  })) as unknown as typeof fetch)
  try {
    const decision = await preStep(env, agent, [userMessage('please fix the bug', 'm-1')])
    assert.equal(decision.kind, 'enter')
    assert.equal(decisionNotices(decision).length, 0, 'an unvalidated answer is no answer')
  } finally {
    await env.dispose()
  }
})

test('after /orchestrator off, a user turn is not classified and costs no decision call', async () => {
  const { env, session, agent } = await activated({ decisionEnabled: true, decisionClassify: true })
  let calls = 0
  armDecision(env, (async () => { calls += 1; return jsonResponse(CLASSIFY_OK) }) as unknown as typeof fetch)
  try {
    const cmd = env.commands.get('orchestrator')
    assert.ok(cmd)
    const off = await cmd({ agent, rawInput: 'off', signal: new AbortController().signal }) as { kind: string }
    assert.equal(off.kind, 'success')
    assert.equal(env.orchestrator.state(session).role, null)
    const decision = await preStep(env, agent, [userMessage('ordinary model question', 'm-off')])
    assert.equal(calls, 0, 'the closed session never reaches the decision model')
    assert.equal(decisionNotices(decision).length, 0, 'and gets no classify notice')
  } finally {
    await env.dispose()
  }
})

test('/orchestrator on after off restores classification on the next user turn', async () => {
  const { env, session, agent } = await activated({ decisionEnabled: true, decisionClassify: true })
  let calls = 0
  armDecision(env, (async () => { calls += 1; return jsonResponse(CLASSIFY_OK) }) as unknown as typeof fetch)
  try {
    const cmd = env.commands.get('orchestrator')
    assert.ok(cmd)
    await cmd({ agent, rawInput: 'off', signal: new AbortController().signal })
    const on = await cmd({ agent, rawInput: 'on', signal: new AbortController().signal }) as { kind: string }
    assert.equal(on.kind, 'success')
    assert.equal(env.orchestrator.state(session).role, 'planner', 'on re-activates immediately')
    const decision = await preStep(env, agent, [userMessage('new ask after re-open', 'm-on-again')])
    assert.equal(calls, 1, 'classification resumes')
    assert.equal(decisionNotices(decision).length, 1)
    assert.match(decisionNotices(decision)[0] ?? '', /Decision layer classified this message: request/)
  } finally {
    await env.dispose()
  }
})

test('/orchestrator status reports the decision line and survives an illegal pin', async () => {
  // The harness activates the orchestrator combo (`agent.model.select(ROUTE)`)
  // in `activated()`; `/orchestrator status` reports `Orchestrator is off.`
  // until the session's model is the virtual route.
  const { env, agent } = await activated({ decisionEnabled: true, decisionClassify: true, decisionBackend: 'native' })
  try {
    const cmd = env.commands.get('orchestrator')
    assert.ok(cmd)
    const ok = await cmd({ agent, rawInput: 'status', signal: new AbortController().signal }) as { kind: string, text: string }
    assert.equal(ok.kind, 'success')
    assert.match(ok.text, /decision: on \(native\/jev-1\.13\.0, classify=on review=off goal=off, key=(ok|missing)/)

    // The pair the schema forbids is unreachable through the config editor, but
    // a hand-edited patch file can still carry it. `/orchestrator status` is
    // asked for in exactly that situation, so it must answer, not throw.
    const target = env.orchestrator as unknown as { config: { decisionModel: { get(): string } } }
    Object.defineProperty(target.config, 'decisionModel', { value: { get: () => 'gemini-decision-1' }, configurable: true })
    const bad = await cmd({ agent, rawInput: 'status', signal: new AbortController().signal }) as { kind: string, text: string }
    assert.equal(bad.kind, 'success', 'status still answers')
    assert.match(bad.text, /decision: on \(native\/gemini-decision-1 ✗, /)
  } finally {
    await env.dispose()
  }
})
