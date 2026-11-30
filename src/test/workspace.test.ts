import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Config } from '../config.js'
import { applyOverride, overrideFor, resolveValues, workspaceKey } from '../workspace.js'

const GLOBAL = {
  enabled: true,
  planner: { provider: 'p', model: 'planner', effort: 'high' },
  executor: { provider: 'e', model: 'executor', effort: 'low' },
  executorStepCap: 30,
  toolFailThreshold: 2,
  maxReviewRounds: 2,
}

test('workspaceScoped defaults to on and workspaces start empty', () => {
  const config = Config({})
  assert.equal(config.workspaceScoped.get(), true)
  assert.deepEqual(config.workspaces.get(), {})
})

test('a workspace override merges field by field over the global values', () => {
  const config = Config({
    ...GLOBAL,
    workspaces: {
      '/work/a': {
        planner: { model: 'planner-a' },
        executor: { provider: 'e2', model: 'executor-a' },
        executorStepCap: 5,
      },
    },
  })
  const values = resolveValues(config, '/work/a')
  assert.deepEqual(values.planner, { provider: 'p', model: 'planner-a', effort: 'high' })
  assert.deepEqual(values.executor, { provider: 'e2', model: 'executor-a', effort: 'low' })
  assert.equal(values.executorStepCap, 5)
  assert.equal(values.toolFailThreshold, 2)
  assert.equal(values.enabled, true)
})

test('a session in another workspace keeps the global values', () => {
  const config = Config({
    ...GLOBAL,
    workspaces: { '/work/a': { executorStepCap: 5 } },
  })
  const values = resolveValues(config, '/work/b')
  assert.equal(values.executorStepCap, 30)
  assert.deepEqual(values.planner, GLOBAL.planner)
})

test('workspaceScoped off ignores every override', () => {
  const config = Config({
    ...GLOBAL,
    workspaceScoped: false,
    workspaces: { '/work/a': { executorStepCap: 5, enabled: false } },
  })
  const values = resolveValues(config, '/work/a')
  assert.equal(values.executorStepCap, 30)
  assert.equal(values.enabled, true)
})

test('no working directory means the global layer only', () => {
  const config = Config({ ...GLOBAL, workspaces: { '/work/a': { executorStepCap: 5 } } })
  assert.equal(resolveValues(config, undefined).executorStepCap, 30)
  assert.equal(resolveValues(config, '').executorStepCap, 30)
})

test('workspace keys tolerate a trailing separator on either side', () => {
  assert.equal(workspaceKey('/work/a/'), '/work/a')
  assert.equal(workspaceKey('/'), '/')
  const workspaces = { '/work/a': { executorStepCap: 5 } }
  assert.equal(overrideFor(workspaces, '/work/a/')?.executorStepCap, 5)
  const config = Config({ ...GLOBAL, workspaces })
  assert.equal(resolveValues(config, '/work/a/').executorStepCap, 5)
})

test('applyOverride keeps the base object when the override is absent', () => {
  const base = {
    enabled: true,
    planner: { provider: 'p', model: 'm', effort: '' },
    executor: { provider: 'e', model: 'm', effort: '' },
    executorStepCap: 30,
    toolFailThreshold: 2,
    maxReviewRounds: 2,
  }
  assert.equal(applyOverride(base, undefined), base)
  assert.equal(applyOverride(base, { enabled: false }).enabled, false)
})
