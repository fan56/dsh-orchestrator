/**
 * The planner's on-disk record: the plan and every review conclusion of a
 * session, written under `<cwd>/.orchestrator/planner/<sanitized session id>/<seq>/`
 * in the session's working directory so a finished session can be read back.
 * One plan owns one `<seq>` directory (`plan-<round>.md` / `review-<round>.md`
 * inside), so a session's second plan never overwrites the first plan's files.
 *
 * Layout history: versions before the `<seq>` layer wrote flat
 * `plan-N.md` / `review-N.md` directly under `<session>/`. Those files are
 * neither migrated nor cleaned up — they stay where they are and new plans
 * always land in a numbered subdirectory.
 *
 * Pure helpers only, mirroring `decision/log`'s contract: nothing here throws
 * into the caller — a full disk, a read-only workspace or a bad session id
 * makes the write report failure and the loop continue without the record.
 *
 * @module planner-store
 */
import { existsSync, mkdirSync, readdirSync, realpathSync, writeFileSync } from 'node:fs'
import { join, sep } from 'node:path'

/**
 * The directory name for one session's planner artifacts. Session ids are
 * host-assigned, but they are not guaranteed to be filesystem-safe (numeric
 * ids, slugs with slashes), so every character outside `A-Za-z0-9._-` collapses
 * to `-`; the mapping is stable so a session always resolves to one directory.
 * The name is then capped at 80 characters: a very long id would otherwise
 * fail every write with ENAMETOOLONG. Truncation can map two distinct long ids
 * to the same directory (no hash suffix by design — accepted collision risk,
 * ids are host-generated and short in practice).
 */
export const SESSION_DIR_MAX_CHARS = 80

export function plannerSessionDirName(sessionId: string): string {
  const safe = sessionId
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^\.+/, '')
    .slice(0, SESSION_DIR_MAX_CHARS)
  return safe === '' ? 'session' : safe
}

/** Root directory of one session's planner artifacts under the session cwd. */
export function plannerStoreDir(cwd: string, sessionId: string): string {
  return join(cwd, '.orchestrator', 'planner', plannerSessionDirName(sessionId))
}

/** One plan's numbered subdirectory under the session root. */
export function plannerPlanDir(sessionDir: string, seq: number): string {
  return join(sessionDir, String(seq))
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
 * Sequence number for a session's NEXT plan: the largest purely numeric
 * subdirectory under `sessionDir` plus one, derived by a readdir scan so a
 * restart (no memory of previous plans) still lands on a fresh number. An
 * absent or unreadable session directory yields 0.
 */
export function nextPlanSeq(sessionDir: string): number {
  try {
    let max = -1
    for (const entry of readdirSync(sessionDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !/^\d+$/.test(entry.name)) continue
      const value = Number(entry.name)
      if (Number.isSafeInteger(value) && value > max) max = value
    }
    return max + 1
  } catch {
    return 0
  }
}

/** Result of one best-effort store operation; `error` carries code + message. */
export type PlannerStoreResult<T> = ({ ok: true } & T) | { ok: false, error: string }

function storeError(error: unknown): { ok: false, error: string } {
  const err = error as NodeJS.ErrnoException
  return { ok: false, error: `${err?.code ?? 'Error'}: ${err?.message ?? String(error)}` }
}

/** A plain artifact write: `ok`, or the filesystem reason it failed. */
export type ArtifactWriteResult = { ok: true } | { ok: false, error: string }

/**
 * Resolve and create the store directory for the session's next plan:
 * `<cwd>/.orchestrator/planner/<session>/<seq>` where `seq` comes from
 * {@link nextPlanSeq}. Fails closed with the filesystem reason when the
 * directory cannot be created, and refuses a directory that resolves outside
 * the workspace root — after mkdir, `realpathSync` resolves any symlink along
 * the path, so a planted `.orchestrator` or session symlink cannot redirect
 * the writes. Also seeds `<session>/.gitignore` (`*`) so the record never
 * pollutes the user's git workspace; that write is best-effort and ignored on
 * failure.
 */
export function openPlannerPlanDir(cwd: string, sessionId: string): PlannerStoreResult<{ dir: string, seq: number }> {
  try {
    const sessionDir = plannerStoreDir(cwd, sessionId)
    const seq = nextPlanSeq(sessionDir)
    const dir = plannerPlanDir(sessionDir, seq)
    mkdirSync(dir, { recursive: true })
    const realDir = realpathSync(dir)
    const realRoot = realpathSync(cwd)
    if (realDir !== realRoot && !realDir.startsWith(realRoot + sep)) {
      return { ok: false, error: `refusing ${dir}: it resolves outside the workspace root ${cwd}` }
    }
    const gitignore = join(sessionDir, '.gitignore')
    if (!existsSync(gitignore)) {
      try {
        writeFileSync(gitignore, '*\n', 'utf8')
      } catch { /* best-effort only */ }
    }
    return { ok: true, dir, seq }
  } catch (error: unknown) {
    return storeError(error)
  }
}

/**
 * Write one artifact, creating the directory tree as needed. Returns the
 * filesystem reason on failure (`code: message`) instead of throwing — the
 * caller logs and moves on; the loop itself is never interrupted by a failed
 * record.
 */
export function writePlannerArtifact(dir: string, file: string, content: string): ArtifactWriteResult {
  try {
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, file), content, 'utf8')
    return { ok: true }
  } catch (error: unknown) {
    return storeError(error)
  }
}
