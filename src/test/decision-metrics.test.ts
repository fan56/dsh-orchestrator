import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Config } from '../index.js'
import { DecisionLog, retentionDaysOf, type LogFs } from '../decision/log.js'
import { decisionStatsOf, percentileOf } from '../decision-stats.js'
import { parseClientRequestFallback } from '../quota-rpc.js'
import { DECISION_STATS_API_PATH, registerDecisionStatsRpc } from '../decision-stats-rpc.js'
import type { DecisionEvent } from '../decision/log.js'
import { decisionCaller, type DecisionCallerDeps } from '../decision/caller.js'
import { plannerKindOf, reviewAgreement, goalAgreement, shouldRecord, PlannerToolScope } from '../decision/compare.js'
import type { DecisionOutcome } from '../decision/caller.js'

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), 'dsh-decision-log-'))
}

function makeFs(): LogFs & { text(): string, dump(): Map<string, string> } {
  const files = new Map<string, string>()
  return {
    dump: () => files,
    text: () => files.get('/log') ?? '',
    mkdir: async () => undefined,
    appendFile: async (_path, data) => { files.set('/log', (files.get('/log') ?? '') + data) },
    readFile: async () => files.get('/log') ?? '',
    writeFile: async (_path, data) => { files.set('/temp', data) },
    rename: async () => { files.set('/log', files.get('/temp') ?? '') },
  }
}

const baseEvent = (over: Partial<DecisionEvent> = {}): DecisionEvent => ({
  ts: 1_700_000_000_000,
  type: 'decision',
  eventId: 'e1',
  site: 'classify',
  kind: 'ok',
  ...over,
})

test('retentionDaysOf clamps 1–30 with a 7-day fallback', () => {
  assert.equal(retentionDaysOf(undefined), 7)
  assert.equal(retentionDaysOf(0), 1)
  assert.equal(retentionDaysOf(3.9), 3)
  assert.equal(retentionDaysOf(31), 30)
  assert.equal(retentionDaysOf(Number.NaN), 7)
})

test('config: decisionLogRetentionDays defaults 7 and accepts explicit values', () => {
  assert.equal(Config({}).decisionLogRetentionDays.get(), 7)
  assert.equal(Config({ decisionLogRetentionDays: 30 }).decisionLogRetentionDays.get(), 30)
  assert.equal(Config({ decisionLogRetentionDays: 1 }).decisionLogRetentionDays.get(), 1)
})

test('log: append returns an event id, compare links to it, readAll parses both', async () => {
  const fs = makeFs()
  const log = new DecisionLog('/log', undefined, () => 1_700_000_000_000, fs)
  const id = log.append({ site: 'classify', kind: 'ok', primary: 'request', confidence: 0.9, latencyMs: 12 })
  log.compare({ eventId: id, site: 'classify', kind: 'ok', plannerKind: 'request', agreed: true })
  const events = await log.readAll()
  assert.equal(events.length, 2)
  assert.equal(events[0].type, 'decision')
  assert.equal(events[1].type, 'compare')
  assert.equal(events[1].eventId, id)
  assert.equal(events[0].primary, 'request')
  assert.equal(events[0].latencyMs, 12)
})

test('log: cleanup removes events older than the window and keeps recent ones', async () => {
  const fs = makeFs()
  const now = 1_700_000_000_000
  const log = new DecisionLog('/log', undefined, () => now, fs)
  fs.dump().set('/log', [
    JSON.stringify(baseEvent({ ts: now - 2 * 86_400_000, eventId: 'old' })),
    JSON.stringify(baseEvent({ ts: now - 1_000, eventId: 'fresh' })),
    'not json',
  ].join('\n') + '\n')
  await log.prune(1)
  const events = await log.readAll()
  assert.deepEqual(events.map(event => event.eventId), ['fresh'])
})

test('log: 30-day retention keeps a 29-day-old event, 1-day retention drops it', async () => {
  for (const [days, expected] of [[30, true], [1, false]] as const) {
    const fs = makeFs()
    const now = 1_700_000_000_000
    const log = new DecisionLog('/log', undefined, () => now, fs)
    fs.dump().set('/log', `${JSON.stringify(baseEvent({ ts: now - 29 * 86_400_000 }))}\n`)
    await log.prune(days)
    assert.equal((await log.readAll()).length === 1, expected)
  }
})

test('log: malformed lines are skipped, no messages or original text are stored', async () => {
  const fs = makeFs()
  const log = new DecisionLog('/log', undefined, () => 1_700_000_000_000, fs)
  fs.dump().set('/log', `garbage\n${JSON.stringify({ ...baseEvent(), text: 'secret message body' })}\n`)
  const events = await log.readAll()
  assert.equal(events.length, 1)
  assert.equal('text' in events[0], false)
})

test('caller: hook receives ok, failed and off outcomes exactly once', async () => {
  const outcomes: DecisionOutcome[] = []
  const deps: DecisionCallerDeps = {
    config: {
      decisionEnabled: { get: () => true },
      decisionClassify: { get: () => true },
      decisionReview: { get: () => false },
      decisionGoal: { get: () => false },
      decisionBackend: { get: () => 'native' },
      decisionModel: { get: () => '' },
      decisionTimeoutMs: { get: () => 1000 },
    },
    keyDeps: { env: {}, credentialResolver: async () => undefined },
    keyOk: async () => false,
    apiKey: async () => '',
    onResult: outcome => { outcomes.push(outcome) },
  }
  await decisionCaller(deps).classify('text', undefined, 'm1')
  assert.equal(outcomes.length, 1)
  assert.equal(outcomes[0].kind, 'failed')
  assert.equal(outcomes[0].code, 'no-key')
  assert.equal(outcomes[0].messageId, 'm1')
  outcomes.length = 0
  const off = decisionCaller({
    ...deps,
    config: { ...deps.config, decisionClassify: { get: () => false } },
  })
  await off.classify('text')
  assert.equal(outcomes.length, 1)
  assert.equal(outcomes[0].kind, 'off')
})

test('stats: p50/p95, failures, agreement and empty data', () => {
  const p50 = percentileOf([100, 200, 300, 400], 0.5)
  const p95 = percentileOf([100, 200, 300, 400], 0.95)
  assert.equal(p50, 200)
  assert.equal(p95, 400)
  assert.equal(percentileOf([], 0.5), undefined)
  const stamp = 1_700_000_000_000
  const events: DecisionEvent[] = [
    baseEvent({ ts: stamp, eventId: 'a', site: 'classify', primary: 'request', latencyMs: 100 }),
    baseEvent({ ts: stamp + 1, eventId: 'b', site: 'classify', kind: 'failed', code: 'timeout' }),
    baseEvent({ ts: stamp + 2, eventId: 'c', site: 'goal', primary: 1, latencyMs: 500 }),
    baseEvent({ ts: stamp + 3, type: 'compare', eventId: 'a', site: 'classify', agreed: true, plannerKind: 'request' }),
    baseEvent({ ts: stamp + 4, type: 'compare', eventId: 'b', site: 'classify' }),
    baseEvent({ ts: stamp + 5, type: 'compare', eventId: 'c', site: 'goal', agreed: false, plannerKind: 0 }),
  ]
  const stats = decisionStatsOf(events)
  assert.equal(stats.sites.classify.calls, 2)
  assert.equal(stats.sites.classify.failures, 1)
  assert.equal(stats.sites.classify.p50, 100)
  assert.equal(stats.sites.classify.p95, 100)
  assert.equal(stats.sites.classify.compared, 1)
  assert.equal(stats.sites.classify.agreed, 1)
  assert.equal(stats.sites.goal.compared, 1)
  assert.equal(stats.sites.goal.agreed, 0)
  assert.equal(stats.sites.review.calls, 0)
  assert.equal(stats.window.events, 6)
  const empty = decisionStatsOf([])
  assert.equal(empty.sites.review.p50, undefined)
  assert.equal(empty.window.from, undefined)
})

test('rpc: envelope validation and an enabled/disabled stats reply', async () => {
  const raw = { type: 'client-request', rpcId: 'rpc-1', method: 'dsh-orchestrator/decision-stats', payload: {} }
  const parsed = parseClientRequestFallback(raw, 'dsh-orchestrator/decision-stats')
  assert.equal(parsed.success, true)
  assert.equal(parseClientRequestFallback({ ...raw, method: 'wrong' }, 'dsh-orchestrator/decision-stats').success, false)
  let enabled = false
  const registered: Array<{ path: string, methods: readonly string[], fetch(request: Request): Promise<Response> }> = []
  registerDecisionStatsRpc({ connection: { fetch: { register: (route: typeof registered[number]) => registered.push(route) } } } as never, {
    readAll: async () => [baseEvent()],
    isEnabled: () => enabled,
  })
  assert.equal(registered.length, 1)
  assert.equal(registered[0].path, DECISION_STATS_API_PATH)
  const request = () => new Request('http://localhost/api/dsh-orchestrator/decision-stats', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(raw),
  })
  const off = await registered[0].fetch(request())
  const offBody = await off.json() as { result: { value: { enabled: boolean, window: { events: number } } } }
  assert.equal(offBody.result.value.window.events, 0)
  assert.equal(offBody.result.value.enabled, false)
  enabled = true
  const on = await registered[0].fetch(request())
  const onBody = await on.json() as { result: { value: { enabled: boolean, window: { events: number } } } }
  assert.equal(onBody.result.value.window.events, 1)
  assert.equal(onBody.result.value.enabled, true)
})

test('client: decision keys are unique and the retention key is present exactly once', () => {
  const source = readFileSync(join(process.cwd(), 'client', 'index.js'), 'utf8')
  const block = /const DECISION_KEYS = \[([\s\S]*?)\]/.exec(source)?.[1] ?? ''
  const keys = [...block.matchAll(/'([^']+)'/g)].map(match => match[1])
  assert.equal(new Set(keys).size, keys.length)
  assert.equal(keys.filter(key => key === 'decisionLogRetentionDays').length, 1)
  assert.equal(source.includes('decisionLogRetentionDays: { min: 1, max: 30'), true)
})

test('compare: classification marker parsing is strict and case-insensitive', () => {
  assert.equal(plannerKindOf('Classification: request'), 'request')
  assert.equal(plannerKindOf('  CLASSIFICATION: Change  '), 'change')
  assert.equal(plannerKindOf('I think this is a request'), 'unparsed')
  assert.equal(plannerKindOf('Classification: bogus'), 'unparsed')
})

test('compare: review and goal agreement use real tool-call facts', () => {
  assert.equal(reviewAgreement('accept', false), true)
  assert.equal(reviewAgreement('accept', true), false)
  assert.equal(reviewAgreement('send-back', true), true)
  assert.equal(reviewAgreement('user-needed', true), undefined)
  assert.equal(goalAgreement(1, true), true)
  assert.equal(goalAgreement(1, false), false)
  assert.equal(goalAgreement(0, false), true)
  assert.equal(goalAgreement('true', true), true)
  assert.equal(shouldRecord('ok'), true)
  assert.equal(shouldRecord('failed'), true)
  assert.equal(shouldRecord('off'), false)
})

test('caller: hook receives a fully populated ok outcome and a throwing hook never changes the result', async () => {
  const outcomes: DecisionOutcome[] = []
  const config = {
    decisionEnabled: { get: () => true }, decisionClassify: { get: () => true },
    decisionReview: { get: () => false }, decisionGoal: { get: () => false },
    decisionBackend: { get: () => 'native' }, decisionModel: { get: () => '' },
    decisionTimeoutMs: { get: () => 1000 },
  }
  const body = {
    model: 'jev-1.13.0',
    answers: {
      kind: { type: 'choice', choice: 'request', confidence: 0.82, probabilities: { request: 0.82, change: 0.05, unrelated: 0.05, status: 0.04, cancel: 0.04 } },
      multi: { type: 'noul', noul: 0.1 },
    },
  }
  const jsonResponse = (value: unknown) => new Response(JSON.stringify(value), { status: 200, headers: { 'content-type': 'application/json' } })
  const fetchImpl = (async () => jsonResponse(body)) as unknown as typeof fetch
  const caller = decisionCaller({
    config, keyDeps: { env: {} }, keyOk: async () => true, apiKey: async () => 'k',
    fetchImpl, onResult: outcome => { outcomes.push(outcome) },
  })
  const result = await caller.classify('text', undefined, 'm-ok')
  assert.equal(result.kind, 'ok')
  assert.equal(outcomes.length, 1)
  assert.equal(outcomes[0].kind, 'ok')
  assert.equal(outcomes[0].primary, 'request')
  assert.equal(outcomes[0].confidence, 0.82)
  assert.equal(outcomes[0].model, 'jev-1.13.0')
  assert.equal(outcomes[0].truncated, false)
  assert.ok(typeof outcomes[0].latencyMs === 'number')
  assert.equal(outcomes[0].messageId, 'm-ok')
  const throwing = decisionCaller({
    config, keyDeps: { env: {} }, keyOk: async () => true, apiKey: async () => 'k',
    fetchImpl, onResult: () => { throw new Error('sink exploded') },
  })
  const after = await throwing.classify('text')
  assert.equal(after.kind, 'ok')
})

test('compare: a handoff in the first pass does not leak into the review step', () => {
  const scope = new PlannerToolScope()
  scope.add('orchestrator_handoff')
  assert.equal(scope.has('orchestrator_handoff'), true)
  // Executor → planner/review transition clears the scope.
  scope.clear()
  const didHandoff = scope.has('orchestrator_handoff')
  assert.equal(didHandoff, false)
  assert.equal(reviewAgreement('accept', didHandoff), true)
})
