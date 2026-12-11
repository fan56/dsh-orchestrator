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
 *
 * A virtual model id selects a combination: `orchestrator` is the top-level
 * default (the only one the workspace layer can override), and every
 * `orchestrator-<name>` reads its two routes from `combos[name]` while sharing
 * the global enable switch and thresholds.
 */
import { COMBO_PREFIX, DEFAULT_COMBO } from './config.js'
import type { ComboConfig, Config as OrchestratorConfig, WorkspaceOverride } from './config.js'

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
  /** Resolved ask style; `''` still means "neither layer configured it". */
  askStyle: string
}

/** Trim trailing separators so `/a/b/` and `/a/b` address the same workspace. */
export function workspaceKey(cwd: string): string {
  const trimmed = cwd.replace(/[\\/]+$/, '')
  return trimmed === '' ? cwd.slice(0, 1) : trimmed
}

/** Whether a model id belongs to this plugin's virtual provider. */
export function isVirtualModel(model: string): boolean {
  return model === DEFAULT_COMBO || (model.startsWith(COMBO_PREFIX) && model.length > COMBO_PREFIX.length)
}

/** Detached route strings from a config schema's volatile leaves. */
function readRoute(route: { provider: { get(): string }, model: { get(): string }, effort: { get(): string } }): RouteValues {
  return {
    provider: route.provider.get(),
    model: route.model.get(),
    effort: route.effort.get(),
  }
}

/** The global layer, read through the volatile refs. */
export function baseValues(config: OrchestratorConfig): ConfigValues {
  const globals = {
    enabled: config.enabled.get() === true,
    executorStepCap: config.executorStepCap.get(),
    toolFailThreshold: config.toolFailThreshold.get(),
    maxReviewRounds: config.maxReviewRounds.get(),
    askStyle: config.askStyle.get(),
  }
  return {
    ...globals,
    planner: readRoute(config.planner),
    executor: readRoute(config.executor),
  }
}

/**
 * Routes of a virtual model id. The default combo reads the top-level routes;
 * a named combo reads `combos[name]` but keeps the global switch and limits.
 * `undefined` means the id is not a usable orchestrator model.
 */
export function comboValues(config: OrchestratorConfig, model: string): ConfigValues | undefined {
  const base = baseValues(config)
  if (model === DEFAULT_COMBO) return base
  if (!model.startsWith(COMBO_PREFIX)) return undefined
  const name = model.slice(COMBO_PREFIX.length)
  if (name === '') return undefined
  const combo = config.combos.get()?.[name]
  if (combo === undefined) return undefined
  const plain = (route: ComboConfig['planner']): RouteValues => ({
    provider: route.provider,
    model: route.model,
    effort: route.effort,
  })
  return {
    ...base,
    planner: plain(combo.planner as ComboConfig['planner']),
    executor: plain(combo.executor as ComboConfig['executor']),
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
    // An empty override inherits: the `''` sentinel means "no workspace ask
    // style", so the workspace layer cannot express "ask every time" — only
    // the global default (also `''`) does that, by falling through to the ask.
    askStyle: override.askStyle !== undefined && override.askStyle !== ''
      ? override.askStyle
      : base.askStyle,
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
