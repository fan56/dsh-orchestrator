import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { insideWorkspace, runGitInspect, validateGitArgs } from '../git-inspect.js'

const ok = (args: string[]): void => assert.equal(validateGitArgs(args), undefined, `${args.join(' ')} must be allowed`)

test('read-only git subcommands are allowed', () => {
  for (const args of [
    ['status', '--short'],
    ['log', '--oneline', '-5'],
    ['diff', '--stat', 'HEAD~3'],
    ['show', '--stat', 'HEAD'],
    ['branch', '--list'],
    ['branch', '-a'],
    ['cat-file', '-p', 'HEAD'],
    ['grep', '-n', 'planner', '--', 'src'],
    ['rev-parse', '--show-toplevel'],
  ]) ok(args)
})

test('subcommands and flags that write or load helpers are rejected', () => {
  const denied = [
    [],
    ['commit', '-m', 'x'],
    ['checkout', 'main'],
    ['reset', '--hard'],
    ['stash'],
    ['branch', '-D', 'main'],
    ['branch', 'feature'],
    ['log', '--output=/tmp/x'],
    ['diff', '--ext-diff'],
    ['diff', '--textconv'],
    ['cat-file', '--batch'],
    ['-c', 'core.pager=cat', 'status'],
    ['-C', '/tmp', 'status'],
    ['status', '--output=/tmp/x'],
  ]
  for (const args of denied) {
    assert.notEqual(validateGitArgs(args), undefined, `${args.join(' ')} must be denied`)
  }
})

test('insideWorkspace keeps cwd inside the root and follows symlinks', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orch-git-'))
  try {
    assert.equal(await insideWorkspace(root, undefined), await realpath(root))
    await assert.rejects(insideWorkspace(root, '..'))
    await assert.rejects(insideWorkspace(root, '/etc'))
    await assert.rejects(insideWorkspace(root, 'missing'))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('runGitInspect reads this repository without a shell', async () => {
  const result = await runGitInspect({ args: ['status', '--short'] }, process.cwd())
  assert.equal(result.exitCode, 0)
  assert.equal(result.timedOut, false)
})
