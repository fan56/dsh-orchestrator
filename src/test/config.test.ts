import { test } from 'node:test'
import assert from 'node:assert/strict'
import Orchestrator, { Config } from '../index.js'

/**
 * cordis loads a plugin through `unwrapExports`, which prefers `module.default`.
 * The schema it applies is therefore `defaultExport.Config`, not a module-level
 * `Config`. If that static is missing, the YAML config reaches the plugin as a
 * plain object and `config.enabled.get()` throws at runtime (web live run,
 * 2026-11-29). This test pins the contract without booting cordis.
 */
test('default export carries the Config schema cordis will read', () => {
  assert.equal(Orchestrator.Config, Config)
})

test('Config(...) yields volatile leaves (boolean and string) with defaults', () => {
  const config = Config({ planner: { provider: 'p', model: 'm', effort: 'high' } })
  assert.equal(config.enabled.get(), false)
  assert.equal(config.planner.provider.get(), 'p')
  assert.equal(config.planner.model.get(), 'm')
  assert.equal(config.planner.effort.get(), 'high')
  assert.equal(config.executor.provider.get(), '')
  assert.equal(config.executorStepCap.get(), 30)
  assert.equal(config.toolFailThreshold.get(), 2)
  assert.equal(config.maxReviewRounds.get(), 2)
})

test('Config(...) accepts the enabled flag and numeric overrides from YAML', () => {
  const config = Config({
    enabled: true,
    planner: { provider: 'opencode-go', model: 'hy4-flash-free', effort: 'high' },
    executor: { provider: 'zai-coding-cn', model: 'glm-5.3-flash', effort: 'high' },
    executorStepCap: 30,
    toolFailThreshold: 2,
    maxReviewRounds: 2,
  })
  assert.equal(config.enabled.get(), true)
  assert.equal(config.executor.model.get(), 'glm-5.3-flash')
  assert.equal(config.maxReviewRounds.get(), 2)
})

test('the planner allowlist carries the read-only topics-memory tools and not their writers', async () => {
  const { PLANNER_ALLOWED_TOOLS } = await import('../types.js')
  for (const name of ['topic_search', 'topic_open', 'topic_history']) {
    assert.ok(PLANNER_ALLOWED_TOOLS.has(name), `${name} must be allowed`)
  }
  for (const name of ['topic_save', 'topic_observe', 'bash', 'write', 'edit']) {
    assert.ok(!PLANNER_ALLOWED_TOOLS.has(name), `${name} must stay denied`)
  }
})
