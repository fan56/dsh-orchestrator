/**
 * Config snapshot tests. Real filesystem (temp dirs) and a real Config, so
 * the restore/save path is driven end to end rather than mocked.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Config, type Config as OrchestratorConfig } from '../config.js'
import {
  CONFIG_NAMESPACE,
  SNAPSHOT_FILENAME,
  isUnconfigured,
  opsFromSnapshot,
  readSnapshot,
  restoreConfigSnapshot,
  saveSnapshotIfChanged,
  snapshotFingerprint,
  snapshotFromConfig,
  snapshotPathOf,
  writeSnapshot,
  type ConfigSnapshot,
  type SaveState,
  type SnapshotContext,
} from '../config-snapshot.js'

const GOOD_SNAPSHOT: ConfigSnapshot = {
  planner: { provider: 'zai-coding-cn', model: 'glm-5.4', effort: 'max' },
  executor: { provider: 'opencode-go', model: 'hy4-flash', effort: 'high' },
  combos: { glm: {
    planner: { provider: 'zai-coding-cn', model: 'glm-5.4', effort: 'max' },
    executor: { provider: 'zai-coding-cn', model: 'glm-5.3-flash', effort: '' },
  } },
  executorStepCap: 30,
  toolFailThreshold: 3,
  maxReviewRounds: 10,
  workspaceScoped: true,
  workspaces: {},
  plannerSkills: ['grilling'],
}

function withProfile(fn: (dir: string, ctx: SnapshotContext, calls: unknown[][]) => void | Promise<void>): () => Promise<void> {
  return async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dsh-orc-snap-'))
    const calls: unknown[][] = []
    const ctx: SnapshotContext = {
      get(name: string): any {
        if (name === 'profileContext') return { dir, name: 'test' }
        if (name === 'settings') return { mutate: async (ns: string, ops: unknown[]) => { calls.push([ns, ops]) } }
        return undefined
      },
      logger: {},
    }
    try {
      await fn(dir, ctx, calls)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
}

test('snapshotPathOf uses the profile directory', () => {
  assert.equal(snapshotPathOf('/x/profiles/desktop'), join('/x/profiles/desktop', SNAPSHOT_FILENAME))
})

test('isUnconfigured requires empty routes and no combos', () => {
  assert.equal(isUnconfigured(Config({})), true)
  assert.equal(isUnconfigured(Config({ planner: { provider: 'zai', model: '', effort: '' } })), false)
  assert.equal(isUnconfigured(Config({ executor: { model: 'm' } })), false)
  assert.equal(isUnconfigured(Config({ combos: { glm: { planner: { provider: '', model: '', effort: '' }, executor: { provider: '', model: '', effort: '' } } } })), false)
})

test('snapshotFromConfig captures only model fields', () => {
  // Explicit literals with the schema's exact shapes — spreading the loosely
  // typed snapshot record into Config() would not satisfy schemastery's input.
  const config = Config({
    planner: { provider: 'zai-coding-cn', model: 'glm-5.4', effort: 'max' },
    executor: { provider: 'opencode-go', model: 'hy4-flash', effort: 'high' },
    combos: { glm: {
      planner: { provider: 'zai-coding-cn', model: 'glm-5.4', effort: 'max' },
      executor: { provider: 'zai-coding-cn', model: 'glm-5.3-flash', effort: '' },
    } },
    executorStepCap: 30,
    toolFailThreshold: 3,
    maxReviewRounds: 10,
    workspaceScoped: true,
    workspaces: {},
    plannerSkills: ['grilling'],
    enabled: true,
    quotaEnabled: true,
  })
  const snap = snapshotFromConfig(config)
  assert.deepEqual(snap, GOOD_SNAPSHOT)
  assert.equal(Object.hasOwn(snap as object, 'enabled'), false)
  assert.equal(Object.hasOwn(snap as object, 'quotaEnabled'), false)
})

test('opsFromSnapshot addresses every model field', () => {
  const ops = opsFromSnapshot(GOOD_SNAPSHOT, Config({}))
  const paths = ops.map(op => op.path.join('.'))
  for (const field of [
    'planner.provider', 'planner.model', 'planner.effort',
    'executor.provider', 'executor.model', 'executor.effort',
    'combos', 'executorStepCap', 'toolFailThreshold', 'maxReviewRounds',
    'workspaceScoped', 'workspaces', 'plannerSkills',
  ]) assert.ok(paths.includes(field), `missing op for ${field}`)
  assert.equal(ops.length, paths.length)
})

test('opsFromSnapshot skips workspaces when the live config already has overrides', () => {
  const configured = Config({ workspaces: { '/some/cwd': { planner: { provider: 'keep', model: 'm', effort: '' }, executor: { provider: '', model: '', effort: '' } } } })
  const ops = opsFromSnapshot(GOOD_SNAPSHOT, configured)
  const paths = ops.map(op => op.path.join('.'))
  assert.equal(paths.includes('workspaces'), false, 'non-empty workspaces must never be overwritten by a restore')
  assert.ok(paths.includes('planner.provider'), 'other model fields are still restored')
})

test('writeSnapshot then readSnapshot round-trips', withProfile((dir) => {
  const path = snapshotPathOf(dir)
  writeSnapshot(path, GOOD_SNAPSHOT)
  assert.deepEqual(readSnapshot(path), GOOD_SNAPSHOT)
}))

test('readSnapshot ignores a corrupt file', withProfile((dir) => {
  const path = snapshotPathOf(dir)
  writeFileSync(path, '{not json')
  assert.equal(readSnapshot(path), undefined)
}))

test('restore: unconfigured + snapshot => ONE mutate restoring all fields', withProfile(async (dir, ctx, calls) => {
  writeSnapshot(snapshotPathOf(dir), GOOD_SNAPSHOT)
  const result = await restoreConfigSnapshot(ctx, Config({}))
  assert.equal(result.path, snapshotPathOf(dir))
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], CONFIG_NAMESPACE)
  const ops = calls[0][1] as Array<{ op: string, path: string[], value: unknown }>
  assert.equal(ops.find(o => o.path.join('.') === 'planner.provider')?.value, 'zai-coding-cn')
  assert.equal(ops.find(o => o.path.join('.') === 'executor.model')?.value, 'hy4-flash')
  assert.deepEqual(ops.find(o => o.path.join('.') === 'combos')?.value, GOOD_SNAPSHOT.combos)
}))

test('restore: configured patch + snapshot => ZERO writes (reverse case)', withProfile(async (dir, ctx, calls) => {
  writeSnapshot(snapshotPathOf(dir), GOOD_SNAPSHOT)
  const configured = Config({ planner: { provider: 'opencode-go', model: 'hy4-flash', effort: '' } })
  const result = await restoreConfigSnapshot(ctx, configured)
  assert.deepEqual(result, {})
  assert.equal(calls.length, 0, 'a configured patch must never be overwritten')
}))

test('restore: a refusal returns {error} without throwing; a later call succeeds', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-orc-snap-'))
  try {
    writeSnapshot(snapshotPathOf(dir), GOOD_SNAPSHOT)
    let call = 0
    const ctx: SnapshotContext = {
      get(name: string): any {
        if (name === 'profileContext') return { dir, name: 'test' }
        if (name === 'settings') return { mutate: async () => {
          call++
          if (call === 1) throw new Error('Configuration plugin is no longer active')
        } }
        return undefined
      },
      logger: {},
    }
    // A boot-time refusal must be returned, never thrown into [Service.init].
    const first = await restoreConfigSnapshot(ctx, Config({}))
    assert.match(first.error ?? '', /no longer active/)
    assert.equal(first.path, undefined)
    // A later call (after the fiber is ACTIVE) succeeds on the same context.
    const second = await restoreConfigSnapshot(ctx, Config({}))
    assert.equal(second.path, snapshotPathOf(dir))
    assert.equal(second.error, undefined)
    assert.equal(call, 2)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('restore: no snapshot => ZERO writes', withProfile(async (_dir, ctx, calls) => {
  const result = await restoreConfigSnapshot(ctx, Config({}))
  assert.deepEqual(result, {})
  assert.equal(calls.length, 0)
}))

test('restore: no profileContext => ZERO writes and no file access', async () => {
  const calls: unknown[][] = []
  const ctx: SnapshotContext = {
    get(name: string): any {
      if (name === 'settings') return { mutate: async (ns: string, ops: unknown[]) => { calls.push([ns, ops]) } }
      return undefined
    },
    logger: {},
  }
  const result = await restoreConfigSnapshot(ctx, Config({}))
  assert.deepEqual(result, {})
  assert.equal(calls.length, 0)
})

test('restore: corrupt snapshot is ignored, no write', withProfile(async (dir, ctx, calls) => {
  writeFileSync(snapshotPathOf(dir), 'garbage')
  const result = await restoreConfigSnapshot(ctx, Config({}))
  assert.deepEqual(result, {})
  assert.equal(calls.length, 0)
}))

test('fingerprint is stable and detects content changes', () => {
  assert.equal(snapshotFingerprint(GOOD_SNAPSHOT), snapshotFingerprint({ ...GOOD_SNAPSHOT }))
  assert.notEqual(snapshotFingerprint(GOOD_SNAPSHOT), snapshotFingerprint({ ...GOOD_SNAPSHOT, maxReviewRounds: 9 }))
})

test('document update persists the live config, and an unchanged update is de-duped', withProfile((dir) => {
  const path = snapshotPathOf(dir)
  const state: SaveState = { fingerprint: '' }
  const config = Config({
    planner: { provider: 'zai-coding-cn', model: 'glm-5.4', effort: '' },
    executor: { provider: 'opencode-go', model: 'hy4-flash', effort: 'high' },
  })
  // First document update writes the snapshot.
  assert.equal(saveSnapshotIfChanged(path, config, state), true)
  const snap = readSnapshot(path)
  assert.equal(snap?.planner.provider, 'zai-coding-cn')
  assert.equal(snap?.executor.model, 'hy4-flash')
  // A second update with no change must NOT rewrite (de-dup).
  assert.equal(saveSnapshotIfChanged(path, config, state), false)
}))

test('document update with an empty config NEVER overwrites a saved snapshot', withProfile((dir) => {
  const path = snapshotPathOf(dir)
  writeSnapshot(path, GOOD_SNAPSHOT)
  const before = readFileSync(path, 'utf8')
  const state: SaveState = { fingerprint: '' } // not seeded — simulates a fresh boot
  // Host emits a document-updated event before restore, while config is empty.
  assert.equal(saveSnapshotIfChanged(path, Config({}), state), false)
  assert.equal(readFileSync(path, 'utf8'), before, 'an empty config must not clobber the snapshot')
}))

test('the snapshot is written inside the profile directory root', withProfile((dir) => {
  const path = snapshotPathOf(dir)
  mkdirSync(dir, { recursive: true })
  writeSnapshot(path, GOOD_SNAPSHOT)
  const raw = readFileSync(path, 'utf8')
  assert.ok(raw.includes('"planner"') && raw.includes('"combos"'), 'snapshot must contain model fields')
  assert.ok(!raw.includes('"quotaEnabled"') && !raw.includes('"enabled"'), 'snapshot must not contain switches')
}))
