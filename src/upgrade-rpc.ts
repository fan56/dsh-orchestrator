/**
 * Host-side exact `/api` route behind the settings page's version chip: one
 * `check` action compares the installed version against npmjs `latest`, one
 * `run` action upgrades this package's pin inside the profile directory with
 * pnpm. Mirrors quota-rpc's envelope handling and always answers a structured
 * envelope, never a thrown exception.
 *
 * The registry is pinned to registry.npmjs.org on purpose: mirrors (npmmirror)
 * lag hours behind, so "is there an update" must be answered from the source
 * of truth. The upgrade itself pins the target version explicitly, so a lagging
 * mirror can never satisfy it silently.
 *
 * Guards on `run`, in order: a profile directory must exist, its
 * `node_modules/.modules.yaml` must say the tree was laid out by pnpm@10.33.0
 * (a different pnpm major would rewrite the whole node_modules layout), the
 * pnpm binary resolves from PNPM_PATH → /opt/homebrew/bin/pnpm → PATH, the
 * target must be a valid semver strictly newer than the installed version, and
 * only one upgrade may run at a time.
 *
 * @module upgrade-rpc
 */
import { existsSync, readFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import type {} from '@deepseek-ai/dsh-client-connection'
import type { Context } from '@deepseek-ai/cordis'
import { parseClientRequest } from './quota-rpc.js'

/** Exact path of the upgrade endpoint. */
export const UPGRADE_API_PATH = '/api/dsh-orchestrator/upgrade'
/** Envelope `method`: the path without the `/api/` prefix. */
const METHOD = UPGRADE_API_PATH.slice('/api/'.length)

/** This package's own name; the chip checks and upgrades exactly this package. */
const PACKAGE_NAME = '@aiwayds/dsh-orchestrator'
/** dist-tags is a tiny stable document; the full packument is megabytes. */
const DIST_TAGS_URL = 'https://registry.npmjs.org/-/package/@aiwayds%2fdsh-orchestrator/dist-tags'
const CHECK_TIMEOUT_MS = 8000
const RUN_TIMEOUT_MS = 10 * 60 * 1000
/** The node_modules layout this profile's tree was installed with; a mismatch refuses the run. */
const EXPECTED_PACKAGE_MANAGER = 'pnpm@10.33.0'
/** Upgrade targets are exact versions (with optional prerelease/build suffix), never ranges or tags. */
const TARGET_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/
const FALLBACK_PNPM_PATH = '/opt/homebrew/bin/pnpm'
const STDERR_TAIL_CHARS = 400

/** What `check` answers: the installed version, npmjs latest, and the comparison. */
export interface UpgradeCheckReply {
  current: string
  latest: string
  updateAvailable: boolean
}

/** What `run` answers after a successful upgrade. */
export interface UpgradeRunReply {
  version: string
}

/**
 * Numeric-triple semver comparison: every numeric part must be greater; on an
 * equal triple a prerelease ranks below the release, and two prereleases
 * compare by dot-separated identifiers (numeric ones numerically and below
 * alphanumeric ones). Malformed input is never "newer".
 */
export function isNewerVersion(candidate: string, installed: string): boolean {
  const a = versionOf(candidate)
  const b = versionOf(installed)
  if (a === undefined || b === undefined) return false
  for (let i = 0; i < 3; i += 1) {
    if (a.nums[i] !== b.nums[i]) return a.nums[i] > b.nums[i]
  }
  if (a.pre === undefined && b.pre === undefined) return false
  if (a.pre === undefined) return true
  if (b.pre === undefined) return false
  const idsA = a.pre.split('.')
  const idsB = b.pre.split('.')
  for (let i = 0; i < Math.max(idsA.length, idsB.length); i += 1) {
    const x = idsA[i]
    const y = idsB[i]
    if (x === undefined) return true
    if (y === undefined) return false
    const xNumeric = /^\d+$/.test(x)
    const yNumeric = /^\d+$/.test(y)
    if (xNumeric && yNumeric) {
      const delta = Number(x) - Number(y)
      if (delta !== 0) return delta > 0
      continue
    }
    if (xNumeric !== yNumeric) return xNumeric
    if (x !== y) return x > y
  }
  return false
}

interface ParsedVersion {
  nums: [number, number, number]
  pre?: string
}

function versionOf(value: string): ParsedVersion | undefined {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z][0-9A-Za-z.-]*))?(?:\+[0-9A-Za-z.-]+)?$/.exec(value.trim())
  if (match === null) return undefined
  return { nums: [Number(match[1]), Number(match[2]), Number(match[3])], pre: match[4] }
}

/** This package's installed version, read from the package.json one level above lib/. */
export function installedVersionOf(moduleUrl: string): string {
  try {
    const raw = readFileSync(fileURLToPath(new URL('../package.json', moduleUrl)), 'utf8')
    const parsed = JSON.parse(raw) as { version?: unknown }
    return typeof parsed.version === 'string' ? parsed.version : ''
  } catch {
    return ''
  }
}

/** The context slice this module reads; every service is optional. */
export interface UpgradeContext {
  get(name: 'profileContext'): { dir?: unknown } | undefined
  get(name: string): unknown
  logger?: { warn?: (format: string, ...args: unknown[]) => void }
}

/** Minimal spawn result the service drains; matches child_process.SpawnProcess closely enough to stub. */
export interface SpawnedProcess {
  stdout: { on(event: 'data', listener: (chunk: Buffer | string) => void): void }
  stderr: { on(event: 'data', listener: (chunk: Buffer | string) => void): void }
  once(event: 'error', listener: (error: Error) => void): void
  on(event: 'close', listener: (code: number | null, signal: NodeJS.Signals | null) => void): void
  kill(signal?: NodeJS.Signals | number): boolean
}

export type SpawnLike = (command: string, args: readonly string[], options: { cwd: string }) => SpawnedProcess

class UpgradeRpcError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'UpgradeRpcError'
    this.code = code
  }
}

/**
 * The service behind the upgrade endpoint. Plain class (not a cordis
 * Service): the route registration owns the lifetime, and every ambient
 * dependency (fetch, spawn, existsSync) arrives through the constructor so
 * tests can stub them. Never throws from `check`/`run` — failures surface as
 * UpgradeRpcError, which the route handler wraps into the error envelope.
 */
export class UpgradeService {
  /** One upgrade at a time, process-wide. */
  private running = false

  constructor(
    private readonly ctx: UpgradeContext,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly spawnImpl: SpawnLike = spawn as unknown as SpawnLike,
    private readonly existsImpl: (path: string) => boolean = existsSync,
    private readonly env: NodeJS.ProcessEnv = process.env,
    private readonly moduleUrl: string = import.meta.url,
    private readonly options: { checkTimeoutMs?: number; runTimeoutMs?: number } = {},
  ) {}

  /** Compare the installed version with npmjs `latest`. Throws on network failure. */
  async check(): Promise<UpgradeCheckReply> {
    const current = installedVersionOf(this.moduleUrl)
    if (current === '') throw new UpgradeRpcError('io_error', 'cannot read the installed package version')
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.options.checkTimeoutMs ?? CHECK_TIMEOUT_MS)
    let tags: unknown
    try {
      const response = await this.fetchImpl(DIST_TAGS_URL, { signal: controller.signal, redirect: 'error' })
      if (!response.ok) throw new UpgradeRpcError('upstream_error', `registry answered ${response.status}`)
      try {
        tags = await response.json()
      } catch {
        throw new UpgradeRpcError('upstream_error', 'registry body is not JSON')
      }
    } catch (error) {
      if (error instanceof UpgradeRpcError) throw error
      throw new UpgradeRpcError('upstream_unavailable', error instanceof Error ? error.message : String(error))
    } finally {
      clearTimeout(timer)
    }
    const latest = distTagLatestOf(tags)
    if (latest === '') throw new UpgradeRpcError('upstream_error', 'registry reply has no latest dist-tag')
    return { current, latest, updateAvailable: isNewerVersion(latest, current) }
  }

  /** Guarded upgrade of this package inside the profile directory. */
  async run(target: string): Promise<UpgradeRunReply> {
    const version = versionOf(target) === undefined ? undefined : target.trim()
    if (version === undefined || !TARGET_PATTERN.test(version)) {
      throw new UpgradeRpcError('invalid_target', `target must be an exact semver, got ${JSON.stringify(target)}`)
    }
    const current = installedVersionOf(this.moduleUrl)
    if (current === '' || !isNewerVersion(version, current)) {
      throw new UpgradeRpcError('invalid_target', `target ${version} is not newer than the installed ${current}`)
    }
    const profileDir = profileDirOf(this.ctx)
    if (profileDir === undefined) throw new UpgradeRpcError('no_profile', 'no profileContext directory')
    const modulesYaml = `${profileDir}/node_modules/.modules.yaml`
    if (!this.existsImpl(modulesYaml)) {
      throw new UpgradeRpcError('not_pnpm_profile', `${modulesYaml} is missing; the profile was not laid out by pnpm`)
    }
    let packageManager = ''
    try {
      packageManager = packageManagerOf(readFileSync(modulesYaml, 'utf8'))
    } catch {
      throw new UpgradeRpcError('not_pnpm_profile', `${modulesYaml} is unreadable`)
    }
    if (packageManager !== EXPECTED_PACKAGE_MANAGER) {
      throw new UpgradeRpcError('package_manager_mismatch', `profile expects ${packageManager || 'an unknown package manager'}, this upgrade requires ${EXPECTED_PACKAGE_MANAGER}`)
    }
    const pnpm = resolvePnpmCommand(this.env, this.existsImpl)
    if (this.running) throw new UpgradeRpcError('upgrade_in_progress', 'an upgrade is already running')
    this.running = true
    try {
      const code = await this.execPnpm(pnpm, version, profileDir)
      if (code !== 0) {
        throw new UpgradeRpcError('upgrade_failed', `pnpm exited with ${code === null ? 'no code' : `code ${code}`}`)
      }
      const installed = readInstalledVersion(profileDir)
      if (installed === '') throw new UpgradeRpcError('upgrade_failed', 'pnpm succeeded but the installed package is unreadable')
      if (installed !== version) throw new UpgradeRpcError('verify_failed', `pnpm installed ${installed}, expected ${version}`)
      return { version: installed }
    } finally {
      this.running = false
    }
  }

  /** Spawn pnpm add and settle with the exit code; 10 minutes, then SIGTERM. */
  private execPnpm(pnpm: string, version: string, profileDir: string): Promise<number | null> {
    return new Promise((resolve, reject) => {
      const child = this.spawnImpl(pnpm, ['add', `${PACKAGE_NAME}@${version}`, '--registry=https://registry.npmjs.org'], { cwd: profileDir })
      let stderrTail = ''
      // NOT unref'd: the timer must stay referenced until the close event or
      // the timeout settles the promise (node:test fails a pending loop).
      const timer = setTimeout(() => {
        child.kill('SIGTERM')
        reject(new UpgradeRpcError('upgrade_timeout', 'pnpm did not finish within the time budget'))
      }, this.options.runTimeoutMs ?? RUN_TIMEOUT_MS)
      child.stdout.on('data', () => { /* drained; the reply carries no output */ })
      child.stderr.on('data', (chunk) => {
        stderrTail = `${stderrTail}${String(chunk)}`.slice(-STDERR_TAIL_CHARS)
      })
      child.once('error', (error) => {
        clearTimeout(timer)
        reject(new UpgradeRpcError('upgrade_failed', error.message))
      })
      child.on('close', (code) => {
        clearTimeout(timer)
        if (code === 0) resolve(code)
        else reject(new UpgradeRpcError('upgrade_failed', `pnpm failed: ${stderrTail !== '' ? stderrTail : `exit ${code === null ? 'unknown' : code}`}`))
      })
    })
  }
}

/** `{ "packageManager": "pnpm@10.33.0" }` out of .modules.yaml's JSON-flavoured text. */
export function packageManagerOf(text: string): string {
  const match = /"packageManager"\s*:\s*"([^"]+)"/.exec(text)
  return match === null ? '' : match[1]
}

/** PNPM_PATH → /opt/homebrew/bin/pnpm → bare `pnpm` (resolved by spawn over PATH). */
export function resolvePnpmCommand(env: NodeJS.ProcessEnv = process.env, exists: (path: string) => boolean = existsSync): string {
  const override = typeof env.PNPM_PATH === 'string' ? env.PNPM_PATH.trim() : ''
  if (override !== '') return override
  if (exists(FALLBACK_PNPM_PATH)) return FALLBACK_PNPM_PATH
  return 'pnpm'
}

function profileDirOf(ctx: UpgradeContext): string | undefined {
  const profile = ctx.get('profileContext')
  return profile !== undefined && typeof profile.dir === 'string' && profile.dir !== '' ? profile.dir : undefined
}

function distTagLatestOf(tags: unknown): string {
  if (tags === null || typeof tags !== 'object') return ''
  const latest = (tags as Record<string, unknown>).latest
  return typeof latest === 'string' ? latest : ''
}

function readInstalledVersion(profileDir: string): string {
  try {
    const raw = readFileSync(`${profileDir}/node_modules/${PACKAGE_NAME}/package.json`, 'utf8')
    const parsed = JSON.parse(raw) as { version?: unknown }
    return typeof parsed.version === 'string' ? parsed.version : ''
  } catch {
    return ''
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** `{action:'check'}` or `{action:'run', target:'<semver>'}`, nothing else. */
function actionOfPayload(payload: unknown): { action: 'check' } | { action: 'run'; target: string } {
  if (!isRecord(payload)) throw new UpgradeRpcError('invalid_input', 'payload must be an object')
  for (const key of Object.keys(payload)) {
    if (key !== 'action' && key !== 'target') throw new UpgradeRpcError('invalid_input', `unknown parameter: ${key}`)
  }
  if (payload.action === 'check' && payload.target === undefined) return { action: 'check' }
  if (payload.action === 'run') {
    if (typeof payload.target !== 'string' || payload.target.trim() === '') {
      throw new UpgradeRpcError('invalid_input', 'run needs a target version')
    }
    return { action: 'run', target: payload.target.trim() }
  }
  throw new UpgradeRpcError('invalid_input', 'action must be "check" or "run"')
}

/**
 * Register the upgrade route. Fired through `ctx.inject(['connection'])` in
 * index.ts. A seam-less context skips registration; every failure inside the
 * handler answers as a structured error envelope instead of throwing.
 */
export function registerUpgradeRpc(ctx: Context, service: UpgradeService): void {
  const connection = (ctx as unknown as { connection?: { fetch?: { register?: unknown } } }).connection
  const register = (connection?.fetch as { register?: (route: unknown) => void } | undefined)?.register
  if (typeof register !== 'function') return
  register.call(connection?.fetch, {
    path: UPGRADE_API_PATH,
    methods: ['POST'],
    requestBody: 'buffered',
    async fetch(request: Request): Promise<Response> {
      if (request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() !== 'application/json') {
        return Response.json({ error: 'unsupported_media_type' }, { status: 415 })
      }
      let raw: unknown
      try {
        raw = await request.json()
      } catch {
        return Response.json({ error: 'invalid_json' }, { status: 400 })
      }
      let rpcId = isRecord(raw) && typeof raw.rpcId === 'string' ? raw.rpcId : undefined
      try {
        const envelope = await parseClientRequest(raw, METHOD)
        if (!envelope.success || envelope.data.method !== METHOD) {
          return Response.json({ error: 'invalid_rpc_envelope' }, { status: 400 })
        }
        rpcId = envelope.data.rpcId
        request.signal.throwIfAborted()
        const action = actionOfPayload(envelope.data.payload)
        const value = action.action === 'check' ? await service.check() : await service.run(action.target)
        return Response.json({ type: 'server-response', rpcId, result: { ok: true, value } })
      } catch (error) {
        const code = error instanceof UpgradeRpcError ? error.code : 'io_error'
        const message = error instanceof Error ? error.message : String(error)
        return Response.json({
          type: 'server-response',
          rpcId,
          result: { ok: false, error: { code, message, details: {} } },
        })
      }
    },
  })
}
