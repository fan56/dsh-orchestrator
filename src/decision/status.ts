/**
 * The `/orchestrator status` decision line, as a pure function.
 *
 * Extracted so the wording is unit-testable without booting a session: the
 * host harness gives a command handler a live `Agent`, and the only thing
 * worth asserting here is the text. The index composes it with
 * `isDecisionConfigured()`, whose answer is cached per plugin instance (a
 * `security` fork+exec per status call would be silly).
 *
 * @module decision/status
 */
import { modelFor, resolveBackend, type DecisionBackend } from './backends.js'

/** Everything the status line renders, already resolved. */
export interface DecisionStatusView {
  enabled: boolean
  /** Backend name (`native` | `go`). */
  backend: string
  /** The model id actually in effect (configured pin, else the backend default). */
  model: string
  classify: boolean
  review: boolean
  goal: boolean
  /** Whether the backend's key chain resolves. Only meaningful when enabled. */
  keyOk: boolean
  /** Decision calls made since process start (all sites). */
  calls?: number
  /** The subset of `calls` that failed (off/skipped do not count as failures). */
  failures?: number
  /** Attempts that never reached the transport (no key, reserved backend). */
  skipped?: number
}

function onOff(value: boolean): string {
  return value ? 'on' : 'off'
}

/**
 * Render the decision line.
 *
 * - master switch off → `decision: off` (no key probe was run).
 * - on → `decision: on (<backend>/<model>, classify=… review=… goal=…, key=ok|missing)`.
 */
export function decisionStatusText(view: DecisionStatusView): string {
  if (!view.enabled) return 'decision: off'
  const switches = [
    `classify=${onOff(view.classify)}`,
    `review=${onOff(view.review)}`,
    `goal=${onOff(view.goal)}`,
  ].join(' ')
  // `skip=` only appears once something was actually skipped: with a working
  // key the common line stays exactly as it was, so the acceptance screenshot
  // and the doc snippet do not drift.
  const stats = view.calls === undefined
    ? ''
    : ` calls=${view.calls} fail=${view.failures ?? 0}`
      + ((view.skipped ?? 0) > 0 ? ` skip=${view.skipped ?? 0}` : '')
  return `decision: on (${view.backend}/${view.model}, ${switches}, key=${view.keyOk ? 'ok' : 'missing'}${stats})`
}

/** How long a *miss* is cached before the key probe runs again. */
export const DECISION_KEY_MISS_TTL_MS = 60_000

/** The route a status line reports: what was configured, and what it resolved to. */
export interface DecisionRouteLabels {
  /** The resolved backend, or undefined when the config does not resolve. */
  backend: DecisionBackend | undefined
  /** Backend as it should be displayed (`go`, or `zen ✗`). */
  backendLabel: string
  /** Model as it should be displayed (`jev-1.14`, or `gemini-decision-1 ✗`). */
  modelLabel: string
  /** Why the config was rejected; undefined when both halves resolved. */
  error?: string
}

/**
 * Resolve the configured backend/model pair into display labels.
 *
 * `/orchestrator status` is usually asked for *because* something looks wrong,
 * so a bad `decisionBackend`/`decisionModel` must not take the whole report
 * down: the offending value is echoed with `✗` and the layer keeps failing open
 * (the caller re-runs these same resolvers and turns a throw into a skipped
 * attempt). Kept here rather than in `index.ts` so the wording is testable
 * without mounting a session.
 */
export function decisionRouteLabels(configuredBackend: string | undefined, configuredModel: string | undefined): DecisionRouteLabels {
  const backendName = configuredBackend?.trim() ?? ''
  const modelName = configuredModel?.trim() ?? ''
  let backend: DecisionBackend
  try {
    backend = resolveBackend(backendName)
  } catch (error: unknown) {
    // The backend itself is unusable, so there is no model in effect to name.
    return {
      backend: undefined,
      // `resolveBackend('')` falls back to native and does not throw, so a
      // throwing backend name is always non-empty here.
      backendLabel: `${backendName} ✗`,
      modelLabel: modelName === '' ? 'model ✗' : `${modelName} ✗`,
      error: error instanceof Error ? error.message : String(error),
    }
  }
  try {
    return { backend, backendLabel: backend.name, modelLabel: modelFor(backend, configuredModel) }
  } catch (error: unknown) {
    // The backend is fine; only the pin is unservable. Naming the model with a
    // cross says which half of the pair to fix.
    return {
      backend,
      backendLabel: backend.name,
      modelLabel: modelName === '' ? 'model ✗' : `${modelName} ✗`,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}
