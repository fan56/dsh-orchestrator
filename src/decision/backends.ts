/**
 * Decision-model backend table.
 *
 * A *decision model* answers typed questions (choice / score / noul) about a
 * state instead of generating text — Jev (TypeSafe System One) is the
 * reference shape, and `gemini-decision-1` speaks the same contract on
 * Google's endpoint. This module only holds the per-backend constants; the
 * transport (./transport.ts) and key resolution (./key.ts) read from here so
 * an endpoint or model id is never spelled twice.
 *
 * Model ids are PINNED versioned ids, never aliases (`jev-latest` and friends
 * move silently on every vendor release, which invalidates thresholds and eval
 * numbers without a deliberate upgrade). `decisionModel: ''` means "the
 * backend's own default at call time", which is this table's `defaultModel`.
 *
 * Two backends ship:
 *
 * - `native` — TypeSafe's hosted System One, billed per input token.
 * - `go`     — OpenCode's Go gateway, which serves both the pinned Jev 1.14
 *              and Google's `gemini-decision-1`. Decision requests need no
 *              `x-opencode-session` header (Go docs, "Decision and embedding
 *              requests"), and they are billed at list price with no Go
 *              discount.
 *
 * `zen` is the free OpenCode tier. It stays declared (endpoint and default
 * model are known) but reserved: resolving it throws, so a config typo cannot
 * quietly start billing a different account.
 *
 * @module decision/backends
 */

/** Wire protocol family. `systemone` is the only family shipping today. */
export type DecisionFamily = 'systemone'

/** One backend's constants. */
export interface DecisionBackend {
  name: DecisionBackendName
  family: DecisionFamily
  endpoint: string
  /** Pinned model id used when `decisionModel` is empty. */
  defaultModel: string
  /** Environment variable holding the key ('' = no env leg). */
  keyEnv: string
  /** macOS Keychain service consulted after env and the credentials ref. */
  keychainService: string
  /**
   * Whether the keychain leg is part of the default chain. `false` limits the
   * backend to env + the credentials ref, so a stale keychain entry in a
   * shared login keychain can never silently answer for a paid backend.
   */
  keychainByDefault: boolean
  /**
   * dsh credentials-service ref (`ctx.get('credentials').resolve(ref)`) that
   * carries this backend's key. '' = no credentials leg.
   */
  credentialRef: string
  /** Declared but not usable yet; `resolveBackend` throws for it. */
  reserved?: true
}

export type DecisionBackendName = 'native' | 'go' | 'zen'

export const DECISION_BACKENDS: Readonly<Record<DecisionBackendName, DecisionBackend>> = {
  native: {
    name: 'native',
    family: 'systemone',
    endpoint: 'https://api.typesafe.ai/v1/systemone',
    defaultModel: 'jev-1.13.0',
    keyEnv: 'TYPESAFE_API_KEY',
    // jev-core's own DEFAULT keychain service; `jev-typesafe` (the name the
    // sibling plugins use) does not exist in this login keychain.
    keychainService: 'typesafe.ai',
    keychainByDefault: true,
    credentialRef: '',
  },
  go: {
    name: 'go',
    family: 'systemone',
    endpoint: 'https://opencode.ai/inference/go/systemone/v1/systemone',
    defaultModel: 'jev-1.14',
    keyEnv: 'OPENCODE_GO_API_KEY',
    keychainService: 'opencode-go',
    keychainByDefault: true,
    // Go keys live in dsh's credentials service, not the keychain and not the
    // process environment (verified 2026-12-05; see docs/notes/decision-layer-keychain.md).
    credentialRef: 'OPENCODE_GO_API_KEY',
  },
  zen: {
    name: 'zen',
    family: 'systemone',
    endpoint: 'https://opencode.ai/inference/systemone/v1/systemone',
    defaultModel: 'jev-1.13-free',
    keyEnv: 'JEV_ZEN_API_KEY',
    keychainService: 'opencode-zen-inference',
    keychainByDefault: true,
    credentialRef: '',
    reserved: true,
  },
}

/** The backend a config name resolves to; anything unknown falls back to `native`. */
export function resolveBackend(name: string | undefined): DecisionBackend {
  const known = name === 'native' || name === 'go' || name === 'zen' ? name : 'native'
  const backend = DECISION_BACKENDS[known]
  if (backend.reserved === true) {
    throw new Error(`zen backend is reserved for a later release`)
  }
  return backend
}

/** The model id a config may pin. Kept in lockstep with the schema in `config.ts`. */
export const DECISION_MODELS = ['', 'jev-1.13.0', 'jev-1.14', 'gemini-decision-1'] as const
export type DecisionModel = (typeof DECISION_MODELS)[number]

/** The one pin that only the Go gateway serves (it selects the Gemini wire shape). */
export const GEMINI_DECISION_MODEL = 'gemini-decision-1' satisfies DecisionModel

/**
 * The model id a call uses: the configured pin, else the backend's default.
 *
 * Throws when the pin does not belong to the backend. `gemini-decision-1` is
 * served only by the Go gateway — its wire shape and `x-goog-api-key` header
 * are gateway-specific, so asking `native` for it would post the TypeSafe key
 * to `api.typesafe.ai` under a header that gateway never reads, and then fail
 * open on every call with nothing in the status line to say why. Rejecting the
 * pair up front turns a silent misroute into `failed/backend`, which the
 * caller already handles as a skipped (never-sent) attempt.
 */
export function modelFor(backend: DecisionBackend, configured: string | undefined): string {
  const pinned = configured?.trim() ?? ''
  if (pinned === '') return backend.defaultModel
  if (pinned === GEMINI_DECISION_MODEL && backend.name !== 'go') {
    throw new Error(`${GEMINI_DECISION_MODEL} is served by the go backend, not ${backend.name}`)
  }
  if (!(DECISION_MODELS as readonly string[]).includes(pinned)) {
    throw new Error(`unknown decision model ${JSON.stringify(pinned)}`)
  }
  return pinned
}
