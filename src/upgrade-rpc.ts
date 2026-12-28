/**
 * Host-side exact `/api` route behind the settings page's version chip: one
 * `check` action compares the installed version against npmjs `latest`, one
 * `run` action upgrades this package through the host plugin manager's
 * `updateBundle`. Mirrors quota-rpc's envelope handling and always answers a
 * structured envelope, never a thrown exception.
 *
 * The registry asks npmjs first: mirrors (npmmirror) lag hours behind, so "is
 * there an update" must be answered from the source of truth. The host may fall
 * back to its configured registries, but the upgrade asks for the target
 * version explicitly, so a lagging mirror can never satisfy it silently.
 *
 * Guards on `run`, in order: the target must be an exact semver strictly newer
 * than the installed version, the host must expose a plugin manager with
 * `updateBundle`, and only one upgrade may run at a time. The manager owns the
 * profile's pnpm, compatibility check, rollback and reload; its reply is
 * interpreted by the pure `interpretUpdateReply`.
 *
 * @module upgrade-rpc
 */
import { readFileSync } from 'node:fs'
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
/** Upgrade targets are exact versions (with optional prerelease/build suffix), never ranges or tags. */
const TARGET_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/
const UPDATE_STEPS = new Set(['check', 'remove', 'install'])

export type UpgradeLocale = 'zh' | 'en'
type UpdateStep = 'check' | 'remove' | 'install'

/** Every user-facing `run` message, in both interface languages. */
export const UPGRADE_MESSAGES = {
  invalid_target: {
    zh: '目标版本必须是比当前更新的精确版本号',
    en: 'The target must be an exact version newer than the installed one',
  },
  manager_missing: {
    zh: '当前宿主没有提供插件管理器，请到插件页升级',
    en: 'This host provides no plugin manager; upgrade from the Plugins page',
  },
  manager_no_update: {
    zh: '当前宿主的插件管理器不支持升级，请到插件页操作',
    en: "This host's plugin manager cannot upgrade; use the Plugins page",
  },
  in_progress: {
    zh: '升级正在进行中',
    en: 'An upgrade is already in progress',
  },
  host_rejected: {
    zh: '宿主拒绝了这次升级：{reason}',
    en: 'The host refused this upgrade: {reason}',
  },
  host_threw: {
    zh: '升级失败：{reason}',
    en: 'The upgrade failed: {reason}',
  },
  unrecognized: {
    zh: '升级失败：宿主返回了无法识别的结果',
    en: 'The upgrade failed: the host returned an unrecognized result',
  },
  unrecognized_value: {
    zh: '升级失败：宿主返回了无法识别的结果（{value}）',
    en: 'The upgrade failed: the host returned an unrecognized result ({value})',
  },
  cancelled: {
    zh: '升级被取消，插件可能已被停用。请到插件页检查后重试。',
    en: 'The upgrade was cancelled and the plugin may be disabled. Check the Plugins page and try again.',
  },
  remove_failed: {
    zh: '升级在停用旧版本时失败，插件已被停用。请到插件页重新启用或重新安装。原因：{reason}',
    en: 'The upgrade failed while disabling the old version, and the plugin is now disabled. Re-enable or reinstall it from the Plugins page. Reason: {reason}',
  },
  install_failed_restored: {
    zh: '安装新版本失败，已恢复到原版本。原因：{reason}',
    en: 'Installing the new version failed; the previous version was restored. Reason: {reason}',
  },
  install_failed_restored_restart: {
    zh: '安装新版本失败，已恢复到原版本，重启后生效。原因：{reason}',
    en: 'Installing the new version failed; the previous version was restored and takes effect after a restart. Reason: {reason}',
  },
  install_failed_unrecovered: {
    zh: '安装新版本失败，原版本也未能恢复。请到插件页重新安装。原因：{reason}',
    en: 'Installing the new version failed and the previous version could not be restored. Reinstall it from the Plugins page. Reason: {reason}',
  },
  install_failed: {
    zh: '安装新版本失败。原因：{reason}',
    en: 'Installing the new version failed. Reason: {reason}',
  },
} as const satisfies Record<string, { zh: string, en: string }>

export type UpgradeMessageKey = keyof typeof UPGRADE_MESSAGES

export function upgradeMessage(locale: UpgradeLocale | string | undefined, key: UpgradeMessageKey, params: Record<string, string> = {}): string {
  const template: string = UPGRADE_MESSAGES[key][locale === 'zh' ? 'zh' : 'en']
  return template.replace(/\{([a-z_]+)\}/g, (match, name: string) => params[name] ?? match)
}

const HOST_ERROR_TEXT: Record<string, { zh: string, en: string }> = {
  'incompatible-version': { zh: '与当前 dsh 版本不兼容', en: 'incompatible with the current dsh version' },
  'unsupported-platform': { zh: '不支持当前平台', en: 'not supported on this platform' },
  'not-bundle': { zh: '该版本不是可安装的插件包', en: 'that version is not an installable plugin bundle' },
  'invalid-spec': { zh: '该安装来源不支持升级', en: 'this install source cannot be upgraded' },
  'not-found': { zh: '版本不存在', en: 'version not found' },
  'operation-error': { zh: '查询或安装失败', en: 'the registry or install operation failed' },
}

/** What `check` answers: the installed version, npmjs latest, and the comparison. */
export interface UpgradeCheckReply {
  current: string
  latest: string
  updateAvailable: boolean
}

/** What `run` answers after a successful upgrade. */
export interface UpgradeRunReply {
  version: string
  application: 'applied' | 'restart-required'
  restartReason?: string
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

function exactVersionOf(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (!TARGET_PATTERN.test(trimmed) || versionOf(trimmed) === undefined) return undefined
  return trimmed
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
  get(name: string): unknown
  logger?: { warn?: (format: string, ...args: unknown[]) => void }
}

/** The host plugin manager slice `run` calls; kept structural to avoid a host type dependency. */
export interface PluginManagerLike {
  updateBundle(name: string, version: string, options?: { registry?: string }): Promise<unknown>
}

class UpgradeRpcError extends Error {
  readonly code: string
  readonly details?: Record<string, unknown>
  constructor(code: string, message: string, details?: Record<string, unknown>) {
    super(message)
    this.name = 'UpgradeRpcError'
    this.code = code
    this.details = details
  }
}

/**
 * The service behind the upgrade endpoint. Plain class (not a cordis
 * Service): the route registration owns the lifetime, and every ambient
 * dependency (fetch, manager lookup) arrives through the constructor so tests
 * can stub them. Never throws from `check`/`run` — failures surface as
 * UpgradeRpcError, which the route handler wraps into the error envelope.
 */
export class UpgradeService {
  /** One upgrade at a time, process-wide. */
  private running = false

  constructor(
    private readonly ctx: UpgradeContext,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly moduleUrl: string = import.meta.url,
    private readonly managerOf: () => unknown = () => ctx.get('pluginManager'),
    private readonly options: { checkTimeoutMs?: number } = {},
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

  /** Guarded upgrade of this package through the host plugin manager. */
  async run(target: string, locale: UpgradeLocale = 'en'): Promise<UpgradeRunReply> {
    const lang: UpgradeLocale = locale === 'zh' ? 'zh' : 'en'
    const version = exactVersionOf(target)
    const current = installedVersionOf(this.moduleUrl)
    if (version === undefined || current === '' || !isNewerVersion(version, current)) {
      throw new UpgradeRpcError('invalid_target', upgradeMessage(lang, 'invalid_target'))
    }
    let manager: unknown
    try {
      manager = this.managerOf()
    } catch {
      manager = undefined
    }
    if (manager === null || typeof manager !== 'object') {
      throw new UpgradeRpcError('host_manager_unavailable', upgradeMessage(lang, 'manager_missing'))
    }
    const updateBundle = (manager as Partial<PluginManagerLike>).updateBundle
    if (typeof updateBundle !== 'function') {
      throw new UpgradeRpcError('host_manager_unavailable', upgradeMessage(lang, 'manager_no_update'))
    }
    if (this.running) throw new UpgradeRpcError('upgrade_in_progress', upgradeMessage(lang, 'in_progress'))
    this.running = true
    try {
      let reply: unknown
      try {
        reply = await updateBundle.call(manager, PACKAGE_NAME, version, { registry: 'https://registry.npmjs.org' })
      } catch (error) {
        throw new UpgradeRpcError(
          'upgrade_failed',
          upgradeMessage(lang, 'host_threw', { reason: error instanceof Error ? error.message : String(error) }),
        )
      }
      return interpretUpdateReply(reply, version, lang)
    } finally {
      this.running = false
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

interface FailureReason {
  code?: string
  diagnostic?: string
  incompatible?: unknown[]
  platforms?: unknown[]
}

function failureOf(result: Record<string, unknown>): FailureReason {
  const error = isRecord(result.error) ? result.error : {}
  const failure: FailureReason = {}
  if (typeof error.code === 'string' && error.code !== '') failure.code = error.code
  if (typeof error.diagnostic === 'string' && error.diagnostic !== '') failure.diagnostic = error.diagnostic
  if (Array.isArray(error.incompatible)) failure.incompatible = error.incompatible
  if (Array.isArray(error.platforms)) failure.platforms = error.platforms
  return failure
}

function diagnosticCodesOf(diagnostic: string | undefined): string[] {
  if (diagnostic === undefined) return []
  const codes: string[] = []
  for (const match of diagnostic.matchAll(/\b(?:ERR_[A-Z0-9_]+|E\d{3})\b/g)) {
    if (!codes.includes(match[0])) codes.push(match[0])
    if (codes.length === 5) break
  }
  return codes
}

function withCodes(reason: string, codes: string[]): string {
  return codes.length === 0 ? reason : `${reason}（${codes.join(' ')}）`
}

function displayValue(value: unknown): string {
  if (typeof value === 'string') return value
  try {
    const json = JSON.stringify(value)
    return json === undefined ? String(value) : json
  } catch {
    return String(value)
  }
}

function hostErrorTextOf(code: string | undefined, locale: UpgradeLocale): string {
  const key = code ?? 'unknown'
  const known = HOST_ERROR_TEXT[key]
  if (known !== undefined) return known[locale]
  return locale === 'zh' ? `宿主错误 ${key}` : `host error ${key}`
}

function requirementTextOf(value: unknown, locale: UpgradeLocale): string {
  if (!isRecord(value)) return ''
  const separator = locale === 'zh' ? '；' : '; '
  return Object.entries(value)
    .filter(([, required]) => typeof required === 'string' && required !== '')
    .map(([key, required]) => `${key} ${String(required)}`)
    .join(separator)
}

function incompatibleTextOf(items: unknown[], locale: UpgradeLocale): string {
  const parts: string[] = []
  for (const item of items) {
    if (!isRecord(item) || typeof item.name !== 'string' || item.name === '') continue
    const version = typeof item.version === 'string' && item.version !== '' ? `@${item.version}` : ''
    const requirements = requirementTextOf(item.requirements, locale)
    const suffix = requirements === ''
      ? (locale === 'zh' ? ' 不满足当前 dsh 版本要求' : ' does not meet the current dsh version requirements')
      : (locale === 'zh' ? ` 不满足要求：${requirements}` : ` does not meet: ${requirements}`)
    parts.push(`${item.name}${version}${suffix}`)
  }
  return parts.join(locale === 'zh' ? '；' : '; ')
}

function platformsTextOf(items: unknown[], locale: UpgradeLocale): string {
  const platforms = items.filter((item): item is string => typeof item === 'string')
  if (platforms.length === 0) return ''
  return locale === 'zh'
    ? `仅支持以下平台：${platforms.join('、')}`
    : `Supported platforms: ${platforms.join(', ')}`
}

function checkReasonOf(failure: FailureReason, codes: string[], locale: UpgradeLocale): string {
  let reason = hostErrorTextOf(failure.code, locale)
  const separator = locale === 'zh' ? '：' : ': '
  const incompatible = failure.incompatible === undefined ? '' : incompatibleTextOf(failure.incompatible, locale)
  if (incompatible !== '') {
    reason = `${reason}${separator}${incompatible}`
  } else if (failure.platforms !== undefined) {
    const platforms = platformsTextOf(failure.platforms, locale)
    if (platforms !== '') reason = `${reason}${separator}${platforms}`
  }
  return withCodes(reason, codes)
}

function stepReasonOf(failure: FailureReason, codes: string[]): string {
  return withCodes(failure.code ?? 'unknown', codes)
}

function detailsOfFailure(step: UpdateStep, failure: FailureReason): Record<string, unknown> {
  const details: Record<string, unknown> = { step }
  if (failure.code !== undefined) details.code = failure.code
  return details
}

/**
 * Interpret one `PluginUpdateResult`: a pure mapping from the host's reply to
 * the reply the chip consumes, or an UpgradeRpcError describing which step
 * failed and what state the profile is left in.
 */
export function interpretUpdateReply(reply: unknown, target: string, locale: UpgradeLocale = 'en'): UpgradeRunReply {
  const lang: UpgradeLocale = locale === 'zh' ? 'zh' : 'en'
  try {
    if (!isRecord(reply) || !isRecord(reply.result) || typeof reply.step !== 'string' || !UPDATE_STEPS.has(reply.step)) {
      throw new UpgradeRpcError('upgrade_failed', upgradeMessage(lang, 'unrecognized'))
    }
    const step = reply.step as UpdateStep
    const result = reply.result
    const application = result.application
    if (application === 'applied' || application === 'restart-required') {
      if (step !== 'install') {
        throw new UpgradeRpcError('upgrade_failed', upgradeMessage(lang, 'unrecognized'))
      }
      const version = exactVersionOf(result.version) ?? exactVersionOf(target) ?? target
      const out: UpgradeRunReply = { version, application }
      if (application === 'restart-required' && typeof result.restartReason === 'string') {
        out.restartReason = result.restartReason
      }
      return out
    }
    if (application === 'failed') {
      const failure = failureOf(result)
      const codes = diagnosticCodesOf(failure.diagnostic)
      if (step === 'check') {
        const details = detailsOfFailure('check', failure)
        if (failure.incompatible !== undefined) details.incompatible = failure.incompatible
        if (failure.platforms !== undefined) {
          const platforms = failure.platforms.filter((item): item is string => typeof item === 'string')
          if (platforms.length > 0) details.platforms = platforms
        }
        if (codes.length > 0) details.codes = codes
        throw new UpgradeRpcError(
          'host_rejected',
          upgradeMessage(lang, 'host_rejected', { reason: checkReasonOf(failure, codes, lang) }),
          details,
        )
      }
      if (step === 'remove') {
        const details = detailsOfFailure('remove', failure)
        if (codes.length > 0) details.codes = codes
        throw new UpgradeRpcError(
          'upgrade_failed',
          upgradeMessage(lang, 'remove_failed', { reason: stepReasonOf(failure, codes) }),
          details,
        )
      }
      const reason = stepReasonOf(failure, codes)
      const restoreResult = isRecord(reply.restore) ? reply.restore : undefined
      let key: UpgradeMessageKey
      if (restoreResult === undefined) key = 'install_failed'
      else if (restoreResult.application === 'applied') key = 'install_failed_restored'
      else if (restoreResult.application === 'restart-required') key = 'install_failed_restored_restart'
      else key = 'install_failed_unrecovered'
      const details = detailsOfFailure('install', failure)
      if (codes.length > 0) details.codes = codes
      if (restoreResult !== undefined) {
        const restoreApplication = typeof restoreResult.application === 'string' && restoreResult.application !== ''
          ? restoreResult.application
          : 'unknown'
        const restoreSummary: Record<string, unknown> = { application: restoreApplication }
        const restoreError = isRecord(restoreResult.error) ? restoreResult.error : {}
        if (typeof restoreError.code === 'string' && restoreError.code !== '') restoreSummary.code = restoreError.code
        details.restore = restoreSummary
      }
      throw new UpgradeRpcError('upgrade_failed', upgradeMessage(lang, key, { reason }), details)
    }
    if (application === 'cancelled') {
      const failure = failureOf(result)
      throw new UpgradeRpcError('upgrade_cancelled', upgradeMessage(lang, 'cancelled'), detailsOfFailure(step, failure))
    }
    const value = displayValue(application).slice(0, 80)
    throw new UpgradeRpcError('upgrade_failed', upgradeMessage(lang, 'unrecognized_value', { value }))
  } catch (error) {
    if (error instanceof UpgradeRpcError) throw error
    throw new UpgradeRpcError('upgrade_failed', upgradeMessage(lang, 'unrecognized'))
  }
}

function distTagLatestOf(tags: unknown): string {
  if (tags === null || typeof tags !== 'object') return ''
  const latest = (tags as Record<string, unknown>).latest
  return typeof latest === 'string' ? latest : ''
}

/** `{action:'check'}` or `{action:'run', target:'<semver>', locale?:'zh'|'en'}`, nothing else. */
function actionOfPayload(payload: unknown): { action: 'check' } | { action: 'run'; target: string; locale: UpgradeLocale } {
  if (!isRecord(payload)) throw new UpgradeRpcError('invalid_input', 'payload must be an object')
  for (const key of Object.keys(payload)) {
    if (key !== 'action' && key !== 'target' && key !== 'locale') {
      throw new UpgradeRpcError('invalid_input', `unknown parameter: ${key}`)
    }
  }
  if (payload.action === 'check' && payload.target === undefined) return { action: 'check' }
  if (payload.action === 'run') {
    if (typeof payload.target !== 'string' || payload.target.trim() === '') {
      throw new UpgradeRpcError('invalid_input', 'run needs a target version')
    }
    return { action: 'run', target: payload.target.trim(), locale: payload.locale === 'zh' ? 'zh' : 'en' }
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
        const value = action.action === 'check' ? await service.check() : await service.run(action.target, action.locale)
        return Response.json({ type: 'server-response', rpcId, result: { ok: true, value } })
      } catch (error) {
        const errorRecord = isRecord(error) ? error : undefined
        const code = errorRecord !== undefined && typeof errorRecord.code === 'string' ? errorRecord.code : 'io_error'
        const message = error instanceof Error ? error.message : String(error)
        const details = errorRecord !== undefined && isRecord(errorRecord.details) ? errorRecord.details : {}
        return Response.json({
          type: 'server-response',
          rpcId,
          result: { ok: false, error: { code, message, details } },
        })
      }
    },
  })
}
