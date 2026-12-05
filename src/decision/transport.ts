/**
 * The decision-model transport: one batched question set, one HTTP call.
 *
 * Two wire shapes exist behind one entry point:
 *
 * - **jev / System One** (`native`, `go` with a Jev model): the request is
 *   `{ model, state, questions }` with `authorization: Bearer <key>`, and the
 *   response is `{ model, answers: { <id>: { noul | choice+probabilities |
 *   score+probabilities } }, usage }`. This is exactly what `@aiwayds/dsh-jev-core`
 *   speaks, so it is delegated whole: `classify()` builds the body, owns the
 *   deadline, and runs the strict validator.
 * - **Gemini Decisions** (`gemini-decision-1`, served by the OpenCode Go
 *   gateway): same `questions` map, but the state travels as `input` and the
 *   key may be checked as `x-goog-api-key` (the Gemini Developer API
 *   convention) rather than a bearer token. There is no SDK here, so this
 *   module speaks the wire directly and then feeds the response through
 *   jev-core's `normalizeAnswers` — the strict single-level validator (argmax,
 *   exact key sets, sum tolerance, every question answered) is the reason the
 *   answer is trustworthy, and it is reused rather than reimplemented.
 *
 * The Gemini answer fields differ by ingress. Google's own API returns
 * `{ type: "yes_no", probability }` for a noul question (Simon Willison's
 * 2026-11 probe: https://simonwillison.net/tags/decision-models/), while the
 * OpenCode gateway normalizes decision traffic to the Jev shape. `toJevPayload`
 * below accepts both: per answer it keeps the Jev fields when present and maps
 * `probability` → `noul` otherwise. The mapping is one field, it is documented
 * at the call site, and it is covered by a test — nothing else is rewritten.
 *
 * Failures are typed and rethrown as-is (jev-core's `JevError` family):
 * deciding to fall back is the caller's policy, never the transport's.
 *
 * @module decision/transport
 */
import {
  JevInvalidResponseError,
  JevNoKeyError,
  JevTimeoutError,
  JevHttpError,
  classify,
  normalizeAnswers,
  normalizeUsage,
  type JevAnswer,
  type JevClassifyResult,
  type JevQuestions,
} from '@aiwayds/dsh-jev-core'
import { GEMINI_DECISION_MODEL, type DecisionBackend } from './backends.js'

/** One transport call. */
export interface DecisionCallInput {
  backend: DecisionBackend
  /** Resolved model id (see `modelFor`). */
  model: string
  questions: JevQuestions
  /** The text under judgement. */
  state: string
  apiKey: string
  timeoutMs: number
  signal?: AbortSignal
  /** Injectable for tests and for routing through a proxy. */
  fetchImpl?: typeof fetch
}

/** The model id that selects the Gemini wire shape instead of System One. */
export { GEMINI_DECISION_MODEL }

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Call jev-core's System One client. Errors (typed) propagate untouched. */
export async function askSystemOne(input: DecisionCallInput): Promise<JevClassifyResult> {
  return classify({
    questions: input.questions,
    state: input.state,
    endpoint: input.backend.endpoint,
    model: input.model,
    timeoutMs: input.timeoutMs,
    apiKey: input.apiKey,
    // An empty env stops the core's generic TYPESAFE/JEV legs from answering
    // for a backend whose own chain already decided there is no key.
    env: {},
    ...(input.signal !== undefined ? { signal: input.signal } : {}),
    ...(input.fetchImpl !== undefined ? { fetchImpl: input.fetchImpl } : {}),
  })
}

/**
 * Normalize one Gemini answer onto the Jev field names.
 *
 * Google's direct API names a yes/no answer `probability` and tags it
 * `type: "yes_no"`; the Jev contract calls it `noul`. `choice` and `score`
 * answers already carry the Jev field names on both ingresses, so only the
 * yes/no leg is rewritten. The unknown-but-present field is left in place —
 * `normalizeAnswers` ignores fields it does not read.
 */
function toJevAnswer(id: string, raw: unknown): unknown {
  if (!isRecord(raw)) return raw
  if (raw['noul'] !== undefined) return raw
  const probability = raw['probability']
  if (typeof probability !== 'number') return raw
  const type = raw['type']
  // `yes_no` (Google) and a bare numeric `probability` both mean noul. A
  // `type` we do not recognize with a probability field would be ambiguous,
  // so it is rejected by the validator rather than guessed at.
  if (type !== undefined && type !== 'yes_no' && type !== 'noul') {
    throw new JevInvalidResponseError(`${id}: unsupported Gemini answer type ${JSON.stringify(type)}`)
  }
  return { ...raw, noul: probability }
}

/** The per-answer normalizer, exported for the mapping test. */
export const toJevAnswerForTest = toJevAnswer

/** Map a Gemini response body onto the payload `normalizeAnswers` expects. */
export function toJevPayload(body: unknown, questions: JevQuestions): Record<string, unknown> {
  if (!isRecord(body)) throw new JevInvalidResponseError('response is not an object')
  const raw = body['answers']
  if (!isRecord(raw)) throw new JevInvalidResponseError('response carries no answers map')
  const answers: Record<string, unknown> = {}
  for (const [id, answer] of Object.entries(raw)) {
    answers[id] = toJevAnswer(id, answer)
  }
  return { ...body, answers }
}

/**
 * Ask `gemini-decision-1` through the OpenCode Go gateway.
 *
 * Both auth headers go out on purpose: the gateway authenticates with a
 * bearer token, while the Gemini Developer API convention (which this model id
 * comes from) is `x-goog-api-key`. Sending both means neither ingress can
 * reject the call for the wrong header, and a server that only reads one
 * ignores the other.
 */
export async function askGeminiDecisions(input: DecisionCallInput): Promise<JevClassifyResult> {
  const fetchImpl = input.fetchImpl ?? fetch
  const startedAt = Date.now()
  const timeout = AbortSignal.timeout(input.timeoutMs)
  const signal = input.signal === undefined ? timeout : AbortSignal.any([input.signal, timeout])
  let response: Response
  try {
    response = await fetchImpl(input.backend.endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${input.apiKey}`,
        'x-goog-api-key': input.apiKey,
      },
      // Gemini takes the state as `input`; the questions map is unchanged.
      body: JSON.stringify({ model: input.model, input: input.state, questions: input.questions }),
      signal,
    })
  } catch (error: unknown) {
    if (input.signal?.aborted === true) throw error
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      throw new JevTimeoutError(input.timeoutMs)
    }
    throw error
  }
  if (!response.ok) {
    const snippet = (await response.text().catch(() => '')).slice(0, 200)
    throw new JevHttpError(response.status, snippet)
  }
  let body: unknown
  try {
    body = await response.json()
  } catch {
    throw new JevInvalidResponseError('gemini returned a non-JSON body')
  }
  const answers = normalizeAnswers(toJevPayload(body, input.questions), input.questions)
  const model = isRecord(body) && typeof body['model'] === 'string' ? body['model'] : input.model
  const usage = isRecord(body) ? normalizeUsage(body['usage']) : null
  return { answers, model, usage, latencyMs: Date.now() - startedAt }
}

/** A resolved decision route: which backend, which model, how long. */
export interface DecisionRoute {
  backend: DecisionBackend
  model: string
  timeoutMs: number
}

/**
 * The one entry point call sites use: dispatch on the model id.
 *
 * `gemini-decision-1` selects the Gemini wire shape; everything else is
 * System One (`jev-1.x` on either backend).
 */
export async function askDecision(
  route: DecisionRoute,
  input: Omit<DecisionCallInput, 'backend' | 'model' | 'timeoutMs'>,
): Promise<JevClassifyResult> {
  if (input.apiKey.trim() === '') {
    throw new JevNoKeyError([`${route.backend.name} backend`])
  }
  const call: DecisionCallInput = { ...input, backend: route.backend, model: route.model, timeoutMs: route.timeoutMs }
  return route.model === GEMINI_DECISION_MODEL ? askGeminiDecisions(call) : askSystemOne(call)
}

/** Re-exported so callers branch on the typed failure without a second import. */
export { JevHttpError, JevInvalidResponseError, JevNoKeyError, JevTimeoutError }
export type { JevAnswer, JevClassifyResult, JevQuestions }
