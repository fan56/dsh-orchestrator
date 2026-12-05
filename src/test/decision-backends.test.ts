import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DECISION_BACKENDS, modelFor, resolveBackend } from '../decision/backends.js'

test('native is the hosted TypeSafe endpoint with the pinned 1.13.0 model', () => {
  const backend = resolveBackend('native')
  assert.equal(backend.name, 'native')
  assert.equal(backend.endpoint, 'https://api.typesafe.ai/v1/systemone')
  assert.equal(backend.defaultModel, 'jev-1.13.0')
  assert.equal(backend.family, 'systemone')
  assert.equal(backend.keyEnv, 'TYPESAFE_API_KEY')
  // The login keychain holds `typesafe.ai`, not the sibling plugins' `jev-typesafe`.
  assert.equal(backend.keychainService, 'typesafe.ai')
  assert.equal(backend.keychainByDefault, true)
  assert.equal(backend.credentialRef, '')
})

test('go points at the Go systemone endpoint and reads the credentials ref', () => {
  const backend = resolveBackend('go')
  assert.equal(backend.endpoint, 'https://opencode.ai/inference/go/systemone/v1/systemone')
  assert.equal(backend.defaultModel, 'jev-1.14')
  assert.equal(backend.keyEnv, 'OPENCODE_GO_API_KEY')
  assert.equal(backend.keychainService, 'opencode-go')
  assert.equal(backend.credentialRef, 'OPENCODE_GO_API_KEY')
})

test('zen is declared but reserved: resolving it throws instead of billing silently', () => {
  assert.equal(DECISION_BACKENDS.zen.reserved, true)
  assert.equal(DECISION_BACKENDS.zen.endpoint, 'https://opencode.ai/inference/systemone/v1/systemone')
  assert.throws(() => resolveBackend('zen'), /zen backend is reserved for a later release/)
})

test('an unknown or absent name falls back to native', () => {
  assert.equal(resolveBackend('nope').name, 'native')
  assert.equal(resolveBackend('').name, 'native')
  assert.equal(resolveBackend(undefined).name, 'native')
  // A reserved backend never leaks through the fallback path either.
  assert.throws(() => resolveBackend('zen'), /reserved/)
})

test('modelFor prefers the configured pin and trims it', () => {
  assert.equal(modelFor(DECISION_BACKENDS.go, ''), 'jev-1.14')
  assert.equal(modelFor(DECISION_BACKENDS.go, '   '), 'jev-1.14')
  assert.equal(modelFor(DECISION_BACKENDS.go, undefined), 'jev-1.14')
  assert.equal(modelFor(DECISION_BACKENDS.go, 'gemini-decision-1'), 'gemini-decision-1')
  assert.equal(modelFor(DECISION_BACKENDS.native, ' jev-1.13.0 '), 'jev-1.13.0')
})

test('modelFor rejects a pin the backend cannot serve', () => {
  // The Gemini wire shape is gateway-specific: asking TypeSafe's endpoint for it
  // would post the TypeSafe key under a header that gateway never reads.
  assert.throws(() => modelFor(DECISION_BACKENDS.native, 'gemini-decision-1'), /served by the go backend/)
  assert.throws(() => modelFor(DECISION_BACKENDS.zen, 'gemini-decision-1'), /served by the go backend/)
})

test('modelFor rejects an unpinned, alias or unknown model id', () => {
  // A floating alias would move under a deployed config without an upgrade.
  assert.throws(() => modelFor(DECISION_BACKENDS.go, 'jev-latest'), /unknown decision model/)
  assert.throws(() => modelFor(DECISION_BACKENDS.native, 'jev-1.13.1'), /unknown decision model/)
  assert.throws(() => modelFor(DECISION_BACKENDS.go, 'gemini-decision-2'), /unknown decision model/)
})
