/**
 * Pure fold of the `orchestrator` projection. No runtime dsh imports so the
 * unit tests (`src/test/`) run against the compiled output with `node --test`.
 */
import { z } from 'zod'
import type { ZodType } from 'zod'
import type { SessionEvent, SessionHeader, SessionLogOffset } from '@deepseek-ai/dsh-session'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'
import { ROLE_RECORD } from './types.js'
import type { OrchestratorView, Role, RoleActivity, RoleEvent, RoleSelection, RoleTransition, RoleUnitState } from './types.js'

const ROLE_REASONS = ['activate', 'off', 'handoff', 'review', 'progress', 'tool-failures', 'user', 'model-changed', 'done'] as const

const selectionSchema = z.object({
  provider: z.string(),
  model: z.string(),
  reasoningEffort: z.string().optional(),
})

/** One activity counter set; every field starts at zero. */
const activitySchema = z.object({
  toolCalls: z.number().int().nonnegative(),
  toolFailures: z.number().int().nonnegative(),
  reasoningBlocks: z.number().int().nonnegative(),
  byTool: z.record(z.string(), z.number().int().nonnegative()),
})

/** An empty activity set (a fresh user turn). */
export function emptyActivity(): RoleActivity {
  return { toolCalls: 0, toolFailures: 0, reasoningBlocks: 0, byTool: {} }
}

/** The raw object schema; the exported views cast it to a narrower type. */
const roleUnitStateObject = z.object({
  role: z.enum(['planner', 'executor']).nullable(),
  reason: z.enum(ROLE_REASONS),
  plan: z.string().nullable(),
  planTruncated: z.boolean().optional(),
  notes: z.string().nullable(),
  reviewRound: z.number().int().nonnegative(),
  prev: z.enum(['planner', 'executor']).nullable(),
  selection: selectionSchema.nullable(),
  consecutiveFailures: z.number().int().nonnegative(),
  executorSteps: z.number().int().nonnegative(),
  turnSteps: z.number().int().nonnegative(),
  bashCallIds: z.array(z.string()),
  lastStepText: z.string(),
  switches: z.number().int().nonnegative(),
  activity: activitySchema,
  phase: activitySchema,
  history: z.array(z.object({
    role: z.enum(['planner', 'executor']).nullable(),
    reason: z.enum(ROLE_REASONS),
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

/**
 * Whether an event is a fresh outcome rather than a pruner/compaction
 * replacement. `tool/call` and `tool/result` carry the surface op as a
 * string; `assistant/message` does too, but a call event appends to the log
 * without an explicit op, so an absent op counts as an append.
 */
export function isAppendOp(event: SessionEvent): boolean {
  const op: unknown = event.surfaceOp
  if (op === undefined || op === null) return true
  if (op === 'append') return true
  return typeof op === 'string' && op === 'append'
}

/** `type === 'reasoning'` blocks inside an `assistant/message` payload. */
export function reasoningBlocksOf(event: SessionEvent & { type: 'assistant/message' }): number {
  const content: unknown = (event.data as { message?: { content?: unknown } } | undefined)?.message?.content
  if (!Array.isArray(content)) return 0
  let count = 0
  for (const block of content) {
    if (typeof block === 'object' && block !== null && (block as { type?: unknown }).type === 'reasoning') count += 1
  }
  return count
}

/** `type === 'text'` blocks inside an `assistant/message` payload, joined and trimmed. */
export function assistantTextOf(event: SessionEvent & { type: 'assistant/message' }): string {
  const content: unknown = (event.data as { message?: { content?: unknown } } | undefined)?.message?.content
  if (!Array.isArray(content)) return ''
  const parts: string[] = []
  for (const block of content) {
    if (typeof block === 'object' && block !== null && (block as { type?: unknown }).type === 'text') {
      const text = (block as { text?: unknown }).text
      if (typeof text === 'string' && text.trim() !== '') parts.push(text.trim())
    }
  }
  return parts.join('\n\n')
}

/** Next activity after one tool call: total and per-name. */
export function addToolCall(activity: RoleActivity, name: string): RoleActivity {
  const key = name === '' ? 'unknown' : name
  return {
    ...activity,
    toolCalls: activity.toolCalls + 1,
    byTool: { ...activity.byTool, [key]: (activity.byTool[key] ?? 0) + 1 },
  }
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
  lastStepText: true,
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

/** Same per-tool call counts, key order included. */
function sameByTool(left: Record<string, number>, right: Record<string, number>): boolean {
  const keys = Object.keys(left)
  if (keys.length !== Object.keys(right).length) return false
  return keys.every(key => right[key] === left[key])
}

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
    && left.turnSteps === right.turnSteps
    && left.switches === right.switches
    && left.activity.toolCalls === right.activity.toolCalls
    && left.activity.toolFailures === right.activity.toolFailures
    && left.activity.reasoningBlocks === right.activity.reasoningBlocks
    && sameByTool(left.activity.byTool, right.activity.byTool)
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
  const { bashCallIds: _hostOnly, lastStepText: _stepText, ...view } = state
  const reused = lastView !== undefined && sameView(lastView, view) ? lastView : view
  viewCache.set(state, reused)
  lastView = reused
  return reused
}

export const roleProjectionDefinition = {
  key: 'orchestrator',
  stateVersion: 5,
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
    turnSteps: 0,
    bashCallIds: [],
    lastStepText: '',
    switches: 0,
    history: [],
    activity: emptyActivity(),
    phase: emptyActivity(),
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
      // A record that opens a fresh user turn restarts the activity counters;
      // handoffs and progress returns continue the same turn.
      const resetActivity = record.reason === 'user' || record.reason === 'activate' || record.reason === 'off'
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
        turnSteps: resetActivity ? 0 : state.turnSteps,
        bashCallIds: [],
        lastStepText: '',
        switches,
        history,
        activity: resetActivity ? emptyActivity() : state.activity,
        // A phase closes here: the card's snapshot was frozen into the record
        // by `roleEvent` (it reads `state.phase` before this fold runs), and
        // the running phase counters restart for the next role.
        phase: emptyActivity(),
      }
    }
    switch (event.type) {
      case 'step/start':
        if (state.role !== 'executor') {
          return state.lastStepText === '' ? state : { ...state, lastStepText: '' }
        }
        return { ...state, executorSteps: state.executorSteps + 1, turnSteps: state.turnSteps + 1, bashCallIds: [], lastStepText: '' }
      case 'tool/call': {
        // The activity counter is role- and tool-agnostic: the planner's
        // handoff and git calls are work the user asked for too. The
        // `bashCallIds` bookkeeping below stays executor-only and unchanged.
        const counted = isAppendOp(event)
          ? {
            ...state,
            activity: addToolCall(state.activity, event.data.name),
            // The phase counter follows the same rule, but resets at every
            // role record, so it measures the CURRENT role only.
            phase: addToolCall(state.phase, event.data.name),
          }
          : state
        if (state.role !== 'executor' || event.data.name !== 'bash') return counted
        return { ...counted, bashCallIds: [...state.bashCallIds, event.data.callId] }
      }
      case 'tool/result': {
        // A pruner/compaction replacement is not a fresh outcome: ignore it
        // entirely instead of resetting the counter (agy review #6.1).
        if (event.surfaceOp !== 'append' || state.role !== 'executor') {
          // The activity counter still follows the append rule on its own,
          // for any role; only `consecutiveFailures` stays executor-only.
          if (!isAppendOp(event)) return state
          if (!isExecutorFailure(event, state.bashCallIds)) return state
          return {
            ...state,
            activity: { ...state.activity, toolFailures: state.activity.toolFailures + 1 },
            phase: { ...state.phase, toolFailures: state.phase.toolFailures + 1 },
          }
        }
        const failed = isExecutorFailure(event, state.bashCallIds)
        const next = failed
          ? { ...state, consecutiveFailures: state.consecutiveFailures + 1 }
          : (state.consecutiveFailures === 0 ? state : { ...state, consecutiveFailures: 0 })
        if (!failed) return next
        return {
          ...next,
          activity: { ...next.activity, toolFailures: next.activity.toolFailures + 1 },
          phase: { ...next.phase, toolFailures: next.phase.toolFailures + 1 },
        }
      }
      case 'assistant/message': {
        // Reasoning has no event of its own: the blocks ride inside the
        // message content, so the count folds here (09b evidence).
        if (!isAppendOp(event)) return state
        const blocks = reasoningBlocksOf(event)
        const text = state.role === 'planner' ? assistantTextOf(event) : ''
        if (blocks === 0 && text === '') return state
        return {
          ...state,
          ...(text === '' ? {} : { lastStepText: text }),
          ...(blocks === 0 ? {} : {
            activity: { ...state.activity, reasoningBlocks: state.activity.reasoningBlocks + blocks },
            phase: { ...state.phase, reasoningBlocks: state.phase.reasoningBlocks + blocks },
          }),
        }
      }
      default:
        return state
    }
  },
} satisfies ProjectionDefinition<'orchestrator', RoleUnitState>

/** Wire schema of one role record payload (an owner-validated plugin record). */
export const roleEventSchema = z.object({
  role: z.enum(['planner', 'executor']).nullable(),
  reason: z.enum(ROLE_REASONS),
  plan: z.string().nullable(),
  planTruncated: z.boolean().optional(),
  notes: z.string().nullable(),
  reviewRound: z.number().int().nonnegative(),
  prev: z.enum(['planner', 'executor']).nullable(),
  selection: selectionSchema.nullable(),
  // Optional: records written before v4 carry no phase snapshot, and the fold
  // must accept them unchanged (the client card simply renders no metrics).
  phase: activitySchema.optional(),
  phaseSteps: z.number().int().nonnegative().optional(),
  summary: z.string().optional(),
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
  patch: Partial<Pick<RoleEvent, 'plan' | 'planTruncated' | 'notes' | 'selection' | 'summary'>> = {},
): RoleEvent {
  const plan = patch.plan === undefined ? state.plan : patch.plan
  const planTruncated = patch.planTruncated ?? (plan === state.plan ? state.planTruncated : undefined)
  const reset = reason === 'user' || reason === 'activate' || reason === 'off' || reason === 'model-changed'
  const phaseSnapshot = state.role === null
    ? {}
    : reason === 'done'
      ? { phase: { ...state.activity }, phaseSteps: state.turnSteps }
      : { phase: { ...state.phase }, phaseSteps: state.executorSteps }
  return {
    role,
    reason,
    plan,
    ...(planTruncated === undefined ? {} : { planTruncated }),
    notes: patch.notes === undefined ? (plan === state.plan ? state.notes : null) : patch.notes,
    reviewRound: reset ? 0 : reason === 'handoff' ? nextReviewRound(state) : state.reviewRound,
    prev: state.role,
    selection: patch.selection === undefined ? state.selection : patch.selection,
    ...(patch.summary === undefined ? {} : { summary: patch.summary }),
    // Freeze the closing phase's counters (or the whole turn's totals for
    // `done`) into the card BEFORE the fold resets `state.phase`. Opening
    // records (`state.role === null`) carry no snapshot.
    ...phaseSnapshot,
  }
}
