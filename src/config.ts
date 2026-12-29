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
 * - the top-level fields are the **global** values and the first (default)
 *   combination, whose virtual model id is `orchestrator`;
 * - `combos` holds additional named combinations, exposed as virtual models
 *   `orchestrator-<name>`. A combination is just a planner/executor route pair;
 *   the enable switch and loop thresholds stay global across combinations;
 * - `workspaces` holds per-workspace overrides keyed by the session's absolute
 *   working directory, and `workspaceScoped` (default on) decides whether the
 *   overrides apply at all. They only affect the default combination.
 *
 * The loop resolves one combination's routes plus `workspaces[cwd]` for the
 * default combination per session, so two workspaces can run the same plugin
 * with different planner/executor routes. Keeping the overrides inside this
 * entry (rather than in files of their own) is what lets the settings form stay
 * the only writer: the profile patch already is a file, and it is the one
 * document the config editor validates and reloads.
 */
import z from '@deepseek-ai/schemastery'
import type { Volatile } from '@deepseek-ai/cordis'
import type { DecisionBackendName } from './decision/backends.js'

/** How the decision layer's review verdict is used. */
export type DecisionReviewMode = 'hint' | 'gate'

/** How parallel execution reacts when one sibling task fails. */
export type ParallelFailurePolicy = 'continue' | 'fail-fast'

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
  /**
   * This workspace's ask style. `''` (the schema default) means "inherit the
   * global value"; the resolution order is workspace → global → ask once.
   */
  askStyle?: string
  parallelEnabled?: boolean
  maxParallelTasks?: number
  taskTimeoutMs?: number
  parallelFailurePolicy?: ParallelFailurePolicy
  /**
   * This workspace's extra planner tool names. `undefined` inherits the global
   * list; an explicit `[]` clears the global extras for this workspace.
   */
  plannerExtraTools?: readonly string[]
}

/**
 * A named planner/executor route pair, exposed as `orchestrator-<name>`.
 * The whole `combos` dict is volatile, so its inner fields stay plain strings:
 * schemastery rejects a volatile leaf nested under a volatile dict.
 */
export interface ComboConfig {
  planner: { provider: string, model: string, effort: string }
  executor: { provider: string, model: string, effort: string }
}

/** Prefix of every non-default virtual model id. */
export const COMBO_PREFIX = 'orchestrator-'
/** Virtual model id of the first, fixed combination (the top-level routes). */
export const DEFAULT_COMBO = 'orchestrator'

export interface Config {
  planner: RouteConfig
  executor: RouteConfig
  /** Extra combinations keyed by their bare name; `orchestrator` is reserved. */
  combos: Volatile<Record<string, ComboConfig>>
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
  /** Skill names (including `disable-model-invocation: true` user-only skills) preloaded for the planner when absent from the visible session surface. */
  plannerSkills: Volatile<string[]>
  /** Extra tool names allowed for the planner beyond the built-in allowlist (no per-call argument check). */
  plannerExtraTools: Volatile<string[]>
  /** Dock quota chip master switch; off = the chip never renders and the host never queries usage endpoints. */
  quotaEnabled: Volatile<boolean>
  /** Show the Orchestrator shortcut in the left sidebar (default true); toggling updates the UI live. */
  showInSidebar: Volatile<boolean>
  /** Append concise unslop + talk-like-human writing rules to `timeline-report` requests routed through the orchestrator (default true). */
  timelineReportStyle: Volatile<boolean>
  /** Auto-open Timeline's right sidebar when the first task tree appears while using Orchestrator (default false). */
  timelineAutoOpenSidebar: Volatile<boolean>
  /**
   * Decision-model layer (Jev / Gemini Decisions). The master switch is off by
   * default: while off the plugin makes ZERO decision calls, exactly like
   * `quotaEnabled`. Each call site below has its own switch so a site can be
   * turned on and evaluated alone.
   */
  decisionEnabled: Volatile<boolean>
  /** Call site: classify the incoming user message (replaces the planner's self-labelled marker). */
  decisionClassify: Volatile<boolean>
  /** Call site: pre-screen the executor's report before the planner reviews it. */
  decisionReview: Volatile<boolean>
  /** Call site: judge goal lifecycle (needs a goal / complete / blocked). */
  decisionGoal: Volatile<boolean>
  /** Which decision backend serves the call ('zen' is reserved and rejected at resolve time). */
  decisionBackend: Volatile<DecisionBackendName>
  /** Pinned model id; '' = the backend's own default at call time. */
  decisionModel: Volatile<string>
  /** Per-call total deadline. */
  decisionTimeoutMs: Volatile<number>
  /**
   * How the review call site uses its verdict: `hint` injects it as review
   * context and the planner still decides; `gate` lets a confident verdict
   * skip the planner's review round.
   */
  decisionReviewMode: Volatile<DecisionReviewMode>
  /** Confidence at or above which a `gate` verdict is acted on; below it the planner reviews. */
  decisionReviewThreshold: Volatile<number>
  /** Days to keep local decision telemetry (1–30, default 7). */
  decisionLogRetentionDays: Volatile<number>
  /**
   * Which decision categories need the user's sign-off, as one string.
   *
   * - `''` — not configured. A session in a workspace with no override falls
   *   through to the global value; when that is empty too, the loop asks the
   *   user ONCE and writes the answer to the global value.
   * - `'none'` — explicitly nothing: every category is agent-decided and the
   *   loop never asks.
   * - anything else — the category list, separated by `,` or `、`
   *   (e.g. `安全问题、需求变化`).
   *
   * A plain string rather than a union of an enum and a free list: the host's
   * generic settings form renders a closed union as a select that cannot
   * express "none + arbitrary custom categories", and a workspace override
   * has to be distinguishable from "inherit" by emptiness alone.
   */
  askStyle: Volatile<string>
  /** Master switch for parallel DAG planning and subagent execution (default true). */
  parallelEnabled: Volatile<boolean>
  /** Maximum concurrent executor subagents per plan (1–8, default 3). */
  maxParallelTasks: Volatile<number>
  /** Per-task timeout in milliseconds (0 = no timeout, or 30000–3600000, default 1200000 (20 min)). */
  taskTimeoutMs: Volatile<number>
  /** Behavior when a parallel sibling fails ('continue' | 'fail-fast'). */
  parallelFailurePolicy: Volatile<ParallelFailurePolicy>
}

/** A partial route inside a workspace override: every key optional, no defaults. */
const OverrideRoute = z.object({
  provider: z.string(),
  model: z.string(),
  effort: z.string(),
})

/** Route schema shared by the top-level default combo and named combos. */
const RouteSchema = z.object({
  provider: z.string().default('').volatile(),
  model: z.string().default('').volatile(),
  effort: z.string().default('').volatile(),
})

/** Plain fields: the enclosing `combos` dict is already volatile. */
const ComboRouteSchema = z.object({
  provider: z.string().default(''),
  model: z.string().default(''),
  effort: z.string().default(''),
})

const ComboSchema = z.object({
  planner: ComboRouteSchema,
  executor: ComboRouteSchema,
})

const WorkspaceOverrideConfig = z.object({
  planner: OverrideRoute,
  executor: OverrideRoute,
  enabled: z.boolean(),
  executorStepCap: z.number(),
  toolFailThreshold: z.number(),
  maxReviewRounds: z.number(),
  // Same sentinel as the global field: '' = inherit the global ask style.
  askStyle: z.string().default(''),
  parallelEnabled: z.boolean(),
  maxParallelTasks: z.number(),
  taskTimeoutMs: z.number(),
  parallelFailurePolicy: z.union([z.const('continue'), z.const('fail-fast')]),
  // Override schemastery's implicit `[]` default for `z.array`: an omitted key
  // must stay `undefined` so sparse workspace overrides inherit the global list.
  plannerExtraTools: z.array(z.string()).default(undefined as never),
})

export const Config = z.object({
  planner: RouteSchema,
  executor: RouteSchema,
  combos: z.dict(ComboSchema).default({}).volatile(),
  enabled: z.boolean().default(false).volatile(),
  executorStepCap: z.number().default(0).volatile(),
  toolFailThreshold: z.number().default(2).volatile(),
  maxReviewRounds: z.number().default(10).volatile(),
  workspaceScoped: z.boolean().default(true).volatile(),
  workspaces: z.dict(WorkspaceOverrideConfig).default({}).volatile(),
  plannerSkills: z.array(z.string()).default([]).volatile(),
  plannerExtraTools: z.array(z.string()).default([]).volatile(),
  quotaEnabled: z.boolean().default(false).volatile(),
  showInSidebar: z.boolean().default(true).volatile(),
  timelineReportStyle: z.boolean().default(true).volatile(),
  timelineAutoOpenSidebar: z.boolean().default(false).volatile(),
  decisionEnabled: z.boolean().default(false).volatile(),
  decisionClassify: z.boolean().default(false).volatile(),
  decisionReview: z.boolean().default(false).volatile(),
  decisionGoal: z.boolean().default(false).volatile(),
  // `zen` is deliberately absent: it is declared in the backend table but
  // reserved, so it cannot be selected until that release lands.
  decisionBackend: z.union([z.const('native'), z.const('go')]).default('native').volatile(),
  // A closed set, not a free string. Two things go wrong with an arbitrary id:
  // `gemini-decision-1` rides the Go gateway (its wire shape and `x-goog-api-key`
  // header are gateway-specific), so pairing it with `native` would ship the
  // TypeSafe key to `api.typesafe.ai` under two headers and fail open forever;
  // and a floating alias (`jev-latest`) silently changes the model under a
  // deployed config. The empty default means "use the backend's pinned default".
  decisionModel: z.union([
    z.const(''),
    z.const('jev-1.13.0'),
    z.const('jev-1.14'),
    z.const('gemini-decision-1'),
  ]).default('').volatile(),
  decisionTimeoutMs: z.number().default(3000).volatile(),
  decisionReviewMode: z.union([z.const('hint'), z.const('gate')]).default('hint').volatile(),
  decisionReviewThreshold: z.number().default(0.7).volatile(),
  // schemastery has no integer/range chain: the client form validates 1–30,
  // and the log clamps on read so a hand-edited patch cannot widen retention.
  decisionLogRetentionDays: z.number().default(7).volatile(),
  askStyle: z.string().default('').volatile(),
  parallelEnabled: z.boolean().default(true).volatile(),
  maxParallelTasks: z.number().default(3).volatile(),
  taskTimeoutMs: z.number().default(1200000).volatile(),
  parallelFailurePolicy: z.union([z.const('continue'), z.const('fail-fast')]).default('continue').volatile(),
})
