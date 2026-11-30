import { test } from 'node:test'
import assert from 'node:assert/strict'
import { access, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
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
    ['rev-parse', '--show-toplevel'],
    ['log', '-C', '--oneline', '-5'],
    ['diff', '--find-copies', 'HEAD~3'],
    ['ls-files', '--exclude-standard'],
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
    ['grep', '-n', 'planner'],
    ['grep', '-nOsh', 'hello'],
    ['grep', '--op=/tmp/helper', 'hello'],
    ['grep', '--open-files=touch marker', 'hello'],
    ['grep', '--no-idx', 'hello'],
    ['blame', 'a.txt'],
    ['blame', '--cont=/etc/hosts', 'a.txt'],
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

test('the pager seam is closed in its attached and abbreviated forms', () => {
  for (const args of [
    ['grep', '-Oecho pwned > marker #', 'hello'],
    ['grep', '--open-files-in-pager=touch marker', 'hello'],
    ['grep', '--open-files=touch marker', 'hello'],
    ['grep', '-nO/tmp/helper', 'hello'],
    ['grep', '-iOtouch PWNED;', 'hello'],
    ['grep', '--op=/tmp/helper', 'hello'],
    ['log', '-O/tmp/helper'],
  ]) {
    assert.notEqual(validateGitArgs(args), undefined, `${args.join(' ')} must be denied`)
  }
})

test('arguments that read outside the repository are rejected', () => {
  for (const args of [
    ['diff', '--no-index', '../outside', 'a.txt'],
    ['show', '/etc/hosts'],
    ['log', '../../etc'],
    ['status', '--', 'src/../../outside'],
    ['diff', '--no-index', 'a', 'b'],
  ]) {
    assert.notEqual(validateGitArgs(args), undefined, `${args.join(' ')} must be denied`)
  }
  // A revision range is not a path and stays legal.
  ok(['log', '--oneline', 'v1..v2'])
  ok(['log', '--grep', 'v1..v2'])
})

test('a plain diff still works on a dirty tree (no empty diff.external)', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orch-git-'))
  try {
    const run = async (...args: string[]): Promise<void> => {
      const child = spawn('git', args, { cwd: root, stdio: 'ignore' })
      await new Promise<void>((resolve, reject) => {
        child.on('exit', code => (code === 0 ? resolve() : reject(new Error(`git ${args.join(' ')}: ${code}`))))
      })
    }
    await run('init', '-q')
    await writeFile(join(root, 'a.txt'), 'one\n')
    await run('add', 'a.txt')
    await run('-c', 'user.email=a@b', '-c', 'user.name=a', 'commit', '-qm', 'init')
    await writeFile(join(root, 'a.txt'), 'one\ntwo\n')
    const diff = await runGitInspect({ args: ['diff'] }, root)
    assert.equal(diff.exitCode, 0, diff.stderr)
    assert.match(diff.stdout, /\+two/)
    // A repository that configures an external diff must not run it.
    await run('config', 'diff.external', 'touch /tmp/orch-git-pwned')
    await rm('/tmp/orch-git-pwned', { force: true })
    const guarded = await runGitInspect({ args: ['diff'] }, root)
    assert.equal(guarded.exitCode, 0, guarded.stderr)
    await assert.rejects(access('/tmp/orch-git-pwned'))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
