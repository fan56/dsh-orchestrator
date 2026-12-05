import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  STATE_MAX_CHARS,
  confidenceOf,
  decisionCaller,
  truncateState,
} from '../decision/caller.js'
import type { DecisionCallerDeps } from '../decision/caller.js'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

function fakeFetch(handler: (url: string, init: RequestInit) => Response | Promise<Response>) {
  return (async (input: string | URL | Request, init?: RequestInit) =>
    handler(String(input), init ?? {})) as unknown as typeof fetch
}

/** A config stub with every switch defaulting off. */
function configOf(over: Partial<Record<string, unknown>> = {}) {
  const values: Record<string, unknown> = {
    decisionEnabled: false,
    decisionClassify: false,
    decisionReview: false,
    decisionGoal: false,
    decisionBackend: 'native',
    decisionModel: '',
    decisionTimeoutMs: 1000,
    ...over,
  }
  return {
    decisionEnabled: { get: () => values['decisionEnabled'] as boolean },
    decisionClassify: { get: () => values['decisionClassify'] as boolean },
    decisionReview: { get: () => values['decisionReview'] as boolean },
    decisionGoal: { get: () => values['decisionGoal'] as boolean },
    decisionBackend: { get: () => values['decisionBackend'] as string },
    decisionModel: { get: () => values['decisionModel'] as string },
    decisionTimeoutMs: { get: () => values['decisionTimeoutMs'] as number },
  }
}

const KEY_DEPS = { env: {}, keychainRunner: async () => null }

/** A caller wired to a fetch that never fires; any call is a test failure. */
function noNetworkCaller(over: Partial<Record<string, unknown>> = {}) {
  let calls = 0
  const caller = decisionCaller({
    config: configOf(over),
    keyDeps: KEY_DEPS,
    keyOk: async () => true,
    apiKey: async () => 'k',
    fetchImpl: (async () => {
      calls += 1
      throw new Error('fetch must not run')
    }) as unknown as typeof fetch,
  })
  return { caller, calls: () => calls }
}

const CLASSIFY_BODY = {
  answers: {
    kind: { type: 'choice', choice: 'request', confidence: 0.82, probabilities: { request: 0.82, change: 0.05, unrelated: 0.05, status: 0.04, cancel: 0.04 } },
    multi: { type: 'noul', noul: 0.1 },
  },
}

test('every call site is off unless the master switch AND its own switch are on', async () => {
  for (const [site, over] of [
    ['classify', { decisionEnabled: true, decisionClassify: false }],
    ['review', { decisionEnabled: true, decisionReview: false }],
    ['goal', { decisionEnabled: true, decisionGoal: false }],
    ['classify', { decisionEnabled: false, decisionClassify: true }],
  ] as const) {
    const { caller, calls } = noNetworkCaller(over)
    const result = site === 'classify'
      ? await caller.classify('text')
      : site === 'review'
        ? await caller.review('report', null)
        : await caller.goal('context')
    assert.equal(result.kind, 'off', `${site} with ${JSON.stringify(over)} must be off`)
    assert.equal(calls(), 0, 'an off site makes zero fetch calls')
  }
})

test('a real call returns ok with the answer, confidence, model and latency', async () => {
  const caller = decisionCaller({
    config: configOf({ decisionEnabled: true, decisionClassify: true }),
    keyDeps: KEY_DEPS,
    keyOk: async () => true,
    apiKey: async () => 'k',
    fetchImpl: fakeFetch(() => jsonResponse({ model: 'jev-1.13.0', ...CLASSIFY_BODY })),
  })
  const result = await caller.classify('please fix the bug')
  assert.equal(result.kind, 'ok')
  if (result.kind !== 'ok') return
  assert.equal(result.site, 'classify')
  assert.equal(result.confidence, 0.82)
  assert.equal(result.model, 'jev-1.13.0')
  assert.equal(result.truncated, false)
  assert.ok(result.latencyMs >= 0)
})

test('no key is a failed result, never a throw, and costs no fetch', async () => {
  let calls = 0
  const caller = decisionCaller({
    config: configOf({ decisionEnabled: true, decisionClassify: true }),
    keyDeps: KEY_DEPS,
    keyOk: async () => false,
    apiKey: async () => '',
    fetchImpl: (async () => { calls += 1; throw new Error('no') }) as unknown as typeof fetch,
  })
  const result = await caller.classify('text')
  assert.equal(result.kind, 'failed')
  if (result.kind !== 'failed') return
  assert.equal(result.code, 'no-key')
  assert.equal(calls, 0)
  // A keyless attempt is *skipped*, not failed: nothing was sent, so nothing
  // can have gone wrong at the provider. Keeping `failures` for real outcomes
  // is what makes `failures ⊆ calls` hold (a skipped attempt never counted a
  // call either).
  const stats = caller.getStats()
  assert.equal(stats.failures, 0, 'a never-sent attempt is not a failure')
  assert.equal(stats.skipped, 1)
  // The status line's `calls` is what the acceptance criterion "the usage
  // counter grew" reads, so a keyless call must leave it at 0.
  assert.equal(stats.calls, 0, 'no key means no call, not a free one')
  assert.equal(stats.bySite.classify, 0)
})

test('an aborted signal makes no call and moves neither counter', async () => {
  let fetches = 0
  const caller = decisionCaller({
    config: configOf({ decisionEnabled: true, decisionClassify: true }),
    keyDeps: KEY_DEPS,
    keyOk: async () => true,
    apiKey: async () => 'k',
    fetchImpl: (async () => { fetches += 1; throw new Error('must not run') }) as unknown as typeof fetch,
  })
  const controller = new AbortController()
  controller.abort()
  const result = await caller.classify('text', controller.signal)
  assert.equal(result.kind, 'off', 'an aborted step has nothing to say')
  assert.equal(fetches, 0, 'no network call is made')
  const stats = caller.getStats()
  assert.equal(stats.calls, 0, 'an abort is not a call')
  assert.equal(stats.failures, 0, 'an abort is not a failure either')
  assert.equal(stats.bySite.classify, 0)
})

test('an abort mid-flight keeps the call it already counted but adds no failure', async () => {
  const controller = new AbortController()
  const caller = decisionCaller({
    config: configOf({ decisionEnabled: true, decisionClassify: true }),
    keyDeps: KEY_DEPS,
    keyOk: async () => true,
    apiKey: async () => 'k',
    fetchImpl: (async () => {
      // The step is cancelled while the request is in flight.
      controller.abort()
      throw Object.assign(new Error('The operation was aborted'), { name: 'AbortError' })
    }) as unknown as typeof fetch,
  })
  const result = await caller.classify('text', controller.signal)
  assert.equal(result.kind, 'off')
  const stats = caller.getStats()
  // The request did reach the wire, so the usage counter stays at 1: rolling it
  // back would under-report what the provider may still bill, and it would let
  // `failures` drift above `calls` through the back door.
  assert.equal(stats.calls, 1, 'a cancelled call was still sent')
  assert.equal(stats.failures, 0, 'and is not a failure')
  assert.equal(stats.skipped, 0, 'and was not skipped either')
})

test('an HTTP error is a failed result with the typed code, never a throw', async () => {
  const caller = decisionCaller({
    config: configOf({ decisionEnabled: true, decisionReview: true }),
    keyDeps: KEY_DEPS,
    keyOk: async () => true,
    apiKey: async () => 'k',
    fetchImpl: fakeFetch(() => new Response('nope', { status: 500 })),
  })
  const result = await caller.review('the report', '# plan')
  assert.equal(result.kind, 'failed')
  if (result.kind !== 'failed') return
  assert.equal(result.code, 'http')
})

test('a network explosion is a failed result, never an escaping exception', async () => {
  const caller = decisionCaller({
    config: configOf({ decisionEnabled: true, decisionGoal: true }),
    keyDeps: KEY_DEPS,
    keyOk: async () => true,
    apiKey: async () => 'k',
    fetchImpl: (async () => { throw new TypeError('fetch failed') }) as unknown as typeof fetch,
  })
  await assert.doesNotReject(async () => {
    const result = await caller.goal('context')
    assert.equal(result.kind, 'failed')
  })
})

test('the stats count calls and failures per site', async () => {
  let fail = false
  const caller = decisionCaller({
    config: configOf({ decisionEnabled: true, decisionClassify: true, decisionReview: true }),
    keyDeps: KEY_DEPS,
    keyOk: async () => true,
    apiKey: async () => 'k',
    fetchImpl: fakeFetch((_url, init) => {
      if (fail) return new Response('x', { status: 503 })
      // Each site asks a different question set; answer the one that was sent.
      const asked = JSON.parse(String(init.body)) as { questions: Record<string, unknown> }
      const answers = 'verdict' in asked.questions
        ? {
          verdict: { type: 'choice', choice: 'accept', confidence: 0.9, probabilities: { accept: 0.9, 'send-back': 0.05, 'user-needed': 0.05 } },
          criteria_met: { type: 'noul', noul: 0.8 },
        }
        : CLASSIFY_BODY.answers
      return jsonResponse({ model: 'm', answers })
    }),
  })
  await caller.classify('a')
  await caller.review('b', null)
  fail = true
  await caller.classify('c')
  const stats = caller.getStats()
  assert.equal(stats.calls, 3)
  assert.equal(stats.failures, 1)
  assert.equal(stats.bySite.classify, 2)
  assert.equal(stats.bySite.review, 1)
  assert.equal(stats.bySite.goal, 0)
  // The snapshot is a copy: mutating it must not corrupt the counters.
  stats.bySite.classify = 99
  assert.equal(caller.getStats().bySite.classify, 2)
})

test('an over-long state is cut to the budget and flagged', async () => {
  let sent = ''
  const caller = decisionCaller({
    config: configOf({ decisionEnabled: true, decisionClassify: true }),
    keyDeps: KEY_DEPS,
    keyOk: async () => true,
    apiKey: async () => 'k',
    fetchImpl: fakeFetch((_url, init) => {
      sent = String(init.body)
      return jsonResponse({ model: 'm', ...CLASSIFY_BODY })
    }),
  })
  const result = await caller.classify('x'.repeat(STATE_MAX_CHARS + 500))
  assert.equal(result.kind, 'ok')
  if (result.kind !== 'ok') return
  assert.equal(result.truncated, true)
  assert.ok(sent.length < STATE_MAX_CHARS + 2000, 'the wire body is bounded')
  assert.match(sent, /truncated: 500 characters omitted/)
})

test('truncateState leaves a short text untouched', () => {
  const out = truncateState('short')
  assert.equal(out.text, 'short')
  assert.equal(out.truncated, false)
})

test('confidenceOf reads a choice confidence and folds a noul away from 0.5', () => {
  assert.equal(confidenceOf('classify', {
    kind: { kind: 'choice', value: 'request', probabilities: {}, confidence: 0.66 },
  }), 0.66)
  // 0.9 is 0.4 away from the coin flip → 0.8 confidence.
  assert.ok(Math.abs((confidenceOf('goal', { needs_goal: { kind: 'noul', value: 0.9 } }) ?? 0) - 0.8) < 1e-9)
  assert.equal(confidenceOf('goal', { needs_goal: { kind: 'noul', value: 0.5 } }), 0)
  assert.equal(confidenceOf('classify', {}), undefined)
})

test('the render helpers return undefined for a non-ok result', async () => {
  const caller = decisionCaller({
    config: configOf({ decisionEnabled: false }),
    keyDeps: KEY_DEPS,
    keyOk: async () => true,
    apiKey: async () => 'k',
  })
  const off = await caller.classify('x')
  assert.equal(caller.classifyNotice(off), undefined)
  assert.equal(caller.reviewHint(off), undefined)
  assert.equal(caller.goalHint(off), undefined)
})

test('the review state carries both the plan and the report', async () => {
  const bodies: string[] = []
  const caller = decisionCaller({
    config: configOf({ decisionEnabled: true, decisionReview: true }),
    keyDeps: KEY_DEPS,
    keyOk: async () => true,
    apiKey: async () => 'k',
    fetchImpl: fakeFetch((_url, init) => {
      bodies.push(String(init.body))
      return jsonResponse({
        model: 'm',
        answers: {
          verdict: { type: 'choice', choice: 'accept', confidence: 0.9, probabilities: { accept: 0.9, 'send-back': 0.05, 'user-needed': 0.05 } },
          criteria_met: { type: 'noul', noul: 0.8 },
        },
      })
    }),
  })
  await caller.review('the executor report', '# The plan')
  assert.match(bodies[0] ?? '', /# Plan/)
  assert.match(bodies[0] ?? '', /# Executor report/)
})

test('a reserved backend fails open instead of throwing', async () => {
  const { caller, calls } = noNetworkCaller({ decisionEnabled: true, decisionClassify: true, decisionBackend: 'zen' })
  const result = await caller.classify('x')
  assert.equal(result.kind, 'failed')
  if (result.kind !== 'failed') return
  assert.equal(result.code, 'backend')
  assert.match(result.message, /reserved/)
  assert.equal(calls(), 0, 'nothing is sent for a backend that cannot resolve')
  const stats = caller.getStats()
  assert.equal(stats.skipped, 1, 'a reserved backend is a skipped attempt')
  assert.equal(stats.calls, 0)
  assert.equal(stats.failures, 0)
})

test('a model pin the backend cannot serve is a skipped attempt, not a misrouted call', async () => {
  // `gemini-decision-1` rides the Go gateway only; on `native` it would post
  // the TypeSafe key to api.typesafe.ai under an `x-goog-api-key` header that
  // gateway never reads, and then fail open on every call with nothing in the
  // status line to say why.
  const { caller, calls } = noNetworkCaller({
    decisionEnabled: true, decisionClassify: true, decisionBackend: 'native', decisionModel: 'gemini-decision-1',
  })
  const result = await caller.classify('x')
  assert.equal(result.kind, 'failed')
  if (result.kind !== 'failed') return
  assert.equal(result.code, 'backend')
  assert.match(result.message, /served by the go backend/)
  assert.equal(calls(), 0, 'the misrouted request never leaves the process')
  const stats = caller.getStats()
  assert.equal(stats.skipped, 1)
  assert.equal(stats.calls, 0)
  assert.equal(stats.failures, 0)
})

test('a deadline is a failed/timeout outcome, not a cancellation', async () => {
  // `AbortSignal.timeout` tags its reason as a TimeoutError; the caller must
  // read that instead of treating every abort as "the step was cancelled".
  const controller = new AbortController()
  const caller = decisionCaller({
    config: configOf({ decisionEnabled: true, decisionClassify: true, decisionTimeoutMs: 1000 }),
    keyDeps: KEY_DEPS,
    keyOk: async () => true,
    apiKey: async () => 'k',
    fetchImpl: (async () => {
      const reason = Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' })
      controller.abort(reason)
      throw reason
    }) as unknown as typeof fetch,
  })
  const result = await caller.classify('x', controller.signal)
  assert.equal(result.kind, 'failed')
  if (result.kind !== 'failed') return
  assert.equal(result.code, 'timeout')
  assert.match(result.message, /1000ms/)
  const stats = caller.getStats()
  assert.equal(stats.calls, 1)
  assert.equal(stats.failures, 1, 'a deadline is a real outcome the status line must show')
  assert.equal(stats.skipped, 0)
})

test('the transport maps a non-Jev throw to failed/unknown, never a rejection', async () => {
  // This throw happens *inside* the call: `attempt` has already counted the
  // call and its own catch maps the error, so the backstop in `run` is not
  // involved. Named for what it actually covers.
  let caught: unknown
  const caller = decisionCaller({
    config: configOf({ decisionEnabled: true, decisionClassify: true }),
    keyDeps: KEY_DEPS,
    keyOk: async () => true,
    apiKey: async () => 'k',
    fetchImpl: (() => { throw new Error('boom') }) as unknown as typeof fetch,
  })
  const result = await caller.classify('x').catch((error: unknown) => { caught = error; return { kind: 'threw' } as const })
  assert.equal(caught, undefined, 'the caller never throws')
  assert.equal(result.kind, 'failed')
  if (result.kind !== 'failed') return
  assert.equal(result.code, 'unknown')
  assert.match(result.message, /boom/)
  const stats = caller.getStats()
  assert.equal(stats.calls, 1)
  assert.equal(stats.failures, 1)
})

test('a throw before the call reaches the backstop as skipped, never a rejection out of the caller', async () => {
  // `run` is awaited inside the `turn-stopping` listener: a rejection there
  // skips both the role transition and the review steer and the loop stops
  // silently. `keyOk` is one of the helpers whose throw used to escape.
  let caught: unknown
  const caller = decisionCaller({
    config: configOf({ decisionEnabled: true, decisionClassify: true }),
    keyDeps: KEY_DEPS,
    keyOk: async () => { throw new Error('probe exploded') },
    apiKey: async () => 'k',
  })
  const result = await caller.classify('x').catch((error: unknown) => { caught = error; return { kind: 'threw' } as const })
  assert.equal(caught, undefined, 'the caller never throws')
  assert.equal(result.kind, 'failed')
  if (result.kind !== 'failed') return
  assert.equal(result.code, 'internal')
  assert.match(result.message, /probe exploded/)
  const stats = caller.getStats()
  // Nothing reached the wire, so the attempt is skipped — and `failures ⊆ calls`
  // holds by construction (both are 0 here).
  assert.equal(stats.calls, 0)
  assert.equal(stats.failures, 0, 'a never-sent attempt is not a failure')
  assert.equal(stats.skipped, 1)
})

test('a throwing config gate is caught by the backstop too, not only `attempt()`', async () => {
  // The gate reads happen before `attempt` used to be entered; a throw there
  // was the original #2 failure mode.
  const config = {
    ...configOf({ decisionEnabled: true, decisionClassify: true }),
    decisionClassify: { get: () => { throw new Error('config exploded') } },
  }
  let caught: unknown
  const caller = decisionCaller({
    config,
    keyDeps: KEY_DEPS,
    keyOk: async () => true,
    apiKey: async () => 'k',
  })
  const result = await caller.classify('x').catch((error: unknown) => { caught = error; return { kind: 'threw' } as const })
  assert.equal(caught, undefined, 'a bad config never rejects out of the caller')
  assert.equal(result.kind, 'failed')
  if (result.kind !== 'failed') return
  assert.equal(result.code, 'internal')
  assert.match(result.message, /config exploded/)
  const stats = caller.getStats()
  assert.deepEqual([stats.calls, stats.failures, stats.skipped], [0, 0, 1])
})

test('failures never exceed calls, whatever the outcome mix', async () => {
  let mode: 'no-key' | 'http' | 'ok' | 'reserved' = 'no-key'
  let currentBackend = 'native'
  const config = {
    ...configOf({ decisionEnabled: true, decisionClassify: true }),
    decisionBackend: { get: () => currentBackend },
  }
  const caller = decisionCaller({
    config,
    keyDeps: KEY_DEPS,
    keyOk: async () => mode !== 'no-key',
    apiKey: async () => (mode === 'no-key' ? '' : 'k'),
    fetchImpl: fakeFetch(() => (mode === 'http' ? new Response('x', { status: 503 }) : jsonResponse({ model: 'm', ...CLASSIFY_BODY }))),
  })
  for (const step of ['no-key', 'http', 'ok', 'reserved'] as const) {
    mode = step
    if (step === 'reserved') currentBackend = 'zen'
    await caller.classify('x')
    const stats = caller.getStats()
    assert.ok(stats.failures <= stats.calls, `failures (${stats.failures}) ⊆ calls (${stats.calls}) after ${step}`)
    assert.ok(stats.skipped + stats.calls <= 4)
  }
  const stats = caller.getStats()
  assert.deepEqual([stats.calls, stats.failures, stats.skipped], [2, 1, 2])
})
