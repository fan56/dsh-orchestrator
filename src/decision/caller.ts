/**
 * The decision layer's single runtime entry point.
 *
 * Everything that can go wrong with a decision call is a *reason to do nothing*
 * in this plugin: the layer is advisory, so a disabled call site, a missing key,
 * a timeout, an HTTP error, or a response the strict validator rejects all
 * resolve the same way — `{ kind: 'failed' | 'off' }` and the call site keeps
 * its pre-existing behaviour. That is why this module never throws: a throwing
 * background seam would turn "the decision model is down" into "the orchestrator
 * loop is down", which is exactly backwards.
 *
 * Three call sites share it (`classify`, `review`, `goal`), each gated by its
 * own config switch, so one site can be evaluated in isolation. The counters it
 * keeps are the only observability the layer has by default: they feed the
 * `decision:` status line and the settings tab, and nothing else.
 *
 * @module decision/caller
 */
import {
  JevError,
  JevInvalidResponseError,
  type JevAnswer,
  type JevAnswers,
  type JevQuestions,
} from '@aiwayds/dsh-jev-core'
import { modelFor, resolveBackend } from './backends.js'
import { isDecisionConfigured, resolveDecisionKey } from './key.js'
import type { DecisionKeyDeps } from './key.js'
import { askDecision } from './transport.js'
import {
  classifyQuestions,
  goalQuestions,
  renderClassifyNotice,
  renderGoalHint,
  renderReviewHint,
  reviewQuestions,
} from './sites.js'

/** Which call site a result came from. */
export type DecisionSite = 'classify' | 'review' | 'goal'

/** The longest state text sent to a model. Jev's own allowance is 64k total; this is a plugin-side budget. */
export const STATE_MAX_CHARS = 12_000

/** Per-call outcome. `off` and `failed` are both "keep your existing behaviour". */
export type DecisionResult =
  | { kind: 'off' }
  | { kind: 'failed', code: string, message: string }
  | {
    kind: 'ok'
    site: DecisionSite
    answers: JevAnswers
    /** Confidence of the primary answer, in [0, 1]; undefined when the model gave none. */
    confidence: number | undefined
    latencyMs: number
    model: string
    /** True when the state was cut before sending. */
    truncated: boolean
  }

/** Outcome of an ad-hoc planner `decide()` call (outside the 3 fixed telemetry sites). */
export type DecisionCustomResult =
  | { kind: 'off' }
  | { kind: 'failed', code: string, message: string }
  | {
    kind: 'ok'
    answers: JevAnswers
    latencyMs: number
    model: string
    /** True when the state was cut before sending. */
    truncated: boolean
  }

/**
 * A completed call result, flattened for telemetry. `site` and `messageId`
 * are supplied by the caller because a bare `DecisionResult` does not carry
 * them on the off/failed branches.
 */
export interface DecisionOutcome {
  site: DecisionSite
  kind: DecisionResult['kind']
  code?: string
  primary?: string | number
  confidence?: number
  latencyMs?: number
  model?: string
  truncated?: boolean
  messageId?: string
}

/** Telemetry hook. Must never affect the result: exceptions are swallowed by `run`. */
export type DecisionResultHook = (outcome: DecisionOutcome) => void

/**
 * Process-lifetime call accounting for the status line and the settings tab.
 *
 * The three counters are nested, not disjoint: `failures ⊆ calls`, and
 * `skipped` sits outside both because no request was ever made.
 *
 * - `calls` — requests that actually reached the transport. A call that is
 *   cancelled mid-flight still counts: the wire exchange happened and the
 *   provider may bill it, so rolling the counter back would under-report spend.
 * - `failures` — the subset of `calls` that ended in a real failure (HTTP
 *   error, timeout, invalid response, unknown transport error). A cancelled
 *   step is NOT a failure: nothing is wrong with the layer.
 * - `skipped` — attempts that never reached the transport (no API key, a
 *   reserved/unknown backend). Keeping these out of `failures` is what makes
 *   `failures ⊆ calls` hold, so the status line never reads `calls=0 fail=2`.
 * - `bySite` — per-site share of `calls`.
 */
export interface DecisionStats {
  calls: number
  failures: number
  skipped: number
  bySite: Record<DecisionSite, number>
}

/**
 * Whether a signal aborted because a deadline fired rather than because the
 * caller cancelled the step.
 *
 * Both are "aborted", but they are opposite outcomes: a deadline is a real
 * failure the status line must show, a cancellation is not the layer's
 * business at all. The distinction lives in the abort *reason*: the plugin
 * passes `AbortSignal.any([stepSignal, AbortSignal.timeout(ms)])`, and `any()`
 * propagates the reason of whichever leg fired first. Classifying by error type
 * instead would fork by transport — the Gemini leg rethrows the raw abort while
 * jev-core converts it to `JevTimeoutError` — which made the same timeout read
 * as `failed/timeout` on one backend and `off` on the other.
 */
function timedOut(signal: AbortSignal | undefined): boolean {
  if (signal?.aborted !== true) return false
  const reason: unknown = signal.reason
  return reason instanceof Error && reason.name === 'TimeoutError'
}

/** What the caller needs from the plugin: config refs plus injectables. */
export interface DecisionCallerDeps {
  config: {
    decisionEnabled: { get(): boolean }
    decisionClassify: { get(): boolean }
    decisionReview: { get(): boolean }
    decisionGoal: { get(): boolean }
    decisionBackend: { get(): string }
    decisionModel: { get(): string }
    decisionTimeoutMs: { get(): number }
  }
  keyDeps: DecisionKeyDeps
  /** Injectable for tests; the host's global fetch otherwise (it honours the host proxy policy). */
  fetchImpl?: typeof fetch
  /** Clock, injectable so latency assertions are stable. */
  now?: () => number
  /** Pre-resolved key check. The plugin caches this; a bare caller probes each time. */
  keyOk?: (backendName: string) => Promise<boolean>
  /**
   * Resolved key for a backend. Passed in by the plugin so the key probe it
   * already caches is the same one the call uses; without it the caller
   * resolves the key itself (one extra credentials/keychain read per call).
   */
  apiKey?: (backendName: string) => Promise<string>
  /** Optional telemetry sink; absent means zero behaviour change. */
  onResult?: DecisionResultHook
}

/** The runtime facade the three call sites use. */
export interface DecisionCaller {
  classify(text: string, signal?: AbortSignal, messageId?: string): Promise<DecisionResult>
  review(report: string, plan: string | null, signal?: AbortSignal, messageId?: string): Promise<DecisionResult>
  goal(context: string, signal?: AbortSignal, messageId?: string): Promise<DecisionResult>
  /** Ad-hoc planner decision call gated only by `decisionEnabled` (does not alter `bySite`). */
  decide(state: string, questions: JevQuestions, signal?: AbortSignal): Promise<DecisionCustomResult>
  /** A notice for a classification result, or undefined when there is nothing to inject. */
  classifyNotice(result: DecisionResult): string | undefined
  /** A review hint for a result, or undefined. */
  reviewHint(result: DecisionResult): string | undefined
  /** A goal hint for a result, or undefined. */
  goalHint(result: DecisionResult): string | undefined
  getStats(): DecisionStats
}

/** Cut `text` to the state budget and say whether it was cut. */
export function truncateState(text: string): { text: string, truncated: boolean } {
  if (text.length <= STATE_MAX_CHARS) return { text, truncated: false }
  // Keep the head: a decision model loses the question's premise at the tail,
  // not at the start, and the marker tells the reader the tail is missing.
  return {
    text: `${text.slice(0, STATE_MAX_CHARS)}\n\n[truncated: ${text.length - STATE_MAX_CHARS} characters omitted]`,
    truncated: true,
  }
}

/** The confidence of a site's primary answer: a choice's own confidence, or how far a noul is from a coin flip. */
export function confidenceOf(site: DecisionSite, answers: JevAnswers): number | undefined {
  const primary: JevAnswer | undefined = site === 'classify'
    ? answers['kind']
    : site === 'review'
      ? answers['verdict']
      : answers['needs_goal']
  if (primary === undefined) return undefined
  if (primary.kind === 'choice') return primary.confidence ?? undefined
  if (primary.kind === 'score') return primary.confidence ?? undefined
  // A noul's calibration lives in its distance from 0.5: 1.0 and 0.0 are both
  // maximally confident, 0.5 is no confidence at all.
  return Math.abs(primary.value - 0.5) * 2
}

/**
 * Build the caller for one plugin instance.
 *
 * `keyOk` is passed in (wrapped) so a site's gate does not fork `security` per
 * call: the plugin owns a cache, and this module only asks it.
 */
export function decisionCaller(deps: DecisionCallerDeps): DecisionCaller {
  const now = deps.now ?? Date.now
  const stats: DecisionStats = { calls: 0, failures: 0, skipped: 0, bySite: { classify: 0, review: 0, goal: 0 } }

  const enabledFor = (site: DecisionSite): boolean => {
    if (deps.config.decisionEnabled.get() !== true) return false
    if (site === 'classify') return deps.config.decisionClassify.get() === true
    if (site === 'review') return deps.config.decisionReview.get() === true
    return deps.config.decisionGoal.get() === true
  }

  function report(build: () => DecisionOutcome): void {
    if (deps.onResult === undefined) return
    try {
      deps.onResult(build())
    } catch {
      // Telemetry never changes a decision: a throwing sink is a bug in the
      // sink, not a reason to send the loop down a different path.
    }
  }

  function primaryOf(site: DecisionSite, result: DecisionResult): string | number | undefined {
    if (result.kind !== 'ok') return undefined
    const answer = result.answers[site === 'classify' ? 'kind' : site === 'review' ? 'verdict' : 'needs_goal']
    if (answer === undefined) return undefined
    return answer.kind === 'choice' || answer.kind === 'score' ? String(answer.value) : answer.value
  }

  async function runInner(site: DecisionSite, state: string, signal?: AbortSignal): Promise<DecisionResult> {
    // The whole body is inside the try, including the gate reads: `enabledFor`
    // touches four volatile config refs, and a throw there used to escape into
    // the `turn-stopping` listener — skipping both the role transition and the
    // review steer, which stops the loop silently with the executor's report
    // unreviewed. That is the exact failure mode this backstop exists for, so
    // it must cover the gates too, not only `attempt()`.
    try {
      if (!enabledFor(site)) return { kind: 'off' }
      // Read through a predicate, not `signal?.aborted` inline: narrowing the
      // parameter once would make the later mid-flight check unreachable to the
      // type checker (a signal CAN begin aborted or be aborted while we await).
      const aborted = (): boolean => signal?.aborted === true
      // A cancelled step will not run: there is nothing to bill a call for and
      // nothing to report as a failure. A *deadline* that already fired is not
      // a cancellation though, so it must not be silently dropped here.
      if (aborted() && !timedOut(signal)) return { kind: 'off' }
      return await attempt(site, state, signal, aborted)
    } catch (error: unknown) {
      // Structural backstop for the "this module never throws" contract in the
      // module doc. Every path below is already meant to return a result, but
      // the guarantee must not rest on the good behaviour of three external
      // helpers, and `run` itself is awaited inside the `turn-stopping` listener.
      //
      // Counted as `skipped`, not `failures`: everything after `stats.calls += 1`
      // lives in `attempt`'s own try/catch, whose catch always returns, so a
      // throw reaching this handler predates the call — nothing was sent. That
      // is also what keeps `failures ⊆ calls` true by construction.
      stats.skipped += 1
      return {
        kind: 'failed',
        code: 'internal',
        message: error instanceof Error ? error.message : String(error),
      }
    }
  }

  async function run(site: DecisionSite, state: string, signal?: AbortSignal, messageId?: string): Promise<DecisionResult> {
    const result = await runInner(site, state, signal)
    report(() => ({
      site,
      messageId,
      kind: result.kind,
      ...(result.kind === 'failed' ? { code: result.code } : {}),
      ...(result.kind === 'ok'
        ? {
          primary: primaryOf(site, result),
          confidence: result.confidence,
          latencyMs: result.latencyMs,
          model: result.model,
          truncated: result.truncated,
        }
        : {}),
    }))
    return result
  }

  async function executeDecision(
    state: string,
    questions: JevQuestions,
    signal: AbortSignal | undefined,
    aborted: () => boolean,
    site?: DecisionSite,
  ): Promise<
    | { kind: 'off' }
    | { kind: 'failed', code: string, message: string }
    | { kind: 'ok', answers: JevAnswers, latencyMs: number, model: string, truncated: boolean }
  > {
    let backend
    let model
    try {
      backend = resolveBackend(deps.config.decisionBackend.get())
      model = modelFor(backend, deps.config.decisionModel.get())
    } catch (error: unknown) {
      stats.skipped += 1
      return { kind: 'failed', code: 'backend', message: error instanceof Error ? error.message : String(error) }
    }
    const keyOk = await (deps.keyOk?.(backend.name) ?? isDecisionConfigured(backend, deps.keyDeps))
    if (!keyOk) {
      stats.skipped += 1
      return { kind: 'failed', code: 'no-key', message: `no API key for the ${backend.name} decision backend` }
    }
    const apiKey = await (deps.apiKey?.(backend.name) ?? resolveDecisionKey(backend, deps.keyDeps))
    if (apiKey === '') {
      stats.skipped += 1
      return { kind: 'failed', code: 'no-key', message: `no API key for the ${backend.name} decision backend` }
    }
    const timeoutMs = deps.config.decisionTimeoutMs.get()
    const { text, truncated } = truncateState(state)
    const started = now()
    stats.calls += 1
    if (site !== undefined) stats.bySite[site] += 1
    try {
      const result = await askDecision(
        { backend, model, timeoutMs },
        {
          questions,
          state: text,
          apiKey,
          signal,
          ...(deps.fetchImpl === undefined ? {} : { fetchImpl: deps.fetchImpl }),
        },
      )
      const elapsed = now() - started
      return {
        kind: 'ok',
        answers: result.answers,
        latencyMs: result.latencyMs > 0 ? result.latencyMs : elapsed,
        model: result.model,
        truncated,
      }
    } catch (error: unknown) {
      if (aborted() && !timedOut(signal) && !(error instanceof JevError)) {
        return { kind: 'off' }
      }
      stats.failures += 1
      if (error instanceof JevError) return { kind: 'failed', code: error.code, message: error.message }
      if (timedOut(signal)) {
        return { kind: 'failed', code: 'timeout', message: `jev call exceeded its ${timeoutMs}ms deadline` }
      }
      return {
        kind: 'failed',
        code: 'unknown',
        message: error instanceof Error ? error.message : String(error),
      }
    }
  }

  async function attempt(
    site: DecisionSite,
    state: string,
    signal: AbortSignal | undefined,
    aborted: () => boolean,
  ): Promise<DecisionResult> {
    const questions = site === 'classify' ? classifyQuestions() : site === 'review' ? reviewQuestions() : goalQuestions()
    const res = await executeDecision(state, questions, signal, aborted, site)
    if (res.kind !== 'ok') return res
    return {
      kind: 'ok',
      site,
      answers: res.answers,
      confidence: confidenceOf(site, res.answers),
      latencyMs: res.latencyMs,
      model: res.model,
      truncated: res.truncated,
    }
  }

  async function decide(
    state: string,
    questions: JevQuestions,
    signal?: AbortSignal,
  ): Promise<DecisionCustomResult> {
    try {
      if (deps.config.decisionEnabled.get() !== true) return { kind: 'off' }
      const aborted = (): boolean => signal?.aborted === true
      if (aborted() && !timedOut(signal)) return { kind: 'off' }
      return await executeDecision(state, questions, signal, aborted)
    } catch (error: unknown) {
      stats.skipped += 1
      return {
        kind: 'failed',
        code: 'internal',
        message: error instanceof Error ? error.message : String(error),
      }
    }
  }

  return {
    classify: (text, signal, messageId) => run('classify', text, signal, messageId),
    review: (report, plan, signal, messageId) => {
      // Both halves go into one state: the plan is the criterion set the report
      // must satisfy, and a screener without it can only judge prose quality.
      const state = plan === null ? report : `# Plan\n${plan}\n\n# Executor report\n${report}`
      return run('review', state, signal, messageId)
    },
    goal: (context, signal, messageId) => run('goal', context, signal, messageId),
    decide,
    classifyNotice: (result) => (result.kind === 'ok' ? renderClassifyNotice(result.answers as never) : undefined),
    reviewHint: (result) => (result.kind === 'ok' ? renderReviewHint(result.answers as never) : undefined),
    goalHint: (result) => (result.kind === 'ok' ? renderGoalHint(result.answers as never) : undefined),
    getStats: () => ({ ...stats, bySite: { ...stats.bySite } }),
  }
}

/** Re-exported so call sites can narrow without importing jev-core. */
export { JevError, JevInvalidResponseError }
