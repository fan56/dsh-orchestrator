import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decisionRouteLabels, decisionStatusText, DECISION_KEY_MISS_TTL_MS } from '../decision/status.js'
import { modelFor, resolveBackend } from '../decision/backends.js'

test('master switch off: a bare `decision: off`, whatever the other keys hold', () => {
  assert.equal(decisionStatusText({
    enabled: false, backend: 'go', model: 'jev-1.14', classify: true, review: true, goal: true, keyOk: true,
  }), 'decision: off')
})

test('master switch on: backend/model, the three call-site switches and the key state', () => {
  const text = decisionStatusText({
    enabled: true, backend: 'native', model: 'jev-1.13.0', classify: true, review: false, goal: false, keyOk: true,
  })
  assert.equal(text, 'decision: on (native/jev-1.13.0, classify=on review=off goal=off, key=ok)')
})

test('a missing key is reported, never hidden', () => {
  const text = decisionStatusText({
    enabled: true, backend: 'go', model: 'jev-1.14', classify: false, review: true, goal: false, keyOk: false,
  })
  assert.equal(text, 'decision: on (go/jev-1.14, classify=off review=on goal=off, key=missing)')
})

test('the model shown is the one in effect: configured pin, else the backend default', () => {
  assert.equal(modelFor(resolveBackend('native'), ''), 'jev-1.13.0')
  assert.equal(modelFor(resolveBackend('go'), 'gemini-decision-1'), 'gemini-decision-1')
  assert.match(
    decisionStatusText({ enabled: true, backend: 'go', model: modelFor(resolveBackend('go'), ''), classify: false, review: false, goal: true, keyOk: true }),
    /^decision: on \(go\/jev-1\.14, .*goal=on.*key=ok\)$/,
  )
})

test('a key miss is re-probed after a TTL rather than cached forever', () => {
  assert.ok(DECISION_KEY_MISS_TTL_MS > 0)
  assert.equal(DECISION_KEY_MISS_TTL_MS, 60_000)
})

test('the call counters ride the status line', () => {
  const text = decisionStatusText({
    enabled: true, backend: 'go', model: 'jev-1.14', classify: true, review: true, goal: false, keyOk: true,
    calls: 12, failures: 2,
  })
  assert.equal(text, 'decision: on (go/jev-1.14, classify=on review=on goal=off, key=ok calls=12 fail=2)')
})

test('an absent counter leaves the older, counter-free wording intact', () => {
  const text = decisionStatusText({
    enabled: true, backend: 'native', model: 'jev-1.13.0', classify: false, review: false, goal: false, keyOk: false,
  })
  assert.equal(text, 'decision: on (native/jev-1.13.0, classify=off review=off goal=off, key=missing)')
})

test('a resolvable config reports the backend name and the model actually in effect', () => {
  const labels = decisionRouteLabels('go', 'gemini-decision-1')
  assert.equal(labels.backendLabel, 'go')
  assert.equal(labels.modelLabel, 'gemini-decision-1')
  assert.equal(labels.error, undefined)
  assert.equal(decisionRouteLabels('native', '').modelLabel, 'jev-1.13.0')
  // An absent backend falls through `resolveBackend`'s native default, and the
  // label says `native` rather than an empty string.
  assert.equal(decisionRouteLabels(undefined, undefined).backendLabel, 'native')
})

test('an illegal model pin is shown with a cross instead of throwing', () => {
  const labels = decisionRouteLabels('native', 'gemini-decision-1')
  assert.equal(labels.backendLabel, 'native')
  assert.equal(labels.modelLabel, 'gemini-decision-1 ✗')
  assert.match(labels.error ?? '', /served by the go backend/)
  // The layer stays fail-open: nothing here resolves the pin for a call, it
  // only renders what the config holds.
  assert.equal(decisionRouteLabels('go', 'jev-latest').modelLabel, 'jev-latest ✗')
})

test('an illegal backend is shown with a cross instead of throwing', () => {
  const labels = decisionRouteLabels('zen', '')
  assert.equal(labels.backendLabel, 'zen ✗')
  // An empty pin cannot be named, so it is labelled rather than rendered as a
  // bare cross with a leading space.
  assert.equal(labels.modelLabel, 'model ✗')
  assert.match(labels.error ?? '', /reserved/)
  // The resolved backend is undefined, so a caller cannot accidentally probe a
  // key for a backend that does not exist.
  assert.equal(labels.backend, undefined)
})

test('the status line accepts the crossed labels unchanged', () => {
  const labels = decisionRouteLabels('zen', '')
  const text = decisionStatusText({
    enabled: true, backend: labels.backendLabel, model: labels.modelLabel, classify: true, review: false, goal: false, keyOk: false,
    calls: 0, failures: 0, skipped: 2,
  })
  assert.match(text, /^decision: on \(zen ✗\/model ✗, classify=on review=off goal=off, key=missing calls=0 fail=0 skip=2\)$/)
})
