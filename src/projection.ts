/**
 * Pure fold of the `orchestrator` projection. No runtime dsh imports so the
 * unit tests (`src/test/`) run against the compiled output with `node --test`.
 */
import { z } from 'zod'
import type { ZodType } from 'zod'
import type { SessionEvent, SessionHeader, SessionLogOffset } from '@deepseek-ai/dsh-session'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'
import { ROLE_RECORD } from './types.js'
import type { OrchestratorView, Role, RoleEvent, RoleSelection, RoleTransition, RoleUnitState } from './types.js'

const selectionSchema = z.object({
  provider: z.string(),
  model: z.string(),
  reasoningEffort: z.string().optional(),
})

/** The raw object schema; the exported views cast it to a narrower type. */
const roleUnitStateObject = z.object({
  role: z.enum(['planner', 'executor']).nullable(),
  reason: z.enum(['activate', 'off', 'handoff', 'review', 'progress', 'tool-failures', 'user', 'model-changed']),
  plan: z.string().nullable(),
  planTruncated: z.boolean().optional(),
  notes: z.string().nullable(),
  reviewRound: z.number().int().nonnegative(),
  prev: z.enum(['planner', 'executor']).nullable(),
  selection: selectionSchema.nullable(),
  consecutiveFailures: z.number().int().nonnegative(),
  executorSteps: z.number().int().nonnegative(),
  bashCallIds: z.array(z.string()),
  switches: z.number().int().nonnegative(),
  history: z.array(z.object({
    role: z.enum(['planner', 'executor']).nullable(),
    reason: z.enum(['activate', 'off', 'handoff', 'review', 'progress', 'tool-failures', 'user', 'model-changed']),
    at: z.number(),
  })),
})

/** Wire schema of the projection state (checkpoint validation). */
export const roleUnitStateSchema = roleUnitStateObject as unknown as ZodType<RoleUnitState>

/** Errors that are the user's or the harness's decision, not an executor failure. */
const NON_FAILURE_ERRORS: ReadonlySet<string> = new Set([
  'UserQuestionError',
  'ApprovalError',
  'FS_SANDBOX_DENIED',
  'ASK_CANCELLED',
  'ABORTED',
  'ABORTED_BEFORE_DISPATCH',
  'TOOL_OUTCOME_UNKNOWN',
  'TOOL_NOT_STARTED',
  'CANCELLED',
  'AbortError',
])

/** Both bash exit-code texts the tools emit for a non-zero exit. */
const EXIT_TEXT = /\[(?:exit code|Command finished with exit code):?\s*(-?\d+)\]/g

/** True when the model selects `left` and `right` as the same route + effort. */
export function sameSelection(left: RoleSelection | null | undefined, right: RoleSelection | null | undefined): boolean {
  if (left === undefined || right === undefined) return left === right
  if (left === null || right === null) return left === right
  return left.provider === right.provider
    && left.model === right.model
    && (left.reasoningEffort ?? '') === (right.reasoningEffort ?? '')
}

/** Text of a tool result, for exit-code matching. */
function resultText(content: unknown): string {
  if (!Array.isArray(content)) return ''
  let text = ''
  for (const block of content) {
    if (typeof block === 'object' && block !== null && (block as { type?: unknown }).type === 'text') {
      text += `${(block as { text?: unknown }).text ?? ''}\n`
    }
  }
  return text
}

/**
 * Whether a `tool/result` event counts as an executor failure: `isError`
 * outside the non-failure set, or a bash result whose text carries a non-zero
 * exit code. Pruner replacement ops are ignored (only `append` counts).
 */
export function isExecutorFailure(event: SessionEvent & { type: 'tool/result' }, bashCallIds: readonly string[]): boolean {
  if (event.surfaceOp !== 'append') return false
  const { message, error } = event.data
  if (message.isError === true) {
    if (error !== undefined && (NON_FAILURE_ERRORS.has(error.name) || NON_FAILURE_ERRORS.has(error.code))) return false
    return true
  }
  if (!bashCallIds.includes(message.source.callId)) return false
  // Only the LAST marker counts: bash appends `[exit code: N]` as a trailer, and
  // a command whose output merely quotes such a marker must not count as failed.
  const matches = [...resultText(message.content).matchAll(EXIT_TEXT)]
  const last = matches.at(-1)
  return last !== undefined && Number(last[1]) !== 0
}

/** Next `reviewRound` for a handoff from `state`: +1 once a plan already exists. */
export function nextReviewRound(state: RoleUnitState): number {
  return state.plan !== null ? state.reviewRound + 1 : 0
}

/**
 * Wire schema of the client view: the state without the host-only
 * `bashCallIds`. Registered as the definition's `wire.viewSchema`, so a payload
 * that drifts from the dock's contract fails on the host rather than rendering
 * an empty bar.
 */
export const orchestratorViewSchema = roleUnitStateObject.omit({
  bashCallIds: true,
}) as unknown as ZodType<OrchestratorView>

/**
 * Memoized `state → view`. The registry compares consecutive views with
 * `Object.is`, so an object-valued view must reuse its reference while the
 * content the client can see is unchanged. A new state object is not a new
 * view: `tool/call` only appends to the host-only `bashCallIds`, and
 * `step/start` resets it, so reusing by content keeps the dock from receiving
 * the plan again on every executor tool call.
 */
const viewCache = new WeakMap<RoleUnitState, OrchestratorView>()
/** Last view handed out, for the content comparison (equal views may differ in identity). */
let lastView: OrchestratorView | undefined

function sameView(left: OrchestratorView, right: OrchestratorView): boolean {
  return left.role === right.role
    && left.reason === right.reason
    && left.plan === right.plan
    && left.planTruncated === right.planTruncated
    && left.notes === right.notes
    && left.reviewRound === right.reviewRound
    && left.prev === right.prev
    && left.consecutiveFailures === right.consecutiveFailures
    && left.executorSteps === right.executorSteps
    && left.switches === right.switches
    && sameSelection(left.selection, right.selection)
    && left.history.length === right.history.length
    && left.history.every((entry, index) => {
      const other = right.history[index]
      return other !== undefined && entry.role === other.role && entry.reason === other.reason && entry.at === other.at
    })
}

export function orchestratorView(state: RoleUnitState): OrchestratorView {
  const cached = viewCache.get(state)
  if (cached !== undefined) return cached
  const { bashCallIds: _hostOnly, ...view } = state
  const reused = lastView !== undefined && sameView(lastView, view) ? lastView : view
  viewCache.set(state, reused)
  lastView = reused
  return reused
}

export const roleProjectionDefinition = {
  key: 'orchestrator',
  stateVersion: 2,
  stateSchema: roleUnitStateSchema,
  /**
   * Publish the fold to the client. Without `wire` the unit is host-only: the
   * conversation dock's `useProjection('orchestrator')` then resolves to
   * undefined and the dock renders nothing at all.
   */
  wire: {
    viewSchema: orchestratorViewSchema,
    view: orchestratorView,
    summary: false,
  },
  init: (_header: SessionHeader, _inheritedEventCount: SessionLogOffset): RoleUnitState => ({
    role: null,
    reason: 'off',
    plan: null,
    notes: null,
    reviewRound: 0,
    prev: null,
    selection: null,
    consecutiveFailures: 0,
    executorSteps: 0,
    bashCallIds: [],
    switches: 0,
    history: [],
  }),
  apply: (state: RoleUnitState, event: SessionEvent): RoleUnitState => {
    // Plugin records are not `SessionEventMap` members, so the type below is
    // compared as a plain string; the payload shape is asserted by
    // `roleUnitStateSchema` on restore and by `roleEvent` on write.
    const record = roleDataOf(event)
    if (record !== undefined) {
      // Whole-value replace: build the state from the record alone, so an
      // absent optional field (`planTruncated`) is cleared instead of leaking
      // from the previous plan, and the log counters restart at zero.
      // Counters and the timeline describe the current activation: a fresh
      // activation starts them over, and a transition from or to `null` (off,
      // activate) is not a role switch.
      const activating = record.role !== null && (record.reason === 'activate' || record.prev === null)
      const switched = record.prev !== null && record.role !== null && record.prev !== record.role
      const switches = activating ? 0 : state.switches + (switched ? 1 : 0)
      const history = [...(activating ? [] : state.history), { role: record.role, reason: record.reason, at: event.time }].slice(-20)
      return {
        role: record.role,
        reason: record.reason,
        plan: record.plan,
        ...(record.planTruncated === undefined ? {} : { planTruncated: record.planTruncated }),
        notes: record.notes,
        reviewRound: record.reviewRound,
        prev: record.prev,
        selection: record.selection,
        consecutiveFailures: 0,
        executorSteps: 0,
        bashCallIds: [],
        switches,
        history,
      }
    }
    switch (event.type) {
      case 'step/start':
        if (state.role !== 'executor') return state
        return { ...state, executorSteps: state.executorSteps + 1, bashCallIds: [] }
      case 'tool/call':
        if (state.role !== 'executor' || event.data.name !== 'bash') return state
        return { ...state, bashCallIds: [...state.bashCallIds, event.data.callId] }
      case 'tool/result': {
        // A pruner/compaction replacement is not a fresh outcome: ignore it
        // entirely instead of resetting the counter (agy review #6.1).
        if (event.surfaceOp !== 'append' || state.role !== 'executor') return state
        if (isExecutorFailure(event, state.bashCallIds)) {
          return { ...state, consecutiveFailures: state.consecutiveFailures + 1 }
        }
        return state.consecutiveFailures === 0 ? state : { ...state, consecutiveFailures: 0 }
      }
      default:
        return state
    }
  },
} satisfies ProjectionDefinition<'orchestrator', RoleUnitState>

/** Wire schema of one role record payload (an owner-validated plugin record). */
export const roleEventSchema = z.object({
  role: z.enum(['planner', 'executor']).nullable(),
  reason: z.enum(['activate', 'off', 'handoff', 'review', 'progress', 'tool-failures', 'user', 'model-changed']),
  plan: z.string().nullable(),
  planTruncated: z.boolean().optional(),
  notes: z.string().nullable(),
  reviewRound: z.number().int().nonnegative(),
  prev: z.enum(['planner', 'executor']).nullable(),
  selection: selectionSchema.nullable(),
})

/**
 * The role payload of a `plugin:dsh-orchestrator/role` record, or undefined.
 * Plugin records are skipped by readers that do not know the type, so a
 * restored record may carry any JSON: validate before use and ignore the bad
 * ones instead of folding garbage into the projection.
 */
export function roleDataOf(event: SessionEvent): RoleEvent | undefined {
  if ((event.type as string) !== ROLE_RECORD) return undefined
  if (event.ignorable !== true) return undefined
  const parsed = roleEventSchema.safeParse(event.data)
  return parsed.success ? parsed.data as RoleEvent : undefined
}

/** Build the event for a role transition. */
export function roleEvent(
  state: RoleUnitState,
  role: Role | null,
  reason: RoleEvent['reason'],
  patch: Partial<Pick<RoleEvent, 'plan' | 'planTruncated' | 'notes' | 'selection'>> = {},
): RoleEvent {
  const plan = patch.plan === undefined ? state.plan : patch.plan
  const planTruncated = patch.planTruncated ?? (plan === state.plan ? state.planTruncated : undefined)
  const reset = reason === 'user' || reason === 'activate' || reason === 'off' || reason === 'model-changed'
  return {
    role,
    reason,
    plan,
    ...(planTruncated === undefined ? {} : { planTruncated }),
    notes: patch.notes === undefined ? (plan === state.plan ? state.notes : null) : patch.notes,
    reviewRound: reset ? 0 : reason === 'handoff' ? nextReviewRound(state) : state.reviewRound,
    prev: state.role,
    selection: patch.selection === undefined ? state.selection : patch.selection,
  }
}
