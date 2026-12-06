/**
 * The planner's on-disk record: the plan and every review conclusion of a
 * session, written under `<cwd>/.orchestrator/planner/<session>/` in the
 * session's working directory so a finished session can be read back.
 *
 * Pure helpers only, mirroring `decision/log`'s contract: nothing here throws
 * into the caller — a full disk, a read-only workspace or a bad session id
 * makes the write report failure and the loop continue without the record.
 *
 * @module planner-store
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * The directory name for one session's planner artifacts. Session ids are
 * host-assigned, but they are not guaranteed to be filesystem-safe (numeric
 * ids, slugs with slashes), so every character outside `A-Za-z0-9._-` collapses
 * to `-`; the mapping is stable so a session always resolves to one directory.
 */
export function plannerSessionDirName(sessionId: string): string {
  const safe = sessionId.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^\.+/, '')
  return safe === '' ? 'session' : safe
}

/** Root directory of one session's planner artifacts under the session cwd. */
export function plannerStoreDir(cwd: string, sessionId: string): string {
  return join(cwd, '.orchestrator', 'planner', plannerSessionDirName(sessionId))
}

/** File name of the plan handed off at round `round` of the current plan. */
export function planFileName(round: number): string {
  return `plan-${round}.md`
}

/**
 * File name of the review conclusion that judged round `round`'s work.
 * A send-back writes it from the handoff (round = the round that was judged);
 * an accepted round writes it from the completion path with the same number.
 */
export function reviewFileName(round: number): string {
  return `review-${round}.md`
}

/**
 * Write one artifact, creating the directory tree as needed. Returns false on
 * any filesystem failure — the caller logs and moves on; the loop itself is
 * never interrupted by a failed record.
 */
export function writePlannerArtifact(dir: string, file: string, content: string): boolean {
  try {
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, file), content, 'utf8')
    return true
  } catch {
    return false
  }
}
