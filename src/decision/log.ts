/**
 * Local-only decision telemetry.
 *
 * Every decision call appends one `decision` line immediately. When the host
 * later reveals what the planner actually did, a second `compare` line carrying
 * the same `eventId` is appended. Nothing here throws into the caller: the
 * telemetry is advisory, so a full disk, a bad line, or a rename race only
 * produces a `warn` on the plugin logger.
 *
 * The file contains labels, confidences, ids and timings — never message text.
 * Its default home is `~/.dsh/orchestrator/decisions.jsonl`; `DSH_HOME` (when
 * set) replaces `~/.dsh`.
 *
 * @module decision/log
 */
import { appendFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'
import { z } from 'zod'
import type { DecisionSite } from './caller.js'

/** Event schema. Zod strips unknown keys, so a future field never breaks a reader. */
export const DecisionEventSchema = z.object({
  ts: z.number().int(),
  type: z.union([z.literal('decision'), z.literal('compare')]),
  eventId: z.string().min(1),
  sessionId: z.string().optional(),
  /** The user message id that triggered the call (classify / goal). */
  messageId: z.string().optional(),
  site: z.enum(['classify', 'review', 'goal']),
  backend: z.string().optional(),
  model: z.string().optional(),
  kind: z.enum(['ok', 'failed', 'off']),
  code: z.string().optional(),
  /** Primary decision label: classify kind / review verdict / goal needs_goal (0|1). */
  primary: z.union([z.string(), z.number()]).optional(),
  confidence: z.number().optional(),
  latencyMs: z.number().optional(),
  truncated: z.boolean().optional(),
  gated: z.boolean().optional(),
  /** compare-only: the planner's label parsed from its own output. */
  plannerKind: z.union([z.string(), z.number()]).optional(),
  agreed: z.boolean().optional(),
  note: z.string().optional(),
})
export type DecisionEvent = z.infer<typeof DecisionEventSchema>

/** What the plugin passes to the log for one call result. */
export interface DecisionRecord extends Omit<DecisionEvent, 'ts' | 'type' | 'eventId'> {}

/** Minimal logger seam; a warn-only logger is all this module needs. */
export interface LogWarn {
  warn?: (format: string, ...args: unknown[]) => void
}

/** Absolute path of the single append-only log file. */
export function decisionsLogPath(env: NodeJS.ProcessEnv = process.env): string {
  const base = env.DSH_HOME?.trim() !== '' && env.DSH_HOME !== undefined ? env.DSH_HOME : join(homedir(), '.dsh')
  return join(base, 'orchestrator', 'decisions.jsonl')
}

/** One day in epoch ms. */
export const DAY_MS = 86_400_000

/** Clamp a configured retention to the supported 1–30 day window. */
export function retentionDaysOf(value: number | undefined): number {
  return value !== undefined && Number.isFinite(value) ? Math.min(30, Math.max(1, Math.trunc(value))) : 7
}

/**
 * A file-backed decision log. Writes are serialized through a promise chain so
 * two concurrent tool calls cannot interleave partial lines; `readAll()` waits
 * for that same chain so a caller never sees a half-written event.
 */
export class DecisionLog {
  private writes: Promise<void> = Promise.resolve()
  /** Date key of the last successful prune (UTC day), so cleanup runs at most once a day. */
  private lastCleanupDay: string | undefined

  constructor(
    readonly path: string = decisionsLogPath(),
    private readonly logger?: LogWarn,
    private readonly now: () => number = Date.now,
    private readonly fs: LogFs = nodeFs,
  ) {}

  /** Append one decision event; returns the generated event id for later comparison. */
  append(record: DecisionRecord): string {
    const eventId = `${this.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
    const event: DecisionEvent = { ...record, ts: this.now(), type: 'decision', eventId }
    this.enqueue(() => this.appendLine(event))
    return eventId
  }

  /** Append a compare event linked to an earlier decision event. */
  compare(record: DecisionRecord & { eventId: string }): void {
    const event: DecisionEvent = { ...record, ts: this.now(), type: 'compare' }
    this.enqueue(() => this.appendLine(event))
  }

  /** Create the parent directory and run a retention sweep (at most once per day). */
  initialize(retentionDays: number): void {
    this.enqueue(async () => {
      await this.fs.mkdir(dirname(this.path), { recursive: true })
      await this.prune(retentionDays)
    })
  }

  /** Read and validate every line; malformed lines are skipped with a warning. */
  async readAll(): Promise<DecisionEvent[]> {
    await this.writes
    let text: string
    try {
      text = await this.fs.readFile(this.path, 'utf8')
    } catch (error: unknown) {
      if (isNotFound(error)) return []
      this.warn('reading decision log failed: %o', error)
      return []
    }
    const events: DecisionEvent[] = []
    for (const line of text.split('\n')) {
      if (line.trim() === '') continue
      try {
        events.push(DecisionEventSchema.parse(JSON.parse(line)))
      } catch (error: unknown) {
        this.warn('skipping malformed decision log line: %o', error)
      }
    }
    return events
  }

  /**
   * Remove events older than `retentionDays` by rewriting the file. A failed
   * sweep is only warned about; the original file stays intact because the
   * rewrite goes through a temp file and an atomic rename.
   */
  async prune(retentionDays: number): Promise<void> {
    const day = new Date(this.now()).toISOString().slice(0, 10)
    if (this.lastCleanupDay === day) return
    const days = retentionDaysOf(retentionDays)
    let lines: string[]
    let original: string
    try {
      original = await this.fs.readFile(this.path, 'utf8')
      lines = original.split('\n').filter(line => line.trim() !== '')
    } catch (error: unknown) {
      if (!isNotFound(error)) this.warn('decision log cleanup read failed: %o', error)
      this.lastCleanupDay = day
      return
    }
    const cutoff = this.now() - days * DAY_MS
    const kept = lines.filter(line => {
      try {
        const parsed = z.object({ ts: z.number() }).safeParse(JSON.parse(line))
        return !parsed.success || parsed.data.ts >= cutoff
      } catch {
        // An unparseable line is not evidence of age: keep it so the report
        // script can show it rather than silently losing data.
        return true
      }
    })
    if (kept.length === lines.length) {
      this.lastCleanupDay = day
      return
    }
    try {
      // Another profile may have appended between our read and the rewrite.
      // If the file changed, skip this cycle: append is atomic, rename is not,
      // and losing one event is worse than pruning a day late.
      const current = await this.fs.readFile(this.path, 'utf8')
      if (current !== original) return
      const temp = `${this.path}.${process.pid}.tmp`
      await this.fs.writeFile(temp, kept.length === 0 ? '' : `${kept.join('\n')}\n`)
      await this.fs.rename(temp, this.path)
      this.lastCleanupDay = day
    } catch (error: unknown) {
      this.warn('decision log cleanup rewrite failed: %o', error)
    }
  }

  /** Run a prune before the next append (at most once per day). */
  pruneBeforeWrite(retentionDays: number): void {
    this.enqueue(() => this.prune(retentionDays))
  }

  private enqueue(task: () => Promise<void>): void {
    this.writes = this.writes.then(task).catch((error: unknown) => {
      this.warn('decision log write failed: %o', error)
    })
  }

  private async appendLine(event: DecisionEvent): Promise<void> {
    const parsed = DecisionEventSchema.safeParse(event)
    if (!parsed.success) {
      this.warn('dropping invalid decision event: %o', parsed.error)
      return
    }
    await this.fs.mkdir(dirname(this.path), { recursive: true })
    await this.fs.appendFile(this.path, `${JSON.stringify(parsed.data)}\n`)
  }

  private warn(format: string, ...args: unknown[]): void {
    this.logger?.warn?.(format, ...args)
  }
}

/** File operations this module uses, injectable for tests. */
export interface LogFs {
  mkdir(path: string, options: { recursive: true }): Promise<string | undefined>
  appendFile(path: string, data: string): Promise<void>
  readFile(path: string, encoding: 'utf8'): Promise<string>
  writeFile(path: string, data: string): Promise<void>
  rename(from: string, to: string): Promise<void>
}

const nodeFs: LogFs = {
  mkdir: (path, options) => mkdir(path, options),
  appendFile: async (path, data) => { await appendFile(path, data) },
  readFile: async (path, encoding) => readFile(path, encoding),
  writeFile: async (path, data) => { await writeFile(path, data) },
  rename: async (from, to) => { await rename(from, to) },
}

function isNotFound(error: unknown): boolean {
  return error instanceof Error && (error as NodeJS.ErrnoException).code === 'ENOENT'
}

