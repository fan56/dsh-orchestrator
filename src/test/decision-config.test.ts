import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Config } from '../index.js'

test('every decision key is volatile and ships off by default', () => {
  const config = Config({})
  assert.equal(config.decisionEnabled.get(), false)
  assert.equal(config.decisionClassify.get(), false)
  assert.equal(config.decisionReview.get(), false)
  assert.equal(config.decisionGoal.get(), false)
  assert.equal(config.decisionReviewThreshold.get(), 0.7)
  assert.equal(config.decisionReviewMode.get(), 'hint')
})

test('backend and model defaults: native, the backend table decides the model', () => {
  const config = Config({})
  assert.equal(config.decisionBackend.get(), 'native')
  // '' is the sentinel: the backend's own pinned default is resolved at call time.
  assert.equal(config.decisionModel.get(), '')
  assert.equal(config.decisionTimeoutMs.get(), 3000)
})

test('the decision keys accept explicit values from YAML', () => {
  const config = Config({
    decisionEnabled: true,
    decisionClassify: true,
    decisionReview: true,
    decisionGoal: true,
    decisionBackend: 'go',
    decisionModel: 'gemini-decision-1',
    decisionTimeoutMs: 5000,
    decisionReviewMode: 'gate',
    decisionReviewThreshold: 0.85,
  })
  assert.equal(config.decisionEnabled.get(), true)
  assert.equal(config.decisionClassify.get(), true)
  assert.equal(config.decisionBackend.get(), 'go')
  assert.equal(config.decisionModel.get(), 'gemini-decision-1')
  assert.equal(config.decisionTimeoutMs.get(), 5000)
  assert.equal(config.decisionReviewMode.get(), 'gate')
  assert.equal(config.decisionReviewThreshold.get(), 0.85)
})

test('decisionBackend rejects the reserved zen value at parse time', () => {
  // A reserved backend is a config error, not a silent fallback: the schema
  // union excludes it so a typo can never route a paid call to the free tier.
  assert.throws(() => Config({ decisionBackend: 'zen' } as never), /decisionBackend/)
})

test('the decision keys are independent of the loop switch', () => {
  const config = Config({ decisionEnabled: true })
  assert.equal(config.enabled.get(), false, 'the orchestrator loop stays off')
  assert.equal(config.decisionEnabled.get(), true)
})

test('decisionModel rejects a floating alias and an out-of-set id at parse time', () => {
  // An alias would move under a deployed config without an upgrade, and an
  // arbitrary id has no known wire shape: both are config errors, not values
  // the layer should try to interpret at call time.
  assert.throws(() => Config({ decisionModel: 'jev-latest' } as never), /decisionModel/)
  assert.throws(() => Config({ decisionModel: 'jev-1.13.1' } as never), /decisionModel/)
  assert.throws(() => Config({ decisionModel: 'gemini-decision-2' } as never), /decisionModel/)
})
