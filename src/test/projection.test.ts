import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import { isExecutorFailure, nextReviewRound, roleDataOf, roleEvent, roleProjectionDefinition, sameSelection } from '../projection.js'
import { ROLE_RECORD } from '../types.js'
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

test('a tool call that only extends the host-only bash ids keeps the same client view', () => {
  const wire = roleProjectionDefinition.wire
  let state = fold([roleEv({ role: 'executor', reason: 'handoff', plan: '# p', notes: null, reviewRound: 0, prev: 'planner', selection: EXECUTOR })])
  state = roleProjectionDefinition.apply(state, ev('step/start', { turn: 1, step: 1 }))
  const stepView = wire.view(state)
  const beforeCall = state
  state = roleProjectionDefinition.apply(state, ev('tool/call', { turn: 1, step: 1, name: 'bash', callId: 'c1' }))
  // The fold changed (bashCallIds grew) but nothing the client renders did.
  assert.notEqual(state, beforeCall)
  assert.equal(wire.view(state), stepView)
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
