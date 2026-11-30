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
import type { SessionProjectionSummaryExcluded } from '@deepseek-ai/dsh-session-projection/types'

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

/** One folded role transition, kept for diagnostics (the transcript timeline reads records directly). */
export interface RoleTransition {
  role: Role | null
  reason: RoleReason
  /** Session-log timestamp (epoch ms). */
  at: number
}

/** Projection state: the last event plus log-derived counters. */
export interface RoleUnitState extends RoleEvent {
  consecutiveFailures: number
  executorSteps: number
  /** `callId`s of bash calls in the current executor step (exit-code text matching). */
  bashCallIds: string[]
  /** Role changes since activation (planner ⇄ executor), for the status bar. */
  switches: number
  /** Last transitions, oldest first, capped by the projection. */
  history: RoleTransition[]
}

/**
 * Client view of the projection: the state minus the host-only bookkeeping
 * (`bashCallIds`). This is what crosses the wire and what the conversation dock
 * reads, so every dock field must be present here.
 */
export type OrchestratorView = Omit<RoleUnitState, 'bashCallIds'>

/**
 * The client projection table entry. Without this declaration the registration
 * resolves to the host-only overload, the client never sees a face named
 * `orchestrator`, and the dock's `useProjection('orchestrator')` returns
 * undefined — no error, just a silently empty dock.
 *
 * Excluded from Session summaries: the plan can be 8k chars per session, and
 * the dock reads the live projection rather than the list row.
 */
declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    orchestrator: SessionProjectionSummaryExcluded<OrchestratorView>
  }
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
 * The planner's tool policy lives in `policy.ts` (ticket 013). The boundary is
 * no longer "read-only": the planner reads everything and may write long-term
 * memory, but must not run the work (shell, file edits, other agents).
 */
