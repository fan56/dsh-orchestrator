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
    | 'done'

/** The route the role expects the next step to run on; `null` while inactive. */
export type RoleSelection = Readonly<ModelSelection>

export interface PhaseToolCall {
  callId: string
  name: string
  /** Single-line summary of the latest tool invocation (`<= TOOL_CONTENT_MAX_CHARS`). */
  content: string
  status: 'running' | 'done' | 'error'
}

export interface PhaseAskItem {
  id: string
  question: string
  answer: string | null
  status: 'pending' | 'answered' | 'cancelled' | 'error'
}

export interface PhaseAskBatch {
  callId: string
  items: PhaseAskItem[]
}

/**
 * One ask lifecycle event on the `plugin:dsh-orchestrator/ask` record. The
 * record unifies the three ask sources (planner `ask_user_question` tool, the
 * decision-style first-ask panel, the goal confirmation panel) into the same
 * `activeCard.asks` fold, so the Planner card shows a pending question even
 * when the ask never passed through a `tool/call` event.
 * Whole-value replace per callId; last write wins.
 */
export interface AskRecordPayload {
  callId: string
  status: 'pending' | 'answered' | 'cancelled' | 'error'
  /** Present on `pending`; absent on terminal updates (they only settle items). */
  questions?: Array<{ id: string, question: string }>
  /** Present on `answered`; keyed by question id, value is the user's answer text. */
  answers?: Record<string, string>
}

export interface PhaseTodoItem {
  no: number
  text: string
  status: 'pending' | 'in_progress' | 'completed'
}

export interface PhaseReply {
  seq: number
  text: string
}

/** Snapshot of one Planner or Executor phase card (live in projection, frozen on close). */
export interface PhaseCardSnapshot {
  /** Session log seq of the role record that opened this phase. */
  openSeq: number
  role: Role
  startedAt: number
  latestTool: PhaseToolCall | null
  asks: PhaseAskBatch[]
  todos: PhaseTodoItem[]
  replies: PhaseReply[]
}

export interface PhaseSealEvent {
  openSeq: number
  card: PhaseCardSnapshot
}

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
  /**
   * Model selection the loop replaced when it took over, so the model-menu
   * toggle can hand it back on uncheck. `null` when there was no real route
   * to restore (the session already ran the virtual route, or a fresh
   * session whose default is the loop). Optional because older logs predate
   * it; an absent `restore` folds to `null`, and the client then falls back
   * to the configured planner route.
   */
  restore?: RoleSelection | null
  /**
   * Counters of the phase this record CLOSES (the `prev` role's work), frozen
   * at the moment of the switch. Optional because older logs predate it; an
   * absent `phase` simply means the card carries no metrics row.
   */
  phase?: RoleActivity
  /**
   * Executor steps of the closing phase (the fold resets `executorSteps` on
   * every record, so this freezes the same value the card's step metric
   * shows). On a `'done'` record this freezes `turnSteps` (total executor
   * steps since the last user message). Optional like `phase`; present only
   * when `phase` is.
   */
  phaseSteps?: number
  /** Planner's final summary text frozen into a `'done'` record. */
  summary?: string
  /**
   * True on the `'done'` record that closes a turn WITHOUT a plan: the planner
   * answered directly, so `summary` is the reply itself and the client renders
   * it as the final card instead of folding it into the Planner phase card.
   */
  direct?: true
  /** Frozen card payload of the phase closed by this transition. */
  closedCard?: PhaseCardSnapshot
}

/** One folded role transition, kept for diagnostics (the transcript timeline reads records directly). */
export interface RoleTransition {
  role: Role | null
  reason: RoleReason
  /** Session-log timestamp (epoch ms). */
  at: number
}

/**
 * Activity folded from the log since the last user message: what the loop did
 * while the transcript stayed collapsed to the status card. Reset by every
 * event that starts a fresh turn for the user (`user` / `activate` / `off`),
 * so the card answers "what happened since I typed".
 */
export interface RoleActivity {
  /** `tool/call` events of any role and any tool name. */
  toolCalls: number
  /** `tool/result` events that `isExecutorFailure` counts as failed. */
  toolFailures: number
  /**
   * `reasoning` blocks inside `assistant/message` content. A message usually
   * carries one block, so this counts blocks, not separate thinking sessions.
   */
  reasoningBlocks: number
  /** Per-tool call counts, keyed by `tool/call.data.name`. */
  byTool: Record<string, number>
}

/** Projection state: the last event plus log-derived counters. */
export interface RoleUnitState extends RoleEvent {
  consecutiveFailures: number
  executorSteps: number
  /** Total executor steps since the last user-turn reset (`user` / `activate` / `off`). */
  turnSteps: number
  /** `callId`s of bash calls in the current executor step (exit-code text matching). */
  bashCallIds: string[]
  /** Text of the latest planner `assistant/message` in the current step (host-only, for `'done'` summary capture). */
  lastStepText: string
  /**
   * Did a planner `ask_user_question` call land in the current step (host-only)?
   * Reset at every `step/start` and role record. The stop guard pairs it with
   * `hasInlineQuestions(lastStepText)`: questions in prose plus no ask call
   * means the user was never actually asked.
   */
  lastStepAsked: boolean
  /** Role changes since activation (planner ⇄ executor), for the status bar. */
  switches: number
  /** Last transitions, oldest first, capped by the projection. */
  history: RoleTransition[]
  /** Tool / failure / reasoning counts since the last user message. */
  activity: RoleActivity
  /**
   * The same counters for the CURRENT phase only: reset by every role record
   * (a switch, a review return, a fresh user turn). When the next role record
   * is written its `phase` snapshot freezes these numbers into that card, so
   * each transcript card answers "what did the role it closed actually do".
   */
  phase: RoleActivity
  /** Live card state for the active Planner or Executor phase; `null` while inactive or after `done`/seal. */
  activeCard: PhaseCardSnapshot | null
  /** Cumulative activity across the entire session (never reset by `user` / `activate` / `off`). */
  sessionActivity: RoleActivity
  /** Cumulative `step/start` count across the entire session. */
  sessionSteps: number
  /** Current plan's todo items preserved across review/done until cleared by a new plan/user reset. */
  sessionTodos: PhaseTodoItem[]
  /** Live turn running flag between `turn/start` and `turn/end`. */
  running: boolean
  /**
   * Required face of `RoleEvent.restore`: the selection the loop replaced on
   * take-over, carried through transitions so the model-menu toggle can hand
   * it back. Older logs fold to `null`.
   */
  restore: RoleSelection | null
}

/**
 * Client view of the projection: the state minus host-only bookkeeping
 * (`bashCallIds`, `lastStepText`). This is what crosses the wire and what the
 * conversation dock reads, so every dock field must be present here.
 */
export type OrchestratorView = Omit<RoleUnitState, 'bashCallIds' | 'lastStepText' | 'lastStepAsked'>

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

/** Record type sealing an open Planner/Executor phase card at turn stop when no role transition occurred. */
export const PHASE_RECORD = 'plugin:dsh-orchestrator/phase' as const

/** Record type reporting one ask's open/settlement inside the active phase card. */
export const ASK_RECORD = 'plugin:dsh-orchestrator/ask' as const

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
    /** Seals the active phase card at direct-answer turn stop without emitting a role switch. */
    'plugin:dsh-orchestrator/phase': PhaseSealEvent
    /** Opens or settles one ask batch in the active phase card. */
    'plugin:dsh-orchestrator/ask': AskRecordPayload
  }
}

/** Plan text longer than this is cut (the executor gets the head). */
export const PLAN_MAX_CHARS = 8000

/** Final summary text longer than this is cut when frozen into a `'done'` record. */
export const SUMMARY_MAX_CHARS = 4000

/** Maximum single-line summary chars for `latestTool.content`. */
export const TOOL_CONTENT_MAX_CHARS = 240

/** Maximum reply text chars retained per phase reply entry. */
export const REPLY_MAX_CHARS = 4000

/** Maximum replies retained per phase card. */
export const PHASE_REPLIES_CAP = 12

/**
 * The planner's tool policy lives in `policy.ts` (ticket 013). The boundary is
 * no longer "read-only": the planner reads everything and may write long-term
 * memory, but must not run the work (shell, file edits, other agents).
 */
