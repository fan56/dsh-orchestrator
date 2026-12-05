/**
 * Key resolution for the decision layer.
 *
 * The chain, in order, and deliberately the same shape the other dsh decision
 * consumers use (mcp-adapter `resolveApiKey`, jev-core `readKey`):
 *
 *   1. `env[backend.keyEnv]` — read live on every call, never memoized, so a
 *      rotated key is picked up without a restart (the documented fix);
 *   2. the dsh credentials service ref (`backend.credentialRef`), when the
 *      backend declares one. OpenCode Go keys live here and nowhere else on a
 *      dsh install;
 *   3. the macOS Keychain service (`security find-generic-password -s … -w`),
 *      only when `backend.keychainByDefault`. A SUCCESSFUL answer is memoized
 *      for the process; a miss stays a miss so unlocking the keychain needs no
 *      restart. A locked keychain makes `security` block until a UI unlock
 *      nobody sees, so the lookup carries its own 3s deadline and a timeout is
 *      a missing key, not an error.
 *
 * Everything here is non-throwing by contract: an absent key is a
 * configuration state, not a failure, and every caller branches on
 * `isDecisionConfigured` before it calls a model. Nothing in this module ever
 * logs or formats a key value.
 *
 * @module decision/key
 */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { DecisionBackend } from './backends.js'

/** Budget for one `security` lookup. See the module doc: a locked keychain must not park the loop. */
export const KEYCHAIN_TIMEOUT_MS = 3000

/**
 * Runs `security find-generic-password …` and resolves the secret, or null for
 * "no key". Injected in tests so no unit test touches the real keychain.
 */
export type KeychainRunner = (args: readonly string[]) => Promise<string | null>

const execFileAsync = promisify(execFile)

const defaultRunner: KeychainRunner = async (args) => {
  if (process.platform !== 'darwin') return null
  try {
    const { stdout } = await execFileAsync('security', [...args, '-w'], {
      encoding: 'utf8',
      timeout: KEYCHAIN_TIMEOUT_MS,
    })
    const secret = stdout.trim()
    return secret === '' ? null : secret
  } catch {
    // Missing entry, no binary, access denied, timeout: all "no key".
    return null
  }
}

/** Everything the resolver reads from the outside world; all injectable. */
export interface DecisionKeyDeps {
  env?: NodeJS.ProcessEnv
  /**
   * Resolve a dsh credentials-service ref to its value. Wired to
   * `ctx.get('credentials').resolve(ref)` in the plugin; absent in bare tests.
   */
  credentialResolver?: (ref: string) => Promise<string | undefined>
  keychainRunner?: KeychainRunner
}

/** Successful keychain answers, keyed by service[:account]. Only successes are cached. */
const keychainMemo = new Map<string, string>()

/** Drop the memoized lookups. Tests, and a long-lived process that rotated a key. */
export function clearDecisionKeyCache(): void {
  keychainMemo.clear()
}

function blank(value: string | undefined | null): boolean {
  return typeof value !== 'string' || value.trim() === ''
}

async function keychainKey(backend: DecisionBackend, runner: KeychainRunner): Promise<string> {
  if (!backend.keychainByDefault) return ''
  const memoKey = backend.keychainService
  const cached = keychainMemo.get(memoKey)
  if (cached !== undefined) return cached
  const secret = await runner(['find-generic-password', '-s', backend.keychainService])
  if (blank(secret)) return ''
  const key = (secret as string).trim()
  keychainMemo.set(memoKey, key)
  return key
}

/**
 * Resolve one backend's key, or '' when no source has one.
 *
 * Never throws: a credentials service that rejects, a keychain that is
 * locked, and a malformed ref all land on "no key" so the caller's fail-open
 * path runs. Errors are swallowed deliberately — a diagnostic here would be
 * the one place a key value could leak into a log.
 */
export async function resolveDecisionKey(backend: DecisionBackend, deps: DecisionKeyDeps = {}): Promise<string> {
  const env = deps.env ?? process.env
  const direct = backend.keyEnv === '' ? undefined : env[backend.keyEnv]
  if (!blank(direct)) return (direct as string).trim()

  if (backend.credentialRef !== '' && deps.credentialResolver !== undefined) {
    try {
      const value = await deps.credentialResolver(backend.credentialRef)
      if (!blank(value)) return (value as string).trim()
    } catch {
      // Fall through: the ref is gone, the credentials service is absent, or
      // it refused. An absent key stays absent.
    }
  }

  try {
    return await keychainKey(backend, deps.keychainRunner ?? defaultRunner)
  } catch {
    return ''
  }
}

/** Whether the backend's chain resolves to a key (no network). The jev-optional branch point. */
export async function isDecisionConfigured(backend: DecisionBackend, deps: DecisionKeyDeps = {}): Promise<boolean> {
  return (await resolveDecisionKey(backend, deps)) !== ''
}
