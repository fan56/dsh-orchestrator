/**
 * Per-workspace configuration resolution.
 *
 * The plugin config carries a global layer plus `workspaces` (overrides keyed by
 * the session's absolute working directory). `resolveValues` folds the two for
 * one session: the loop and the adapter read the folded values, never the raw
 * refs, so a session in workspace A cannot pick up workspace B's routes.
 *
 * Everything here is pure and synchronous: `Volatile.get()` is cheap, and a
 * cache would have to be invalidated on every `settings/document-updated`.
 */
import type { Config as OrchestratorConfig, WorkspaceOverride } from './config.js'

/** The three strings of a route, detached from the volatile refs. */
export interface RouteValues {
  provider: string
  model: string
  effort: string
}

/** A resolved configuration snapshot for one session. */
export interface ConfigValues {
  enabled: boolean
  planner: RouteValues
  executor: RouteValues
  executorStepCap: number
  toolFailThreshold: number
  maxReviewRounds: number
}

/** Trim trailing separators so `/a/b/` and `/a/b` address the same workspace. */
export function workspaceKey(cwd: string): string {
  const trimmed = cwd.replace(/[\\/]+$/, '')
  return trimmed === '' ? cwd.slice(0, 1) : trimmed
}

/** The global layer, read through the volatile refs. */
export function baseValues(config: OrchestratorConfig): ConfigValues {
  return {
    enabled: config.enabled.get() === true,
    planner: {
      provider: config.planner.provider.get(),
      model: config.planner.model.get(),
      effort: config.planner.effort.get(),
    },
    executor: {
      provider: config.executor.provider.get(),
      model: config.executor.model.get(),
      effort: config.executor.effort.get(),
    },
    executorStepCap: config.executorStepCap.get(),
    toolFailThreshold: config.toolFailThreshold.get(),
    maxReviewRounds: config.maxReviewRounds.get(),
  }
}

/** Merge one override onto a route: absent keys inherit, present ones win. */
function mergeRoute(base: RouteValues, override: WorkspaceOverride['planner']): RouteValues {
  if (override === undefined) return base
  return {
    provider: override.provider ?? base.provider,
    model: override.model ?? base.model,
    effort: override.effort ?? base.effort,
  }
}

/** Fold one workspace's overrides onto the global values. */
export function applyOverride(base: ConfigValues, override: WorkspaceOverride | undefined): ConfigValues {
  if (override === undefined) return base
  return {
    enabled: override.enabled ?? base.enabled,
    planner: mergeRoute(base.planner, override.planner),
    executor: mergeRoute(base.executor, override.executor),
    executorStepCap: override.executorStepCap ?? base.executorStepCap,
    toolFailThreshold: override.toolFailThreshold ?? base.toolFailThreshold,
    maxReviewRounds: override.maxReviewRounds ?? base.maxReviewRounds,
  }
}

/** Look up a workspace entry, tolerating a trailing separator in either key. */
export function overrideFor(
  workspaces: Record<string, WorkspaceOverride>,
  cwd: string,
): WorkspaceOverride | undefined {
  const direct = workspaces[cwd]
  if (direct !== undefined) return direct
  const key = workspaceKey(cwd)
  const match = Object.keys(workspaces).find(candidate => workspaceKey(candidate) === key)
  return match === undefined ? undefined : workspaces[match]
}

/**
 * The configuration a session runs with: the global values, plus its
 * workspace's overrides when `workspaceScoped` is on and the session has a
 * working directory.
 */
export function resolveValues(
  config: OrchestratorConfig,
  cwd: string | undefined,
): ConfigValues {
  const base = baseValues(config)
  if (cwd === undefined || cwd === '') return base
  if (config.workspaceScoped.get() !== true) return base
  const override = overrideFor(config.workspaces.get() ?? {}, cwd)
  return applyOverride(base, override)
}

/** Render a route for command output; `''` when unconfigured. */
export function routeLabel(route: RouteValues): string {
  if (route.provider === '' || route.model === '') return ''
  return `${route.provider}/${route.model}${route.effort === '' ? '' : ` (${route.effort})`}`
}
