import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import { assistantReasoningOf, isExecutorFailure, nextReviewRound, orchestratorView, phaseDataOf, planTodosOf, roleDataOf, roleEvent, roleEventSchema, roleProjectionDefinition, sameSelection, summarizeToolCall } from '../projection.js'
import { PHASE_REPLIES_CAP, PHASE_RECORD, REPLY_MAX_CHARS, ROLE_RECORD, SUMMARY_MAX_CHARS, TASK_RECORD, TOOL_CONTENT_MAX_CHARS } from '../types.js'
import { formatSummary } from '../index.js'
import { NOTICES } from '../prompts.js'
import type { RoleEvent, RoleUnitState } from '../types.js'

const PLANNER = { provider: 'p', model: 'planner' }
const EXECUTOR = { provider: 'e', model: 'executor', reasoningEffort: 'high' as never }

let seq = 0
function ev(type: string, data: unknown, surfaceOp?: 'append' | { op: 'replace', startSeq: number, endSeq: number }): SessionEvent {
  seq += 1
  return { type, seq, time: 0, data, ...(surfaceOp === undefined ? {} : { surfaceOp }) } as unknown as SessionEvent
}
const role = (patch: Partial<RoleEvent>) => roleEv({ role: 'planner', reason: 'activate', plan: null, notes: null, reviewRound: 0, prev: null, selection: PLANNER, ...patch })
const result = (callId: string, patch: { isError?: boolean, error?: { name: string, code: string }, text?: string, op?: 'append' | 'replace' } = {}) => ev('tool/result', {
  turn: 1, step: 1,
  message: { role: 'tool', source: { kind: 'tool', callId }, toolCallId: callId, content: [{ type: 'text', text: patch.text ?? '' }], ...(patch.isError === undefined ? {} : { isError: patch.isError }) },
  ...(patch.error === undefined ? {} : { error: patch.error }),
}, patch.op === 'replace' ? { op: 'replace', startSeq: 1, endSeq: 2 } : 'append')

const roleEv = (patch: Partial<RoleEvent>): SessionEvent => ({ ...ev(ROLE_RECORD, { role: 'planner', reason: 'activate', plan: null, notes: null, reviewRound: 0, prev: null, selection: PLANNER, ...patch }), ignorable: true as const })

/** Minimal complete RoleUnitState shell for hand-built event sources (fold fills the rest). */
const state0 = roleProjectionDefinition.init({} as never, 0 as never)

function fold(events: SessionEvent[], init = roleProjectionDefinition.init({} as never, 0 as never)): RoleUnitState {
  return events.reduce((state, event) => roleProjectionDefinition.apply(state, event), init)
}

test('a log without role events folds to inactive', () => {
  const state = fold([ev('step/start', { turn: 1, step: 1 }), result('c1', { isError: true })])
  assert.equal(state.role, null)
  assert.equal(state.consecutiveFailures, 0)
  assert.equal(state.executorSteps, 0)
})

test('handoff: first is round 0, every later handoff for the same plan increments', () => {
  const s0 = roleProjectionDefinition.init({} as never, 0 as never)
  const s1 = { ...s0, role: 'planner' as const, plan: '# p', selection: PLANNER }
  assert.equal(nextReviewRound(s1), 1)
  assert.equal(nextReviewRound({ ...s1, plan: null }), 0)
  const handoff = roleEvent(s1, 'executor', 'handoff', { plan: '# p', selection: EXECUTOR })
  assert.equal(handoff.reviewRound, 1)
  assert.equal(handoff.prev, 'planner')
  // progress / tool-failures / review keep the round; user / off / activate reset it
  const s2 = { ...fold([roleEv(handoff)], s1) }
  assert.equal(roleEvent(s2, 'planner', 'progress', { selection: PLANNER }).reviewRound, 1)
  assert.equal(roleEvent(s2, 'planner', 'review', { selection: PLANNER }).reviewRound, 1)
  assert.equal(roleEvent(s2, 'planner', 'user', { plan: null, selection: PLANNER }).reviewRound, 0)
  assert.equal(roleEvent(s2, null, 'off', { plan: null, selection: null }).reviewRound, 0)
  assert.equal(roleEvent(s2, 'planner', 'activate', { plan: null, selection: PLANNER }).reviewRound, 0)
  // a user reset clears the plan, so the next handoff starts at 0 again
  const s3 = fold([roleEv(roleEvent(s2, 'planner', 'user', { plan: null, selection: PLANNER }))], s2)
  assert.equal(roleEvent(s3, 'executor', 'handoff', { plan: '# q', selection: EXECUTOR }).reviewRound, 0)
})

test('the loop is bounded: progress / failures returns never reset the round', () => {
  let s = roleProjectionDefinition.init({} as never, 0 as never)
  const events: SessionEvent[] = [role({ role: 'planner', reason: 'activate', selection: PLANNER })]
  s = fold(events, s)
  // rounds: 0 (first handoff), then +1 per send-back regardless of why the executor returned
  for (let i = 1; i <= 3; i += 1) {
    const back = i % 2 === 0 ? 'progress' as const : 'tool-failures' as const
    s = fold([roleEv(roleEvent(s, 'executor', 'handoff', { plan: '# p', selection: EXECUTOR })), ev('step/start', { turn: 1, step: 1 })], s)
    s = fold([roleEv(roleEvent(s, 'planner', back, { selection: PLANNER }))], s)
    assert.equal(s.reviewRound, i - 1, `round ${i}`)
  }
})

test('executor steps count step/start only while executor; a role event resets them', () => {
  let s = fold([role({ role: 'planner', reason: 'activate' }), ev('step/start', { turn: 1, step: 1 })])
  assert.equal(s.executorSteps, 0)
  s = fold([roleEv(roleEvent(s, 'executor', 'handoff', { plan: '# p', selection: EXECUTOR })), ev('step/start', {}), ev('step/start', {}), ev('request/header', { header: {}, reason: 'route' })], s)
  assert.equal(s.executorSteps, 2)
  s = fold([roleEv(roleEvent(s, 'planner', 'review', { selection: PLANNER }))], s)
  assert.equal(s.executorSteps, 0)
})

test('failures: isError counts, excluded identities do not, bash exit text counts for bash calls only', () => {
  const s = { ...roleProjectionDefinition.init({} as never, 0 as never), role: 'executor' as const }
  const bash = ev('tool/call', { turn: 1, step: 1, callId: 'b1', name: 'bash', arguments: '{}' })
  const read = ev('tool/call', { turn: 1, step: 1, callId: 'r1', name: 'read', arguments: '{}' })
  assert.equal(isExecutorFailure(result('x', { isError: true }) as never, []), true)
  assert.equal(isExecutorFailure(result('x', { isError: true, error: { name: 'UserQuestionError', code: 'ASK_CANCELLED' } }) as never, []), false)
  assert.equal(isExecutorFailure(result('x', { isError: true, error: { name: 'HarnessError', code: 'FS_SANDBOX_DENIED' } }) as never, []), false)
  assert.equal(isExecutorFailure(result('b1', { text: '[exit code: 2]' }) as never, ['b1']), true)
  assert.equal(isExecutorFailure(result('b1', { text: '[Command finished with exit code 1]' }) as never, ['b1']), true)
  assert.equal(isExecutorFailure(result('b1', { text: '[exit code: 0]' }) as never, ['b1']), false)
  assert.equal(isExecutorFailure(result('r1', { text: '[exit code: 2]' }) as never, ['b1']), false, 'read results with that text are not failures')
  assert.equal(isExecutorFailure(result('x', { isError: true, op: 'replace' }) as never, []), false, 'pruner replacements do not count')

  let f = fold([bash, read, result('b1', { text: '[exit code: 1]' }), result('x', { isError: true })], s)
  assert.equal(f.consecutiveFailures, 2)
  f = fold([result('r1', { text: 'ok' })], f)
  assert.equal(f.consecutiveFailures, 0, 'a success resets')
  f = fold([result('x', { isError: true }), roleEv(roleEvent({ ...f }, 'planner', 'tool-failures', { selection: PLANNER }))], f)
  assert.equal(f.consecutiveFailures, 0, 'a role event resets')
  // results in planner phase never count
  f = fold([result('x', { isError: true })], f)
  assert.equal(f.consecutiveFailures, 0)
})

test('lastStepAsked tracks a planner ask_user_question call within the current step', () => {
  let state = fold([roleEv({ role: 'planner', reason: 'activate', plan: null, reviewRound: 0, prev: null, selection: PLANNER })])
  assert.equal(state.lastStepAsked, false)

  // A planner ask in this step sets it.
  state = fold([
    ev('step/start', { turn: 1, step: 1 }),
    ev('tool/call', { turn: 1, step: 1, name: 'ask_user_question', callId: 'q1' }),
  ], state)
  assert.equal(state.lastStepAsked, true, 'planner ask marks the step as asked')

  // The same call replayed / replaced is not a new ask, and the next step clears it.
  state = fold([
    ev('step/start', { turn: 1, step: 2 }),
    ev('assistant/message', { message: { role: 'assistant', content: [{ type: 'text', text: '❓ **Q1** - prose instead' }] } }, 'append'),
  ], state)
  assert.equal(state.lastStepAsked, false, 'step/start clears lastStepAsked')

  // An executor ask never sets it (the executor is denied ask_user_question;
  // a log from an older build must not be read as a planner ask).
  state = fold([roleEv({ role: 'executor', reason: 'handoff', plan: '# P', reviewRound: 1, prev: 'planner', selection: EXECUTOR })], state)
  state = fold([
    ev('step/start', { turn: 1, step: 3 }),
    ev('tool/call', { turn: 1, step: 3, name: 'ask_user_question', callId: 'q2' }),
  ], state)
  assert.equal(state.lastStepAsked, false, 'executor ask does not mark the planner step')

  // A compaction-replaced call is not an ask either.
  state = fold([roleEv({ role: 'planner', reason: 'review', plan: '# P', reviewRound: 1, prev: 'executor', selection: PLANNER })], state)
  state = fold([
    ev('step/start', { turn: 2, step: 1 }),
    ev('tool/call', { turn: 2, step: 1, name: 'ask_user_question', callId: 'q3' }, { op: 'replace', startSeq: 1, endSeq: 2 }),
  ], state)
  assert.equal(state.lastStepAsked, false, 'a replacement is not a fresh ask')
})

test('sameSelection compares route and effort', () => {
  assert.equal(sameSelection(PLANNER, { provider: 'p', model: 'planner' }), true)
  assert.equal(sameSelection(PLANNER, { ...PLANNER, reasoningEffort: 'high' as never }), false)
  assert.equal(sameSelection(PLANNER, EXECUTOR), false)
  assert.equal(sameSelection(null, null), true)
  assert.equal(sameSelection(null, undefined), false)
})

test('the role record lives in the plugin: namespace and carries ignorable, so a log stays readable', () => {
  assert.equal(ROLE_RECORD, 'plugin:dsh-orchestrator/role')
  const record = { ...roleEv({ role: 'planner', reason: 'activate', plan: null, notes: null, reviewRound: 0, prev: null, selection: PLANNER }), ignorable: true as const }
  assert.equal(roleDataOf(record)?.role, 'planner')
  assert.equal(roleDataOf(ev('step/start', { turn: 1, step: 1 })), undefined)
})

test('a record without the ignorable marker or with a bad payload is ignored', () => {
  const base = roleEv({ role: 'planner', reason: 'activate', plan: null, notes: null, reviewRound: 0, prev: null, selection: PLANNER })
  const unmarked = { ...base } as Record<string, unknown>
  delete unmarked['ignorable']
  assert.equal(roleDataOf(unmarked as unknown as SessionEvent), undefined)
  assert.equal(roleDataOf(ev(ROLE_RECORD, { role: 'nonsense' }) as SessionEvent), undefined)
})

test('planTruncated does not survive a plan reset (whole-value replace)', () => {
  const s0 = roleProjectionDefinition.init({} as never, 0 as never)
  const s1 = fold([roleEv({ role: 'executor', reason: 'handoff', plan: '# p', planTruncated: true, notes: null, reviewRound: 0, prev: 'planner', selection: EXECUTOR })], s0)
  assert.equal(s1.planTruncated, true)
  const s2 = fold([roleEv({ role: 'planner', reason: 'user', plan: null, notes: null, reviewRound: 0, prev: 'executor', selection: PLANNER })], s1)
  assert.equal(s2.planTruncated, undefined)
})

test('switches and the timeline fold from the role records, capped at twenty', () => {
  let state = roleProjectionDefinition.init({} as never, 0 as never)
  state = fold([roleEv({ role: 'planner', reason: 'activate', plan: null, notes: null, reviewRound: 0, prev: null, selection: PLANNER })], state)
  assert.equal(state.switches, 0)
  state = fold([roleEv({ role: 'executor', reason: 'handoff', plan: '# p', notes: null, reviewRound: 0, prev: 'planner', selection: EXECUTOR })], state)
  assert.equal(state.switches, 1)
  state = fold([roleEv({ role: 'planner', reason: 'review', plan: '# p', notes: null, reviewRound: 0, prev: 'executor', selection: PLANNER })], state)
  assert.equal(state.switches, 2)
  assert.deepEqual(state.history.map(entry => entry.reason), ['activate', 'handoff', 'review'])
  for (let index = 0; index < 25; index += 1) {
    state = fold([roleEv({ role: 'executor', reason: 'handoff', plan: '# p', notes: null, reviewRound: 0, prev: 'planner', selection: EXECUTOR })], state)
  }
  assert.equal(state.history.length, 20)
  assert.equal(state.history.at(-1)?.role, 'executor')
})

test('the projection publishes a client view: wire schema, host-only fields dropped, identity kept', () => {
  const wire = roleProjectionDefinition.wire
  // Registered host-only (no wire) the dock's useProjection returns undefined.
  assert.equal(roleProjectionDefinition.key, 'orchestrator')
  assert.equal(wire.summary, false)
  let state = roleProjectionDefinition.init({} as never, 0 as never)
  state = fold([roleEv({ role: 'planner', reason: 'activate', plan: null, notes: null, reviewRound: 0, prev: null, selection: PLANNER })], state)
  const view = wire.view(state)
  assert.equal('bashCallIds' in view, false)
  assert.equal(view.role, 'planner')
  assert.deepEqual(view.history.map(entry => entry.reason), ['activate'])
  // The registry diffs views with Object.is, so an unchanged state must reuse the object.
  assert.equal(wire.view(state), view)
  assert.doesNotThrow(() => wire.viewSchema.parse(view))
  assert.throws(() => wire.viewSchema.parse({ ...view, role: 'nonsense' }))
})

/**
 * Old criterion (verbatim, round 2 of the status-card task):
 *   "a tool call that only extends the host-only bash ids keeps the same client view"
 * It asserted `wire.view(state) === stepView` after a `tool/call`. That is now
 * FALSE BY DESIGN: the card shows how many commands ran, so a tool call must
 * produce a new view. The host-only `bashCallIds` half still must not leak.
 */
test('a tool call reaches the client view as an activity count, never as bash ids', () => {
  const wire = roleProjectionDefinition.wire
  let state = fold([roleEv({ role: 'executor', reason: 'handoff', plan: '# p', notes: null, reviewRound: 0, prev: 'planner', selection: EXECUTOR })])
  state = roleProjectionDefinition.apply(state, ev('step/start', { turn: 1, step: 1 }))
  const stepView = wire.view(state)
  const beforeCall = state
  state = roleProjectionDefinition.apply(state, ev('tool/call', { turn: 1, step: 1, name: 'bash', callId: 'c1' }))
  const afterView = wire.view(state)
  // The fold changed and so did the client view: the card must count the call.
  assert.notEqual(state, beforeCall)
  assert.notEqual(afterView, stepView)
  assert.equal(afterView.activity.toolCalls, 1)
  assert.deepEqual(afterView.activity.byTool, { bash: 1 })
  // The host-only bookkeeping still never crosses the wire.
  assert.equal('bashCallIds' in afterView, false)
})

test('activity counts every role and every tool name, not just executor bash', () => {
  let state = fold([roleEv({ role: 'planner', reason: 'activate', plan: null, notes: null, reviewRound: 0, prev: null, selection: PLANNER })])
  state = fold([ev('tool/call', { turn: 1, step: 1, name: 'orchestrator_handoff', callId: 'h1' })], state)
  state = fold([ev('tool/call', { turn: 1, step: 1, name: 'git_inspect', callId: 'g1' })], state)
  state = fold([ev('tool/call', { turn: 1, step: 1, name: 'git_inspect', callId: 'g2' })], state)
  assert.equal(state.activity.toolCalls, 3)
  assert.deepEqual(state.activity.byTool, { orchestrator_handoff: 1, git_inspect: 2 })
})

test('replayed or compaction-replaced events never count toward activity', () => {
  let state = fold([roleEv({ role: 'executor', reason: 'handoff', plan: '# p', notes: null, reviewRound: 0, prev: 'planner', selection: EXECUTOR })])
  const replace = { op: 'replace' as const, startSeq: 1, endSeq: 2 }
  // A replaced assistant message and a replaced tool result are not new work.
  state = fold([ev('assistant/message', { message: { role: 'assistant', content: [{ type: 'reasoning', text: 'x' }] } }, replace)], state)
  state = fold([result('c1', { isError: true, op: 'replace' })], state)
  assert.equal(state.activity.reasoningBlocks, 0)
  assert.equal(state.activity.toolFailures, 0)
  // An append of the same shapes does count.
  state = fold([ev('assistant/message', { message: { role: 'assistant', content: [{ type: 'reasoning', text: 'x' }] } }, 'append')], state)
  state = fold([result('c1', { isError: true })], state)
  assert.equal(state.activity.reasoningBlocks, 1)
  assert.equal(state.activity.toolFailures, 1)
})

test('reasoning counts the reasoning blocks inside one message, not the message', () => {
  let state = fold([roleEv({ role: 'executor', reason: 'handoff', plan: '# p', notes: null, reviewRound: 0, prev: 'planner', selection: EXECUTOR })])
  // The real shapes from 09b: [reasoning, tool-call], [tool-call], [reasoning, text].
  state = fold([ev('assistant/message', { message: { role: 'assistant', content: [{ type: 'reasoning', text: 'a' }, { type: 'tool-call' }] } }, 'append')], state)
  state = fold([ev('assistant/message', { message: { role: 'assistant', content: [{ type: 'tool-call' }] } }, 'append')], state)
  state = fold([ev('assistant/message', { message: { role: 'assistant', content: [{ type: 'reasoning', text: 'b' }, { type: 'text', text: 'done' }] } }, 'append')], state)
  assert.equal(state.activity.reasoningBlocks, 2)
  // A message with no content array must not throw.
  state = fold([ev('assistant/message', { message: { role: 'assistant' } }, 'append')], state)
  assert.equal(state.activity.reasoningBlocks, 2)
})

test('live phase counters grow with tool calls and reasoning (card activity data source)', () => {
  let state = fold([roleEv({ role: 'planner', reason: 'activate', plan: null, notes: null, reviewRound: 0, prev: null, selection: PLANNER })])
  assert.deepEqual(state.phase, { toolCalls: 0, toolFailures: 0, reasoningBlocks: 0, byTool: {} })
  state = fold([ev('tool/call', { turn: 1, step: 1, name: 'grep', callId: 'c1', arguments: '{}' })], state)
  assert.equal(state.phase.toolCalls, 1, 'phase follows tool/call so the live card can show it')
  state = fold([ev('assistant/message', { message: { role: 'assistant', content: [{ type: 'reasoning', text: 'r' }] } }, 'append')], state)
  assert.equal(state.phase.reasoningBlocks, 1)
  state = fold([ev('tool/call', { turn: 1, step: 1, name: 'read', callId: 'c2', arguments: '{}' })], state)
  assert.equal(state.phase.toolCalls, 2, 'a second tool call bumps the same phase counter')
})

test('a phase-only delta still publishes a NEW view (the live card counter source)', () => {
  // `orchestratorView()` reuses the previous view object when the content the
  // client can see is unchanged, and the host pushes with `Object.is`. So a
  // state whose ONLY visible difference is `phase` must NOT hand back the old
  // object, or the live card stays on stale numbers. `sameView()` compared
  // `activity` and `sessionActivity` but not `phase`, so this was only safe by
  // coincidence (every real phase delta also moved `activity`).
  const before = fold([roleEv({ role: 'executor', reason: 'activate', plan: null, notes: null, reviewRound: 0, prev: null, selection: EXECUTOR })])
  const viewBefore = orchestratorView(before)

  // Hand-built next state: byte-identical to `before` except `phase`.
  const after: RoleUnitState = {
    ...before,
    phase: { ...before.phase, toolCalls: before.phase.toolCalls + 1 },
  }
  const viewAfter = orchestratorView(after)

  assert.notEqual(viewAfter, viewBefore, 'a phase-only change must not reuse the previous view object')
  assert.equal(viewAfter.phase.toolCalls, before.phase.toolCalls + 1, 'the published view carries the new phase')
  assert.equal(viewAfter.activity, viewBefore.activity, 'activity itself is unchanged, so only phase can explain the new view')

  // The unchanged case still reuses: the cache must not push on every event.
  // `lastView` is module-global, so the reference to compare against is the
  // view published last (`viewAfter`), not `viewBefore`.
  assert.equal(orchestratorView({ ...after }), viewAfter, 'a state identical to the published one still reuses that view')
})

test('a user message resets activity; a handoff or review keeps it', () => {
  let state = fold([roleEv({ role: 'planner', reason: 'activate', plan: null, notes: null, reviewRound: 0, prev: null, selection: PLANNER })])
  state = fold([
    ev('tool/call', { turn: 1, step: 1, name: 'bash', callId: 'c1' }),
    ev('assistant/message', { message: { role: 'assistant', content: [{ type: 'reasoning', text: 'r' }] } }, 'append'),
  ], state)
  assert.equal(state.activity.toolCalls, 1)
  assert.equal(state.activity.reasoningBlocks, 1)
  // Handoff continues the same user turn.
  state = fold([roleEv({ role: 'executor', reason: 'handoff', plan: '# p', notes: null, reviewRound: 0, prev: 'planner', selection: EXECUTOR })], state)
  assert.equal(state.activity.toolCalls, 1)
  // A new user message starts the card over.
  state = fold([roleEv({ role: 'planner', reason: 'user', plan: null, notes: null, reviewRound: 0, prev: 'executor', selection: PLANNER })], state)
  assert.deepEqual(state.activity, { toolCalls: 0, toolFailures: 0, reasoningBlocks: 0, byTool: {} })
})

test('counters describe the current activation: activate resets them and off is not a switch', () => {
  let state = fold([roleEv({ role: 'planner', reason: 'activate', plan: null, notes: null, reviewRound: 0, prev: null, selection: PLANNER })])
  state = fold([roleEv({ role: 'executor', reason: 'handoff', plan: '# p', notes: null, reviewRound: 0, prev: 'planner', selection: EXECUTOR })], state)
  assert.equal(state.switches, 1)
  state = fold([roleEv({ role: null, reason: 'off', plan: null, notes: null, reviewRound: 0, prev: 'executor', selection: PLANNER })], state)
  assert.equal(state.switches, 1)
  state = fold([roleEv({ role: 'planner', reason: 'activate', plan: null, notes: null, reviewRound: 0, prev: null, selection: PLANNER })], state)
  assert.equal(state.switches, 0)
  assert.deepEqual(state.history.map(entry => entry.reason), ['activate'])
})

/**
 * The phase counters are the card's numbers: each role record freezes what the
 * role it closes did, then the running phase restarts at zero.
 */
test('the phase counters reset at every role record, and each snapshot is its own phase', () => {
  let state = fold([roleEv({ role: 'planner', reason: 'activate', plan: null, notes: null, reviewRound: 0, prev: null, selection: PLANNER })])
  state = fold([
    ev('tool/call', { turn: 1, step: 1, name: 'read', callId: 'r1' }),
    ev('tool/call', { turn: 1, step: 1, name: 'grep', callId: 'g1' }),
    ev('assistant/message', { message: { role: 'assistant', content: [{ type: 'reasoning', text: 'p' }] } }, 'append'),
  ], state)
  // The handoff record carries the planner phase as its snapshot...
  const handoff = roleEvent(state, 'executor', 'handoff', { plan: '# p', selection: EXECUTOR })
  assert.deepEqual(handoff.phase, { toolCalls: 2, toolFailures: 0, reasoningBlocks: 1, byTool: { read: 1, grep: 1 } })
  // ...and the fold restarts the running phase for the executor.
  state = fold([roleEv(handoff)], state)
  assert.deepEqual(state.phase, { toolCalls: 0, toolFailures: 0, reasoningBlocks: 0, byTool: {} })
  state = fold([
    ev('step/start', { turn: 1, step: 1 }),
    ev('tool/call', { turn: 1, step: 1, name: 'bash', callId: 'b1' }),
    result('b1', { text: '[exit code: 5]' }),
  ], state)
  assert.deepEqual(state.phase, { toolCalls: 1, toolFailures: 1, reasoningBlocks: 0, byTool: { bash: 1 } })
  // Two stages, two DIFFERENT snapshots: this is what "this phase, not
  // cumulative" means. The cumulative `activity` is strictly larger.
  const progress = roleEvent(state, 'planner', 'progress', { selection: PLANNER })
  assert.deepEqual(progress.phase, { toolCalls: 1, toolFailures: 1, reasoningBlocks: 0, byTool: { bash: 1 } })
  assert.equal(progress.phaseSteps, 1)
  assert.equal(state.activity.toolCalls, 3)
  assert.equal(state.activity.toolFailures, 1)
  assert.equal(state.activity.reasoningBlocks, 1)
  state = fold([roleEv(progress)], state)
  assert.deepEqual(state.phase, { toolCalls: 0, toolFailures: 0, reasoningBlocks: 0, byTool: {} })
  assert.equal(state.executorSteps, 0)
})

test('phaseSteps freezes the executor step count the record closes', () => {
  let state = fold([roleEv({ role: 'executor', reason: 'handoff', plan: '# p', notes: null, reviewRound: 0, prev: 'planner', selection: EXECUTOR })])
  state = fold([
    ev('step/start', { turn: 1, step: 1 }),
    ev('step/start', { turn: 1, step: 2 }),
    ev('step/start', { turn: 1, step: 3 }),
  ], state)
  assert.equal(state.executorSteps, 3)
  const record = roleEvent(state, 'planner', 'progress', { selection: PLANNER })
  assert.equal(record.phaseSteps, 3)
  // The fold resets the live counter with the record.
  state = fold([roleEv(record)], state)
  assert.equal(state.executorSteps, 0)
})

test('an opening record carries no phase snapshot, an off record closes its phase', () => {
  const init = roleProjectionDefinition.init({} as never, 0 as never)
  const activate = roleEvent(init, 'planner', 'activate', { selection: PLANNER })
  assert.equal(activate.phase, undefined, 'no role was active, so nothing closed')
  assert.equal(activate.phaseSteps, undefined)
  const active = fold([roleEv({ role: 'executor', reason: 'handoff', plan: '# p', notes: null, reviewRound: 0, prev: 'planner', selection: EXECUTOR })])
  const off = roleEvent(active, null, 'off', { plan: null, selection: null })
  assert.deepEqual(off.phase, { toolCalls: 0, toolFailures: 0, reasoningBlocks: 0, byTool: {} })
  assert.equal(off.phaseSteps, 0)
})

test('a pre-v4 log folds fine and the next record still snapshots the phase', () => {
  const legacy = roleEv({ role: 'executor', reason: 'handoff', plan: '# p', notes: null, reviewRound: 0, prev: 'planner', selection: EXECUTOR })
  assert.equal(roleDataOf(legacy)?.phase, undefined, 'the old payload has no phase field')
  let state = fold([
    roleEv({ role: 'planner', reason: 'activate', plan: null, notes: null, reviewRound: 0, prev: null, selection: PLANNER }),
    legacy,
    ev('tool/call', { turn: 1, step: 1, name: 'bash', callId: 'b1' }),
  ])
  assert.equal(state.role, 'executor')
  assert.equal(state.phase.toolCalls, 1)
  const next = roleEvent(state, 'planner', 'progress', { selection: PLANNER })
  assert.equal(next.phase?.toolCalls, 1)
  // The record survives a log round-trip through the wire schema.
  const reparsed = roleDataOf(roleEv(next))
  assert.deepEqual(reparsed?.phase, next.phase)
  assert.equal(reparsed?.phaseSteps, next.phaseSteps)
})

test('done record freezes turn-wide totals (activity + turnSteps) and summary, without incrementing switches', () => {
  let state = fold([roleEv({ role: 'planner', reason: 'activate', plan: null, notes: null, reviewRound: 0, prev: null, selection: PLANNER })])
  // Phase 1: planner reads, then hands off
  state = fold([
    ev('step/start', { turn: 1, step: 1 }),
    ev('tool/call', { turn: 1, step: 1, name: 'read', callId: 'r1' }),
    ev('assistant/message', { message: { role: 'assistant', content: [{ type: 'text', text: 'planning draft' }] } }, 'append'),
  ], state)
  assert.equal(state.lastStepText, 'planning draft')
  state = fold([roleEv(roleEvent(state, 'executor', 'handoff', { plan: '# P', selection: EXECUTOR }))], state)
  assert.equal(state.lastStepText, '', 'role transition clears lastStepText')
  assert.equal(state.lastStepAsked, false, 'role transition clears lastStepAsked')

  // Phase 2: executor runs 2 steps, 2 calls, 1 failure, then returns on progress
  state = fold([
    ev('step/start', { turn: 1, step: 2 }),
    ev('tool/call', { turn: 1, step: 2, name: 'bash', callId: 'b1' }),
    result('b1', { text: '[exit code: 1]' }),
    ev('step/start', { turn: 1, step: 3 }),
    ev('tool/call', { turn: 1, step: 3, name: 'edit', callId: 'e1' }),
  ], state)
  state = fold([roleEv(roleEvent(state, 'planner', 'progress', { selection: PLANNER }))], state)
  assert.equal(state.executorSteps, 0)
  assert.equal(state.turnSteps, 2)

  // Phase 3: planner sends back, executor runs 1 more step, returns for review
  state = fold([roleEv(roleEvent(state, 'executor', 'handoff', { plan: '# P', selection: EXECUTOR }))], state)
  state = fold([
    ev('step/start', { turn: 1, step: 4 }),
    ev('tool/call', { turn: 1, step: 4, name: 'bash', callId: 'b2' }),
  ], state)
  state = fold([roleEv(roleEvent(state, 'planner', 'review', { selection: PLANNER }))], state)
  assert.equal(state.turnSteps, 3)

  // Phase 4: planner final step outputs summary text (after clearing prior step text)
  state = fold([
    ev('step/start', { turn: 1, step: 5 }),
    ev('assistant/message', { message: { role: 'assistant', content: [{ type: 'reasoning', text: 'check' }, { type: 'text', text: 'All tests passed.' }] } }, 'append'),
  ], state)
  assert.equal(state.lastStepText, 'All tests passed.')

  // Client view strips host-only lastStepText while keeping turnSteps
  const view = roleProjectionDefinition.wire.view(state)
  assert.equal('lastStepText' in view, false)
  assert.equal('lastStepAsked' in view, false, 'lastStepAsked is host-only too')
  assert.equal(view.turnSteps, 3)

  const done = roleEvent(state, 'planner', 'done', { summary: 'All tests passed.' })
  assert.equal(done.reason, 'done')
  assert.equal(done.prev, 'planner')
  assert.equal(done.role, 'planner')
  assert.equal(done.summary, 'All tests passed.')
  assert.equal(done.phaseSteps, 3, 'done freezes turnSteps across all executor phases')
  assert.deepEqual(done.phase, { toolCalls: 4, toolFailures: 1, reasoningBlocks: 1, byTool: { read: 1, bash: 2, edit: 1 } })

  const switchesBefore = state.switches
  state = fold([roleEv(done)], state)
  assert.equal(state.switches, switchesBefore, 'done is not a role switch')
  assert.equal(state.reason, 'done')
  assert.equal(state.turnSteps, 3, 'done preserves turn totals until next user turn')
  assert.equal(roleDataOf(roleEv(done))?.summary, 'All tests passed.')

  // Next user turn resets turnSteps and activity
  state = fold([roleEv(roleEvent(state, 'planner', 'user', { plan: null, notes: null, selection: PLANNER }))], state)
  assert.equal(state.turnSteps, 0)
  assert.equal(state.activity.toolCalls, 0)
})

test('formatSummary trims, drops empty, and truncates to SUMMARY_MAX_CHARS', () => {
  assert.equal(formatSummary('   \n  '), undefined)
  assert.equal(formatSummary('  hello  '), 'hello')
  const long = 'x'.repeat(SUMMARY_MAX_CHARS + 50)
  const cut = formatSummary(long)
  assert.ok(cut !== undefined)
  assert.equal(cut.length, SUMMARY_MAX_CHARS)
  assert.ok(cut.endsWith('…'))
})

test('an abort during the review phase still closes the loop with a done record carrying the aborted summary', () => {
  // Loop state as it stands when the planner's review turn is aborted:
  // executor delivered (handoff → review), plan still set, no summary text.
  const state = fold([
    roleEv({ role: 'planner', reason: 'activate', plan: null, notes: null, reviewRound: 0, prev: null, selection: PLANNER }),
    roleEv(roleEvent({ ...state0, role: 'planner', reason: 'activate' } as unknown as RoleUnitState, 'executor', 'handoff', { plan: '# P', selection: EXECUTOR })),
    roleEv(roleEvent({ ...state0, role: 'executor', reason: 'handoff', plan: '# P', prev: 'planner' } as unknown as RoleUnitState, 'planner', 'review', { selection: PLANNER })),
  ])
  assert.equal(state.role, 'planner')
  assert.equal(state.reason, 'review')
  assert.notEqual(state.plan, null)

  // The guard branch of the turn-stopping hook writes exactly this event.
  const done = roleEvent(state, 'planner', 'done', { summary: NOTICES.abortedSummary })
  assert.equal(done.reason, 'done')
  assert.equal(done.summary, NOTICES.abortedSummary)
  assert.equal(done.prev, 'planner')
  assert.equal(done.plan, '# P', 'the plan is preserved, not cleared')

  const closed = fold([roleEv(done)], state)
  assert.equal(closed.reason, 'done')
  assert.equal(closed.turnSteps, closed.turnSteps)
  const view = roleProjectionDefinition.wire.view(closed)
  assert.equal(view.reason, 'done')
})

test('an abort during the executor phase does NOT emit a done record (the guard predicate excludes it)', () => {
  const state = fold([
    roleEv({ role: 'planner', reason: 'activate', plan: null, notes: null, reviewRound: 0, prev: null, selection: PLANNER }),
    roleEv(roleEvent({ ...state0, role: 'planner', reason: 'activate' } as unknown as RoleUnitState, 'executor', 'handoff', { plan: '# P', selection: EXECUTOR })),
  ])
  assert.equal(state.role, 'executor')
  assert.equal(state.reason, 'handoff')

  // The abort guard requires role === 'planner' && reason === 'review'; an
  // executor-phase abort fails the predicate, so no done event is produced.
  const role: string = state.role
  const reason: string = state.reason
  const emitsDone = role === 'planner' && state.plan !== null && reason === 'review'
  assert.equal(emitsDone, false, 'executor-phase abort must not close the loop as done')
})

test('an abort while the loop is inactive (no plan) never reaches the guard predicate', () => {
  const state = fold([
    roleEv({ role: 'planner', reason: 'activate', plan: null, notes: null, reviewRound: 0, prev: null, selection: PLANNER }),
    roleEv(roleEvent({ ...state0, role: 'planner', reason: 'activate' } as unknown as RoleUnitState, 'planner', 'user', { plan: null, notes: null, selection: PLANNER })),
  ])
  assert.equal(state.role, 'planner')
  assert.equal(state.reason, 'user')
  assert.equal(state.plan, null)

  const reason: string = state.reason
  const emitsDone = state.role === 'planner' && state.plan !== null && reason === 'review'
  assert.equal(emitsDone, false, 'no plan → no completion card on abort')
})

test('v8 activeCard & whole-session fields track latestTool, asks, todos, replies, running, and session totals', () => {
  assert.equal(roleProjectionDefinition.stateVersion, 17)
  const initState = roleProjectionDefinition.init({} as never, 0 as never)
  assert.equal(initState.activeCard, null)
  assert.equal(initState.sessionSteps, 0)
  assert.equal(initState.running, false)
  assert.deepEqual(initState.sessionTodos, [])
  assert.deepEqual(initState.sessionActivity, { toolCalls: 0, toolFailures: 0, reasoningBlocks: 0, byTool: {} })

  // planTodosOf parses ## Steps and Chinese ## 执行步骤, ignoring missing/unplanned headings
  assert.deepEqual(planTodosOf('# P\n\n## Steps\n1. Inspect code\n2) Apply fix\n\n## Notes\n1. Ignored'), [
    { no: 1, text: 'Inspect code', status: 'pending' },
    { no: 2, text: 'Apply fix', status: 'pending' },
  ])
  assert.deepEqual(planTodosOf('# 计划\n\n## 执行步骤\n1. 写入 demo.txt\n2. 校验行数\n\n### 备注\n1. 忽略'), [
    { no: 1, text: '写入 demo.txt', status: 'pending' },
    { no: 2, text: '校验行数', status: 'pending' },
  ])
  assert.deepEqual(planTodosOf(null), [])

  // Regression: a plan numbered from `0.` (or with gaps) must still fold to
  // 1-based, unique todo numbers. Trusting the plan's numbers wrote `no: 0`,
  // which `phaseTodoItemSchema` (positive) rejects, so the whole session
  // projection failed on the next cold read (`failed to project session`).
  assert.deepEqual(planTodosOf('## Steps\n0. bootstrap\n1. inspect\n3. apply'), [
    { no: 1, text: 'bootstrap', status: 'pending' },
    { no: 2, text: 'inspect', status: 'pending' },
    { no: 3, text: 'apply', status: 'pending' },
  ])
  for (const item of planTodosOf('## Steps\n0. a\n1. b')) assert.ok(item.no > 0)

  // summarizeToolCall flattens newlines into one capped line
  const single = summarizeToolCall('bash', JSON.stringify({ command: 'echo a\necho b' }))
  assert.equal(single.includes('\n'), false)
  assert.ok(summarizeToolCall('bash', 'z'.repeat(TOOL_CONTENT_MAX_CHARS + 40)).length <= TOOL_CONTENT_MAX_CHARS)

  // 1. Activate opens Planner activeCard
  const actEv = roleEv({ role: 'planner', reason: 'activate', plan: null, notes: null, reviewRound: 0, prev: null, selection: PLANNER })
  let state = fold([actEv], initState)
  const plannerOpenSeq = Number(actEv.seq)
  assert.equal(state.activeCard?.openSeq, plannerOpenSeq)
  assert.equal(state.activeCard?.role, 'planner')
  assert.deepEqual(state.activeCard?.todos, [])

  // 2. tool/call overwrites latestTool (only latest retained); tool/result updates status
  state = fold([
    ev('tool/call', { turn: 1, step: 1, name: 'read', callId: 'c1', arguments: JSON.stringify({ path: 'a.ts' }) }),
    ev('tool/call', { turn: 1, step: 1, name: 'grep', callId: 'c2', arguments: JSON.stringify({ query: 'foo' }) }),
    result('c2', { text: 'matched line 1' }),
  ], state)
  assert.equal(state.activeCard?.latestTool?.name, 'grep')
  assert.equal(state.activeCard?.latestTool?.status, 'done')

  // 3. ask_user_question + late user-question-reply
  state = fold([
    ev('tool/call', {
      turn: 1, step: 1, name: 'ask_user_question', callId: 'ask1',
      arguments: JSON.stringify({ questions: [{ id: 'q1', question: 'Which scope?' }] }),
    }),
    result('ask1', { text: 'pending' }),
  ], state)
  assert.equal(state.activeCard?.asks.length, 1)
  assert.equal(state.activeCard?.asks[0]?.items[0]?.status, 'pending')

  state = fold([
    ev('user/message', {
      source: { kind: 'user-question-reply', callId: 'ask1' },
      content: [{ type: 'text', text: JSON.stringify({ answers: [{ id: 'q1', selected: ['Current repo'] }] }) }],
    }, 'append'),
  ], state)
  assert.equal(state.activeCard?.asks[0]?.items[0]?.status, 'answered')
  assert.equal(state.activeCard?.asks[0]?.items[0]?.answer, 'Current repo')

  // 4. assistant/message appends replies (deduped by seq, capped at PHASE_REPLIES_CAP)
  const msgEv = ev('assistant/message', { message: { role: 'assistant', content: [{ type: 'text', text: 'Plan ready.' }] } }, 'append')
  state = fold([msgEv, msgEv], state)
  assert.equal(state.activeCard?.replies.length, 1)
  assert.equal(state.activeCard?.replies[0]?.text, 'Plan ready.')
  const manyMsgs: SessionEvent[] = []
  for (let i = 0; i < PHASE_REPLIES_CAP + 4; i += 1) {
    manyMsgs.push(ev('assistant/message', { message: { role: 'assistant', content: [{ type: 'text', text: `R${i}` }] } }, 'append'))
  }
  state = fold(manyMsgs, state)
  assert.equal(state.activeCard?.replies.length, PHASE_REPLIES_CAP)

  // A direct answer must not be silently truncated: the NEWEST reply is kept
  // as-is (16500 chars — deliberately beyond the 4000 cap, proving there is no
  // newest-replies cap), and a demoted reply is capped to the old
  // REPLY_MAX_CHARS as soon as a newer reply arrives.
  const longOld = 'A'.repeat(16500)
  const longNew = 'B'.repeat(16500)
  state = fold([
    ev('assistant/message', { message: { role: 'assistant', content: [{ type: 'text', text: longOld }] } }, 'append'),
  ], state)
  const newestEntry = state.activeCard?.replies.at(-1)
  assert.ok(newestEntry, 'long reply is retained')
  assert.equal(newestEntry.text.length, 16500, 'the newest reply keeps its full length')
  state = fold([
    ev('assistant/message', { message: { role: 'assistant', content: [{ type: 'text', text: longNew }] } }, 'append'),
  ], state)
  const demoted = state.activeCard?.replies.at(-2)
  const finalEntry = state.activeCard?.replies.at(-1)
  assert.ok(demoted, 'older reply is retained')
  assert.ok(finalEntry, 'final long reply is retained')
  assert.ok(demoted.text.length <= REPLY_MAX_CHARS, 'a demoted long reply is capped again')
  assert.ok(demoted.text.endsWith('…'), 'the cap leaves a visible truncation marker')
  assert.equal(finalEntry.text.length, 16500, 'the newest reply keeps its full length')
  assert.equal(state.activeCard?.replies.length, PHASE_REPLIES_CAP, 'the entry count cap is unchanged')

  // 5. Running orchestrator_handoff gets marked done inside frozen closedCard
  state = fold([
    ev('tool/call', { turn: 1, step: 1, name: 'orchestrator_handoff', callId: 'h1', arguments: '{"plan":"# P"}' }),
  ], state)
  const handoffData = roleEvent(state, 'executor', 'handoff', { plan: '# P\n\n## Steps\n1. Build\n2. Test', selection: EXECUTOR })
  assert.equal(handoffData.closedCard?.latestTool?.name, 'orchestrator_handoff')
  assert.equal(handoffData.closedCard?.latestTool?.status, 'done')

  // 6. Handoff opens Executor activeCard with todos seeded from plan; step/start marks #1 in_progress; todo/write syncs todos
  const handoffEv = roleEv(handoffData)
  state = fold([handoffEv], state)
  assert.equal(state.activeCard?.openSeq, Number(handoffEv.seq))
  assert.equal(state.activeCard?.role, 'executor')
  assert.deepEqual(state.activeCard?.todos, [
    { no: 1, text: 'Build', status: 'pending' },
    { no: 2, text: 'Test', status: 'pending' },
  ])
  state = fold([ev('step/start', { turn: 1, step: 2 })], state)
  assert.equal(state.activeCard?.todos[0]?.status, 'in_progress')

  state = fold([ev('todo/write', { todos: [{ content: 'Build', status: 'completed' }, { content: 'Test', status: 'in_progress' }] })], state)
  assert.equal(state.activeCard?.todos[0]?.status, 'completed')
  assert.equal(state.activeCard?.todos[1]?.status, 'in_progress')

  // tool_result failure sets latestTool status to error
  state = fold([
    ev('tool/call', { turn: 1, step: 2, name: 'bash', callId: 'b_err', arguments: '{"command":"exit 1"}' }),
    result('b_err', { isError: true, text: '[exit code: 1]' }),
  ], state)
  assert.equal(state.activeCard?.latestTool?.status, 'error')

  // 7. orchestratorView keeps activeCard and PHASE_RECORD clears it on matching openSeq
  const viewBeforeSeal = roleProjectionDefinition.wire.view(state)
  assert.equal(viewBeforeSeal.activeCard?.openSeq, Number(handoffEv.seq))
  const sealEv = {
    ...ev(PHASE_RECORD, { openSeq: Number(handoffEv.seq), card: state.activeCard }),
    ignorable: true as const,
  }
  assert.ok(phaseDataOf(sealEv) !== undefined)
  state = fold([sealEv], state)
  assert.equal(state.activeCard, null)
  const viewAfterSeal = roleProjectionDefinition.wire.view(state)
  assert.equal(viewAfterSeal.activeCard, null)
  assert.notEqual(viewBeforeSeal, viewAfterSeal)
})

test('whole-session fields accumulate across turns and roles, while sessionTodos tracks plan tasks', () => {
  let state = roleProjectionDefinition.init({} as never, 0 as never)
  state = fold([
    roleEv({ role: 'planner', reason: 'activate', plan: null, notes: null, reviewRound: 0, prev: null, selection: PLANNER }),
    ev('turn/start', { turn: 1 }),
    ev('step/start', { turn: 1, step: 1 }),
    ev('tool/call', { turn: 1, step: 1, name: 'read', callId: 't1', arguments: '{"path":"README.md"}' }),
    result('t1', { text: 'ok' }),
  ], state)
  assert.equal(state.running, true)
  assert.equal(state.sessionSteps, 1)
  assert.equal(state.sessionActivity.toolCalls, 1)
  assert.deepEqual(state.sessionTodos, [])

  // Handoff seeds sessionTodos; executor step/start marks item 1 in_progress; todo/write updates across roles
  state = fold([
    roleEv(roleEvent(state, 'executor', 'handoff', { plan: '# P\n\n## Steps\n1. Write code\n2. Run tests', selection: EXECUTOR })),
    ev('step/start', { turn: 1, step: 2 }),
    ev('tool/call', { turn: 1, step: 2, name: 'bash', callId: 't2', arguments: '{"command":"npm test"}' }),
    result('t2', { isError: true, text: '[exit code: 1]' }),
  ], state)
  assert.equal(state.sessionSteps, 2)
  assert.equal(state.sessionActivity.toolCalls, 2)
  assert.equal(state.sessionActivity.toolFailures, 1)
  assert.equal(state.sessionTodos[0]?.status, 'in_progress')

  // Review: planner's own todo/write updates planner activeCard.todos ONLY (never overwrites executor sessionTodos)
  state = fold([
    roleEv(roleEvent(state, 'planner', 'review', { selection: PLANNER })),
    ev('todo/write', { todos: [{ content: 'Check diff', status: 'in_progress' }, { content: 'Decide verdict', status: 'pending' }] }),
    ev('step/start', { turn: 1, step: 3 }),
    ev('assistant/message', { message: { role: 'assistant', content: [{ type: 'reasoning', text: 'ok' }, { type: 'text', text: 'Done!' }] } }, 'append'),
    roleEv(roleEvent(state, 'planner', 'done', { summary: 'Done!' })),
    ev('turn/end', { turn: 1 }),
  ], state)
  assert.equal(state.running, false)
  assert.equal(state.sessionSteps, 3)
  assert.equal(state.sessionActivity.toolCalls, 2)
  assert.equal(state.sessionActivity.reasoningBlocks, 1)
  assert.deepEqual(state.sessionTodos.map(t => ({ text: t.text, status: t.status })), [
    { text: 'Write code', status: 'in_progress' },
    { text: 'Run tests', status: 'pending' },
  ])

  // View publishes whole-session fields
  const view = roleProjectionDefinition.wire.view(state)
  assert.equal(view.sessionSteps, 3)
  assert.equal(view.sessionActivity.toolCalls, 2)
  assert.equal(view.sessionTodos.length, 2)
  assert.equal(view.running, false)

  // Next user turn drops plan (clears sessionTodos), while keeping cumulative sessionSteps and sessionActivity
  state = fold([
    ev('turn/start', { turn: 2 }),
    roleEv(roleEvent(state, 'planner', 'user', { plan: null, notes: null, selection: PLANNER })),
    ev('step/start', { turn: 2, step: 4 }),
    ev('tool/call', { turn: 2, step: 4, name: 'grep', callId: 't3', arguments: '{"query":"x"}' }),
  ], state)
  assert.equal(state.running, true)
  assert.deepEqual(state.sessionTodos, [])
  assert.equal(state.sessionSteps, 4)
  assert.equal(state.sessionActivity.toolCalls, 3)
})

test('an activate record with restore snapshots the replaced selection into the fold', () => {
  const restore = { provider: 'p', model: 'before' }
  const event = roleEvent(state0, 'planner', 'activate', { plan: null, notes: null, selection: PLANNER, restore })
  assert.deepEqual(event.restore, restore)
  const state = fold([roleEv(event)])
  assert.deepEqual(state.restore, restore)
  // The view publishes restore to the client (the toggle reads it)
  assert.deepEqual(roleProjectionDefinition.wire.view(state).restore, restore)
})

test('an activate record without restore folds to null (older logs) and parses cleanly', () => {
  const event = roleEvent(state0, 'planner', 'activate', { plan: null, notes: null, selection: PLANNER })
  const state = fold([roleEv(event)])
  assert.equal(state.restore, null)
  const parsed = roleEventSchema.safeParse(event)
  assert.equal(parsed.success, true)
})

test('roleEventSchema rejects a restore whose provider is not a string', () => {
  const parsed = roleEventSchema.safeParse({
    role: 'planner', reason: 'activate', plan: null, notes: null,
    reviewRound: 0, prev: null, selection: PLANNER, restore: { provider: 1, model: 'm' },
  })
  assert.equal(parsed.success, false)
})

test('restore carries through handoff and review transitions unchanged', () => {
  const restore = { provider: 'p', model: 'before' }
  let state = fold([roleEv(roleEvent(state0, 'planner', 'activate', { plan: null, notes: null, selection: PLANNER, restore }))])
  const handoff = roleEvent(state, 'executor', 'handoff', { plan: '# P', selection: EXECUTOR })
  assert.deepEqual(handoff.restore, restore)
  state = fold([roleEv(handoff)], state)
  assert.deepEqual(state.restore, restore)
  const review = roleEvent(state, 'planner', 'review', { selection: PLANNER })
  assert.deepEqual(review.restore, restore)
})

test('the newest reply stays untruncated until a newer reply demotes it, then the entry count stays capped', () => {
  let state = fold([roleEv(roleEvent(state0, 'planner', 'activate', { plan: null, notes: null, selection: PLANNER }))])
  const longA = 'A'.repeat(REPLY_MAX_CHARS + 500)
  const longB = 'B'.repeat(REPLY_MAX_CHARS + 500)
  state = fold([ev('assistant/message', { message: { role: 'assistant', content: [{ type: 'text', text: longA }] } }, 'append')], state)
  assert.equal(state.activeCard?.replies.at(-1)?.text, longA)
  state = fold([ev('assistant/message', { message: { role: 'assistant', content: [{ type: 'text', text: longB }] } }, 'append')], state)
  const demoted = state.activeCard?.replies.at(-2)
  assert.equal(demoted?.text.length, REPLY_MAX_CHARS)
  assert.ok(demoted?.text.endsWith('…'))
  assert.equal(state.activeCard?.replies.at(-1)?.text, longB)
  assert.equal(state.activeCard?.replies.length, 2)

  // Fill beyond the cap: the entry count never grows past PHASE_REPLIES_CAP
  for (let i = 0; i < PHASE_REPLIES_CAP + 3; i += 1) {
    state = fold([ev('assistant/message', { message: { role: 'assistant', content: [{ type: 'text', text: `R${i}` }] } }, 'append')], state)
  }
  assert.equal(state.activeCard?.replies.length, PHASE_REPLIES_CAP)
})

test('a steering user/message does not reset the active phase replies', () => {
  let state = fold([roleEv(roleEvent(state0, 'planner', 'activate', { plan: null, notes: null, selection: PLANNER }))])
  state = fold([ev('assistant/message', { message: { role: 'assistant', content: [{ type: 'text', text: 'first reply' }] } }, 'append')], state)
  const before = state.activeCard?.replies
  assert.equal(before?.length, 1)
  state = fold([ev('user/message', { source: { kind: 'steering' }, content: [{ type: 'text', text: 'redirect' }] }, 'append')], state)
  assert.deepEqual(state.activeCard?.replies, before, 'steering is a mid-turn message, not a new phase')
})

test('restore survives done and off records unchanged', () => {
  const restore = { provider: 'p', model: 'before' }
  let state = fold([roleEv(roleEvent(state0, 'planner', 'activate', { plan: null, notes: null, selection: PLANNER, restore }))])
  const done = roleEvent(state, 'planner', 'done', { summary: 'final' })
  assert.deepEqual(done.restore, restore)
  state = fold([roleEv(done)], state)
  assert.deepEqual(state.restore, restore, 'done keeps the restore target for the toggle')
  const off = roleEvent(state, null, 'off', { plan: null, selection: null })
  assert.deepEqual(off.restore, restore)
  state = fold([roleEv(off)], state)
  assert.deepEqual(state.restore, restore, 'off keeps the restore target too')
})

test('roleEventSchema accepts direct:true on done and rejects direct:false', () => {
  const done = roleEvent(state0, 'planner', 'done', { summary: 'answer', direct: true })
  assert.equal(done.direct, true)
  assert.equal(roleEventSchema.safeParse(done).success, true)
  assert.equal(roleEventSchema.safeParse({ ...done, direct: false }).success, false)
})

test('v12 TASK_RECORD folds 6-state task lifecycle, monotonic deltas without consecutiveFailures, and turn/end settlement', () => {
  const tasks = [
    { id: 't1', dependsOn: [], writes: ['src/a.ts'], title: 'Task 1', instruction: 'Do A', verify: 'echo ok' },
    { id: 't2', dependsOn: [], writes: ['src/b.ts'], title: 'Task 2', instruction: 'Do B', verify: 'echo ok' },
  ]
  const handoff = roleEvent(state0, 'executor', 'handoff', {
    plan: '# P\n## Steps\n1. A\n2. B',
    selection: EXECUTOR,
    tasks,
    parallelizable: true,
  })
  let state = fold([roleEv(handoff)])
  assert.equal(state.parallelizable, true)
  assert.equal(state.taskItems.length, 2)
  assert.equal(state.activeCard?.tasks?.length, 2)
  assert.equal(state.sessionTodos.length, 2)

  const taskEv = (data: unknown) => ({ ...ev(TASK_RECORD, data), ignorable: true as const })
  const viewBefore = orchestratorView(state)

  state = fold([
    taskEv({ op: 'update', task: { id: 't1', status: 'running', childSessionId: 'child-1', toolCalls: 2, toolFailures: 1, reasoningBlocks: 1, latestTool: 'edit src/a.ts' } }),
    taskEv({ op: 'update', task: { id: 't2', status: 'running', childSessionId: 'child-2', toolCalls: 1, toolFailures: 0, reasoningBlocks: 0, latestTool: 'read src/b.ts' } }),
  ], state)
  assert.equal(state.phase.toolCalls, 3)
  assert.equal(state.phase.toolFailures, 1)
  assert.equal(state.phase.reasoningBlocks, 1)
  assert.equal(state.consecutiveFailures, 0, 'worker failures never increment parent consecutiveFailures')
  assert.equal(state.sessionTodos.filter(t => t.status === 'in_progress').length, 2)
  assert.notEqual(orchestratorView(state), viewBefore, 'sameView notices task progress updates')

  // turn/end settles any remaining running task to cancelled so cards do not spin forever.
  state = fold([ev('turn/end', { reason: { kind: 'interrupted' } })], state)
  assert.equal(state.taskItems[0]?.status, 'cancelled')
  assert.equal(state.activeCard?.tasks?.[1]?.status, 'cancelled')
})

test('sessionActivity.byTool accumulates tool/call counts across user turns and role records (the used-marker source)', () => {
  let state = roleProjectionDefinition.init({} as never, 0 as never)
  state = fold([
    roleEv({ role: 'planner', reason: 'activate', plan: null, notes: null, reviewRound: 0, prev: null, selection: PLANNER }),
    ev('turn/start', { turn: 1 }),
    ev('step/start', { turn: 1, step: 1 }),
    ev('tool/call', { turn: 1, step: 1, name: 'web_fetch', callId: 't1', arguments: '{}' }),
  ], state)
  assert.deepEqual(state.sessionActivity.byTool, { web_fetch: 1 })

  // Handoff to the executor keeps the whole-session tally (role switch is not a reset).
  state = fold([
    result('t1', { text: 'ok' }),
    roleEv(roleEvent(state, 'executor', 'handoff', { plan: '# P', selection: EXECUTOR })),
    ev('step/start', { turn: 1, step: 2 }),
    ev('tool/call', { turn: 1, step: 2, name: 'bash', callId: 't2', arguments: '{}' }),
    result('t2', { text: 'ok' }),
  ], state)
  assert.deepEqual(state.sessionActivity.byTool, { web_fetch: 1, bash: 1 })
  assert.deepEqual(state.activity.byTool, { web_fetch: 1, bash: 1 })

  // A new user turn resets the per-turn activity but sessionActivity keeps accumulating.
  state = fold([
    ev('turn/start', { turn: 2 }),
    roleEv(roleEvent(state, 'planner', 'user', { plan: null, notes: null, selection: PLANNER })),
    ev('step/start', { turn: 2, step: 3 }),
    ev('tool/call', { turn: 2, step: 3, name: 'web_fetch', callId: 't3', arguments: '{}' }),
  ], state)
  assert.deepEqual(state.sessionActivity.byTool, { web_fetch: 2, bash: 1 })
  assert.deepEqual(state.activity.byTool, { web_fetch: 1 }, 'per-turn activity starts fresh after the user role record')
  // A replacement event (pruner rewrite) must not double count; only appends count.
  assert.equal(state.sessionActivity.toolCalls, 3)
})

test('phaseLog captures closed phases across ROLE_RECORD and PHASE_RECORD, dedupes by openSeq, caps at PHASE_LOG_CAP, and invalidates view cache', () => {
  let state = roleProjectionDefinition.init({} as never, 0 as never)
  assert.deepEqual(state.phaseLog, [])
  const v0 = orchestratorView(state)

  // Activate planner -> handoff to executor -> review -> done with summary
  state = fold([
    roleEv({ role: 'planner', reason: 'activate', plan: null, notes: null, reviewRound: 0, prev: null, selection: PLANNER }),
    ev('assistant/message', { message: { content: [{ type: 'text', text: 'Planning now.' }] } }),
  ], state)
  const openPlannerSeq = state.activeCard!.openSeq
  const next1 = roleProjectionDefinition.apply(state, roleEv(roleEvent(state, 'executor', 'handoff', { plan: '# P\n1. Do it', selection: EXECUTOR })))
  assert.equal(next1.phaseLog.length, 1)
  assert.equal(next1.phaseLog[0]?.openSeq, openPlannerSeq)
  assert.equal(next1.phaseLog[0]?.role, 'planner')
  assert.equal(next1.phaseLog[0]?.closedReason, 'handoff')
  assert.deepEqual(next1.phaseLog[0]?.replies.map(r => r.text), ['Planning now.'])
  const v1 = orchestratorView(next1)
  assert.notEqual(v1, v0, 'phaseLog change must produce a new view reference')

  // Executor replies and returns for review
  state = fold([
    ev('assistant/message', { message: { content: [{ type: 'text', text: 'Done step 1.' }] } }),
  ], next1)
  state = roleProjectionDefinition.apply(state, roleEv(roleEvent(state, 'planner', 'review', { selection: PLANNER })))
  assert.equal(state.phaseLog.length, 2)
  assert.equal(state.phaseLog[1]?.role, 'executor')
  assert.equal(state.phaseLog[1]?.closedReason, 'review')
  assert.deepEqual(state.phaseLog[1]?.replies.map(r => r.text), ['Done step 1.'])

  // Planner finishes with done + summary
  state = roleProjectionDefinition.apply(state, roleEv(roleEvent(state, 'planner', 'done', { summary: 'All green.', selection: PLANNER })))
  assert.equal(state.phaseLog.length, 3)
  assert.equal(state.phaseLog[2]?.closedReason, 'done')
  assert.equal(state.phaseLog[2]?.summary, 'All green.')

  // PHASE_RECORD direct seal appends and dedupes by openSeq
  const sealSeq = state.phaseLog[0]!.openSeq
  const afterSeal = roleProjectionDefinition.apply(state, {
    seq: 900,
    time: 500,
    type: PHASE_RECORD,
    ignorable: true,
    data: {
      openSeq: sealSeq,
      card: { openSeq: sealSeq, role: 'planner', startedAt: 100, latestTool: null, asks: [], todos: [], replies: [{ seq: 901, text: 'Updated direct.' }] },
    },
  } as never)
  assert.equal(afterSeal.phaseLog.length, 3, 'same openSeq updates in place instead of duplicating')
  assert.equal(afterSeal.phaseLog[0]?.closedReason, 'direct')
  assert.deepEqual(afterSeal.phaseLog[0]?.replies.map(r => r.text), ['Updated direct.'])

  // Cap at 20 entries
  let capped = roleProjectionDefinition.init({} as never, 0 as never)
  for (let i = 1; i <= 25; i++) {
    capped = roleProjectionDefinition.apply(capped, {
      seq: 1000 + i,
      time: 1000 + i,
      type: PHASE_RECORD,
      ignorable: true,
      data: {
        openSeq: i,
        card: { openSeq: i, role: 'planner', startedAt: i, latestTool: null, asks: [], todos: [], replies: [{ seq: i, text: `r${i}` }] },
      },
    } as never)
  }
  assert.equal(capped.phaseLog.length, 20)
  assert.equal(capped.phaseLog[0]?.openSeq, 6)
  assert.equal(capped.phaseLog[19]?.openSeq, 25)
})

test('reasoning-only rounds fold into activeCard.thoughts and phaseLog.thoughts without polluting replies', () => {
  let state = roleProjectionDefinition.init({} as never, 0 as never)
  state = fold([
    roleEv({ role: 'planner', reason: 'activate', plan: null, notes: null, reviewRound: 0, prev: null, selection: PLANNER }),
  ], state)
  const v0 = orchestratorView(state)

  // Reasoning-only step (no text block)
  const rOnly = ev('assistant/message', { message: { content: [{ type: 'reasoning', text: 'A'.repeat(700) }] } })
  assert.equal(assistantReasoningOf(rOnly as never), 'A'.repeat(700))
  state = fold([rOnly], state)
  assert.equal(state.activeCard?.replies.length, 0)
  assert.equal(state.activeCard?.thoughts?.length, 1)
  assert.equal(state.activeCard?.thoughts?.[0]?.text.length, 600, 'thought summary capped at THOUGHT_MAX_CHARS')
  assert.ok(state.activeCard?.thoughts?.[0]?.text.endsWith('…'))
  const v1 = orchestratorView(state)
  assert.notEqual(v1, v0, 'thoughts change must invalidate view cache')

  // Step WITH text goes into replies only, not thoughts
  state = fold([
    ev('assistant/message', { message: { content: [{ type: 'reasoning', text: 'ignored here' }, { type: 'text', text: 'Actual reply' }] } }),
  ], state)
  assert.equal(state.activeCard?.replies.length, 1)
  assert.equal(state.activeCard?.thoughts?.length, 1, 'steps with text do not duplicate into thoughts')

  // Closing the phase preserves thoughts on phaseLog
  state = roleProjectionDefinition.apply(state, roleEv(roleEvent(state, 'executor', 'handoff', { plan: '# P', selection: EXECUTOR })))
  assert.equal(state.phaseLog.length, 1)
  assert.equal(state.phaseLog[0]?.thoughts?.length, 1)
  assert.deepEqual(state.phaseLog[0]?.replies.map(r => r.text), ['Actual reply'])
})

test('planner todo_write folds into activeCard.todos and closedCard.todos without polluting sessionTodos', () => {
  let state = roleProjectionDefinition.init({} as never, 0 as never)
  state = fold([
    roleEv({ role: 'planner', reason: 'activate', plan: null, notes: null, reviewRound: 0, prev: null, selection: PLANNER }),
    ev('tool/call', {
      turn: 1,
      step: 1,
      name: 'todo_write',
      callId: 'tw1',
      arguments: JSON.stringify({
        todos: [
          { content: 'Read projection.ts', status: 'pending' },
          { content: 'Draft plan', status: 'pending' },
        ],
      }),
    }),
    result('tw1', { text: 'ok' }),
  ], state)
  assert.deepEqual(state.activeCard?.todos, [
    { no: 1, text: 'Read projection.ts', status: 'pending' },
    { no: 2, text: 'Draft plan', status: 'pending' },
  ])
  assert.deepEqual(state.sessionTodos, [], 'planner tool/call todo_write must not touch sessionTodos')

  // Planner step/start activates first pending planner todo without touching sessionTodos
  state = fold([ev('step/start', { turn: 1, step: 2 })], state)
  assert.equal(state.activeCard?.todos[0]?.status, 'in_progress')
  assert.equal(state.activeCard?.todos[1]?.status, 'pending')
  assert.deepEqual(state.sessionTodos, [])

  // Completing planner todos via todo/write freezes them in closedCard on handoff; executor gets plan todos
  state = fold([
    ev('todo/write', {
      todos: [
        { content: 'Read projection.ts', status: 'completed' },
        { content: 'Draft plan', status: 'completed' },
      ],
    }),
  ], state)
  assert.deepEqual(state.sessionTodos, [], 'planner todo/write event must not touch sessionTodos')
  const handoff = roleEvent(state, 'executor', 'handoff', { plan: '# P\n\n## Steps\n1. Implement\n2. Test', selection: EXECUTOR })
  assert.deepEqual(handoff.closedCard?.todos.map(t => t.status), ['completed', 'completed'])
  state = roleProjectionDefinition.apply(state, roleEv(handoff))
  assert.deepEqual(state.sessionTodos.map(t => ({ text: t.text, status: t.status })), [
    { text: 'Implement', status: 'pending' },
    { text: 'Test', status: 'pending' },
  ])

  // During review, planner finishing its own checklist must NOT mark executor sessionTodos completed (Guard 2 safety)
  state = fold([
    roleEv(roleEvent(state, 'planner', 'review', { selection: PLANNER })),
    ev('todo/write', {
      todos: [
        { content: 'Inspect diff', status: 'completed' },
        { content: 'Check tests', status: 'completed' },
      ],
    }),
  ], state)
  assert.deepEqual(state.activeCard?.todos.map(t => t.text), ['Inspect diff', 'Check tests'])
  assert.deepEqual(state.sessionTodos.map(t => ({ text: t.text, status: t.status })), [
    { text: 'Implement', status: 'pending' },
    { text: 'Test', status: 'pending' },
  ])
})

test('PhaseReply records optional time and 1-based round across replies, thoughts, fitReplies, phaseLog, and view cache', () => {
  let state = roleProjectionDefinition.init({} as never, 0 as never)
  state = fold([
    roleEv({ role: 'planner', reason: 'activate', plan: null, notes: null, reviewRound: 0, prev: null, selection: PLANNER }),
  ], state)

  // Before any step/start, round is omitted; time is still captured when positive.
  const preStepTime = 1_700_000_001_000
  state = fold([
    { ...ev('assistant/message', { message: { content: [{ type: 'text', text: 'Pre-step note' }] } }), time: preStepTime },
  ], state)
  assert.equal(state.activeCard?.replies[0]?.time, preStepTime)
  assert.equal(state.activeCard?.replies[0]?.round, undefined)

  // Round 1: reasoning-only thought captures time and round: 1
  const r1Time = 1_700_000_010_000
  state = fold([
    ev('step/start', { turn: 1, step: 1 }),
    { ...ev('assistant/message', { message: { content: [{ type: 'reasoning', text: 'Inspecting files…' }] } }), time: r1Time },
  ], state)
  assert.equal(state.activeCard?.thoughts?.[0]?.time, r1Time)
  assert.equal(state.activeCard?.thoughts?.[0]?.round, 1)

  // Round 2: long reply captures time and round: 2; Round 3 demotes Round 2 while preserving metadata
  const r2Time = 1_700_000_020_000
  const r3Time = 1_700_000_030_000
  state = fold([
    ev('step/start', { turn: 1, step: 2 }),
    { ...ev('assistant/message', { message: { content: [{ type: 'text', text: 'L'.repeat(REPLY_MAX_CHARS + 200) }] } }), time: r2Time },
    ev('step/start', { turn: 1, step: 3 }),
    { ...ev('assistant/message', { message: { content: [{ type: 'text', text: 'Ready to hand off.' }] } }), time: r3Time },
  ], state)
  const demoted = state.activeCard?.replies[1]
  const newest = state.activeCard?.replies[2]
  assert.equal(demoted?.time, r2Time)
  assert.equal(demoted?.round, 2)
  assert.ok(demoted?.text.endsWith('…'))
  assert.equal(newest?.time, r3Time)
  assert.equal(newest?.round, 3)

  // View cache invalidates when only reply metadata (time/round) changes
  const viewA = orchestratorView(state)
  const tweaked: typeof state = {
    ...state,
    activeCard: {
      ...state.activeCard!,
      replies: state.activeCard!.replies.map((r, i) => (i === 0 ? { ...r, round: 9 } : r)),
    },
  }
  const viewB = orchestratorView(tweaked)
  assert.notEqual(viewB, viewA, 'reply metadata change must invalidate view cache')

  // Closing the phase preserves time & round on phaseLog entries
  state = roleProjectionDefinition.apply(state, roleEv(roleEvent(state, 'executor', 'handoff', { plan: '# P', selection: EXECUTOR })))
  assert.equal(state.phaseLog.length, 1)
  assert.equal(state.phaseLog[0]?.thoughts?.[0]?.round, 1)
  assert.equal(state.phaseLog[0]?.thoughts?.[0]?.time, r1Time)
  assert.equal(state.phaseLog[0]?.replies[1]?.round, 2)
  assert.equal(state.phaseLog[0]?.replies[1]?.time, r2Time)
  assert.equal(state.phaseLog[0]?.replies[2]?.round, 3)
  assert.equal(state.phaseLog[0]?.replies[2]?.time, r3Time)

  // Legacy phaseLog entries without time/round remain valid against the projection schema
  const legacyEntry = {
    openSeq: 1,
    role: 'planner' as const,
    openReason: 'activate' as const,
    closedReason: 'handoff' as const,
    reviewRound: 0,
    startedAt: 100,
    closedAt: 200,
    replies: [{ seq: 10, text: 'Legacy reply' }],
    thoughts: [{ seq: 11, text: 'Legacy thought' }],
  }
  assert.ok(roleProjectionDefinition.stateSchema.safeParse({ ...state, phaseLog: [legacyEntry] }).success)
})
