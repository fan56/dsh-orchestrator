/**
 * Host tool-catalog route tests. The route is driven through the exact
 * `connection.fetch.register` handler with real `Request` objects, so the
 * envelope, status codes and response bodies are what the browser sees.
 * The catalog assembly (live/static degradation chain) is tested as a pure
 * function on top of policy.ts's single-source-of-truth tables.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PLANNER_ALLOWED_TOOLS, PLANNER_DENIED_GROUPS } from '../policy.js'
import {
  HIDDEN_TOOL_NAMES,
  TOOL_CATALOG_API_PATH,
  TOOL_DESCRIPTION_MAX,
  classifyToolFailure,
  registerToolCatalogRpc,
  toolCatalogOf,
  type ToolCatalogEntry,
  type ToolCatalogSource,
  type ToolsCatalogReply,
} from '../tool-catalog-rpc.js'

const METHOD = 'dsh-orchestrator/tool-catalog'
const DENIED_NAMES = new Set(PLANNER_DENIED_GROUPS.flatMap(group => group.tools))

// ---------------------------------------------------------------- pure catalog

test('toolCatalogOf: a live list maps name and description, flags builtin and denied, and sorts by name', () => {
  const reply = toolCatalogOf([
    { name: 'webfetch', description: 'Fetch a page' },
    { name: 'bash', description: 'Run a command' },
    { name: 'web_fetch', description: 'Fetch the web' },
    { name: 'alpha', description: 'First alphabetically' },
  ], undefined, {}, 0)
  assert.equal(reply.source, 'live')
  assert.equal('reason' in reply, false, 'live replies carry no reason')
  assert.deepEqual(reply.tools.map(tool => tool.name), ['alpha', 'bash', 'web_fetch', 'webfetch'])
  const byName = new Map(reply.tools.map(tool => [tool.name, tool]))
  assert.equal(byName.get('web_fetch')?.builtin, true)
  assert.equal(byName.get('web_fetch')?.denied, false)
  assert.equal(byName.get('bash')?.builtin, false)
  assert.equal(byName.get('bash')?.denied, true)
  assert.equal(byName.get('webfetch')?.builtin, false)
  assert.equal(byName.get('webfetch')?.denied, false)
  assert.equal(byName.get('webfetch')?.description, 'Fetch a page')
})

test('toolCatalogOf: descriptions collapse whitespace, drop control characters, and truncate at 160 code points without splitting a surrogate pair', () => {
  const emoji = '😀'.repeat(200)
  const reply = toolCatalogOf([
    { name: 'messy', description: '  hello\t\n\r  world\u0000\u0007\u007f\u0085  ' },
    { name: 'long', description: emoji },
    { name: 'exact', description: 'x'.repeat(TOOL_DESCRIPTION_MAX) },
  ], undefined, {}, 0)
  const byName = new Map(reply.tools.map(tool => [tool.name, tool]))
  assert.equal(byName.get('messy')?.description, 'hello world')
  const long = byName.get('long')?.description ?? ''
  assert.equal(long, `${'😀'.repeat(TOOL_DESCRIPTION_MAX)}…`)
  assert.equal(Array.from(long).length, TOOL_DESCRIPTION_MAX + 1)
  assert.equal(Array.from(long).slice(0, -1).every(ch => ch === '😀'), true, 'no lone surrogate from the split')
  assert.equal(byName.get('exact')?.description, 'x'.repeat(TOOL_DESCRIPTION_MAX))
})

test('toolCatalogOf: names outside PLANNER_EXTRA_TOOL_RE are dropped, duplicates keep the first entry, and orchestrator_run_tasks is hidden', () => {
  assert.equal(HIDDEN_TOOL_NAMES.has('orchestrator_run_tasks'), true)
  const reply = toolCatalogOf([
    { name: 'bad name', description: 'space is invalid' },
    { name: '-leading-dash', description: 'must start alphanumeric' },
    { name: 'café', description: 'non-ascii' },
    { name: 'dup', description: 'first' },
    { name: 'dup', description: 'second' },
    { name: 'orchestrator_run_tasks', description: 'executor only' },
    { name: 'good', description: 'ok' },
  ], undefined, {}, 0)
  assert.equal(reply.source, 'live')
  assert.deepEqual(reply.tools.map(tool => tool.name), ['dup', 'good'])
  assert.equal(reply.tools[0]?.description, 'first')
})

test('toolCatalogOf: an empty list falls back to the static catalog with source static and reason empty', () => {
  const reply = toolCatalogOf([], undefined, {}, 0)
  assert.equal(reply.source, 'static')
  assert.equal(reply.reason, 'empty')
  assert.equal(reply.tools.length, 75)
  // A non-empty raw list whose entries all get filtered out degrades the same way.
  const filtered = toolCatalogOf([{ name: 'not valid', description: '' }, { name: 'orchestrator_run_tasks', description: '' }], undefined, {}, 0)
  assert.equal(filtered.source, 'static')
  assert.equal(filtered.reason, 'empty')
})

test('toolCatalogOf: a lone run_code entry is detected as ptc-degraded', () => {
  const reply = toolCatalogOf([{ name: 'run_code', description: 'PTC entry' }], undefined, {}, 0)
  assert.equal(reply.source, 'ptc-degraded')
  assert.equal(reply.reason, 'ptc')
  assert.equal(reply.tools.length, 75)
  assert.equal(reply.tools.some(tool => tool.name === 'run_code' && tool.denied), true)
  // run_code with a companion is a normal live list (not the PTC root shape).
  const live = toolCatalogOf([{ name: 'run_code', description: '' }, { name: 'read', description: '' }], undefined, {}, 0)
  assert.equal(live.source, 'live')
  // The shape is decided after invalid and hidden names are filtered out.
  const withHidden = toolCatalogOf([
    { name: 'run_code', description: '' },
    { name: 'orchestrator_run_tasks', description: '' },
    { name: 'bad name', description: '' },
  ], undefined, {}, 0)
  assert.equal(withHidden.source, 'ptc-degraded')
  assert.equal(withHidden.reason, 'ptc')
  const duplicated = toolCatalogOf([
    { name: 'run_code', description: 'a' },
    { name: 'run_code', description: 'b' },
  ], undefined, {}, 0)
  assert.equal(duplicated.source, 'ptc-degraded')
})

test('toolCatalogOf: the static catalog equals PLANNER_ALLOWED_TOOLS plus PLANNER_DENIED_GROUPS (75 names, single source of truth)', () => {
  const expected = new Set<string>([...PLANNER_ALLOWED_TOOLS, ...DENIED_NAMES])
  const reply = toolCatalogOf([], undefined, {}, 0)
  assert.equal(reply.tools.length, 75)
  assert.equal(expected.size, 75)
  assert.deepEqual(new Set(reply.tools.map(tool => tool.name)), expected)
  for (const tool of reply.tools) {
    assert.equal(tool.description, '')
    assert.equal(tool.builtin, PLANNER_ALLOWED_TOOLS.has(tool.name))
    assert.equal(tool.denied, !PLANNER_ALLOWED_TOOLS.has(tool.name) && DENIED_NAMES.has(tool.name))
  }
  assert.deepEqual(reply.tools.map(tool => tool.name), [...expected].sort())
})

test('toolCatalogOf: ToolRegistryUnavailableError by code or name degrades with reason unavailable; any other error degrades with reason composition', () => {
  const byCode = Object.assign(new Error('missing root'), { code: 'TOOL_REGISTRY_UNAVAILABLE' })
  const byName = Object.assign(new Error('missing root'), { name: 'ToolRegistryUnavailableError' })
  assert.equal(classifyToolFailure(byCode), 'unavailable')
  assert.equal(classifyToolFailure(byName), 'unavailable')
  assert.equal(classifyToolFailure(new Error('composition cycle')), 'composition')
  assert.equal(classifyToolFailure('string failure'), 'composition')

  const unavailable = toolCatalogOf(undefined, 'unavailable', {}, 0)
  assert.equal(unavailable.source, 'static')
  assert.equal(unavailable.reason, 'unavailable')
  assert.equal(unavailable.tools.length, 75)

  const composition = toolCatalogOf(undefined, 'composition', {}, 0)
  assert.equal(composition.source, 'static')
  assert.equal(composition.reason, 'composition')
  assert.equal(composition.tools.length, 75)
})

test('toolCatalogOf: used counts overlay every branch and sessions is passed through', () => {
  const used = { web_fetch: 3, bash: 2, ghost: 1 }
  const toolOf = (reply: ToolsCatalogReply, name: string): ToolCatalogEntry | undefined => reply.tools.find(tool => tool.name === name)

  const live = toolCatalogOf([
    { name: 'web_fetch', description: '' },
    { name: 'bash', description: '' },
    { name: 'read', description: '' },
  ], undefined, used, 4)
  assert.equal(live.sessions, 4)
  assert.equal(toolOf(live, 'web_fetch')?.used, 3)
  assert.equal(toolOf(live, 'bash')?.used, 2)
  assert.equal(toolOf(live, 'read')?.used, 0)

  for (const reply of [
    toolCatalogOf([], undefined, used, 2),
    toolCatalogOf([{ name: 'run_code', description: '' }], undefined, used, 3),
    toolCatalogOf(undefined, 'unavailable', used, 5),
    toolCatalogOf(undefined, 'composition', used, 6),
  ]) {
    assert.equal(toolOf(reply, 'web_fetch')?.used, 3)
    assert.equal(toolOf(reply, 'bash')?.used, 2)
    assert.equal(toolOf(reply, 'read')?.used, 0)
  }
  assert.equal(toolCatalogOf([], undefined, used, 2).sessions, 2)
  assert.equal(toolCatalogOf([{ name: 'run_code', description: '' }], undefined, used, 3).sessions, 3)
})

// ---------------------------------------------------------------- route

type Handler = (request: Request) => Promise<Response>

interface RegisteredRoute {
  path: string
  methods: readonly string[]
  requestBody: string
  fetch: Handler
}

function registeredHandler(source: ToolCatalogSource): { handler: Handler; route: RegisteredRoute } {
  let route: RegisteredRoute | undefined
  const ctx = {
    connection: {
      fetch: {
        register: (next: RegisteredRoute) => { route = next },
      },
    },
  }
  registerToolCatalogRpc(ctx as unknown as Parameters<typeof registerToolCatalogRpc>[0], source)
  assert.ok(route, 'route must be registered when connection.fetch.register exists')
  assert.equal(route.path, TOOL_CATALOG_API_PATH)
  assert.deepEqual(route.methods, ['POST'])
  assert.equal(route.requestBody, 'buffered')
  return { handler: route.fetch, route }
}

const envelope = (payload: unknown, method = METHOD, rpcId = 'r1') => JSON.stringify({ type: 'client-request', rpcId, method, payload })
const post = (handler: Handler, body: string, contentType = 'application/json') =>
  handler(new Request(`http://x${TOOL_CATALOG_API_PATH}`, { method: 'POST', body, headers: { 'content-type': contentType } }))

const sourceOf = (overrides: Partial<ToolCatalogSource> = {}): ToolCatalogSource => ({
  listTools: () => [
    { name: 'web_fetch', description: 'Fetch the web' },
    { name: 'bash', description: 'Run a command' },
  ],
  usage: () => ({ counts: { web_fetch: 2 }, sessions: 1 }),
  ...overrides,
})

interface RpcJson {
  type: string
  rpcId: string
  result:
    | { ok: true, value: ToolsCatalogReply }
    | { ok: false, error: { code: string, message: string, details: unknown } }
}

test('registerToolCatalogRpc: skips registration without connection.fetch.register', () => {
  assert.doesNotThrow(() => registerToolCatalogRpc({} as never, sourceOf()))
  assert.doesNotThrow(() => registerToolCatalogRpc({ connection: {} } as never, sourceOf()))
  assert.doesNotThrow(() => registerToolCatalogRpc({ connection: { fetch: {} } } as never, sourceOf()))
})

test('the route answers 415 for non-JSON and 400 for bad JSON or a wrong method', async () => {
  const { handler } = registeredHandler(sourceOf())
  assert.equal((await post(handler, envelope({}), 'text/plain')).status, 415)
  assert.equal((await post(handler, '{not json')).status, 400)
  const wrong = await post(handler, envelope({}, 'dsh-orchestrator/quota'))
  assert.equal(wrong.status, 400)
  assert.equal((await wrong.json() as { error: string }).error, 'invalid_rpc_envelope')
  const missingId = await post(handler, JSON.stringify({ type: 'client-request', method: METHOD, payload: {} }))
  assert.equal(missingId.status, 400)
})

test('the route rejects a non-empty payload with invalid_input', async () => {
  const { handler } = registeredHandler(sourceOf())
  const cases: unknown[] = [{ keyword: 'web' }, { extra: 1 }, [], null, 'not an object']
  for (const payload of cases) {
    const response = await post(handler, envelope(payload))
    assert.equal(response.status, 200, 'validation errors ride a 200 server-response envelope')
    const json = await response.json() as RpcJson
    assert.equal(json.type, 'server-response')
    assert.equal(json.rpcId, 'r1')
    assert.equal(json.result.ok, false)
    if (!json.result.ok) {
      assert.equal(json.result.error.code, 'invalid_input')
      assert.match(json.result.error.message, /payload must be \{\}/)
    }
  }
})

test('the route answers a live envelope when listTools succeeds, degrades when it throws, and never throws when usedCounts throws', async () => {
  const live = registeredHandler(sourceOf())
  const okResponse = await post(live.handler, envelope({}))
  assert.equal(okResponse.status, 200)
  const okJson = await okResponse.json() as RpcJson
  assert.equal(okJson.result.ok, true)
  if (okJson.result.ok) {
    assert.equal(okJson.result.value.source, 'live')
    assert.equal(okJson.result.value.sessions, 1)
    assert.deepEqual(okJson.result.value.tools.map(tool => tool.name), ['bash', 'web_fetch'])
    assert.equal(okJson.result.value.tools.find(tool => tool.name === 'web_fetch')?.used, 2)
  }

  const unavailable = registeredHandler(sourceOf({
    listTools: () => { throw Object.assign(new Error('no root'), { code: 'TOOL_REGISTRY_UNAVAILABLE' }) },
  }))
  const unavailableJson = await (await post(unavailable.handler, envelope({}))).json() as RpcJson
  assert.equal(unavailableJson.result.ok, true)
  if (unavailableJson.result.ok) {
    assert.equal(unavailableJson.result.value.source, 'static')
    assert.equal(unavailableJson.result.value.reason, 'unavailable')
  }

  const composition = registeredHandler(sourceOf({ listTools: () => { throw new Error('cycle during boot') } }))
  const compositionJson = await (await post(composition.handler, envelope({}))).json() as RpcJson
  assert.equal(compositionJson.result.ok, true)
  if (compositionJson.result.ok) {
    assert.equal(compositionJson.result.value.source, 'static')
    assert.equal(compositionJson.result.value.reason, 'composition')
  }

  const empty = registeredHandler(sourceOf({ listTools: () => [] }))
  const emptyJson = await (await post(empty.handler, envelope({}))).json() as RpcJson
  if (emptyJson.result.ok) {
    assert.equal(emptyJson.result.value.source, 'static')
    assert.equal(emptyJson.result.value.reason, 'empty')
  }

  const ptc = registeredHandler(sourceOf({ listTools: () => [{ name: 'run_code', description: 'PTC' }] }))
  const ptcJson = await (await post(ptc.handler, envelope({}))).json() as RpcJson
  if (ptcJson.result.ok) {
    assert.equal(ptcJson.result.value.source, 'ptc-degraded')
    assert.equal(ptcJson.result.value.reason, 'ptc')
  }

  const throwingUsed = registeredHandler(sourceOf({
    usage: () => { throw new Error('projection broke') },
  }))
  const usedResponse = await post(throwingUsed.handler, envelope({}))
  assert.equal(usedResponse.status, 200)
  const usedJson = await usedResponse.json() as RpcJson
  assert.equal(usedJson.result.ok, true, 'a throwing usage must not turn the catalog into an error')
  if (usedJson.result.ok) {
    assert.equal(usedJson.result.value.source, 'live')
    assert.equal(usedJson.result.value.sessions, 0)
    assert.equal(usedJson.result.value.tools.every(tool => tool.used === 0), true)
  }
})

test('the route degrades to unavailable when listTools returns undefined or a non-array', async () => {
  for (const bad of [undefined, null, 'tools', { name: 'web_fetch' }, 42]) {
    const { handler } = registeredHandler(sourceOf({ listTools: () => bad as never }))
    const json = await (await post(handler, envelope({}))).json() as RpcJson
    assert.equal(json.result.ok, true, 'a non-array list still answers ok:true at the RPC layer')
    if (json.result.ok) {
      assert.equal(json.result.value.source, 'static')
      assert.equal(json.result.value.reason, 'unavailable')
      assert.equal(json.result.value.tools.length, 75)
    }
  }
})

test('the route walks the host usage source exactly once per request', async () => {
  let usageCalls = 0
  const { handler } = registeredHandler(sourceOf({
    usage: () => { usageCalls += 1; return { counts: { web_fetch: 3 }, sessions: 2 } },
  }))
  const json = await (await post(handler, envelope({}))).json() as RpcJson
  assert.equal(usageCalls, 1)
  if (json.result.ok) {
    assert.equal(json.result.value.sessions, 2)
    assert.equal(json.result.value.tools.find(tool => tool.name === 'web_fetch')?.used, 3)
  }
})

test('the response carries only name and a truncated description — no parameters, output, or other definition fields', async () => {
  const longDescription = `secret-ish description ${'y'.repeat(300)}`
  const { handler } = registeredHandler(sourceOf({
    listTools: () => [
      {
        name: 'web_fetch',
        description: longDescription,
        parameters: { type: 'object', properties: { url: { type: 'string' } } },
        output: { schema: { type: 'string' } },
        timeoutMs: 30000,
        execute: () => 'never',
      },
    ] as never,
  }))
  const response = await post(handler, envelope({}))
  const text = await response.text()
  assert.doesNotMatch(text, /parameters|"output"|timeoutMs|never/)
  const json = JSON.parse(text) as RpcJson
  assert.equal(json.result.ok, true)
  if (json.result.ok) {
    const entry = json.result.value.tools[0]
    assert.ok(entry)
    assert.deepEqual(Object.keys(entry).sort(), ['builtin', 'denied', 'description', 'name', 'used'])
    assert.equal(entry.name, 'web_fetch')
    assert.equal(entry.description, `${longDescription.slice(0, TOOL_DESCRIPTION_MAX)}…`)
    assert.equal(Array.from(entry.description).length, TOOL_DESCRIPTION_MAX + 1)
  }
})
