import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalizeScopePath, pathsOverlap, validatePlanTasks } from '../plan-validator.js'
import type { PlanTaskSpec } from '../types.js'

const task = (over: Partial<PlanTaskSpec> & { id: string }): PlanTaskSpec => ({
  dependsOn: [],
  writes: [],
  title: `Task ${over.id}`,
  instruction: 'Implement module changes cleanly and check edge cases thoroughly.',
  verify: 'pnpm test',
  ...over,
})

test('normalizeScopePath and pathsOverlap handle files, dirs, and globs accurately', () => {
  assert.equal(normalizeScopePath('./src\\foo//bar/'), 'src/foo/bar')
  assert.equal(pathsOverlap('src/a.ts', 'src/a.ts'), true)
  assert.equal(pathsOverlap('src', 'src/a.ts'), true)
  assert.equal(pathsOverlap('src/a.ts', 'src'), true)
  assert.equal(pathsOverlap('src/*.ts', 'src/a.ts'), true)
  assert.equal(pathsOverlap('**/*.ts', 'src/nested/a.ts'), true)
  assert.equal(pathsOverlap('*.md', 'src/a.ts'), false)
  assert.equal(pathsOverlap('src/a.ts', 'src/b.ts'), false)
  assert.equal(pathsOverlap('src/api/a.ts', 'src/ui/b.ts'), false)
})

test('validatePlanTasks accepts diamond DAG and computes topological order & parallelizable=true', () => {
  const res = validatePlanTasks([
    task({ id: 't1', writes: ['src/contract.ts'] }),
    task({ id: 't2', dependsOn: ['t1'], writes: ['src/a.ts'] }),
    task({ id: 't3', dependsOn: ['t1'], writes: ['src/b.ts'] }),
    task({ id: 't4', dependsOn: ['t2', 't3'], writes: ['src/index.ts'], mode: 'inline' }),
  ], { dependencyAnalysis: 't1 defines contract; t2/t3 are independent; t4 integrates.', requireDependencyAnalysis: true })

  assert.equal(res.ok, true)
  assert.deepEqual(res.errors, [])
  assert.equal(res.parallelizable, true)
  assert.equal(res.maxWaveWidth, 2)
  assert.equal(res.order[0], 't1')
  assert.equal(res.order[3], 't4')
})

test('validatePlanTasks rejects missing dependencyAnalysis when >=2 tasks, invalid ids, and traversal', () => {
  const missingAnalysis = validatePlanTasks([
    task({ id: 't1', writes: ['src/a.ts'] }),
    task({ id: 't2', writes: ['src/b.ts'] }),
  ], { dependencyAnalysis: '   ', requireDependencyAnalysis: true })
  assert.equal(missingAnalysis.ok, false)
  assert.match(missingAnalysis.errors[0]!, /dependencyAnalysis/)

  const badIdAndTraversal = validatePlanTasks([
    task({ id: '1bad', writes: ['../outside.ts'] }),
  ])
  assert.equal(badIdAndTraversal.ok, false)
  assert.ok(badIdAndTraversal.errors.some(e => e.includes('id must match')))
  assert.ok(badIdAndTraversal.errors.some(e => e.includes('traversal')))
})

test('validatePlanTasks rejects self-dependency, dangling dependency, and cycles with cycle path', () => {
  const selfDep = validatePlanTasks([task({ id: 't1', dependsOn: ['t1'], writes: ['a.ts'] })])
  assert.equal(selfDep.ok, false)
  assert.match(selfDep.errors[0]!, /cannot depend on itself/)

  const dangling = validatePlanTasks([task({ id: 't1', dependsOn: ['missing'], writes: ['a.ts'] })])
  assert.equal(dangling.ok, false)
  assert.match(dangling.errors[0]!, /unknown task "missing"/)

  const cycle = validatePlanTasks([
    task({ id: 't1', dependsOn: ['t3'], writes: ['a.ts'] }),
    task({ id: 't2', dependsOn: ['t1'], writes: ['b.ts'] }),
    task({ id: 't3', dependsOn: ['t2'], writes: ['c.ts'] }),
  ], { dependencyAnalysis: 'test cycle', requireDependencyAnalysis: true })
  assert.equal(cycle.ok, false)
  assert.match(cycle.errors[0]!, /cycle detected:/)
  assert.match(cycle.errors[0]!, /->/)
})

test('validatePlanTasks detects concurrent write and sharedResource conflicts, allows serialized writes', () => {
  const conflict = validatePlanTasks([
    task({ id: 't1', writes: ['src/utils'] }),
    task({ id: 't2', writes: ['src/utils/helper.ts'] }),
  ], { dependencyAnalysis: 'parallel', requireDependencyAnalysis: true })
  assert.equal(conflict.ok, false)
  assert.match(conflict.errors[0]!, /concurrent write conflict/)

  const sharedResConflict = validatePlanTasks([
    task({ id: 't1', writes: ['src/a.ts'], sharedResources: ['lockfile'] }),
    task({ id: 't2', writes: ['src/b.ts'], sharedResources: ['lockfile'] }),
  ], { dependencyAnalysis: 'parallel', requireDependencyAnalysis: true })
  assert.equal(sharedResConflict.ok, false)
  assert.match(sharedResConflict.errors[0]!, /sharedResource "lockfile"/)

  // Serialized via dependsOn: valid! (parallelizable=false because maxWaveWidth=1)
  const serialized = validatePlanTasks([
    task({ id: 't1', writes: ['src/a.ts'], sharedResources: ['lockfile'] }),
    task({ id: 't2', dependsOn: ['t1'], writes: ['src/b.ts'], sharedResources: ['lockfile'] }),
  ], { dependencyAnalysis: 'serial chain', requireDependencyAnalysis: true })
  assert.equal(serialized.ok, true)
  assert.equal(serialized.parallelizable, false)
  assert.equal(serialized.maxWaveWidth, 1)
})

test('validatePlanTasks enforces anti-over-splitting and allows concurrent read-only tasks', () => {
  const singleFile = validatePlanTasks([
    task({ id: 't1', writes: ['src/index.ts'] }),
    task({ id: 't2', dependsOn: ['t1'], writes: ['src/index.ts'] }),
  ], { dependencyAnalysis: 'same file', requireDependencyAnalysis: true })
  assert.equal(singleFile.ok, false)
  assert.match(singleFile.errors[0]!, /over-split single-file plan/)

  const readOnly = validatePlanTasks([
    task({ id: 'r1', writes: [], instruction: 'Inspect auth module.' }),
    task({ id: 'r2', writes: [], instruction: 'Inspect payment module thoroughly and document findings.' }),
  ], { dependencyAnalysis: 'parallel read-only audits', requireDependencyAnalysis: true })
  assert.equal(readOnly.ok, true)
  assert.equal(readOnly.parallelizable, true)
  assert.equal(readOnly.warnings.length, 1)
})

test('validatePlanTasks enforces TASK_INSTRUCTION_MAX_CHARS (4000)', () => {
  const ok2500 = validatePlanTasks([
    task({ id: 't1', writes: ['src/a.ts'], instruction: 'x'.repeat(2500) }),
  ])
  assert.equal(ok2500.ok, true)

  const tooLong = validatePlanTasks([
    task({ id: 't1', writes: ['src/a.ts'], instruction: 'x'.repeat(4001) }),
  ])
  assert.equal(tooLong.ok, false)
  assert.match(tooLong.errors[0]!, /exceeds 4000 characters/)
})
