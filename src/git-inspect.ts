/**
 * `git_inspect` — the planner's viewer for the repository state.
 *
 * The planner needs one thing `read` / `grep` / `glob` cannot give it: what the
 * working tree looks like right now (`git status`, `git diff`, `git log`).
 * This tool exposes exactly that and nothing else: a fixed git binary, a
 * subcommand whitelist, per-argument rejection of the flags that write files
 * or load helpers, and a hardened environment that closes the config seams git
 * uses to execute programs (`core.fsmonitor`, `core.hooksPath`, `diff.external`,
 * textconv). It spawns without a shell, so pipes, redirection, and `$()`
 * cannot appear at all.
 *
 * `grep` and `blame` are deliberately **not** whitelisted. Both accept the
 * `-O`/`--open-files-in-pager` helper (grep) or `--contents` (blame), and both
 * parse short-option clusters and abbreviated long options (`-nOprog`,
 * `--op=prog`, `--cont=file`), so a name-level and even a flag-level blacklist
 * stays a step behind. The planner has the `grep` tool, `read`, and
 * `git log -L`; nothing here needs to run another program.
 *
 * Opening `bash` instead would mean trusting a string-level command whitelist
 * (`git -c core.pager=…`, `rg --pre`, `find -exec`) — the classic escape face.
 */
import { spawn } from 'node:child_process'
import { access, realpath, stat } from 'node:fs/promises'
import { constants } from 'node:fs'
import { resolve, sep } from 'node:path'
import { defineTool } from '@deepseek-ai/dsh-tools'

export const GIT_INSPECT = 'git_inspect'

/** Subcommands that only read the repository. */
const READ_SUBCOMMANDS = new Set([
  'status', 'log', 'diff', 'show', 'rev-parse', 'ls-files', 'ls-tree',
  'describe', 'shortlog', 'cat-file', 'for-each-ref', 'whatchanged',
])

/** `git branch` only lists here: `-d/-m/-c` and positional args are work. */
const BRANCH_LISTING = /^(--list|--all|-a|--remotes|-r|--show-current|--contains|--merged|--no-merged|--verbose|-v|--format=|--sort=)/

/** Global/plumbing flags that write files, change config, or load a helper. */
const FORBIDDEN = [
  // `-c` / `-C` are git *global* options, and validation requires the
  // subcommand first, so they cannot arrive here; as subcommand arguments they
  // are ordinary (`git log -c` = combined diff), so they are not rejected.
  /^--config-env(=|$)/,
  /^--exec-path(=|$)/,
  /^--output(=|$)/,
  // `-O<tool>` and its long forms run a pager/helper: `git grep -Osh -c '…'`
  // executes a command. Match the attached form too (`-Oecho …`), and the
  // `--open-files-in-pager` abbreviation `--open-files`.
  /^-O/,
  /^--open/,
  /^--ext-diff$/,
  /^--textconv$/,
  // Read an arbitrary file instead of the repository's objects.
  /^--contents(=|$)/,
  /^--no-index$/,
  // ls-files: an exclude pattern file outside the repository.
  /^--exclude-from(=|$)/,
  /^--exclude-per-directory=/,
]

/** Arguments that name a path: a leading `/`, `~`, or a `..` segment escapes the repo. */
const OUTSIDE = /^(?:\/|~|\.\.(?:\/|$))|\/\.\.(?:\/|$)/

/** Subcommands whose diff machinery can be pointed at an external program. */
const DIFF_SUBCOMMANDS = new Set(['diff', 'log', 'show', 'whatchanged'])

/** `cat-file` stays on the two display modes. */
const CAT_FILE_OK = /^(-p|-t|--batch-check=)/

const GIT_BINARIES = ['/opt/homebrew/bin/git', '/usr/local/bin/git', '/usr/bin/git']

const MAX_OUTPUT = 64_000
const MAX_ERROR = 8_000
const DEFAULT_TIMEOUT = 15_000
const MAX_ARGS = 32

export interface GitInspectArgs {
  args: string[]
  cwd?: string
  timeoutMs?: number
}

export interface GitInspectResult {
  exitCode: number
  stdout: string
  stderr: string
  truncated: boolean
  timedOut: boolean
}

/** Validate the git arguments; returns a denial reason or undefined. */
export function validateGitArgs(args: readonly string[]): string | undefined {
  if (args.length === 0) return 'args must start with a git subcommand such as "status"'
  if (args.length > MAX_ARGS) return `args is limited to ${MAX_ARGS} elements`
  const sub = args[0] as string
  if (sub.startsWith('-')) return 'put the subcommand first (e.g. ["status", "--short"]); global flags are not accepted'
  if (sub === 'branch') {
    const bad = args.slice(1).find(arg => !BRANCH_LISTING.test(arg) && !arg.startsWith('--list'))
    if (bad !== undefined) return `"git branch ${bad}" mutates or filters positionally; only listing flags are allowed`
    return undefined
  }
  if (!READ_SUBCOMMANDS.has(sub)) {
    return `"git ${sub}" is not read-only. Read-only: ${[...READ_SUBCOMMANDS].join(', ')}, branch (listing)`
  }
  for (const arg of args) {
    const forbidden = FORBIDDEN.find(test => test.test(arg))
    if (forbidden !== undefined) return `"${arg}" writes files or loads configuration; not allowed`
  }
  for (const arg of args) {
    if (arg.startsWith('-')) continue
    if (OUTSIDE.test(arg)) {
      return `"${arg}" points outside the repository; path arguments must stay inside it`
    }
  }
  if (sub === 'cat-file') {
    const mode = args[1]
    if (mode === undefined || !CAT_FILE_OK.test(mode)) return 'git cat-file is limited to -p and -t'
  }
  return undefined
}

/** First git binary that exists; the model never chooses the executable. */
async function gitBinary(): Promise<string> {
  for (const candidate of GIT_BINARIES) {
    const ok = await access(candidate, constants.X_OK).then(() => true, () => false)
    if (ok) return candidate
  }
  throw new Error('no git binary found at /opt/homebrew/bin, /usr/local/bin, or /usr/bin')
}

/** Resolve `cwd` and require it to stay inside `root` (the workspace). */
export async function insideWorkspace(root: string, cwd: string | undefined): Promise<string> {
  const target = await realpath(resolve(root, cwd ?? '.')).catch(() => undefined)
  if (target === undefined) throw new Error(`cwd does not exist: ${resolve(root, cwd ?? '.')}`)
  const info = await stat(target).catch(() => undefined)
  if (info === undefined || !info.isDirectory()) throw new Error(`cwd is not a directory: ${target}`)
  const realRoot = await realpath(root).catch(() => root)
  if (target !== realRoot && !target.startsWith(realRoot + sep)) {
    throw new Error(`cwd must stay inside the workspace (${root})`)
  }
  return target
}

/** Run one validated git invocation with the hardened environment. */
export async function runGitInspect(args: GitInspectArgs, root: string): Promise<GitInspectResult> {
  const cwd = await insideWorkspace(root, args.cwd)
  const git = await gitBinary()
  const [sub, ...rest] = args.args
  const argv = [
    '-c', 'core.fsmonitor=',
    '-c', 'core.hooksPath=/dev/null',
    '-c', 'core.pager=cat',
    sub as string,
    // A repository can configure an external diff or a textconv helper; these
    // flags override that configuration for the commands that diff. (Setting
    // `-c diff.external=` here instead would make every `git diff` fail: the
    // empty program is still treated as configured.)
    ...(DIFF_SUBCOMMANDS.has(sub as string) ? ['--no-ext-diff', '--no-textconv'] : []),
    ...rest,
  ]
  const timeout = Math.min(args.timeoutMs ?? DEFAULT_TIMEOUT, DEFAULT_TIMEOUT)
  // A GIT_EXTERNAL_DIFF exported into the harness environment would run for
  // every diff; drop it (the flags above already cover the config seam).
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', GIT_PAGER: 'cat', PAGER: 'cat', NO_COLOR: '1' }
  delete env.GIT_EXTERNAL_DIFF
  return await new Promise<GitInspectResult>((resolveRun, rejectRun) => {
    const child = spawn(git, argv, {
      cwd,
      shell: false,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout,
      killSignal: 'SIGKILL',
    })
    let stdout = ''
    let stderr = ''
    let truncated = false
    const append = (chunk: Buffer, toStdout: boolean): void => {
      const limit = toStdout ? MAX_OUTPUT : MAX_ERROR
      if (toStdout) {
        if (stdout.length >= limit) { truncated = true; return }
        stdout += chunk.toString('utf8')
        if (stdout.length > limit) { stdout = stdout.slice(0, limit); truncated = true }
      } else {
        stderr = (stderr + chunk.toString('utf8')).slice(-MAX_ERROR)
      }
    }
    child.stdout.on('data', (chunk: Buffer) => append(chunk, true))
    child.stderr.on('data', (chunk: Buffer) => append(chunk, false))
    child.on('error', rejectRun)
    child.on('close', (code, signal) => {
      resolveRun({
        exitCode: code ?? -1,
        stdout,
        stderr,
        truncated,
        timedOut: signal === 'SIGKILL' && code === null,
      })
    })
  })
}

/** The tool definition; registered whenever the orchestrator is active. */
export const gitInspectTool = defineTool({
  name: GIT_INSPECT,
  description: 'Read the repository state with git (argv array, no shell): '
    + 'status, log, diff, show, rev-parse, ls-files, ls-tree, describe, shortlog, cat-file (-p/-t), for-each-ref, and branch listing. '
    + 'It cannot build, test, stage, commit, or change anything.',
  parameters: {
    args: {
      type: 'array',
      items: { type: 'string' },
      required: true,
      description: 'Git subcommand and arguments, e.g. ["diff", "--stat", "HEAD~3"] or ["status", "--short"]. No shell syntax.',
    },
    cwd: { type: 'string', description: 'Directory inside the workspace; defaults to the workspace root.' },
    timeoutMs: { type: 'number', description: `Timeout in ms (default and max ${DEFAULT_TIMEOUT}).` },
  },
  output: {
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        exitCode: { type: 'number', required: true },
        stdout: { type: 'string', required: true },
        stderr: { type: 'string', required: true },
        truncated: { type: 'boolean', required: true },
        timedOut: { type: 'boolean', required: true },
      },
    },
    render: (_args, { exitCode, stdout, stderr, truncated, timedOut }) => [{
      type: 'text',
      text: `${stdout}${stderr === '' ? '' : `\n[stderr]\n${stderr}`}`
        + `${truncated ? `\n… output truncated at ${MAX_OUTPUT} characters` : ''}`
        + `${timedOut ? '\n[timed out]' : ''}${exitCode === 0 ? '' : `\n[exit code: ${exitCode}]`}`,
    }],
  },
  execute: async (args, exec) => {
    const denial = validateGitArgs(args.args)
    if (denial !== undefined) throw new Error(`${GIT_INSPECT}: ${denial}`)
    const root = exec.agent?.session.header.cwd ?? process.cwd()
    return await runGitInspect(args, root)
  },
})
