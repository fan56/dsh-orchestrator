/**
 * Host quota route + service tests. The route is driven through the exact
 * `connection.fetch.register` handler with real `Request` objects, so the
 * envelope, status codes and response bodies are what the browser sees.
 * The service is driven with a stubbed fetch and a fake context, so no test
 * reaches the network or reads a real credential.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { QuotaService, registerQuotaRpc, type QuotaContext, type FetchLike } from '../quota-rpc.js'

const FAKE_KEY = 'fake-key-0123456789'
const GOOD_WINDOW_BODY = { limits: [{ kind: 'TOKENS_LIMIT', unit: 3, number: 5, percent: 30 }] }

type FetchCall = { url: string; headers: Record<string, string>; signal: AbortSignal }

/** A fetch stub recording every call; `respond` decides the reply per call. */
function stubFetch(respond: (call: FetchCall, index: number) => Promise<Response> | Response): { fetch: FetchLike; calls: FetchCall[] } {
  const calls: FetchCall[] = []
  const fetch = (async (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => {
    const call = { url, headers: init.headers, signal: init.signal }
    calls.push(call)
    return respond(call, calls.length - 1)
  }) as unknown as FetchLike
  return { fetch, calls }
}

const jsonResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** A context with the three optional seams; each part is overridable per test. */
function fakeCtx(parts: {
  key?: string | undefined
  route?: string
  baseURL?: string
  apiKeyEnv?: string
  credentials?: boolean
  resolveThrows?: boolean
} = {}): QuotaContext & { resolveCalls: string[] } {
  const resolveCalls: string[] = []
  const route = parts.route ?? 'zai-coding-cn'
  const providers: Record<string, unknown> = {}
  if (parts.baseURL !== undefined || parts.apiKeyEnv !== undefined) {
    providers[route] = { ...(parts.baseURL !== undefined ? { baseURL: parts.baseURL } : {}), ...(parts.apiKeyEnv !== undefined ? { apiKeyEnv: parts.apiKeyEnv } : {}) }
  }
  const ctx = {
    resolveCalls,
    get(name: string): unknown {
      if (name === 'settings') {
        return { describe: () => [{ ns: 'llm-pi-ai', user: { providers } }] }
      }
      if (name === 'credentials') {
        return parts.credentials === false ? undefined : {
          resolve: async (ref: string) => {
            resolveCalls.push(ref)
            if (parts.resolveThrows) throw new Error('store unreadable')
            return parts.key === undefined ? undefined : { value: parts.key }
          },
        }
      }
      return undefined
    },
  }
  return ctx as QuotaContext & { resolveCalls: string[] }
}

// ---------------------------------------------------------------- ⑦ resolveKey

test('resolveKey: a mounted credentials service is authoritative — no env fallback', async () => {
  const previous = process.env.ZAI_CODING_CN_API_KEY
  process.env.ZAI_CODING_CN_API_KEY = 'ambient-must-not-be-read'
  try {
    const service = new QuotaService(fakeCtx({ key: undefined }), stubFetch(() => jsonResponse({})).fetch)
    assert.equal(await service.resolveKey('zai-coding-cn'), undefined)
    // A throwing seam must not fall through to the environment either.
    const throwing = new QuotaService(fakeCtx({ resolveThrows: true }), stubFetch(() => jsonResponse({})).fetch)
    await assert.rejects(() => throwing.resolveKey('zai-coding-cn'))
  } finally {
    if (previous === undefined) delete process.env.ZAI_CODING_CN_API_KEY
    else process.env.ZAI_CODING_CN_API_KEY = previous
  }
})

test('resolveKey: reads the launch environment only without a credentials seam; trims and validates', async () => {
  const previous = process.env.ZAI_CODING_CN_API_KEY
  process.env.ZAI_CODING_CN_API_KEY = `  ${FAKE_KEY}\n`
  try {
    const service = new QuotaService(fakeCtx({ credentials: false }), stubFetch(() => jsonResponse({})).fetch)
    assert.equal(await service.resolveKey('zai-coding-cn'), FAKE_KEY, 'surrounding whitespace is trimmed')
    process.env.ZAI_CODING_CN_API_KEY = 'has inner space'
    assert.equal(await service.resolveKey('zai-coding-cn'), undefined, 'non-header characters are rejected')
  } finally {
    if (previous === undefined) delete process.env.ZAI_CODING_CN_API_KEY
    else process.env.ZAI_CODING_CN_API_KEY = previous
  }
})

// ---------------------------------------------------------------- ⑤ enabled gate

test('quotaFor: a disabled feature answers empty with zero fetches and zero credential reads', async () => {
  const { fetch, calls } = stubFetch(() => jsonResponse(GOOD_WINDOW_BODY))
  const ctx = fakeCtx({ key: FAKE_KEY })
  const service = new QuotaService(ctx, fetch, () => false)
  assert.deepEqual(await service.quotaFor('zai-coding-cn'), { windows: [] })
  assert.equal(calls.length, 0)
  assert.equal(ctx.resolveCalls.length, 0)
})

// ---------------------------------------------------------------- ② routing / ① secrecy

test('fetchQuota: custom baseURL picks the China endpoint, and a proxy baseURL never sends the key anywhere', async () => {
  const { fetch, calls } = stubFetch(() => jsonResponse(GOOD_WINDOW_BODY))
  // bigmodel.cn → China host; the key rides only as a Bearer header.
  const cn = new QuotaService(fakeCtx({ key: FAKE_KEY, baseURL: 'https://open.bigmodel.cn/api/paas/v4' }), fetch)
  await cn.quotaFor('zai-coding-cn')
  assert.equal(calls.length, 1)
  assert.ok(calls[0].url.startsWith('https://open.bigmodel.cn/'), calls[0].url)
  assert.equal(calls[0].headers.authorization, `Bearer ${FAKE_KEY}`)
  // minimaxi.com is MiniMax's China inference host.
  calls.length = 0
  const mm = new QuotaService(fakeCtx({ key: FAKE_KEY, route: 'my-minimax', baseURL: 'https://api.minimaxi.com/v1' }), fetch)
  await mm.quotaFor('my-minimax')
  assert.ok(calls[0]?.url.startsWith('https://www.minimax.cn/'), calls[0]?.url)
  // A proxy/gateway baseURL is unsupported: zero outbound calls, key untouched.
  calls.length = 0
  const proxy = new QuotaService(fakeCtx({ key: FAKE_KEY, route: 'minimax-proxy', baseURL: 'https://openrouter.ai/api/v1' }), fetch)
  assert.deepEqual(await proxy.quotaFor('minimax-proxy'), { windows: [] })
  assert.equal(calls.length, 0, 'a non-official baseURL must never be sent the key')
})

test('the response body never contains the key, on any failure mode', async () => {
  const modes: Array<() => Response> = [
    () => jsonResponse({ error: 'unauthorized' }, 401),
    () => jsonResponse({ error: 'forbidden' }, 403),
    () => jsonResponse({ error: 'boom' }, 500),
    () => new Response('not json', { status: 200 }),
    () => jsonResponse({ limits: 'garbage' }),
  ]
  for (const respond of modes) {
    const { fetch } = stubFetch(respond)
    const service = new QuotaService(fakeCtx({ key: FAKE_KEY }), fetch)
    const reply = await service.quotaFor('zai-coding-cn')
    assert.doesNotMatch(JSON.stringify(reply), /fake-key/, 'reply must not leak the key')
    assert.deepEqual(reply.windows, [])
  }
  // A throwing fetch: the error text embeds the key, the reply must not.
  const throwing = new QuotaService(fakeCtx({ key: FAKE_KEY }), (async () => { throw new Error(`network down while sending ${FAKE_KEY}`) }) as unknown as FetchLike)
  assert.doesNotMatch(JSON.stringify(await throwing.quotaFor('zai-coding-cn')), /fake-key/)
})

// ---------------------------------------------------------------- ③ backoff ④ terminal

test('the unified 1-minute throttle: success or failure, exactly one fetch per minute — even forced', async () => {
  // Failure case: repeated calls within 60s make exactly one fetch.
  const { fetch, calls } = stubFetch(() => jsonResponse({ error: 'boom' }, 500))
  const service = new QuotaService(fakeCtx({ key: FAKE_KEY }), fetch)
  await service.quotaFor('zai-coding-cn')
  await service.quotaFor('zai-coding-cn')
  await service.quotaFor('zai-coding-cn')
  assert.equal(calls.length, 1, 'the 1-minute throttle must suppress retries')
  // A forced call inside the throttle window must not fetch either.
  await service.quotaFor('zai-coding-cn', { force: true })
  assert.equal(calls.length, 1, 'force must not bypass the 1-minute throttle')
})

test('a transient failure after a good value serves it stale; a terminal one clears it', async () => {
  let mode: 'ok' | 'transient' | 'terminal' = 'ok'
  const { fetch } = stubFetch(() => mode === 'ok' ? jsonResponse(GOOD_WINDOW_BODY) : mode === 'terminal' ? jsonResponse({}, 403) : jsonResponse({}, 500))
  const service = new QuotaService(fakeCtx({ key: FAKE_KEY }), fetch)
  const good = await service.quotaFor('zai-coding-cn')
  assert.equal(good.windows.length, 1)
  // Expire the cache, then fail transiently.
  mode = 'transient'
  service.expireCacheForTest('zai-coding-cn')
  const stale = await service.quotaFor('zai-coding-cn')
  assert.equal(stale.stale, true)
  assert.equal(stale.windows.length, 1, 'the last good value is retained')
  // Past the backoff, a terminal rejection drops the stale value.
  mode = 'terminal'
  service.expireCacheForTest('zai-coding-cn')
  const cleared = await service.quotaFor('zai-coding-cn')
  assert.deepEqual(cleared, { windows: [] })
  service.expireCacheForTest('zai-coding-cn')
  assert.deepEqual(await service.quotaFor('zai-coding-cn'), { windows: [] }, 'and stays cleared')
})

// ---------------------------------------------------------------- ③ inflight merge

test('two concurrent quotaFor calls share one fetch', async () => {
  const { fetch, calls } = stubFetch(() => jsonResponse(GOOD_WINDOW_BODY))
  const service = new QuotaService(fakeCtx({ key: FAKE_KEY }), fetch)
  const [a, b] = await Promise.all([service.quotaFor('zai-coding-cn'), service.quotaFor('zai-coding-cn')])
  assert.equal(calls.length, 1)
  assert.deepEqual(a, b)
})

// ---------------------------------------------------------------- ③b force

test('force skips the cache TTL but not the throttle or the inflight merge', async () => {
  let answer = GOOD_WINDOW_BODY
  const { fetch, calls } = stubFetch(() => jsonResponse(answer))
  const service = new QuotaService(fakeCtx({ key: FAKE_KEY }), fetch)
  // Fresh fetch.
  const first = await service.quotaFor('zai-coding-cn')
  assert.equal(first.windows.length, 1)
  assert.equal(calls.length, 1)
  // Inside the cache TTL a plain call answers the cache; a forced one
  // hits the throttle and also answers the cache — fresh, NOT stale.
  answer = { limits: [{ kind: 'TOKENS_LIMIT', unit: 3, number: 5, percent: 80 }] }
  const cached = await service.quotaFor('zai-coding-cn')
  assert.equal(calls.length, 1, 'plain call inside the TTL must answer the cache')
  assert.equal(cached.windows[0]?.remainingPct, 70, 'the cached value, not the new one')
  const forced = await service.quotaFor('zai-coding-cn', { force: true })
  assert.equal(calls.length, 1, 'a forced call inside the 1-minute throttle answers the cache')
  assert.equal(forced.windows[0]?.remainingPct, 70)
  assert.equal(forced.stale, undefined, 'a fresh cached value must not be dimmed by the throttle')
  // Past the throttle (test hook), the forced call really fetches.
  service.expireCacheForTest('zai-coding-cn')
  const fresh = await service.quotaFor('zai-coding-cn', { force: true })
  assert.equal(calls.length, 2, 'a forced call past the throttle must really fetch')
  assert.equal(fresh.windows[0]?.remainingPct, 20, '80% used = 20% remaining')
  // Concurrent forced calls still merge into one fetch.
  service.expireCacheForTest('zai-coding-cn')
  const [a, b] = await Promise.all([
    service.quotaFor('zai-coding-cn', { force: true }),
    service.quotaFor('zai-coding-cn', { force: true }),
  ])
  assert.equal(calls.length, 3, 'concurrent forced calls must merge (not double)')
  assert.deepEqual(a, b)
})

// ---------------------------------------------------------------- ⑨ timeout

test('a hanging response body times out into a transient outcome', async () => {
  let aborted: AbortSignal | undefined
  const { fetch, calls } = stubFetch((_call, index) => {
    aborted = _call.signal
    if (index > 0) return jsonResponse(GOOD_WINDOW_BODY)
    // A body whose json() never settles on its own; the abort rejects it.
    return {
      ok: true,
      status: 200,
      json: () => new Promise<unknown>((_resolve, reject) => {
        _call.signal.addEventListener('abort', () => reject(new Error('aborted')))
      }),
    } as unknown as Response
  })
  const service = new QuotaService(fakeCtx({ key: FAKE_KEY }), fetch, () => true, { timeoutMs: 20 })
  const reply = await service.quotaFor('zai-coding-cn')
  assert.deepEqual(reply, { windows: [] })
  assert.ok(aborted?.aborted, 'the timeout aborts the stuck body read')
  assert.equal(calls.length, 1)
})

// ---------------------------------------------------------------- ⑥ envelope handling

type Handler = (request: Request) => Promise<Response>

function registeredHandler(service: QuotaService): Handler {
  let handler: Handler | undefined
  const ctx = { connection: { fetch: { register: (route: { fetch: Handler }) => { handler = route.fetch } } } }
  registerQuotaRpc(ctx as unknown as Parameters<typeof registerQuotaRpc>[0], service)
  assert.ok(handler, 'route must be registered when connection.fetch.register exists')
  return handler
}

const envelope = (payload: unknown, method = 'dsh-orchestrator/quota', rpcId = 'r1') => JSON.stringify({ type: 'client-request', rpcId, method, payload })
const post = (handler: Handler, body: string, contentType = 'application/json') =>
  handler(new Request('http://x/api/dsh-orchestrator/quota', { method: 'POST', body, headers: { 'content-type': contentType } }))

test('the route answers 415 for non-JSON and 400 for bad JSON or a wrong method', async () => {
  const handler = registeredHandler(new QuotaService(fakeCtx({ key: FAKE_KEY }), stubFetch(() => jsonResponse({})).fetch))
  assert.equal((await post(handler, envelope({ route: 'zai-coding-cn' }), 'text/plain')).status, 415)
  assert.equal((await post(handler, '{not json')).status, 400)
  const wrong = await post(handler, envelope({ route: 'zai-coding-cn' }, 'other/method'))
  assert.equal(wrong.status, 400)
  assert.equal((await wrong.json()).error, 'invalid_rpc_envelope')
})

test('the route rejects malformed payloads with invalid_input and never echoes a secret', async () => {
  const handler = registeredHandler(new QuotaService(fakeCtx({ key: FAKE_KEY }), stubFetch(() => jsonResponse(GOOD_WINDOW_BODY)).fetch))
  const cases: Array<[string, RegExp]> = [
    [envelope({ route: 'zai-coding-cn', extra: 1 }), /未知参数：extra/],
    [envelope({ route: 'zai-coding-cn', force: 'yes' }), /force 必须是布尔值/],
    [envelope('not an object'), /payload 必须是对象/],
    [envelope({ route: '   ' }), /route 必须是非空字符串/],
  ]
  for (const [body, expected] of cases) {
    const response = await post(handler, body)
    assert.equal(response.status, 200, 'validation errors ride a 200 server-response envelope')
    const json = await response.json() as { type: string, rpcId: string, result: { ok: boolean; error: { code: string; message: string } } }
    assert.equal(json.type, 'server-response')
    assert.equal(json.rpcId, 'r1')
    assert.equal(json.result.ok, false)
    assert.equal(json.result.error.code, 'invalid_input')
    assert.match(json.result.error.message, expected)
    assert.doesNotMatch(JSON.stringify(json), /fake-key/)
  }
})

test('a valid request returns a server-response envelope with windows only', async () => {
  const handler = registeredHandler(new QuotaService(fakeCtx({ key: FAKE_KEY }), stubFetch(() => jsonResponse(GOOD_WINDOW_BODY)).fetch))
  const response = await post(handler, envelope({ route: 'zai-coding-cn' }))
  assert.equal(response.status, 200)
  const text = await response.text()
  assert.doesNotMatch(text, /fake-key/)
  const json = JSON.parse(text) as { type: string, rpcId: string, result: { ok: boolean; value: { windows: Array<{ key: string; remainingPct: number }> } } }
  assert.equal(json.type, 'server-response')
  assert.equal(json.result.ok, true)
  assert.deepEqual(json.result.value.windows.map(w => [w.key, w.remainingPct]), [['5h', 70]])
  // An optional boolean force rides through to the service and still works.
  const forced = await post(handler, envelope({ route: 'zai-coding-cn', force: true }))
  assert.equal((await forced.json()).result.ok, true)
})
