/**
 * The upgrade endpoint behind the settings page's version chip: envelope
 * validation, the check action against npmjs dist-tags, the run guard chain
 * (exact newer target, host plugin manager availability, in-flight dedup),
 * interpretation of the host manager's update reply, and the version
 * comparator. Mirrors quota-rpc.test.ts's harness — the route is driven
 * through a registered handler, never over the network.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  UPGRADE_API_PATH,
  UPGRADE_MESSAGES,
  UpgradeService,
  isNewerVersion,
  interpretUpdateReply,
  upgradeMessage,
  registerUpgradeRpc,
  installedVersionOf,
  type UpgradeLocale,
  type UpgradeMessageKey,
} from '../upgrade-rpc.js'

// The compiled artifact of this test lives at lib/test/upgrade-rpc.test.js;
// `../index.js` from there is lib/index.js, whose parent is the real
// package.json — exactly the module shape installedVersionOf() expects in
// production (a lib/ file).
const MODULE_URL = new URL('../index.js', import.meta.url).href
const PACKAGE_NAME = '@aiwayds/dsh-orchestrator'

interface ServiceOptions {
  fetch?: typeof fetch
  moduleUrl?: string
  managerOf?: () => unknown
  options?: { checkTimeoutMs?: number }
}

/** A service whose ambient dependencies are all stubs; fetch throws by default. */
function service(ctx: unknown, stubs: ServiceOptions = {}): UpgradeService {
  const fetchImpl = stubs.fetch ?? ((async () => { throw new Error('network disabled in test') }) as unknown as typeof fetch)
  return new UpgradeService(
    ctx as ConstructorParameters<typeof UpgradeService>[0],
    fetchImpl,
    stubs.moduleUrl ?? MODULE_URL,
    stubs.managerOf ?? (() => undefined),
    stubs.options ?? {},
  )
}

/** A context exposing no services; tests inject the manager through managerOf. */
function ctxOf(): { get(name: string): unknown } {
  return { get: () => undefined }
}

interface UpdateReply {
  from?: string
  to?: string
  step?: unknown
  result?: unknown
  restore?: unknown
}

const appliedReply = (version = '9.9.9'): UpdateReply => ({
  from: '1.18.0',
  to: version,
  step: 'install',
  result: { changed: true, application: 'applied', stage: 'install', target: PACKAGE_NAME, version },
})

/** A manager whose updateBundle resolves with the given reply and records calls. */
function fakeManager(reply: unknown): { manager: { updateBundle: (name: string, version: string, options?: unknown) => Promise<unknown> }, calls: unknown[][] } {
  const calls: unknown[][] = []
  return {
    calls,
    manager: {
      updateBundle: async (name: string, version: string, options?: unknown) => {
        calls.push([name, version, options])
        return reply
      },
    },
  }
}

type Handler = (request: Request) => Promise<Response>

function registeredHandler(svc: UpgradeService): Handler {
  let handler: Handler | undefined
  const ctx = { connection: { fetch: { register: (route: { fetch: Handler }) => { handler = route.fetch } } } }
  registerUpgradeRpc(ctx as unknown as Parameters<typeof registerUpgradeRpc>[0], svc)
  assert.ok(handler, 'route must be registered when connection.fetch.register exists')
  return handler
}

const envelope = (payload: unknown, method = 'dsh-orchestrator/upgrade', rpcId = 'r1') =>
  JSON.stringify({ type: 'client-request', rpcId, method, payload })
const post = (handler: Handler, body: string, contentType = 'application/json') =>
  handler(new Request(`http://x${UPGRADE_API_PATH}`, { method: 'POST', body, headers: { 'content-type': contentType } }))
const jsonReply = (value: unknown) => new Response(JSON.stringify(value), { status: 200, headers: { 'content-type': 'application/json' } })
interface ErrorEnvelope {
  result: { ok: boolean, error?: { code: string, message: string, details: Record<string, unknown> } }
}
type ErrorPayload = NonNullable<ErrorEnvelope['result']['error']>
const errorEnvelopeOf = async (handler: Handler, payload: unknown): Promise<ErrorPayload> => {
  const json = await (await post(handler, envelope(payload))).json() as ErrorEnvelope
  assert.equal(json.result.ok, false)
  const error = json.result.error
  assert.ok(error, 'failure envelope must carry an error')
  return error
}
const errorCodeOf = async (handler: Handler, payload: unknown): Promise<string> => (await errorEnvelopeOf(handler, payload)).code

interface CaughtError {
  code: string
  message: string
  details: Record<string, unknown>
}

function caughtErrorOf(fn: () => unknown): CaughtError {
  try {
    fn()
  } catch (error) {
    const record = error as { code?: unknown, message?: unknown, details?: unknown }
    assert.equal(typeof record.code, 'string')
    assert.equal(typeof record.message, 'string')
    return {
      code: record.code as string,
      message: record.message as string,
      details: record.details !== null && typeof record.details === 'object'
        ? record.details as Record<string, unknown>
        : {},
    }
  }
  assert.fail('expected interpretUpdateReply to throw')
}

const interpretError = (reply: unknown, locale: UpgradeLocale = 'zh'): CaughtError =>
  caughtErrorOf(() => interpretUpdateReply(reply, '9.9.9', locale))

describe('upgrade-rpc: version comparison', () => {
  it('orders versions by numeric triple', () => {
    assert.equal(isNewerVersion('0.7.3', '0.7.2'), true)
    assert.equal(isNewerVersion('0.8.0', '0.7.2'), true)
    assert.equal(isNewerVersion('1.0.0', '0.7.2'), true)
    assert.equal(isNewerVersion('0.7.2', '0.7.2'), false)
    assert.equal(isNewerVersion('0.7.1', '0.7.2'), false)
    assert.equal(isNewerVersion('0.7.10', '0.7.9'), true, 'numeric, not lexicographic')
    assert.equal(isNewerVersion('0.10.0', '0.9.9'), true)
  })

  it('ranks a prerelease below the equal release and orders prerelease ids', () => {
    assert.equal(isNewerVersion('0.8.0-rc.1', '0.8.0'), false)
    assert.equal(isNewerVersion('0.8.0', '0.8.0-rc.1'), true)
    assert.equal(isNewerVersion('0.8.0-rc.2', '0.8.0-rc.1'), true)
    assert.equal(isNewerVersion('0.8.0-rc.1', '0.8.0-alpha.1'), true)
    assert.equal(isNewerVersion('0.8.0-alpha', '0.8.0'), false)
    assert.equal(isNewerVersion('0.8.0-beta.10', '0.8.0-beta.9'), true)
  })

  it('never treats malformed input as newer', () => {
    assert.equal(isNewerVersion('not-a-version', '0.7.2'), false)
    assert.equal(isNewerVersion('0.7.3', 'garbage'), false)
    assert.equal(isNewerVersion('', ''), false)
    assert.equal(isNewerVersion('01.2.3', '0.7.2'), false, 'leading zeros are invalid semver')
  })
})

describe('upgrade-rpc: pure helpers', () => {
  it('reads this package version from the package.json above lib/', () => {
    assert.match(installedVersionOf(MODULE_URL), /^\d+\.\d+\.\d+/)
    assert.equal(installedVersionOf('file:///nonexistent/path/x.js'), '')
  })

  it('interprets applied and restart-required replies and falls back to the target version', () => {
    assert.deepEqual(interpretUpdateReply(appliedReply('9.9.9'), '9.9.9'), { version: '9.9.9', application: 'applied' })
    assert.deepEqual(
      interpretUpdateReply({
        from: '1.18.0',
        to: '9.9.9',
        step: 'install',
        result: { application: 'restart-required', restartReason: 'no-hmr', version: '9.9.9' },
      }, '9.9.9'),
      { version: '9.9.9', application: 'restart-required', restartReason: 'no-hmr' },
    )
    assert.deepEqual(
      interpretUpdateReply({
        from: '1.18.0',
        to: '9.9.9',
        step: 'install',
        result: { application: 'applied', version: 'not-a-semver' },
      }, '9.9.9'),
      { version: '9.9.9', application: 'applied' },
    )
  })

})

describe('upgrade-rpc: message table', () => {
  it('has non-empty, distinct zh and en text for every key', () => {
    for (const [key, messages] of Object.entries(UPGRADE_MESSAGES)) {
      assert.ok(messages.zh.length > 0, `${key} zh must not be empty`)
      assert.ok(messages.en.length > 0, `${key} en must not be empty`)
      assert.notEqual(messages.zh, messages.en, `${key} zh and en must differ`)
    }
  })
})

describe('upgrade-rpc: interpretUpdateReply branches', () => {
  it('maps a check rejection with incompatible packages to host_rejected', () => {
    const incompatible = [{
      name: PACKAGE_NAME,
      version: '9.9.9',
      runtimeVersion: '1.18.0',
      requirements: { 'engines.dsh': '^2.0.0', '@deepseek-ai/dsh-core': '>=3' },
    }]
    const error = interpretError({
      step: 'check',
      result: { application: 'failed', error: { code: 'incompatible-version', incompatible } },
    })
    assert.equal(error.code, 'host_rejected')
    assert.deepEqual(error.details, { step: 'check', code: 'incompatible-version', incompatible })
    assert.equal(error.message, upgradeMessage('zh', 'host_rejected', {
      reason: `与当前 dsh 版本不兼容：${PACKAGE_NAME}@9.9.9 不满足要求：engines.dsh ^2.0.0；@deepseek-ai/dsh-core >=3`,
    }))

    const bare = interpretError({
      step: 'check',
      result: { application: 'failed', error: { code: 'incompatible-version', incompatible: [{ name: PACKAGE_NAME }] } },
    })
    assert.equal(bare.message, upgradeMessage('zh', 'host_rejected', {
      reason: `与当前 dsh 版本不兼容：${PACKAGE_NAME} 不满足当前 dsh 版本要求`,
    }))
  })

  it('extracts only error codes from a check diagnostic and keeps the raw text out', () => {
    const diagnostic = 'failed reading /Users/someone/.dsh/profile: E404 ERR_PNPM_META_FETCH_FAIL repeated E404'
    const error = interpretError({
      step: 'check',
      result: { application: 'failed', error: { code: 'operation-error', diagnostic } },
    })
    assert.equal(error.code, 'host_rejected')
    assert.deepEqual(error.details, {
      step: 'check',
      code: 'operation-error',
      codes: ['E404', 'ERR_PNPM_META_FETCH_FAIL'],
    })
    assert.equal(error.message, upgradeMessage('zh', 'host_rejected', {
      reason: '查询或安装失败（E404 ERR_PNPM_META_FETCH_FAIL）',
    }))
    assert.equal(error.message.includes(diagnostic), false)
    assert.equal(error.message.includes('/Users'), false)
    assert.equal(JSON.stringify(error.details).includes('/Users'), false)

    const many = interpretError({
      step: 'remove',
      result: {
        application: 'failed',
        error: { code: 'operation-error', diagnostic: 'ERR_A ERR_B ERR_C ERR_D ERR_E ERR_F ERR_A E404' },
      },
    })
    assert.deepEqual(many.details.codes, ['ERR_A', 'ERR_B', 'ERR_C', 'ERR_D', 'ERR_E'])
  })

  it('lists supported platforms when a check rejection names only platforms', () => {
    const error = interpretError({
      step: 'check',
      result: { application: 'failed', error: { code: 'unsupported-platform', platforms: ['darwin', 'linux'] } },
    })
    assert.equal(error.code, 'host_rejected')
    assert.deepEqual(error.details, { step: 'check', code: 'unsupported-platform', platforms: ['darwin', 'linux'] })
    assert.equal(error.message, upgradeMessage('zh', 'host_rejected', {
      reason: '不支持当前平台：仅支持以下平台：darwin、linux',
    }))
  })

  it('omits empty platforms from details and message', () => {
    const error = interpretError({
      step: 'check',
      result: { application: 'failed', error: { code: 'unsupported-platform', platforms: [] } },
    })
    assert.equal(error.code, 'host_rejected')
    assert.equal('platforms' in error.details, false)
    assert.deepEqual(error.details, { step: 'check', code: 'unsupported-platform' })
    assert.equal(error.message, upgradeMessage('zh', 'host_rejected', { reason: '不支持当前平台' }))
  })

  it('reports a remove-step failure as upgrade_failed and never leaks the diagnostic', () => {
    const diagnostic = 'pnpm remove failed at /Users/me/profile E404'
    const error = interpretError({
      step: 'remove',
      result: { application: 'failed', error: { code: 'operation-error', diagnostic } },
    })
    assert.equal(error.code, 'upgrade_failed')
    assert.deepEqual(error.details, { step: 'remove', code: 'operation-error', codes: ['E404'] })
    assert.equal(error.message, upgradeMessage('zh', 'remove_failed', { reason: 'operation-error（E404）' }))
    assert.equal(error.message.includes(diagnostic), false)
    assert.equal(error.message.includes('/Users'), false)
  })

  it('reports install-step failures with the restore outcome', () => {
    const cases: Array<{ restore?: unknown, key: UpgradeMessageKey, summary?: Record<string, unknown> }> = [
      { key: 'install_failed' },
      { restore: { application: 'applied', changed: true }, key: 'install_failed_restored', summary: { application: 'applied' } },
      {
        restore: { application: 'restart-required', error: { code: 'operation-error' } },
        key: 'install_failed_restored_restart',
        summary: { application: 'restart-required', code: 'operation-error' },
      },
      {
        restore: { application: 'failed', error: { code: 'operation-error' } },
        key: 'install_failed_unrecovered',
        summary: { application: 'failed', code: 'operation-error' },
      },
      {
        restore: { application: 'failed', error: { code: '' } },
        key: 'install_failed_unrecovered',
        summary: { application: 'failed' },
      },
      { restore: 'malformed', key: 'install_failed' },
      { restore: {}, key: 'install_failed_unrecovered', summary: { application: 'unknown' } },
    ]
    for (const { restore, key, summary } of cases) {
      const error = interpretError({
        step: 'install',
        result: { application: 'failed', error: { code: 'operation-error' } },
        ...(restore === undefined ? {} : { restore }),
      })
      assert.equal(error.code, 'upgrade_failed', key)
      const expectedDetails: Record<string, unknown> = { step: 'install', code: 'operation-error' }
      if (summary !== undefined) expectedDetails.restore = summary
      assert.deepEqual(error.details, expectedDetails, key)
      assert.equal(error.message, upgradeMessage('zh', key, { reason: 'operation-error' }), key)
    }
  })

  it('maps cancelled replies to upgrade_cancelled at remove and install steps', () => {
    for (const step of ['remove', 'install'] as const) {
      const error = interpretError({
        step,
        result: { application: 'cancelled', error: { code: 'operation-error' } },
      })
      assert.equal(error.code, 'upgrade_cancelled')
      assert.deepEqual(error.details, { step, code: 'operation-error' })
      assert.equal(error.message, upgradeMessage('zh', 'cancelled'))
    }
  })

  it('rejects overridden, unknown and missing application values with unrecognized_value', () => {
    const cases: Array<[unknown, string]> = [
      ['overridden', 'overridden'],
      [undefined, 'undefined'],
      [{ weird: true }, '{"weird":true}'],
      ['x'.repeat(100), 'x'.repeat(80)],
    ]
    for (const [application, value] of cases) {
      const error = interpretError({
        step: 'install',
        result: application === undefined ? {} : { application },
      })
      assert.equal(error.code, 'upgrade_failed')
      assert.deepEqual(error.details, {})
      assert.equal(error.message, upgradeMessage('zh', 'unrecognized_value', { value }))
    }
  })

  it('rejects malformed replies and non-install successes with unrecognized', () => {
    const cases: unknown[] = [
      { ok: true, value: { version: '9.9.9' } },
      null,
      'nope',
      { step: 'bogus', result: {} },
      { step: 'check', result: { application: 'applied', version: '9.9.9' } },
      { step: 'remove', result: { application: 'restart-required', version: '9.9.9' } },
    ]
    for (const reply of cases) {
      const error = interpretError(reply)
      assert.equal(error.code, 'upgrade_failed')
      assert.deepEqual(error.details, {})
      assert.equal(error.message, upgradeMessage('zh', 'unrecognized'))
    }
  })

  it('follows the requested locale for the same failure', () => {
    const reply = {
      step: 'remove',
      result: { application: 'failed', error: { code: 'operation-error' } },
    }
    const zh = interpretError(reply, 'zh')
    const en = interpretError(reply, 'en')
    assert.notEqual(zh.message, en.message)
    assert.equal(zh.message, upgradeMessage('zh', 'remove_failed', { reason: 'operation-error' }))
    assert.equal(en.message, upgradeMessage('en', 'remove_failed', { reason: 'operation-error' }))
  })
})

describe('upgrade-rpc: route envelope', () => {
  it('answers 415 for non-JSON content and 400 for bad JSON or a wrong method', async () => {
    const handler = registeredHandler(service(ctxOf()))
    assert.equal((await post(handler, envelope({ action: 'check' }), 'text/plain')).status, 415)
    assert.equal((await post(handler, '{not json')).status, 400)
    const wrong = await post(handler, envelope({ action: 'check' }, 'other/method'))
    assert.equal(wrong.status, 400)
    assert.equal((await wrong.json()).error, 'invalid_rpc_envelope')
  })

  it('rejects malformed action payloads with invalid_input on a 200 envelope', async () => {
    const handler = registeredHandler(service(ctxOf()))
    const cases: string[][] = [
      [JSON.stringify({ type: 'client-request', rpcId: 'r1', method: 'dsh-orchestrator/upgrade', payload: 'not an object' }), 'invalid_input'],
      [envelope({ action: 'check', extra: 1 }), 'invalid_input'],
      [envelope({ action: 'reinstall' }), 'invalid_input'],
      [envelope({ action: 'run' }), 'invalid_input'],
      [envelope({ action: 'run', target: '   ' }), 'invalid_input'],
    ]
    for (const [body, code] of cases) {
      const response = await post(handler, body)
      assert.equal(response.status, 200)
      const json = await response.json() as { type: string, rpcId: string, result: { ok: boolean, error: { code: string } } }
      assert.equal(json.type, 'server-response')
      assert.equal(json.rpcId, 'r1')
      assert.equal(json.result.ok, false)
      assert.equal(json.result.error.code, code)
    }
  })

  it('skips registration entirely on a context without connection.fetch.register', () => {
    registerUpgradeRpc({ get: () => undefined } as unknown as Parameters<typeof registerUpgradeRpc>[0], service(ctxOf()))
  })

  it('O15 preserves a thrown code and object details in the error envelope', async () => {
    const { manager } = fakeManager({
      step: 'check',
      result: {
        application: 'failed',
        error: {
          code: 'incompatible-version',
          incompatible: [{ name: PACKAGE_NAME, version: '9.9.9', runtimeVersion: '1.18.0', requirements: { 'engines.dsh': '^2.0.0' } }],
        },
      },
    })
    const handler = registeredHandler(service(ctxOf(), { managerOf: () => manager }))
    const error = await errorEnvelopeOf(handler, { action: 'run', target: '9.9.9' })
    assert.ok(error)
    assert.equal(error.code, 'host_rejected')
    assert.equal(error.details.step, 'check')
    assert.equal(error.details.code, 'incompatible-version')
    assert.deepEqual(error.details.incompatible, [
      { name: PACKAGE_NAME, version: '9.9.9', runtimeVersion: '1.18.0', requirements: { 'engines.dsh': '^2.0.0' } },
    ])
  })
})

describe('upgrade-rpc: check', () => {
  it('returns current/latest/updateAvailable from the dist-tags document', async () => {
    const handler = registeredHandler(service(ctxOf(), {
      fetch: (async () => jsonReply({ latest: '0.7.2', next: '0.8.0-rc.1' })) as unknown as typeof fetch,
    }))
    const response = await post(handler, envelope({ action: 'check' }))
    const json = await response.json() as { result: { ok: boolean, value: { current: string, latest: string, updateAvailable: boolean } } }
    assert.equal(json.result.ok, true)
    assert.match(json.result.value.current, /^\d+\.\d+\.\d+/)
    assert.equal(json.result.value.latest, '0.7.2')
    assert.equal(json.result.value.updateAvailable, false, 'npmjs latest == this checkout version in the real test run')
  })

  it('flags updateAvailable when the registry is strictly newer', async () => {
    const handler = registeredHandler(service(ctxOf(), {
      fetch: (async () => jsonReply({ latest: '9.9.9' })) as unknown as typeof fetch,
    }))
    const response = await post(handler, envelope({ action: 'check' }))
    const json = await response.json() as { result: { ok: boolean, value: { updateAvailable: boolean, latest: string } } }
    assert.equal(json.result.value.updateAvailable, true)
    assert.equal(json.result.value.latest, '9.9.9')
  })

  it('answers upstream errors as structured failure envelopes, never throws', async () => {
    const handler = registeredHandler(service(ctxOf(), {
      fetch: (async () => { throw new Error('offline') }) as unknown as typeof fetch,
    }))
    const json = await (await post(handler, envelope({ action: 'check' }))).json() as { result: { ok: boolean, error: { code: string, message: string } } }
    assert.equal(json.result.ok, false)
    assert.equal(json.result.error.code, 'upstream_unavailable')
    assert.match(json.result.error.message, /offline/)
  })

  it('maps a non-ok registry status to upstream_error', async () => {
    const handler = registeredHandler(service(ctxOf(), {
      fetch: (async () => new Response('nope', { status: 503 })) as unknown as typeof fetch,
    }))
    assert.equal((await (await post(handler, envelope({ action: 'check' }))).json() as { result: { error: { code: string } } }).result.error.code, 'upstream_error')
  })

  it('maps a broken registry body to upstream_error', async () => {
    const handler = registeredHandler(service(ctxOf(), {
      fetch: (async () => new Response('<html>not json</html>', { status: 200, headers: { 'content-type': 'text/html' } })) as unknown as typeof fetch,
    }))
    assert.equal((await (await post(handler, envelope({ action: 'check' }))).json() as { result: { error: { code: string } } }).result.error.code, 'upstream_error')
  })
})

describe('upgrade-rpc: run via host plugin manager', () => {
  it('O1 refuses with host_manager_unavailable when the host has no plugin manager', async () => {
    const lookups: Array<() => unknown> = [() => undefined, () => null, () => { throw new Error('not ready') }]
    for (const managerOf of lookups) {
      const handler = registeredHandler(service(ctxOf(), { managerOf }))
      const error = await errorEnvelopeOf(handler, { action: 'run', target: '9.9.9' })
      assert.ok(error)
      assert.equal(error.code, 'host_manager_unavailable')
      assert.equal(error.message, upgradeMessage('en', 'manager_missing'))
    }
  })

  it('O2 refuses with host_manager_unavailable when the manager has no updateBundle', async () => {
    const handler = registeredHandler(service(ctxOf(), { managerOf: () => ({}) }))
    const error = await errorEnvelopeOf(handler, { action: 'run', target: '9.9.9' })
    assert.ok(error)
    assert.equal(error.code, 'host_manager_unavailable')
    assert.equal(error.message, upgradeMessage('en', 'manager_no_update'))
  })

  it('passes the payload locale into run and normalizes invalid values to en', async () => {
    const seen: Array<string | undefined> = []
    const stub = {
      check: async () => ({ current: '1.0.0', latest: '1.0.0', updateAvailable: false }),
      run: async (_target: string, locale?: UpgradeLocale) => {
        seen.push(locale)
        return { version: '9.9.9', application: 'applied' }
      },
    }
    const handler = registeredHandler(stub as unknown as UpgradeService)
    await post(handler, envelope({ action: 'run', target: '9.9.9', locale: 'zh' }))
    await post(handler, envelope({ action: 'run', target: '9.9.9', locale: 'fr' }))
    await post(handler, envelope({ action: 'run', target: '9.9.9' }))
    assert.deepEqual(seen, ['zh', 'en', 'en'])
  })

  it('uses the payload locale for error messages and defaults missing or invalid ones to en', async () => {
    const { manager } = fakeManager({
      step: 'remove',
      result: { application: 'failed', error: { code: 'operation-error' } },
    })
    const handler = registeredHandler(service(ctxOf(), { managerOf: () => manager }))
    const zhError = await errorEnvelopeOf(handler, { action: 'run', target: '9.9.9', locale: 'zh' })
    assert.equal(zhError.message, upgradeMessage('zh', 'remove_failed', { reason: 'operation-error' }))
    const missingLocale = await errorEnvelopeOf(handler, { action: 'run', target: '9.9.9' })
    assert.equal(missingLocale.message, upgradeMessage('en', 'remove_failed', { reason: 'operation-error' }))
    const invalidLocale = await errorEnvelopeOf(handler, { action: 'run', target: '9.9.9', locale: 'fr' })
    assert.equal(invalidLocale.message, upgradeMessage('en', 'remove_failed', { reason: 'operation-error' }))
    const enError = await errorEnvelopeOf(handler, { action: 'run', target: '9.9.9', locale: 'en' })
    assert.equal(enError.message, upgradeMessage('en', 'remove_failed', { reason: 'operation-error' }))
    assert.notEqual(zhError.message, missingLocale.message)
  })

  it('O7 maps updateBundle rejections and synchronous throws to upgrade_failed with host_threw', async () => {
    const rejecting = registeredHandler(service(ctxOf(), {
      managerOf: () => ({ updateBundle: async () => { throw new Error('profile lock timed out') } }),
    }))
    const rejected = await errorEnvelopeOf(rejecting, { action: 'run', target: '9.9.9' })
    assert.ok(rejected)
    assert.equal(rejected.code, 'upgrade_failed')
    assert.equal(rejected.message, upgradeMessage('en', 'host_threw', { reason: 'profile lock timed out' }))

    const throwing = registeredHandler(service(ctxOf(), {
      managerOf: () => ({ updateBundle: () => { throw 'manager disposed' } }),
    }))
    const thrown = await errorEnvelopeOf(throwing, { action: 'run', target: '9.9.9' })
    assert.ok(thrown)
    assert.equal(thrown.code, 'upgrade_failed')
    assert.equal(thrown.message, upgradeMessage('en', 'host_threw', { reason: 'manager disposed' }))

    const localized = await errorEnvelopeOf(rejecting, { action: 'run', target: '9.9.9', locale: 'zh' })
    assert.equal(localized.message, upgradeMessage('zh', 'host_threw', { reason: 'profile lock timed out' }))
  })

  it('O8 returns the version and application from successful replies', async () => {
    const applied = registeredHandler(service(ctxOf(), {
      managerOf: () => ({ updateBundle: async () => appliedReply('9.9.9') }),
    }))
    const appliedJson = await (await post(applied, envelope({ action: 'run', target: '9.9.9' }))).json() as {
      result: { ok: boolean, value: { version: string, application: string, restartReason?: string } }
    }
    assert.equal(appliedJson.result.ok, true)
    assert.equal(appliedJson.result.value.version, '9.9.9')
    assert.equal(appliedJson.result.value.application, 'applied')
    assert.equal(appliedJson.result.value.restartReason, undefined)

    const restarting = registeredHandler(service(ctxOf(), {
      managerOf: () => ({
        updateBundle: async () => ({
          from: '1.18.0',
          to: '9.9.9',
          step: 'install',
          result: { application: 'restart-required', restartReason: 'no-hmr', version: '9.9.9' },
        }),
      }),
    }))
    const restartJson = await (await post(restarting, envelope({ action: 'run', target: '9.9.9' }))).json() as {
      result: { ok: boolean, value: { version: string, application: string, restartReason?: string } }
    }
    assert.equal(restartJson.result.ok, true)
    assert.equal(restartJson.result.value.application, 'restart-required')
    assert.equal(restartJson.result.value.restartReason, 'no-hmr')

    const badVersion = registeredHandler(service(ctxOf(), {
      managerOf: () => ({
        updateBundle: async () => ({
          from: '1.18.0',
          to: '9.9.9',
          step: 'install',
          result: { application: 'applied', version: 'not-a-semver' },
        }),
      }),
    }))
    const badVersionJson = await (await post(badVersion, envelope({ action: 'run', target: '9.9.9' }))).json() as {
      result: { ok: boolean, value: { version: string } }
    }
    assert.equal(badVersionJson.result.value.version, '9.9.9')
  })

  it('O9 calls updateBundle with the package name, target and npmjs registry', async () => {
    const { manager, calls } = fakeManager(appliedReply('9.9.9'))
    const handler = registeredHandler(service(ctxOf(), { managerOf: () => manager }))
    await post(handler, envelope({ action: 'run', target: '9.9.9' }))
    assert.deepEqual(calls, [[PACKAGE_NAME, '9.9.9', { registry: 'https://registry.npmjs.org' }]])
  })

  it('O11 rejects an invalid or non-newer target without consulting the manager', async () => {
    let managerLookups = 0
    const handler = registeredHandler(service(ctxOf(), {
      managerOf: () => {
        managerLookups += 1
        return { updateBundle: async () => appliedReply() }
      },
    }))
    for (const target of ['latest', '0.7.x', '^0.7.3', '0.7.2', '0.7.1']) {
      const error = await errorEnvelopeOf(handler, { action: 'run', target })
      assert.ok(error)
      assert.equal(error.code, 'invalid_target')
      assert.equal(error.message, upgradeMessage('en', 'invalid_target'))
    }
    assert.equal(managerLookups, 0)

    const unreadable = registeredHandler(service(ctxOf(), {
      moduleUrl: 'file:///nonexistent/path/x.js',
      managerOf: () => {
        managerLookups += 1
        return { updateBundle: async () => appliedReply() }
      },
    }))
    assert.equal(await errorCodeOf(unreadable, { action: 'run', target: '9.9.9' }), 'invalid_target')
    assert.equal(managerLookups, 0)
  })

  it('O12 refuses a concurrent run and clears the in-flight flag once settled', async () => {
    let release: ((reply: unknown) => void) | undefined
    let calls = 0
    const manager = {
      updateBundle: () => {
        calls += 1
        if (calls === 1) {
          return new Promise<unknown>((resolve) => { release = resolve })
        }
        return Promise.resolve(appliedReply('9.9.9'))
      },
    }
    const handler = registeredHandler(service(ctxOf(), { managerOf: () => manager }))
    const first = post(handler, envelope({ action: 'run', target: '9.9.9' }, 'dsh-orchestrator/upgrade', 'r-first'))
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(await errorCodeOf(handler, { action: 'run', target: '9.9.9' }), 'upgrade_in_progress')
    assert.equal(calls, 1, 'the second request must not call updateBundle again')
    release?.(appliedReply('9.9.9'))
    const firstJson = await (await first).json() as { result: { ok: boolean, value: { version: string } } }
    assert.equal(firstJson.result.ok, true)
    assert.equal(firstJson.result.value.version, '9.9.9')

    const afterJson = await (await post(handler, envelope({ action: 'run', target: '9.9.9' }))).json() as {
      result: { ok: boolean, value: { version: string } }
    }
    assert.equal(afterJson.result.ok, true)
    assert.equal(calls, 2)
  })
})

describe('upgrade-rpc: lifecycle and context isolation', () => {
  it('O13 never touches ctx after the manager call has started', async () => {
    const { manager } = fakeManager(appliedReply('9.9.9'))
    const accessed: string[] = []
    let got = false
    const ctx = new Proxy({}, {
      get(_target, property) {
        if (property === 'get') {
          return (name: string) => {
            if (got) throw new Error(`ctx.get called again: ${name}`)
            got = true
            accessed.push(`get:${name}`)
            return manager
          }
        }
        throw new Error(`ctx.${String(property)} accessed`)
      },
    })
    const svc = new UpgradeService(
      ctx as unknown as ConstructorParameters<typeof UpgradeService>[0],
      (async () => { throw new Error('network disabled in test') }) as unknown as typeof fetch,
      MODULE_URL,
    )
    const handler = registeredHandler(svc)
    const json = await (await post(handler, envelope({ action: 'run', target: '9.9.9' }))).json() as {
      result: { ok: boolean, value: { version: string } }
    }
    assert.equal(json.result.ok, true)
    assert.equal(json.result.value.version, '9.9.9')
    assert.deepEqual(accessed, ['get:pluginManager'])
    assert.equal(got, true)
  })

  it('O14 still answers a complete success envelope when the route is disposed mid-upgrade', async () => {
    let handler: Handler | undefined
    let dispose: (() => void) | undefined
    const ctx = {
      connection: {
        fetch: {
          register: (route: { fetch: Handler }) => {
            handler = route.fetch
            dispose = () => { /* the host removes the route from its table */ }
            return dispose
          },
        },
      },
    }
    const manager = {
      updateBundle: async () => {
        dispose?.()
        return appliedReply('9.9.9')
      },
    }
    registerUpgradeRpc(ctx as unknown as Parameters<typeof registerUpgradeRpc>[0], service(ctxOf(), { managerOf: () => manager }))
    assert.ok(handler)
    const json = await (await post(handler, envelope({ action: 'run', target: '9.9.9' }))).json() as {
      type: string, rpcId: string, result: { ok: boolean, value: { version: string } }
    }
    assert.equal(json.type, 'server-response')
    assert.equal(json.rpcId, 'r1')
    assert.equal(json.result.ok, true)
    assert.equal(json.result.value.version, '9.9.9')
  })
})
