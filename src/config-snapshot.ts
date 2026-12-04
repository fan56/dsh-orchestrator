/**
 * Local snapshot of the orchestrator's *model* configuration so that removing
 * and reinstalling the plugin does not lose the planner/executor routes.
 *
 * The plugin's live config lives in the profile's `cordis.patch.yml`, which
 * the host owns: uninstalling the plugin drops the entry with its config. This
 * module keeps a second, plugin-owned copy in the profile directory and
 * restores it on boot only when the entry is *completely unconfigured*
 * (both routes empty and no named combos) — so a patch that already carries
 * any configuration is never overwritten.
 *
 * Profile location is not guessed: the host exposes `profileContext.dir`
 * (a `@deepseek-ai/dsh-app-boot` service, present only in a dsh-launched
 * profile). Without it the feature is silently off — no file is read or
 * written. Snapshot writes are atomic (random-suffix temp + rename).
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Config as OrchestratorConfig } from './config.js'

/** Snapshot filename inside the active profile directory. */
export const SNAPSHOT_FILENAME = 'dsh-orchestrator.config.json'
/** Namespace of this plugin's config entry (matches `name` in index.ts). */
export const CONFIG_NAMESPACE = 'dsh-orchestrator'

/** Only model-related fields are snapshotted; behavior switches are not. */
export interface ConfigSnapshot {
  planner: { provider: string; model: string; effort: string }
  executor: { provider: string; model: string; effort: string }
  combos: Record<string, { planner: { provider: string; model: string; effort: string }, executor: { provider: string; model: string; effort: string } }>
  executorStepCap: number
  toolFailThreshold: number
  maxReviewRounds: number
  workspaceScoped: boolean
  workspaces: Record<string, unknown>
  plannerSkills: readonly string[]
}

export interface SettingsMutate {
  mutate(ns: string, ops: readonly { op: 'set', path: readonly string[], value: unknown }[]): Promise<void>
}

export interface SnapshotContext {
  /** Host service; `undefined` when not running in a dsh profile. */
  get(name: 'profileContext'): { dir: string; name: string } | undefined
  get(name: 'settings'): SettingsMutate | undefined
  get(name: string): unknown
  logger?: {
    info?: (format: string, ...args: unknown[]) => void
    warn?: (format: string, ...args: unknown[]) => void
  }
}

/** Restore result: the path when a write happened, otherwise undefined. */
export interface RestoreResult {
  path?: string
  error?: string
}

/**
 * The full boot restore: resolve the snapshot, check the live config is
 * completely unconfigured, and write all model fields back with one mutate.
 * Exported so the real restore path is driven directly by tests.
 */
export async function restoreConfigSnapshot(ctx: SnapshotContext, config: OrchestratorConfig): Promise<RestoreResult> {
  const path = snapshotPath(ctx)
  if (path === undefined) return {}
  if (!isUnconfigured(config)) return {}
  const snapshot = readSnapshot(path)
  if (snapshot === undefined) return {}
  const settings = ctx.get('settings')
  if (settings === undefined) return {}
  try {
    await settings.mutate(CONFIG_NAMESPACE, opsFromSnapshot(snapshot, config))
    return { path }
  } catch (error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Absolute snapshot path for a profile directory. */
export function snapshotPathOf(profileDir: string): string {
  return join(profileDir, SNAPSHOT_FILENAME)
}

/** Resolve the snapshot path from the host context, or undefined when unavailable. */
export function snapshotPath(ctx: SnapshotContext): string | undefined {
  const profile = ctx.get('profileContext')
  if (profile === undefined || typeof profile.dir !== 'string' || profile.dir === '') {
    ctx.logger?.info?.('dsh-orchestrator: no profileContext; config snapshot disabled')
    return undefined
  }
  return snapshotPathOf(profile.dir)
}

/** Extract the model-related fields from a live Config (Volatile leaves via .get()). */
export function snapshotFromConfig(config: OrchestratorConfig): ConfigSnapshot {
  const route = (r: { provider: { get(): string }, model: { get(): string }, effort: { get(): string } }) => ({
    provider: r.provider.get(), model: r.model.get(), effort: r.effort.get(),
  })
  return {
    planner: route(config.planner),
    executor: route(config.executor),
    combos: config.combos.get() as ConfigSnapshot['combos'],
    executorStepCap: config.executorStepCap.get(),
    toolFailThreshold: config.toolFailThreshold.get(),
    maxReviewRounds: config.maxReviewRounds.get(),
    workspaceScoped: config.workspaceScoped.get(),
    workspaces: config.workspaces.get() as Record<string, unknown>,
    plannerSkills: config.plannerSkills.get(),
  }
}

/**
 * True when the config is completely unconfigured: no planner route, no
 * executor route, no named combos. Any other state is left untouched.
 */
export function isUnconfigured(config: OrchestratorConfig): boolean {
  const noRoute = (r: { provider: { get(): string }, model: { get(): string } }) =>
    r.provider.get().trim() === '' && r.model.get().trim() === ''
  const combos = config.combos.get()
  const noCombos = combos === undefined || (isRecord(combos) && Object.keys(combos).length === 0)
  return noRoute(config.planner) && noRoute(config.executor) && noCombos
}

/**
 * Convert a snapshot to path-addressed settings ops for one `settings.mutate` call.
 * `workspaces` is only restored when the live config has no workspace overrides:
 * a user who cleared the global route but kept a workspace override must not
 * have that override replaced by an older snapshot.
 */
export function opsFromSnapshot(snapshot: ConfigSnapshot, config: OrchestratorConfig): Array<{ op: 'set', path: string[], value: unknown }> {
  const ops: Array<{ op: 'set', path: string[], value: unknown }> = []
  const set = (path: string[], value: unknown) => ops.push({ op: 'set', path, value })
  for (const role of ['planner', 'executor'] as const) {
    const r = snapshot[role]
    for (const field of ['provider', 'model', 'effort'] as const) set([role, field], r[field])
  }
  set(['combos'], snapshot.combos ?? {})
  const fields = ['executorStepCap', 'toolFailThreshold', 'maxReviewRounds', 'workspaceScoped', 'plannerSkills'] as const
  for (const field of fields) set([field], snapshot[field])
  const currentWorkspaces = config.workspaces.get()
  if (isRecord(currentWorkspaces) && Object.keys(currentWorkspaces).length > 0) {
    // Leave non-empty workspace overrides untouched.
  } else {
    set(['workspaces'], snapshot.workspaces ?? {})
  }
  return ops
}

/** Read a snapshot; malformed JSON or a non-object is ignored (returns undefined). */
export function readSnapshot(path: string): ConfigSnapshot | undefined {
  if (!existsSync(path)) return undefined
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
    return isRecord(parsed) ? parsed as unknown as ConfigSnapshot : undefined
  } catch {
    return undefined
  }
}

/** Atomic write: random-suffix temp in the same directory, then rename. */
export function writeSnapshot(path: string, snapshot: ConfigSnapshot): void {
  const temp = `${path}.${process.pid}.${Date.now()}.tmp`
  writeFileSync(temp, JSON.stringify(snapshot, null, 2) + '\n', 'utf8')
  renameSync(temp, path)
}

/** Stable JSON for de-dup: identical snapshots must not rewrite the file. */
export function snapshotFingerprint(snapshot: ConfigSnapshot): string {
  return JSON.stringify(snapshot)
}

/**
 * A de-duping saver for the document-updated hook. Returns whether a write
 * happened (false when the content is unchanged). The `last` fingerprint is
 * passed in and returned via the `SaveState` so callers keep it across calls.
 */
export interface SaveState { fingerprint: string }
export function saveSnapshotIfChanged(
  path: string,
  config: OrchestratorConfig,
  state: SaveState,
): boolean {
  // An empty config must never overwrite a real snapshot: at boot the host
  // emits a document-updated event before restore, while this.config is still
  // empty. Writing then would clobber the saved routes before we read them.
  if (isUnconfigured(config)) return false
  const fingerprint = snapshotFingerprint(snapshotFromConfig(config))
  if (fingerprint === state.fingerprint) return false
  writeSnapshot(path, snapshotFromConfig(config))
  state.fingerprint = fingerprint
  return true
}
