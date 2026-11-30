/**
 * `plugin:dsh-orchestrator/role` — the logged collaboration state of the planner →
 * executor → review loop (spec: wayfinder ticket 004 v2).
 *
 * The event is log-only, non-surface, whole-value replace: the last
 * `orchestrator/role` wins; a log with none folds to inactive. Derived
 * counters (consecutive failures, executor steps) live in the projection
 * state and are folded from the raw log, so they survive compaction and reload.
 */
import type { ModelSelection } from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-session'

export type Role = 'planner' | 'executor'

export type RoleReason
  = | 'activate'
    | 'off'
    | 'handoff'
    | 'review'
    | 'progress'
    | 'tool-failures'
    | 'user'
    | 'model-changed'

/** The route the role expects the next step to run on; `null` while inactive. */
export type RoleSelection = Readonly<ModelSelection>

export interface RoleEvent {
  /** Current role; `null` = inactive. */
  role: Role | null
  reason: RoleReason
  /** Full plan text handed to the executor; `null` when none. */
  plan: string | null
  /** True when `plan` was cut to the length limit. */
  planTruncated?: boolean
  /** Review notes the planner attached to the last handoff; `null` when none. */
  notes: string | null
  /**
   * Handoffs after the first one for the current plan. Reset by every
   * event that drops the plan (`user` / `activate` / `off` /
   * `model-changed`); progress and tool-failure returns keep it, which
   * bounds the planner ⇄ executor loop by `maxReviewRounds`.
   */
  reviewRound: number
  /** Role before this event. */
  prev: Role | null
  /** Model the role runs on; `null` while inactive. */
  selection: RoleSelection | null
}

/** Projection state: the last event plus log-derived counters. */
export interface RoleUnitState extends RoleEvent {
  consecutiveFailures: number
  executorSteps: number
  /** `callId`s of bash calls in the current executor step (exit-code text matching). */
  bashCallIds: string[]
}

/** Record type of the role state event, in the `plugin:` namespace. */
export const ROLE_RECORD = 'plugin:dsh-orchestrator/role' as const

/**
 * Out-of-repo plugins must NOT add `SessionEventMap` members: the persistence
 * read path refuses a log whose event type is outside the harness's generated
 * catalog unless the event carries `ignorable: true` (dsh-session
 * known-event-types.ts), so an `orchestrator/role` event made the session
 * unreadable, web GUI included. Plugin records are the supported seam.
 */
declare module '@deepseek-ai/dsh-session/types' {
  interface PluginRecordMap {
    /** Orchestrator role from this point on; whole-value replace, last wins. */
    'plugin:dsh-orchestrator/role': RoleEvent
  }
}

/** Plan text longer than this is cut (the executor gets the head). */
export const PLAN_MAX_CHARS = 8000

/**
 * Names the planner may call while active; every other tool is denied.
 *
 * The allowlist is by tool NAME: `tools/pre-execute` sees a tool definition
 * that carries no `readOnlyHint` (dsh-llm's `ToolSchema` has only name,
 * description, parameters, and the MCP client maps nothing but `description`),
 * so an unknown name cannot be classified as safe at run time. Adding a name
 * here is the mechanism — verify the tool really is read-only first.
 *
 * Read-only tools that joined after the first build: the topics-memory trio
 * (`topic_search` / `topic_open` / `topic_history`). `topic_open` appends a
 * local hit-telemetry record, which is a read-side effect of the plugin, not a
 * workspace write; `topic_save` / `topic_observe` stay denied.
 *
 * MCP stays denied as a whole: this installation folds MCP servers into one
 * generic `mcp_call` dispatcher, and no MCP tool reaches `tools/pre-execute`
 * with a read-only marker to sort them by.
 */
export const PLANNER_ALLOWED_TOOLS: ReadonlySet<string> = new Set([
  'read',
  'grep',
  'glob',
  'read_image',
  'web_search',
  'web_fetch',
  'ask_user_question',
  'topic_search',
  'topic_open',
  'topic_history',
  'orchestrator_handoff',
])
