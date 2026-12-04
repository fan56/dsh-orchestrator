/**
 * Quota parsing and provider identification tests. Real response shapes from
 * the three providers' documented usage endpoints (see src/quota.ts header).
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  formatQuota,
  identifyProvider,
  isChinaRoute,
  parseMinimaxRemains,
  parseOpencodeUsage,
  parseQuotaBody,
  parseZaiLimit,
  quotaLevel,
} from '../quota.js'

// ---------------------------------------------------------------- identification

test('identifyProvider: route-id prefixes', () => {
  assert.equal(identifyProvider('opencode-go', undefined), 'opencode')
  assert.equal(identifyProvider('opencode-go-chat', undefined), 'opencode')
  assert.equal(identifyProvider('opencode-go-resp', ''), 'opencode')
  assert.equal(identifyProvider('zai-coding-cn', undefined), 'zai')
  assert.equal(identifyProvider('zai', undefined), 'zai')
  assert.equal(identifyProvider('minimax-cn', undefined), 'minimax')
  assert.equal(identifyProvider('minimax', undefined), 'minimax')
})

test('identifyProvider: baseURL domain fallback', () => {
  assert.equal(identifyProvider('custom-gateway', 'https://api.z.ai/v1'), 'zai')
  assert.equal(identifyProvider('custom-gateway', 'https://open.bigmodel.cn/api/paas/v4'), 'zai')
  assert.equal(identifyProvider('custom-gateway', 'https://www.minimax.cn/v1'), 'minimax')
  assert.equal(identifyProvider('custom-gateway', 'https://api.minimaxi.com/v1'), 'minimax')
  assert.equal(identifyProvider('opencode-go', 'https://opencode.ai/inference/go/v1'), 'opencode')
  // A declared baseURL that is not a provider's official host makes the route
  // unsupported: a proxy/gateway key must never reach a provider endpoint.
  assert.equal(identifyProvider('minimax-proxy', 'https://openrouter.ai/api/v1'), undefined)
  assert.equal(identifyProvider('zai-gateway', 'https://internal.corp/v1'), undefined)
  assert.equal(identifyProvider('custom-gateway', 'https://api.example.com/v1'), undefined)
  assert.equal(identifyProvider('custom-gateway', 'not a url'), undefined)
  assert.equal(identifyProvider('custom-gateway', undefined), undefined)
})

test('identifyProvider: id matching respects separator boundaries', () => {
  // Bare-substring collisions must not match.
  assert.equal(identifyProvider('zaicn', undefined), undefined)
  assert.equal(identifyProvider('minimaxproxy', undefined), undefined)
  assert.equal(identifyProvider('mycnproxy', undefined), undefined)
})

test('identifyProvider: an unparsable declared baseURL is unsupported, not built-in', () => {
  // A declared-but-unparsable baseURL (e.g. a missing scheme on a proxy)
  // must never fall back to id-based identification and its official hosts.
  assert.equal(identifyProvider('minimax-cn', '127.0.0.1:8080/v1'), undefined)
  assert.equal(identifyProvider('zai-coding-cn', '[::1]:8080/v1'), undefined)
  assert.equal(isChinaRoute('minimax-cn', '127.0.0.1:8080/v1'), false)
})

test('identifyProvider: id wins only when no baseURL is declared', () => {
  // Built-in catalog routes carry no baseURL, so the id decides.
  assert.equal(identifyProvider('opencode-go', undefined), 'opencode')
  // A declared baseURL decides even when the id names another provider.
  assert.equal(identifyProvider('opencode-go', 'https://api.z.ai/v1'), 'zai')
})

test('isChinaRoute', () => {
  // Built-in route ids: separator-boundary `-cn` segments only.
  assert.equal(isChinaRoute('zai-coding-cn', undefined), true)
  assert.equal(isChinaRoute('minimax-cn', undefined), true)
  assert.equal(isChinaRoute('minimax_2_cn', undefined), true)
  // Bare substrings and unrelated segments must not read as China.
  assert.equal(isChinaRoute('zai-cny', undefined), false)
  assert.equal(isChinaRoute('zaicn', undefined), false)
  assert.equal(isChinaRoute('mycnproxy', undefined), false)
  assert.equal(isChinaRoute('zai', undefined), false)
  assert.equal(isChinaRoute('opencode-go', undefined), false)
})

test('isChinaRoute: declared baseURL hostname decides', () => {
  assert.equal(isChinaRoute('zai', 'https://open.bigmodel.cn/v1'), true)
  assert.equal(isChinaRoute('zai', 'https://api.z.ai/v1'), false)
  assert.equal(isChinaRoute('zai-coding-cn', 'https://api.z.ai/v1'), false)
  assert.equal(isChinaRoute('my-minimax', 'https://api.minimaxi.com/v1'), true)
  assert.equal(isChinaRoute('my-minimax', 'https://www.minimax.cn/v1'), true)
  assert.equal(isChinaRoute('my-minimax', 'https://www.minimax.io/v1'), false)
  // An unsupported host falls back to the `.cn` suffix heuristic.
  assert.equal(isChinaRoute('custom', 'https://mirror.example.cn/v1'), true)
  assert.equal(isChinaRoute('custom', 'https://api.example.com/v1'), false)
})

// ---------------------------------------------------------------- opencode go

test('parseOpencodeUsage: three windows', () => {
  const body = {
    rolling: { status: 'ok', percent: 30, resetsAt: '2026-12-03T18:00:00Z' },
    weekly: { status: 'ok', percent: 12, resetsAt: 1766000000 },
    monthly: { status: 'ok', percent: 3, resetsAt: '2026-12-31T00:00:00Z' },
  }
  const parsed = parseOpencodeUsage(body)
  assert.equal(parsed.error, undefined)
  assert.deepEqual(parsed.windows.map(w => [w.key, w.remainingPct]), [['5h', 70], ['w', 88], ['m', 97]])
  assert.equal(typeof parsed.windows[0].resetsAt, 'number')
  // Bare epoch seconds normalized to ms.
  assert.equal(parsed.windows[1].resetsAt, 1766000000000)
})

test('parseOpencodeUsage: live 2026-12-04 body with usage envelope', () => {
  const body = {
    usage: {
      rolling: { status: 'ok', percent: 0, resetsAt: '2026-12-04T03:48:14.000Z' },
      weekly: { status: 'ok', percent: 17, resetsAt: '2026-12-07T00:00:00.000Z' },
      monthly: { status: 'ok', percent: 78, resetsAt: '2026-12-09T04:40:10.000Z' },
    },
  }
  const parsed = parseQuotaBody('opencode', body)
  assert.equal(parsed.error, undefined)
  assert.deepEqual(parsed.windows.map(w => [w.key, w.remainingPct]), [['5h', 100], ['w', 83], ['m', 22]])
})

test('parseOpencodeUsage: missing and malformed windows are skipped', () => {
  const parsed = parseOpencodeUsage({ rolling: { percent: 'x' }, weekly: null, monthly: { percent: 55 } })
  assert.deepEqual(parsed.windows.map(w => [w.key, w.remainingPct]), [['m', 45]])
  assert.equal(parseOpencodeUsage([]).error, 'body is not an object')
  assert.equal(parseOpencodeUsage({}).error, 'no usable usage windows')
  assert.equal(parseOpencodeUsage(null).error, 'body is not an object')
})

// ---------------------------------------------------------------- zai

test('parseZaiLimit: 5h + weekly + monthly', () => {
  const body = {
    limits: [
      { kind: 'TOKENS_LIMIT', unit: 3, number: 5, percent: 30, resetTime: '2026-12-04T02:00:00+08:00' },
      { kind: 'CREDIT_LIMIT', unit: 6, number: 1, percent: 12, resetTime: '2026-12-08T00:00:00+08:00' },
      { kind: 'TIME_LIMIT', percent: 3, resetTime: '2027-01-01T00:00:00+08:00' },
    ],
  }
  const parsed = parseZaiLimit(body)
  assert.equal(parsed.error, undefined)
  assert.deepEqual(parsed.windows.map(w => [w.key, w.remainingPct]), [['5h', 70], ['w', 88], ['m', 97]])
})

test('parseZaiLimit: live 2026-12-04 body with data envelope', () => {
  const body = {
    code: 200,
    msg: '操作成功',
    data: {
      limits: [
        { type: 'CREDIT_LIMIT', unit: 3, number: 5, percentage: 29, nextResetTime: 1796352846273 },
        { type: 'CREDIT_LIMIT', unit: 6, number: 1, percentage: 91, nextResetTime: 1796353403983 },
      ],
      level: 'pro',
    },
    success: true,
  }
  const parsed = parseQuotaBody('zai', body)
  assert.equal(parsed.error, undefined)
  assert.deepEqual(parsed.windows.map(w => [w.key, w.remainingPct]), [['5h', 71], ['w', 9]])
  assert.deepEqual(parsed.windows.map(w => w.resetsAt), [1796352846273, 1796353403983])
})

test('parseZaiLimit: pro protocol without monthly row', () => {
  const parsed = parseZaiLimit({
    limits: [
      { kind: 'TOKENS_LIMIT', unit: 3, number: 5, percent: 41 },
      { kind: 'CREDIT_LIMIT', unit: 6, number: 1, percent: 7 },
    ],
  })
  assert.equal(parsed.error, undefined)
  assert.deepEqual(parsed.windows.map(w => w.key), ['5h', 'w'])
})

test('parseZaiLimit: malformed rows, unknown units, duplicate keys', () => {
  assert.equal(parseZaiLimit({}).error, 'body has no limits array')
  assert.equal(parseZaiLimit({ limits: [{ unit: 3, number: 5 }] }).error, 'no usable limit rows')
  const parsed = parseZaiLimit({
    limits: [
      { kind: 'TOKENS_LIMIT', unit: 3, number: 5, percent: 10 },
      { kind: 'TOKENS_LIMIT', unit: 3, number: 5, percent: 99 },
      { kind: 'OTHER', unit: 9, number: 9, percent: 50 },
      null,
    ],
  })
  assert.deepEqual(parsed.windows.map(w => w.key), ['5h'])
})

test('parseZaiLimit: window length guards against shorter quotas', () => {
  // A 1h quota (unit 3, number 1) must not displace the real 5h window.
  const parsed = parseZaiLimit({
    limits: [
      { kind: 'TOKENS_LIMIT', unit: 3, number: 1, percent: 70 },
      { kind: 'TOKENS_LIMIT', unit: 3, number: 5, percent: 30 },
    ],
  })
  assert.deepEqual(parsed.windows.map(w => [w.key, w.remainingPct]), [['5h', 70]])
})

// ---------------------------------------------------------------- minimax

test('parseMinimaxRemains: inversion and status filter', () => {
  const parsed = parseMinimaxRemains({
    detail: [{
      model_name: 'general',
      five_hour_remains_percent: 70,
      five_hour_status: 2,
      week_remains_percent: 97,
      week_status: 2,
      month_remains_percent: 100,
      month_status: 3,
    }],
  })
  assert.equal(parsed.error, undefined)
  // month status 3 hidden; minimax values are already remaining (no inversion).
  assert.deepEqual(parsed.windows.map(w => [w.key, w.remainingPct]), [['5h', 70], ['w', 97]])
})

test('parseMinimaxRemains: plan not found', () => {
  const parsed = parseMinimaxRemains({ message: 'plan not found', detail: [] })
  assert.equal(parsed.error, 'plan not found')
  assert.deepEqual(parsed.windows, [])
})

test('parseMinimaxRemains: per-window reset times', () => {
  const fiveHourReset = 1766000000
  const weekReset = 1766500000
  const monthReset = '2027-01-01T00:00:00Z'
  const parsed = parseMinimaxRemains({
    detail: [{
      model_name: 'general',
      five_hour_remains_percent: 70,
      five_hour_reset_time: fiveHourReset,
      week_remains_percent: 97,
      week_reset_time: weekReset,
      month_remains_percent: 100,
      month_reset_time: monthReset,
    }],
  })
  assert.equal(parsed.error, undefined)
  assert.deepEqual(parsed.windows.map(w => w.resetsAt), [fiveHourReset * 1000, weekReset * 1000, Date.parse(monthReset)])
})

test('parseMinimaxRemains: plan not found only in the top-level message', () => {
  // Copy in an unrelated field must not hide a valid detail row.
  const parsed = parseMinimaxRemains({
    detail: [{
      model_name: 'general',
      five_hour_remains_percent: 70,
      five_hour_status: 2,
      note: 'upgrade from plan not found legacy tier',
    }],
  })
  assert.equal(parsed.error, undefined)
  assert.deepEqual(parsed.windows.map(w => [w.key, w.remainingPct]), [['5h', 70]])
  // Top-level error fields still hide the chip.
  assert.equal(parseMinimaxRemains({ message: 'plan not found', detail: [] }).error, 'plan not found')
  assert.equal(parseMinimaxRemains({ error: 'Plan Not Found' }).error, 'plan not found')
  assert.equal(parseMinimaxRemains({ base_resp: { status_msg: 'plan not found' } }).error, 'plan not found')
})

test('parseMinimaxRemains: malformed bodies', () => {
  assert.equal(parseMinimaxRemains({}).error, 'body has no detail array')
  assert.equal(parseMinimaxRemains({ detail: [] }).error, 'no plan row')
  assert.equal(parseMinimaxRemains(null).error, 'body is not an object')
  const parsed = parseMinimaxRemains({ detail: [{ model_name: 'other', five_hour_remains_percent: 10 }] })
  // Falls back to the only row when no `general` row exists.
  assert.deepEqual(parsed.windows.map(w => w.key), ['5h'])
})

// ---------------------------------------------------------------- dispatch + format

test('parseQuotaBody dispatches by provider', () => {
  assert.equal(parseQuotaBody('opencode', {}).error, 'no usable usage windows')
  assert.equal(parseQuotaBody('zai', {}).error, 'body has no limits array')
  assert.equal(parseQuotaBody('minimax', {}).error, 'body has no detail array')
})

test('formatQuota renders existing windows only (percent remaining)', () => {
  assert.equal(formatQuota([{ key: '5h', remainingPct: 70 }, { key: 'm', remainingPct: 97 }]), '5h 70% | M 97%')
  assert.equal(formatQuota([{ key: '5h', remainingPct: 70 }, { key: 'w', remainingPct: 97 }]), '5h 70% | W 97%')
  assert.equal(formatQuota([]), '')
})

test('quotaLevel thresholds (remaining: <10 err, 10–20 warn, >20 ok)', () => {
  assert.equal(quotaLevel([{ key: '5h', remainingPct: 70 }]), 'ok')
  assert.equal(quotaLevel([{ key: '5h', remainingPct: 21 }]), 'ok')
  assert.equal(quotaLevel([{ key: '5h', remainingPct: 20.5 }]), 'ok')
  assert.equal(quotaLevel([{ key: '5h', remainingPct: 20 }]), 'warn')
  assert.equal(quotaLevel([{ key: '5h', remainingPct: 10 }]), 'warn')
  assert.equal(quotaLevel([{ key: '5h', remainingPct: 9.9 }]), 'err')
  assert.equal(quotaLevel([{ key: '5h', remainingPct: 0 }]), 'err')
  assert.equal(quotaLevel([{ key: '5h', remainingPct: 70 }, { key: 'm', remainingPct: 15 }]), 'warn')
  assert.equal(quotaLevel([{ key: '5h', remainingPct: 70 }, { key: 'm', remainingPct: 9 }]), 'err')
})

test('remainingFromUsed range-checks the raw value before inverting', () => {
  // Exposed through the parsers: 99.6% used is exhaustion (0% left), 100.4% is junk.
  assert.deepEqual(parseOpencodeUsage({ rolling: { percent: 99.6 } }).windows.map(w => w.remainingPct), [0])
  assert.deepEqual(parseOpencodeUsage({ rolling: { percent: 99.4 } }).windows.map(w => w.remainingPct), [1])
  assert.equal(parseOpencodeUsage({ rolling: { percent: 100.4 } }).error, 'no usable usage windows')
  assert.equal(parseOpencodeUsage({ rolling: { percent: -0.4 } }).error, 'no usable usage windows')
})

test('epochOf rejects the not-set sentinel', () => {
  const parsed = parseOpencodeUsage({ rolling: { percent: 30, resetsAt: 0 } })
  assert.equal(parsed.windows[0].resetsAt, undefined)
})

test('opencode three-window remaining text fits the widened chip cap', () => {
  // Regression: opencode is the only provider with three windows. The chip
  // used to clamp `.dsh-orc-quotaText` at 110px, clipping `5h 100% | W 83% | M 22%`.
  const parsed = parseOpencodeUsage({
    rolling: { percent: 0 }, weekly: { percent: 17 }, monthly: { percent: 78 },
  })
  const text = formatQuota(parsed.windows)
  assert.equal(text, '5h 100% | W 83% | M 22%')
  // 11px tabular-numeric: ~6.2px/char; keep a generous margin under 230px.
  assert.ok(text.length * 6.2 < 230, `text "${text}" would exceed a 230px cap`)
})
