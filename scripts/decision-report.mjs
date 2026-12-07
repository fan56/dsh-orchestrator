#!/usr/bin/env node
/**
 * Human-readable aggregation of the local decision telemetry log.
 *
 * Usage: node scripts/decision-report.mjs [--days N] [path]
 *   --days N  only events within the last N days (default: all)
 *   path      log file (default: $DSH_HOME/orchestrator/decisions.jsonl or ~/.dsh/...)
 *
 * Never prints message text — the log never contains it.
 */
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

const DAY_MS = 86_400_000
const SITES = ['classify', 'review', 'goal']

function logPath() {
  const home = process.env.DSH_HOME?.trim() ? process.env.DSH_HOME : join(homedir(), '.dsh')
  return join(home, 'orchestrator', 'decisions.jsonl')
}

function percentile(samples, p) {
  if (samples.length === 0) return null
  const sorted = [...samples].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))]
}

async function main() {
  const args = process.argv.slice(2)
  let days
  let file
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--days') {
      const raw = args[++i]
      const parsed = Number(raw)
      if (!Number.isInteger(parsed) || parsed < 1) throw new Error(`--days must be a positive integer, got ${raw}`)
      days = parsed
    } else if (args[i].startsWith('--')) {
      throw new Error(`unknown option: ${args[i]}`)
    } else {
      file = args[i]
    }
  }
  const path = file ?? logPath()
  let text
  try {
    text = await readFile(path, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') {
      console.log(`No decision log at ${path}`)
      return
    }
    throw error
  }
  const cutoff = days === undefined ? -Infinity : Date.now() - days * DAY_MS
  const events = []
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue
    try {
      const event = JSON.parse(line)
      if (typeof event.ts === 'number' && event.ts >= cutoff) events.push(event)
    } catch {
      // Skip malformed lines silently: a human reader wants the aggregate,
      // not a stack trace from an interrupted append.
    }
  }
  const decisions = new Map(events.filter(event => event.type === 'decision').map(event => [event.eventId, event]))
  const rows = Object.fromEntries(SITES.map(site => [site, { calls: 0, failures: 0, codes: {}, latencies: [], compared: 0, agreed: 0, uncompared: 0 }]))
  for (const event of events) {
    if (event.type !== 'decision') continue
    const row = rows[event.site]
    if (row === undefined) continue
    row.calls += 1
    if (event.kind === 'failed') {
      row.failures += 1
      row.codes[event.code ?? 'unknown'] = (row.codes[event.code ?? 'unknown'] ?? 0) + 1
    }
    if (event.kind === 'ok' && typeof event.latencyMs === 'number') row.latencies.push(event.latencyMs)
  }
  for (const event of events) {
    if (event.type !== 'compare' || typeof event.agreed !== 'boolean') continue
    const decision = decisions.get(event.eventId)
    if (decision === undefined) continue
    const row = rows[decision.site]
    if (row === undefined) continue
    row.compared += 1
    if (event.agreed === true) row.agreed += 1
  }
  for (const row of Object.values(rows)) row.uncompared = row.calls - row.compared

  console.log(`Decision telemetry — ${path}${days === undefined ? '' : ` (last ${days} days)`}`)
  console.log(`Events: ${events.length}`)
  console.log()
  console.log('site      calls  fail  p50(ms)  p95(ms)  compared  agreement  uncompared')
  for (const site of SITES) {
    const row = rows[site]
    const p50 = percentile(row.latencies, 0.5)
    const p95 = percentile(row.latencies, 0.95)
    const agreement = row.compared === 0 ? '—' : `${Math.round(row.agreed / row.compared * 100)}% (${row.agreed}/${row.compared})`
    console.log([
      site.padEnd(9),
      String(row.calls).padStart(5),
      String(row.failures).padStart(5),
      (p50 === null ? '—' : String(Math.round(p50))).padStart(8),
      (p95 === null ? '—' : String(Math.round(p95))).padStart(8),
      String(row.compared).padStart(9),
      agreement.padStart(11),
      String(row.uncompared).padStart(11),
    ].join(' '))
  }
  console.log()
  for (const site of SITES) {
    const codes = rows[site].codes
    const keys = Object.keys(codes)
    if (keys.length === 0) continue
    console.log(`${site} failures: ${keys.map(key => `${key}=${codes[key]}`).join(', ')}`)
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
