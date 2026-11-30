/**
 * User-editable configuration for the orchestrator virtual provider.
 *
 * Every leaf field is `.volatile()`: dsh-settings projects the static schema
 * into the entry's settings form, and volatile-only edits swap the live
 * references in place (no plugin remount). Values are read through `.get()`.
 *
 * Empty provider/model/effort strings are sentinels: the actual planner and
 * executor routes are chosen on the settings page before the virtual model is
 * useful. The numeric limits are scaffolding for the future orchestration loop.
 *
 * Two layers, both persisted in the profile's cordis patch file:
 *
 * - the top-level fields are the **global** values;
 * - `workspaces` holds per-workspace overrides keyed by the session's absolute
 *   working directory, and `workspaceScoped` (default on) decides whether the
 *   overrides apply at all.
 *
 * The loop resolves `global ⊕ workspaces[cwd]` per session, so two workspaces
 * can run the same plugin with different planner/executor routes. Keeping the
 * overrides inside this entry (rather than in files of their own) is what lets
 * the settings form stay the only writer: the profile patch already is a file,
 * and it is the one document the config editor validates and reloads.
 */
import z from '@deepseek-ai/schemastery'
import type { Volatile } from '@deepseek-ai/cordis'

/** One route: provider/model plus an optional reasoning effort ('' = model default). */
export interface RouteConfig {
  provider: Volatile<string>
  model: Volatile<string>
  effort: Volatile<string>
}

/**
 * A workspace's overrides. Every field is optional and absent means "inherit
 * the global value"; a nested route merges field by field.
 */
export interface WorkspaceOverride {
  planner?: Partial<Record<'provider' | 'model' | 'effort', string>>
  executor?: Partial<Record<'provider' | 'model' | 'effort', string>>
  enabled?: boolean
  executorStepCap?: number
  toolFailThreshold?: number
  maxReviewRounds?: number
}

export interface Config {
  planner: RouteConfig
  executor: RouteConfig
  /** Master switch; off = plugin inert (no role switching). */
  enabled: Volatile<boolean>
  /** Every N executor steps, hand control to the planner for a progress review. */
  executorStepCap: Volatile<number>
  /** Consecutive executor tool failures (isError or bash `[exit code: N≠0]`) before returning to the planner. */
  toolFailThreshold: Volatile<number>
  maxReviewRounds: Volatile<number>
  /** Apply the per-workspace overrides below; default on. */
  workspaceScoped: Volatile<boolean>
  /** Per-workspace overrides keyed by the session's absolute working directory. */
  workspaces: Volatile<Record<string, WorkspaceOverride>>
}

/** A partial route inside a workspace override: every key optional, no defaults. */
const OverrideRoute = z.object({
  provider: z.string(),
  model: z.string(),
  effort: z.string(),
})

const WorkspaceOverrideConfig = z.object({
  planner: OverrideRoute,
  executor: OverrideRoute,
  enabled: z.boolean(),
  executorStepCap: z.number(),
  toolFailThreshold: z.number(),
  maxReviewRounds: z.number(),
})

export const Config = z.object({
  planner: z.object({
    provider: z.string().default('').volatile(),
    model: z.string().default('').volatile(),
    effort: z.string().default('').volatile(),
  }),
  executor: z.object({
    provider: z.string().default('').volatile(),
    model: z.string().default('').volatile(),
    effort: z.string().default('').volatile(),
  }),
  enabled: z.boolean().default(false).volatile(),
  executorStepCap: z.number().default(30).volatile(),
  toolFailThreshold: z.number().default(2).volatile(),
  maxReviewRounds: z.number().default(2).volatile(),
  workspaceScoped: z.boolean().default(true).volatile(),
  workspaces: z.dict(WorkspaceOverrideConfig).default({}).volatile(),
})
