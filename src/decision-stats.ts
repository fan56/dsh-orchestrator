/**
 * Per-site aggregation of the decision log for the settings page.
 *
 * Latency percentiles are computed over successful calls only (`failed` has no
 * latency, `off` never reached the wire). Agreement is computed over `compare`
 * events that carry a boolean `agreed`; a decision without a compare is
 * "uncompared" and never counted as a disagreement.
 *
 * @module decision-stats
 */
import type { DecisionSite } from './decision/caller.js'
import type { DecisionEvent } from './decision/log.js'
import { retentionDaysOf } from './decision/log.js'

/** One row of the settings table. */
export interface DecisionSiteStats {
  calls: number
  failures: number
  p50: number | undefined
  p95: number | undefined
  compared: number
  agreed: number
}

/** The full stats reply. */
export interface DecisionStatsReply {
  /** False means the decision layer is off; the table shows a disabled notice. */
  enabled: boolean
  sites: Record<DecisionSite, DecisionSiteStats>
  window: { from: number | undefined, to: number | undefined, events: number }
}

/** Nearest-rank percentile; undefined on an empty sample. */
export function percentileOf(samples: readonly number[], p: number): number | undefined {
  if (samples.length === 0) return undefined
  const sorted = [...samples].sort((left, right) => left - right)
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))
  return sorted[index]
}

/** Aggregate one log snapshot. A fresh (empty) log answers all zeros. */
export function decisionStatsOf(events: readonly DecisionEvent[]): DecisionStatsReply {
  const sites: DecisionSite[] = ['classify', 'review', 'goal']
  const out = {} as Record<DecisionSite, DecisionSiteStats>
  const latencies = {} as Record<DecisionSite, number[]>
  const compared = {} as Record<DecisionSite, number>
  const agreed = {} as Record<DecisionSite, number>
  for (const site of sites) {
    out[site] = { calls: 0, failures: 0, p50: undefined, p95: undefined, compared: 0, agreed: 0 }
    latencies[site] = []
    compared[site] = 0
    agreed[site] = 0
  }
  // One compare event can arrive before its decision line in a concurrent
  // read, so index decisions by id first and attach comparisons afterwards.
  const decisions = new Map<string, DecisionEvent>()
  for (const event of events) if (event.type === 'decision') decisions.set(event.eventId, event)
  for (const event of events) {
    if (event.type === 'decision') {
      const row = out[event.site]
      row.calls += 1
      if (event.kind === 'failed') row.failures += 1
      if (event.kind === 'ok' && typeof event.latencyMs === 'number') latencies[event.site].push(event.latencyMs)
      continue
    }
    const decision = decisions.get(event.eventId)
    if (decision === undefined) continue
    if (typeof event.agreed !== 'boolean') continue
    compared[decision.site] += 1
    if (event.agreed === true) agreed[decision.site] += 1
  }
  for (const site of sites) {
    out[site].p50 = percentileOf(latencies[site], 0.5)
    out[site].p95 = percentileOf(latencies[site], 0.95)
    out[site].compared = compared[site]
    out[site].agreed = agreed[site]
  }
  const timestamps = events.map(event => event.ts).filter(Number.isFinite)
  return {
    enabled: true,
    sites: out,
    window: {
      from: timestamps.length === 0 ? undefined : Math.min(...timestamps),
      to: timestamps.length === 0 ? undefined : Math.max(...timestamps),
      events: events.length,
    },
  }
}

/** Retention text shown under the table. */
export function retentionText(days: number | undefined): string {
  const value = retentionDaysOf(days)
  return `${value} day${value === 1 ? '' : 's'}`
}
