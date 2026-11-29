/**
 * `orchestrator/role` — the logged collaboration state of the planner →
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
   * Handoffs after the first one for the current plan. Reset only by
   * `user` / `activate` / `off`; progress and tool-failure returns keep it,
   * which bounds the planner ⇄ executor loop by `maxReviewRounds`.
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

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /**
     * Orchestrator role from this point on. Log-only, non-surface,
     * whole-value replace; the last one wins.
     */
    'orchestrator/role': RoleEvent
  }
}

/** Plan text longer than this is cut (the executor gets the head). */
export const PLAN_MAX_CHARS = 8000

/** Names the planner may call while active; every other tool is denied. */
export const PLANNER_ALLOWED_TOOLS: ReadonlySet<string> = new Set([
  'read',
  'grep',
  'glob',
  'web_search',
  'web_fetch',
  'ask_user_question',
  'orchestrator_handoff',
])
