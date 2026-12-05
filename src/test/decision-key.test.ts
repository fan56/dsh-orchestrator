import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clearDecisionKeyCache, isDecisionConfigured, resolveDecisionKey } from '../decision/key.js'
import { DECISION_BACKENDS, resolveBackend } from '../decision/backends.js'

/** A runner that records calls and answers from a table (never touches the keychain). */
function runnerOf(table: Record<string, string | null>) {
  const calls: string[][] = []
  return {
    calls,
    runner: async (args: readonly string[]) => {
      calls.push([...args])
      const service = args[args.indexOf('-s') + 1] ?? ''
      return table[service] ?? null
    },
  }
}

test('env wins over every other source and is never memoized', async () => {
  const { runner } = runnerOf({ 'typesafe.ai': 'keychain-key' })
  const env = { TYPESAFE_API_KEY: 'env-key' }
  assert.equal(await resolveDecisionKey(DECISION_BACKENDS.native, { env, keychainRunner: runner }), 'env-key')
  // A rotated env value is read live.
  assert.equal(await resolveDecisionKey(DECISION_BACKENDS.native, { env: { TYPESAFE_API_KEY: 'rotated' }, keychainRunner: runner }), 'rotated')
})

test('a blank env value carries no key', async () => {
  const { runner, calls } = runnerOf({ 'typesafe.ai': 'kc' })
  assert.equal(await resolveDecisionKey(DECISION_BACKENDS.native, {
    env: { TYPESAFE_API_KEY: '   ' },
    keychainRunner: runner,
  }), 'kc')
  assert.equal(calls.length, 1, 'a blank env falls through to the keychain')
})

test('go resolves through the dsh credentials ref before the keychain', async () => {
  clearDecisionKeyCache()
  const seen: string[] = []
  const { runner, calls } = runnerOf({ 'opencode-go': 'keychain-go' })
  const key = await resolveDecisionKey(DECISION_BACKENDS.go, {
    env: {},
    credentialResolver: async (ref) => {
      seen.push(ref)
      return 'from-credentials'
    },
    keychainRunner: runner,
  })
  assert.equal(key, 'from-credentials')
  assert.deepEqual(seen, ['OPENCODE_GO_API_KEY'])
  assert.equal(calls.length, 0, 'the keychain leg never runs once the ref answered')
})

test('go falls back to the keychain when the credentials ref is empty or throws', async () => {
  clearDecisionKeyCache()
  const { runner } = runnerOf({ 'opencode-go': 'keychain-go' })
  assert.equal(await resolveDecisionKey(DECISION_BACKENDS.go, {
    env: {},
    credentialResolver: async () => undefined,
    keychainRunner: runner,
  }), 'keychain-go')

  clearDecisionKeyCache()
  assert.equal(await resolveDecisionKey(DECISION_BACKENDS.go, {
    env: {},
    credentialResolver: async () => { throw new Error('credentials service is down') },
    keychainRunner: runner,
  }), 'keychain-go')
})

test('a successful keychain answer is memoized; a miss is re-probed', async () => {
  clearDecisionKeyCache()
  let answer: string | null = 'first'
  let probes = 0
  const runner = async () => {
    probes += 1
    return answer
  }
  assert.equal(await resolveDecisionKey(DECISION_BACKENDS.native, { env: {}, keychainRunner: runner }), 'first')
  answer = 'second'
  assert.equal(await resolveDecisionKey(DECISION_BACKENDS.native, { env: {}, keychainRunner: runner }), 'first')
  assert.equal(probes, 1, 'only the successful lookup is cached')

  // A miss is re-probed on the NEXT call, so unlocking the keychain needs no restart.
  clearDecisionKeyCache()
  answer = null
  assert.equal(await resolveDecisionKey(DECISION_BACKENDS.native, { env: {}, keychainRunner: runner }), '')
  assert.equal(probes, 2)
  answer = 'unlocked'
  assert.equal(await resolveDecisionKey(DECISION_BACKENDS.native, { env: {}, keychainRunner: runner }), 'unlocked')
  assert.equal(probes, 3, 'the miss was not memoized, so the retry reached the keychain')
})

test('isDecisionConfigured is the branch point: false for an absent key, true otherwise', async () => {
  clearDecisionKeyCache()
  const missing = runnerOf({})
  assert.equal(await isDecisionConfigured(resolveBackend('native'), { env: {}, keychainRunner: missing.runner }), false)

  clearDecisionKeyCache()
  const present = runnerOf({ 'typesafe.ai': 'k' })
  assert.equal(await isDecisionConfigured(resolveBackend('native'), { env: {}, keychainRunner: present.runner }), true)
})

test('a backend without a credentialRef never consults the credentials service', async () => {
  clearDecisionKeyCache()
  let called = false
  const { runner } = runnerOf({ 'typesafe.ai': 'k' })
  await resolveDecisionKey(DECISION_BACKENDS.native, {
    env: {},
    credentialResolver: async () => { called = true; return 'should-not-be-used' },
    keychainRunner: runner,
  })
  assert.equal(called, false)
})

test('a throwing keychain runner resolves to no key rather than escaping', async () => {
  clearDecisionKeyCache()
  assert.equal(await resolveDecisionKey(DECISION_BACKENDS.native, {
    env: {},
    keychainRunner: async () => { throw new Error('security exploded') },
  }), '')
})
