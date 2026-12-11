import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Config } from '../config.js'
import { applyOverride, comboValues, isVirtualModel, overrideFor, resolveValues, workspaceKey } from '../workspace.js'

const GLOBAL = {
  enabled: true,
  planner: { provider: 'p', model: 'planner', effort: 'high' },
  executor: { provider: 'e', model: 'executor', effort: 'low' },
  executorStepCap: 30,
  toolFailThreshold: 2,
  maxReviewRounds: 10,
  askStyle: '',
}

test('workspaceScoped defaults to on and workspaces start empty', () => {
  const config = Config({})
  assert.equal(config.workspaceScoped.get(), true)
  assert.deepEqual(config.workspaces.get(), {})
  assert.deepEqual(config.combos.get(), {})
})

test('comboValues resolves the default, named, and unknown virtual models', () => {
  const config = Config({
    ...GLOBAL,
    combos: {
      glm: {
        planner: { provider: 'g', model: 'glm-plan', effort: 'max' },
        executor: { provider: 'g', model: 'glm-exec', effort: 'low' },
      },
    },
  })
  assert.deepEqual(comboValues(config, 'orchestrator'), {
    ...GLOBAL,
    planner: GLOBAL.planner,
    executor: GLOBAL.executor,
  })
  const named = comboValues(config, 'orchestrator-glm')
  assert.deepEqual(named?.planner, { provider: 'g', model: 'glm-plan', effort: 'max' })
  assert.deepEqual(named?.executor, { provider: 'g', model: 'glm-exec', effort: 'low' })
  assert.equal(named?.enabled, true)
  assert.equal(named?.executorStepCap, 30)
  assert.equal(comboValues(config, 'orchestrator-nope'), undefined)
  assert.equal(comboValues(config, 'orchestrator-'), undefined)
  assert.equal(comboValues(config, 'glm'), undefined)
  assert.equal(comboValues(config, 'other/model'), undefined)
  assert.deepEqual(comboValues(Config({ ...GLOBAL, combos: {} }), 'orchestrator-empty'), undefined)
  assert.equal(isVirtualModel('orchestrator'), true)
  assert.equal(isVirtualModel('orchestrator-glm'), true)
  assert.equal(isVirtualModel('orchestrator-'), false)
  assert.equal(isVirtualModel('glm'), false)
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
    askStyle: '',
  }
  assert.equal(applyOverride(base, undefined), base)
  assert.equal(applyOverride(base, { enabled: false }).enabled, false)
})

test('askStyle resolves workspace → global, and an empty override inherits', () => {
  const globalOnly = Config({ ...GLOBAL, askStyle: '安全问题' })
  assert.equal(resolveValues(globalOnly, '/work/a').askStyle, '安全问题', 'no workspace entry: the global value applies')

  const overridden = Config({
    ...GLOBAL,
    askStyle: '安全问题',
    workspaces: { '/work/a': { askStyle: '技术问题、需求变化' } },
  })
  assert.equal(resolveValues(overridden, '/work/a').askStyle, '技术问题、需求变化', 'the workspace override wins')
  assert.equal(resolveValues(overridden, '/work/b').askStyle, '安全问题', 'another workspace keeps the global value')

  // An empty override is the "inherit" sentinel, NOT "ask every time".
  const emptyOverride = Config({ ...GLOBAL, askStyle: '安全问题', workspaces: { '/work/a': { askStyle: '' } } })
  assert.equal(resolveValues(emptyOverride, '/work/a').askStyle, '安全问题', 'an empty workspace value inherits the global one')

  // A workspace can still opt out of asking entirely.
  const noneOverride = Config({ ...GLOBAL, askStyle: '安全问题', workspaces: { '/work/a': { askStyle: 'none' } } })
  assert.equal(resolveValues(noneOverride, '/work/a').askStyle, 'none')

  // Neither layer configured: the empty string is what lets the panel run.
  assert.equal(resolveValues(Config({ ...GLOBAL }), '/work/a').askStyle, '')
})

test('a workspace override accepts partial routes and sparse scalar fields (regression)', () => {
  // Schemastery schema must mirror the `WorkspaceOverride` interface: every
  // field optional. Requiring them made a patch-file entry like
  // `{ executor: { model, provider } }` fail config validation ("invalid
  // fields, not written") even though applyOverride merges absent keys.
  const config = Config({
    ...GLOBAL,
    workspaces: {
      '/work/partial': {
        executor: { model: 'executor-p', provider: 'e-p' },
        planner: { provider: 'p-p', model: 'planner-p' },
      },
      '/work/sparse': { maxReviewRounds: 3 },
    },
  })
  const partial = applyOverride(resolveValues(config, '/work/partial'), config.workspaces.get()!['/work/partial'])
  assert.deepEqual(partial.planner, { provider: 'p-p', model: 'planner-p', effort: 'high' })
  assert.deepEqual(partial.executor, { provider: 'e-p', model: 'executor-p', effort: 'low' })
  assert.equal(partial.maxReviewRounds, GLOBAL.maxReviewRounds)
  const sparse = applyOverride(resolveValues(config, '/work/sparse'), config.workspaces.get()!['/work/sparse'])
  assert.deepEqual(sparse.planner, GLOBAL.planner)
  assert.equal(sparse.maxReviewRounds, 3)
})
