import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  askDecision,
  askGeminiDecisions,
  askSystemOne,
  toJevAnswerForTest,
  toJevPayload,
  GEMINI_DECISION_MODEL,
} from '../decision/transport.js'
import { DECISION_BACKENDS, resolveBackend } from '../decision/backends.js'
import type { JevQuestions } from '@aiwayds/dsh-jev-core'

const QUESTIONS: JevQuestions = {
  ok: { type: 'noul', instructions: 'Is this fine?', criteria: { true: 'yes', false: 'no' } },
  tier: { type: 'choice', instructions: 'Which tier?', criteria: { quick: 'mechanical', deep: 'needs thought' } },
}

const noulOk = { answers: { ok: { type: 'noul', noul: 0.91 } }, usage: { input_tokens: 12, output_tokens: 0 } }
const choiceOk = {
  answers: { tier: { type: 'choice', choice: 'deep', confidence: 0.9, probabilities: { quick: 0.1, deep: 0.9 } } },
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

function fakeFetch(handler: (url: string, init: RequestInit) => Response | Promise<Response>) {
  return (async (input: string | URL | Request, init?: RequestInit) =>
    handler(String(input), init ?? {})) as unknown as typeof fetch
}

test('systemone: a successful jev call is returned through jev-core', async () => {
  const result = await askSystemOne({
    backend: resolveBackend('native'),
    model: 'jev-1.13.0',
    questions: { ok: QUESTIONS.ok },
    state: 'state text',
    apiKey: 'k',
    timeoutMs: 1000,
    fetchImpl: fakeFetch((url) => {
      assert.equal(url, 'https://api.typesafe.ai/v1/systemone')
      return jsonResponse({ model: 'jev-1.13.0', ...noulOk })
    }),
  })
  assert.equal(result.model, 'jev-1.13.0')
  assert.equal(result.answers.ok?.kind, 'noul')
  assert.ok(result.latencyMs >= 0)
})

test('gemini: the request carries input + questions and both auth headers', async () => {
  let seen: { url: string, body: Record<string, unknown>, headers: Record<string, string> } | undefined
  const result = await askGeminiDecisions({
    backend: resolveBackend('go'),
    model: GEMINI_DECISION_MODEL,
    questions: { tier: QUESTIONS.tier },
    state: 'the state',
    apiKey: 'sk-test',
    timeoutMs: 1000,
    fetchImpl: fakeFetch((url, init) => {
      seen = {
        url,
        body: JSON.parse(String(init.body)) as Record<string, unknown>,
        headers: init.headers as Record<string, string>,
      }
      return jsonResponse({ model: GEMINI_DECISION_MODEL, ...choiceOk })
    }),
  })
  assert.equal(seen?.url, 'https://opencode.ai/inference/go/systemone/v1/systemone')
  // Gemini takes the state as `input`, never `state`.
  assert.equal(seen?.body['input'], 'the state')
  assert.equal(seen?.body['state'], undefined)
  assert.deepEqual(seen?.body['questions'], { tier: QUESTIONS.tier })
  assert.equal(seen?.headers['authorization'], 'Bearer sk-test')
  assert.equal(seen?.headers['x-goog-api-key'], 'sk-test')
  assert.equal(result.answers.tier?.kind, 'choice')
  assert.equal(result.model, GEMINI_DECISION_MODEL)
})

test('gemini: a Google-shaped yes/no answer (probability + type yes_no) maps onto noul', () => {
  const payload = toJevPayload(
    { answers: { ok: { type: 'yes_no', probability: 0.0497 } } },
    { ok: QUESTIONS.ok },
  )
  const answers = (payload['answers'] as Record<string, unknown>)['ok'] as Record<string, unknown>
  assert.equal(answers['noul'], 0.0497)
  assert.equal(answers['probability'], 0.0497, 'the source field is preserved, not rewritten')
})

test('gemini: a Jev-shaped answer is left exactly as it arrived', () => {
  const original = { ok: { type: 'noul', noul: 0.94 } }
  const payload = toJevPayload({ answers: original }, { ok: QUESTIONS.ok })
  assert.deepEqual((payload['answers'] as Record<string, unknown>)['ok'], original.ok)
})

test('gemini: an unrecognized answer type carrying probability is rejected, not guessed', () => {
  assert.throws(() => toJevAnswerForTest('x', { type: 'weird', probability: 0.5 }), /unsupported Gemini answer type/)
})

test('gemini: strict validation still runs — a non-argmax choice is rejected', async () => {
  await assert.rejects(
    askGeminiDecisions({
      backend: resolveBackend('go'),
      model: GEMINI_DECISION_MODEL,
      questions: { tier: QUESTIONS.tier },
      state: 's',
      apiKey: 'k',
      timeoutMs: 1000,
      // `quick` is claimed but `deep` holds the mass: the argmax rule must fire.
      fetchImpl: fakeFetch(() => jsonResponse({
        answers: { tier: { choice: 'quick', probabilities: { quick: 0.1, deep: 0.9 } } },
      })),
    }),
    /argmax|maximum|not a number|choice/i,
  )
})

test('gemini: a missing answer is an invalid response, never a partial result', async () => {
  await assert.rejects(
    askGeminiDecisions({
      backend: resolveBackend('go'),
      model: GEMINI_DECISION_MODEL,
      questions: { ok: QUESTIONS.ok },
      state: 's',
      apiKey: 'k',
      timeoutMs: 1000,
      fetchImpl: fakeFetch(() => jsonResponse({ answers: {} })),
    }),
    /must be answered/,
  )
})

test('gemini: a 4xx surfaces as JevHttpError with the exact status', async () => {
  await assert.rejects(
    askGeminiDecisions({
      backend: resolveBackend('go'),
      model: GEMINI_DECISION_MODEL,
      questions: { ok: QUESTIONS.ok },
      state: 's',
      apiKey: 'k',
      timeoutMs: 1000,
      fetchImpl: fakeFetch(() => new Response('{"error":"nope"}', { status: 403 })),
    }),
    (error: unknown) => (error as { code?: string, status?: number }).code === 'http'
      && (error as { status?: number }).status === 403,
  )
})

test('gemini: a timeout surfaces as JevTimeoutError', async () => {
  // `AbortSignal.timeout()` uses an **unref'd** timer: it does not keep the
  // event loop alive. A fetch stub that settles only from that signal's
  // `abort` event therefore never settles on a machine whose event loop has
  // nothing else pending — Node reports "Promise resolution is still pending
  // but the event loop has already resolved" and cancels the test. That is
  // exactly what CI (ubuntu, no other live handles) did while the developer
  // machine passed.
  //
  // The stub owns a ref'd timer instead, so the rejection is guaranteed to be
  // delivered no matter what else is (not) running.
  await assert.rejects(
    askGeminiDecisions({
      backend: resolveBackend('go'),
      model: GEMINI_DECISION_MODEL,
      questions: { ok: QUESTIONS.ok },
      state: 's',
      apiKey: 'k',
      timeoutMs: 5,
      fetchImpl: ((_url: string, init?: RequestInit) => new Promise((_resolve, reject) => {
        const settle = (): void => {
          const error = new Error('aborted')
          error.name = 'TimeoutError'
          reject(error)
        }
        // Mirror the transport: abort when the signal fires...
        init?.signal?.addEventListener('abort', settle, { once: true })
        // ...but also from a timer this stub holds, whose handle is ref'd by
        // default. Whichever comes first wins; the second `reject` is a no-op.
        const keepAlive = setTimeout(settle, 25)
        init?.signal?.addEventListener('abort', () => clearTimeout(keepAlive), { once: true })
      })) as unknown as typeof fetch,
    }),
    (error: unknown) => (error as { code?: string }).code === 'timeout',
  )
})

test('askDecision: no key is a typed JevNoKeyError before any request leaves', async () => {
  await assert.rejects(
    askDecision(
      { backend: DECISION_BACKENDS.native, model: 'jev-1.13.0', timeoutMs: 1000 },
      { questions: { ok: QUESTIONS.ok }, state: 's', apiKey: '  ', fetchImpl: fakeFetch(() => jsonResponse(noulOk)) },
    ),
    (error: unknown) => (error as { code?: string }).code === 'no-key',
  )
})

test('askDecision: dispatches on the model id', async () => {
  const urls: string[] = []
  const fetchImpl = fakeFetch((url) => {
    urls.push(url)
    return jsonResponse({ ...noulOk })
  })
  await askDecision(
    { backend: DECISION_BACKENDS.native, model: 'jev-1.13.0', timeoutMs: 1000 },
    { questions: { ok: QUESTIONS.ok }, state: 's', apiKey: 'k', fetchImpl },
  )
  await askDecision(
    { backend: DECISION_BACKENDS.go, model: GEMINI_DECISION_MODEL, timeoutMs: 1000 },
    { questions: { ok: QUESTIONS.ok }, state: 's', apiKey: 'k', fetchImpl },
  )
  assert.deepEqual(urls, [
    'https://api.typesafe.ai/v1/systemone',
    'https://opencode.ai/inference/go/systemone/v1/systemone',
  ])
})
