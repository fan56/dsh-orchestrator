/**
 * The upgrade endpoint behind the settings page's version chip: envelope
 * validation, the check action against npmjs dist-tags, the run guard chain
 * (pnpm@10.33.0 profile, exact newer target, in-flight dedup), a stubbed-spawn
 * happy path, and the version comparator. Mirrors quota-rpc.test.ts's
 * harness — the route is driven through a registered handler, never over the
 * network.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  UPGRADE_API_PATH,
  UpgradeService,
  isNewerVersion,
  packageManagerOf,
  registerUpgradeRpc,
  resolvePnpmCommand,
  installedVersionOf,
  type SpawnedProcess,
} from '../upgrade-rpc.js'

// The compiled artifact of this test lives at lib/test/upgrade-rpc.test.js;
// `../index.js` from there is lib/index.js, whose parent is the real
// package.json — exactly the module shape installedVersionOf() expects in
// production (a lib/ file).
const MODULE_URL = new URL('../index.js', import.meta.url).href

interface ServiceOptions {
  fetch?: typeof fetch
  spawn?: (command: string, args: readonly string[], options: { cwd: string }) => SpawnedProcess
  exists?: (path: string) => boolean
  moduleUrl?: string
  options?: { checkTimeoutMs?: number, runTimeoutMs?: number }
}

/** A service whose ambient dependencies are all stubs; fetch throws by default. */
function service(ctx: unknown, stubs: ServiceOptions = {}): UpgradeService {
  const fetchImpl = stubs.fetch ?? ((async () => { throw new Error('network disabled in test') }) as unknown as typeof fetch)
  const spawnImpl = stubs.spawn ?? ((() => { throw new Error('spawn disabled in test') }) as unknown as ServiceOptions['spawn'])
  return new UpgradeService(
    ctx as ConstructorParameters<typeof UpgradeService>[0],
    fetchImpl,
    spawnImpl as ConstructorParameters<typeof UpgradeService>[2],
    stubs.exists ?? (() => true),
    {},
    stubs.moduleUrl ?? MODULE_URL,
    stubs.options ?? {},
  )
}

/** A context exposing only `profileContext`; everything else is absent. */
function ctxOf(dir: string | undefined): { get(name: string): unknown } {
  return { get: (name: string) => (name === 'profileContext' && dir !== undefined ? { dir } : undefined) }
}

/** A scratch directory that looks exactly like a pnpm@10.33.0 profile. */
function scratchProfile(): string {
  const dir = mkdtempSync(join(tmpdir(), 'upgrade-rpc-'))
  mkdirSync(join(dir, 'node_modules'), { recursive: true })
  writeFileSync(join(dir, 'node_modules', '.modules.yaml'), JSON.stringify({ packageManager: 'pnpm@10.33.0' }))
  return dir
}

/** A fake spawned child that drains its streams and closes (or gates) as told. */
function stubChild(opts: { close?: number | null, error?: Error, stderr?: string, gateClose?: boolean } = {}): { child: SpawnedProcess, release: (code: number) => void } {
  const listeners: Record<string, Array<(...args: unknown[]) => void>> = {}
  const emit = (event: string, ...args: unknown[]) => {
    for (const listener of [...(listeners[event] ?? [])]) listener(...args)
  }
  const add = (event: string, listener: (...args: unknown[]) => void) => {
    listeners[event] = [...(listeners[event] ?? []), listener]
  }
  const child = {
    stdout: { on: add },
    stderr: { on: add },
    once: add,
    on: add,
    kill: () => true,
  } as unknown as SpawnedProcess
  queueMicrotask(() => {
    emit('data', Buffer.from(''))
    if (opts.stderr !== undefined) emit('data', opts.stderr)
    if (opts.error !== undefined) emit('error', opts.error)
    else if (opts.gateClose !== true) emit('close', opts.close ?? 0, null)
  })
  return { child, release: (code: number) => emit('close', code, null) }
}

const fakeChild = (code: number | null, error?: Error, stderr?: string) => stubChild({ close: code, error, stderr }).child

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
const errorCodeOf = async (handler: Handler, payload: unknown): Promise<string> => {
  const json = await (await post(handler, envelope(payload))).json() as { result: { ok: boolean, error?: { code: string } } }
  assert.equal(json.result.ok, false)
  return json.result.error?.code ?? 'missing-code'
}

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
  it('reads the packageManager pin out of .modules.yaml text', () => {
    assert.equal(packageManagerOf('{\n  "packageManager": "pnpm@10.33.0",\n  "pendingBuilds": []\n}'), 'pnpm@10.33.0')
    assert.equal(packageManagerOf('{ "packageManager": "pnpm@11.28.5" }'), 'pnpm@11.28.5')
    assert.equal(packageManagerOf('{}'), '')
    assert.equal(packageManagerOf('not json at all'), '')
  })

  it('resolves pnpm from PNPM_PATH, then the homebrew fallback, then PATH', () => {
    assert.equal(resolvePnpmCommand({ PNPM_PATH: '/custom/pnpm' }, () => false), '/custom/pnpm')
    assert.equal(resolvePnpmCommand({}, () => true), '/opt/homebrew/bin/pnpm')
    assert.equal(resolvePnpmCommand({}, () => false), 'pnpm')
    assert.equal(resolvePnpmCommand({ PNPM_PATH: '  ' }, () => true), '/opt/homebrew/bin/pnpm', 'blank override falls through')
  })

  it('reads this package version from the package.json above lib/', () => {
    assert.match(installedVersionOf(MODULE_URL), /^\d+\.\d+\.\d+/)
    assert.equal(installedVersionOf('file:///nonexistent/path/x.js'), '')
  })
})

describe('upgrade-rpc: route envelope', () => {
  it('answers 415 for non-JSON content and 400 for bad JSON or a wrong method', async () => {
    const handler = registeredHandler(service(ctxOf(undefined)))
    assert.equal((await post(handler, envelope({ action: 'check' }), 'text/plain')).status, 415)
    assert.equal((await post(handler, '{not json')).status, 400)
    const wrong = await post(handler, envelope({ action: 'check' }, 'other/method'))
    assert.equal(wrong.status, 400)
    assert.equal((await wrong.json()).error, 'invalid_rpc_envelope')
  })

  it('rejects malformed action payloads with invalid_input on a 200 envelope', async () => {
    const handler = registeredHandler(service(ctxOf(undefined)))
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
    registerUpgradeRpc({ get: () => undefined } as unknown as Parameters<typeof registerUpgradeRpc>[0], service(ctxOf(undefined)))
  })
})

describe('upgrade-rpc: check', () => {
  it('returns current/latest/updateAvailable from the dist-tags document', async () => {
    const handler = registeredHandler(service(ctxOf(undefined), {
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
    const handler = registeredHandler(service(ctxOf(undefined), {
      fetch: (async () => jsonReply({ latest: '9.9.9' })) as unknown as typeof fetch,
    }))
    const response = await post(handler, envelope({ action: 'check' }))
    const json = await response.json() as { result: { ok: boolean, value: { updateAvailable: boolean, latest: string } } }
    assert.equal(json.result.value.updateAvailable, true)
    assert.equal(json.result.value.latest, '9.9.9')
  })

  it('answers upstream errors as structured failure envelopes, never throws', async () => {
    const handler = registeredHandler(service(ctxOf(undefined), {
      fetch: (async () => { throw new Error('offline') }) as unknown as typeof fetch,
    }))
    const json = await (await post(handler, envelope({ action: 'check' }))).json() as { result: { ok: boolean, error: { code: string, message: string } } }
    assert.equal(json.result.ok, false)
    assert.equal(json.result.error.code, 'upstream_unavailable')
    assert.match(json.result.error.message, /offline/)
  })

  it('maps a non-ok registry status to upstream_error', async () => {
    const handler = registeredHandler(service(ctxOf(undefined), {
      fetch: (async () => new Response('nope', { status: 503 })) as unknown as typeof fetch,
    }))
    assert.equal((await (await post(handler, envelope({ action: 'check' }))).json() as { result: { error: { code: string } } }).result.error.code, 'upstream_error')
  })

  it('maps a broken registry body to upstream_error', async () => {
    const handler = registeredHandler(service(ctxOf(undefined), {
      fetch: (async () => new Response('<html>not json</html>', { status: 200, headers: { 'content-type': 'text/html' } })) as unknown as typeof fetch,
    }))
    assert.equal((await (await post(handler, envelope({ action: 'check' }))).json() as { result: { error: { code: string } } }).result.error.code, 'upstream_error')
  })
})

describe('upgrade-rpc: run guard chain', () => {
  it('rejects a target that is not an exact valid semver', async () => {
    const dir = scratchProfile()
    const handler = registeredHandler(service(ctxOf(dir), { moduleUrl: MODULE_URL }))
    for (const target of ['latest', '0.7.x', '^0.7.3']) {
      assert.equal(await errorCodeOf(handler, { action: 'run', target }), 'invalid_target', `target ${JSON.stringify(target)} must be refused`)
    }
    // An empty target is refused earlier, at the payload validator.
    assert.equal(await errorCodeOf(handler, { action: 'run', target: '' }), 'invalid_input')
  })

  it('rejects a target that is valid semver but not strictly newer than the installed version', async () => {
    const dir = scratchProfile()
    const handler = registeredHandler(service(ctxOf(dir), { moduleUrl: MODULE_URL }))
    for (const target of ['0.7.2', '0.7.1']) {
      assert.equal(await errorCodeOf(handler, { action: 'run', target }), 'invalid_target', `${target} is not newer than the checkout`)
    }
  })

  it('refuses every target when the installed version is unreadable', async () => {
    const dir = scratchProfile()
    const handler = registeredHandler(service(ctxOf(dir), { moduleUrl: 'file:///nonexistent/path/x.js' }))
    assert.equal(await errorCodeOf(handler, { action: 'run', target: '9.9.9' }), 'invalid_target')
  })

  it('refuses when there is no profileContext directory', async () => {
    const handler = registeredHandler(service(ctxOf(undefined), { moduleUrl: MODULE_URL }))
    assert.equal(await errorCodeOf(handler, { action: 'run', target: '9.9.9' }), 'no_profile')
  })

  it('refuses when node_modules/.modules.yaml is missing or has another packageManager', async () => {
    const plain = mkdtempSync(join(tmpdir(), 'upgrade-rpc-'))
    const handlerPlain = registeredHandler(service(ctxOf(plain), { moduleUrl: MODULE_URL }))
    assert.equal(await errorCodeOf(handlerPlain, { action: 'run', target: '9.9.9' }), 'not_pnpm_profile')

    const dir = scratchProfile()
    writeFileSync(join(dir, 'node_modules', '.modules.yaml'), JSON.stringify({ packageManager: 'pnpm@11.28.5' }))
    const handler = registeredHandler(service(ctxOf(dir), { moduleUrl: MODULE_URL }))
    assert.equal(await errorCodeOf(handler, { action: 'run', target: '9.9.9' }), 'package_manager_mismatch')
  })

  it('refuses a second run while the first pnpm is still in flight', async () => {
    const dir = scratchProfile()
    mkdirSync(join(dir, 'node_modules', '@aiwayds', 'dsh-orchestrator'), { recursive: true })
    writeFileSync(join(dir, 'node_modules', '@aiwayds', 'dsh-orchestrator', 'package.json'), JSON.stringify({ name: '@aiwayds/dsh-orchestrator', version: '9.9.9' }))
    let spawned = 0
    let releaseFirst: ((code: number) => void) | undefined
    const handler = registeredHandler(service(ctxOf(dir), {
      moduleUrl: MODULE_URL,
      spawn: () => {
        spawned += 1
        const stub = stubChild({ gateClose: true })
        releaseFirst = stub.release
        return stub.child
      },
    }))
    const first = post(handler, envelope({ action: 'run', target: '9.9.9' }, 'dsh-orchestrator/upgrade', 'r-first'))
    // Drain the queued microtasks so the first spawn has actually happened.
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(await errorCodeOf(handler, { action: 'run', target: '9.9.9' }), 'upgrade_in_progress')
    assert.equal(spawned, 1, 'the second request must not spawn a second pnpm')
    // Release the gated close: the first run verifies and settles.
    releaseFirst?.(0)
    const firstJson = await (await first).json() as { result: { ok: boolean, value: { version: string } } }
    assert.equal(firstJson.result.ok, true)
    assert.equal(firstJson.result.value.version, '9.9.9')
  })

  it('completes a stubbed run: spawn args, registry flag, and the verified version', async () => {
    const dir = scratchProfile()
    mkdirSync(join(dir, 'node_modules', '@aiwayds', 'dsh-orchestrator'), { recursive: true })
    writeFileSync(join(dir, 'node_modules', '@aiwayds', 'dsh-orchestrator', 'package.json'), JSON.stringify({ name: '@aiwayds/dsh-orchestrator', version: '9.9.9' }))
    const calls: Array<{ command: string, args: readonly string[], options: { cwd: string } }> = []
    const handler = registeredHandler(service(ctxOf(dir), {
      moduleUrl: MODULE_URL,
      spawn: (command, args, options) => {
        calls.push({ command, args, options })
        return fakeChild(0)
      },
    }))
    const json = await (await post(handler, envelope({ action: 'run', target: '9.9.9' }))).json() as { result: { ok: boolean, value: { version: string } } }
    assert.equal(json.result.ok, true)
    assert.equal(json.result.value.version, '9.9.9')
    assert.equal(calls.length, 1)
    assert.equal(calls[0].command, '/opt/homebrew/bin/pnpm')
    assert.deepEqual(calls[0].args, ['add', '@aiwayds/dsh-orchestrator@9.9.9', '--registry=https://registry.npmjs.org'])
    assert.equal(calls[0].options.cwd, dir)
  })

  it('reports a nonzero pnpm exit as upgrade_failed with the stderr tail', async () => {
    const dir = scratchProfile()
    const handler = registeredHandler(service(ctxOf(dir), {
      moduleUrl: MODULE_URL,
      spawn: () => fakeChild(1, undefined, 'ERR_PNPM_NO_MATCHING_VERSION  no matching version'),
    }))
    const json = await (await post(handler, envelope({ action: 'run', target: '9.9.9' }))).json() as { result: { ok: boolean, error: { code: string, message: string } } }
    assert.equal(json.result.ok, false)
    assert.equal(json.result.error.code, 'upgrade_failed')
    assert.match(json.result.error.message, /ERR_PNPM_NO_MATCHING_VERSION/)
  })

  it('maps a spawn error event to upgrade_failed', async () => {
    const dir = scratchProfile()
    const handler = registeredHandler(service(ctxOf(dir), {
      moduleUrl: MODULE_URL,
      spawn: () => fakeChild(null, new Error('spawn EACCES')),
    }))
    assert.equal(await errorCodeOf(handler, { action: 'run', target: '9.9.9' }), 'upgrade_failed')
  })

  it('fails verify when pnpm reports success but the installed version does not match', async () => {
    const dir = scratchProfile()
    mkdirSync(join(dir, 'node_modules', '@aiwayds', 'dsh-orchestrator'), { recursive: true })
    writeFileSync(join(dir, 'node_modules', '@aiwayds', 'dsh-orchestrator', 'package.json'), JSON.stringify({ name: '@aiwayds/dsh-orchestrator', version: '0.7.2' }))
    const handler = registeredHandler(service(ctxOf(dir), {
      moduleUrl: MODULE_URL,
      spawn: () => fakeChild(0),
    }))
    assert.equal(await errorCodeOf(handler, { action: 'run', target: '9.9.9' }), 'verify_failed')
  })

  it('fails when pnpm succeeds but the installed package is unreadable', async () => {
    const dir = scratchProfile()
    const handler = registeredHandler(service(ctxOf(dir), {
      moduleUrl: MODULE_URL,
      spawn: () => fakeChild(0),
    }))
    assert.equal(await errorCodeOf(handler, { action: 'run', target: '9.9.9' }), 'upgrade_failed')
  })
})
