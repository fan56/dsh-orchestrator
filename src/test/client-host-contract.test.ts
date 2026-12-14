/**
 * Client-to-host contract test against the real linked @deepseek-ai closure.
 *
 * Unlike `client.test.ts` (whose `fakeContext()` stubs remote methods manually),
 * this suite loads `@deepseek-ai/dsh-api-remotes/lib/client.js` and
 * `@deepseek-ai/dsh-api-remotes/lib/index.js` directly from the installed host
 * closure (`scripts/link-dsh-closure.mjs`) so any host removal, rename, or
 * unforwarded `$on` event in `client/index.js` turns CI red immediately.
 */
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { describe, it, type TestContext } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const REMOTES_PKG = path.join(REPO_ROOT, 'node_modules', '@deepseek-ai', 'dsh-api-remotes')
const REMOTES_CLIENT_PATH = path.join(REMOTES_PKG, 'lib', 'client.js')
const REMOTES_INDEX_PATH = path.join(REMOTES_PKG, 'lib', 'index.js')
const CLIENT_BUNDLE_PATH = path.join(REPO_ROOT, 'client', 'index.js')

interface ClientMod {
  inject: string[]
  apply: (ctx: unknown) => void
  __test: {
    catalogStoreOf: () => { snapshot: () => { status: string, groups: unknown[], error: unknown } } | null
  }
}

interface HostSurface {
  namespaces: Set<string>
  methods: Map<string, string>
  forwardedEvents: Set<string>
}

async function loadHostSurface(): Promise<HostSurface> {
  const clientSrc = readFileSync(REMOTES_CLIENT_PATH, 'utf8')
  let captured: { factory: (req: (id: string) => unknown) => { apply: (ctx: unknown) => Promise<() => Promise<void>> } } | undefined
  const remotesRequire = createRequire(path.join(REMOTES_PKG, 'package.json'))
  new Function('window', clientSrc)({
    __ModuleLoader__: {
      load: (entry: typeof captured) => { captured = entry },
    },
  })
  assert.ok(captured, 'dsh-api-remotes/lib/client.js must register with __ModuleLoader__')
  const remotesMod = captured.factory((id: string) => {
    if (id === 'zod') return remotesRequire('zod')
    throw new Error(`unexpected require(${id}) from dsh-api-remotes/lib/client.js`)
  })

  const mounted: Array<{ methods: Record<string, { service?: string }> }> = []
  await remotesMod.apply({
    remote: {
      $mount: async (contribution: { spec: { methods: Record<string, { service?: string }> } }) => {
        mounted.push(contribution.spec)
        return async () => {}
      },
    },
  })

  const namespaces = new Set<string>()
  const methods = new Map<string, string>()
  for (const spec of mounted) {
    for (const [endpoint, def] of Object.entries(spec.methods)) {
      const slash = endpoint.indexOf('/')
      if (slash > 0) namespaces.add(endpoint.slice(0, slash))
      methods.set(endpoint, typeof def.service === 'string' ? def.service : '')
    }
  }

  const indexMod = await import(pathToFileURL(REMOTES_INDEX_PATH).href) as {
    API_REMOTE_FORWARDED_EVENTS?: ReadonlyArray<{ event?: string }>
  }
  const forwardedEvents = new Set<string>(
    (indexMod.API_REMOTE_FORWARDED_EVENTS ?? [])
      .map(entry => entry.event)
      .filter((name): name is string => typeof name === 'string'),
  )
  return { namespaces, methods, forwardedEvents }
}

function loadOrchestratorClient(): ClientMod {
  const source = readFileSync(CLIENT_BUNDLE_PATH, 'utf8')
  let captured: { id: string, factory: (req: (id: string) => unknown) => ClientMod } | undefined
  const fakeReact = {
    createElement: (type: unknown, props: Record<string, unknown> | null, ...children: unknown[]) => ({ type, props: props ?? {}, children }),
    useEffect: () => {},
    useRef: (initial: unknown) => ({ current: initial }),
    useState: (init: unknown) => [typeof init === 'function' ? (init as () => unknown)() : init, () => {}],
  }
  new Function('window', source)({
    __ModuleLoader__: {
      load: (entry: typeof captured) => { captured = entry },
    },
  })
  assert.ok(captured, 'client/index.js must register with __ModuleLoader__')
  return captured.factory((id: string) => {
    if (id === 'react') return fakeReact
    if (id === '@deepseek-ai/dsh-client-ui-primitives') return {}
    throw new Error(`unexpected require(${id})`)
  })
}

function requireHostClosure(t: TestContext): boolean {
  if (existsSync(REMOTES_CLIENT_PATH) && existsSync(REMOTES_INDEX_PATH)) return true
  if (process.env.CI) {
    assert.fail(`dsh host closure missing (${REMOTES_PKG}) — run scripts/link-dsh-closure.mjs before tests`)
  }
  t.skip('dsh host closure not linked locally (run scripts/link-dsh-closure.mjs)')
  return false
}

describe('client/index.js against real dsh host closure', () => {
  it('declares only remote.<ns> services mounted by dsh-api-remotes', async (t) => {
    if (!requireHostClosure(t)) return
    const { namespaces } = await loadHostSurface()
    const client = loadOrchestratorClient()
    const remoteInjects = client.inject.filter(name => name.startsWith('remote.'))
    assert.ok(remoteInjects.length > 0, 'client bundle must inject at least one remote namespace')
    for (const service of remoteInjects) {
      const ns = service.slice('remote.'.length)
      assert.ok(namespaces.has(ns), `injected service ${service} is not mounted by @deepseek-ai/dsh-api-remotes`)
    }
  })

  it('loads the model catalog through real mounted remote methods (no removed session.modelCatalog dependency)', async (t) => {
    if (!requireHostClosure(t)) return
    const { namespaces, methods, forwardedEvents } = await loadHostSurface()
    const client = loadOrchestratorClient()

    assert.equal(methods.get('models/catalog'), 'modelController')
    assert.equal(methods.get('session/selectModel'), 'sessionController')

    const catalogCalls: string[] = []
    const subscribedRemoteEvents: string[] = []
    const sampleGroups = [{ id: 'deepseek', name: 'DeepSeek', models: [{ id: 'deepseek-chat', name: 'DeepSeek Chat' }] }]

    // Build `ctx.remote` strictly from the real host surface: any method not in
    // `methods` is `undefined`, exactly like the real browser Typert client.
    const remote = new Proxy({
      $on: (event: string) => {
        subscribedRemoteEvents.push(event)
        return () => {}
      },
    }, {
      get(target, prop) {
        if (typeof prop !== 'string' || prop in target) return Reflect.get(target, prop)
        if (!namespaces.has(prop)) return undefined
        return new Proxy({}, {
          get(_nsTarget, methodProp) {
            if (typeof methodProp !== 'string') return undefined
            const endpoint = `${prop}/${methodProp}`
            if (!methods.has(endpoint)) return undefined
            return async () => {
              catalogCalls.push(endpoint)
              if (endpoint === 'models/catalog') {
                return { ok: true, value: { default: { provider: 'deepseek', model: 'deepseek-chat' }, routableProviders: ['deepseek'], groups: sampleGroups, failures: [] } }
              }
              return { ok: true, value: {} }
            }
          },
        })
      },
    })

    client.apply({
      remote,
      locale: { bind: () => (k: string) => k, register: () => () => {} },
      slots: { inject: () => () => {}, register: () => () => {} },
      on: () => () => {},
      get: () => undefined,
      effect: (fn: () => unknown) => {
        const d = fn()
        return typeof d === 'function' ? d : () => {}
      },
      uiConversation: { events: { register: () => () => {} } },
    })

    await new Promise(resolve => setImmediate(resolve))
    await new Promise(resolve => setImmediate(resolve))

    assert.deepEqual(catalogCalls, ['models/catalog'])
    const snapshot = client.__test.catalogStoreOf()?.snapshot()
    assert.equal(snapshot?.status, 'ready')
    assert.deepEqual(snapshot?.groups, sampleGroups)

    assert.ok(subscribedRemoteEvents.length > 0, 'client must subscribe to host invalidation events')
    for (const event of subscribedRemoteEvents) {
      assert.ok(forwardedEvents.has(event), `ctx.remote.$on(${event}) is missing from API_REMOTE_FORWARDED_EVENTS`)
    }
  })

  it('static scan: every remote.<ns>.<method> call in client/index.js exists in the real closure (except guarded legacy fallback)', async (t) => {
    if (!requireHostClosure(t)) return
    const { methods } = await loadHostSurface()
    const source = readFileSync(CLIENT_BUNDLE_PATH, 'utf8')

    // Match direct `remote.<ns>.<method>` property accesses as well as `remoteSession.<method>`.
    const refs = [
      ...[...source.matchAll(/\bremote\.([a-zA-Z0-9_]+)\.([a-zA-Z0-9_]+)\b/g)].map(m => `${m[1]}/${m[2]}`),
      ...[...source.matchAll(/\bremoteSession\.([a-zA-Z0-9_]+)\b/g)].map(m => `session/${m[1]}`),
    ]
    const unique = [...new Set(refs)]
    assert.ok(unique.includes('models/catalog'), 'client/index.js must call remote.models.catalog')
    assert.ok(unique.includes('session/selectModel'), 'client/index.js must call remoteSession.selectModel')

    // `session/modelCatalog` is retained strictly as a secondary fallback behind `models/catalog`.
    const allowedLegacyFallbacks = new Set(['session/modelCatalog'])
    for (const endpoint of unique) {
      if (allowedLegacyFallbacks.has(endpoint)) {
        assert.ok(
          source.indexOf('remote.models.catalog') < source.indexOf('remote.session.modelCatalog'),
          'legacy session.modelCatalog fallback must appear after primary remote.models.catalog',
        )
        continue
      }
      assert.ok(methods.has(endpoint), `client/index.js references remote.${endpoint.replace('/', '.')} which is absent from the real host closure`)
    }
  })
})
