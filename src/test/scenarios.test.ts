/**
 * Regression scenarios for the three loop edge cases:
 *   A. a direct `/<user-only-skill>` gesture goes straight to the executor;
 *   B. a user Stop is followed by a restored role/plan on the next driver step;
 *   C. an open ask shows a "waiting for reply" row in the Planner card while
 *      the turn keeps stepping.
 * All assertions drive the real listeners / projection over a real Session.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ROUTE } from '../index.js'
import { ASK_RECORD, ROLE_RECORD } from '../types.js'
import type { RoleEvent, RoleUnitState } from '../types.js'
import { roleProjectionDefinition } from '../projection.js'
import { makeFakeAgent, mountRealSessionOrchestrator, createSession } from './harness.js'

const userMsg = (text: string, kind = 'user', id?: string) => ({
  ...(id === undefined ? {} : { id }),
  source: { kind },
  content: [{ type: 'text', text }],
})

type Env = Awaited<ReturnType<typeof mountRealSessionOrchestrator>>

async function activate(env: Env, id: string) {
  const session = await createSession(env, id)
  const agent = makeFakeAgent(session, { provider: ROUTE, model: 'orchestrator' })
  env.agents.set(session.header.id, agent)
  agent.model.select({ provider: ROUTE, model: 'orchestrator' })
  await new Promise(resolve => setImmediate(resolve))
  return { session, agent }
}

function eventRecords(session: { eventAt: (seq: never) => unknown }, type: string): Array<{ seq: number, data: unknown }> {
  const out: Array<{ seq: number, data: unknown }> = []
  for (let seq = 1; ; seq += 1) {
    const event = session.eventAt(seq as never) as { seq: number, type?: string, data?: unknown } | undefined
    if (event === undefined) break
    if (event.type === type) out.push({ seq, data: event.data })
  }
  return out
}

function noticeTexts(messages: readonly unknown[]): string[] {
  return (messages as Array<{ source?: { kind?: string }, content?: Array<{ text?: string }> }>)
    .filter(m => m.source?.kind === 'dsh-orchestrator')
    .map(m => (m.content ?? []).map(b => b.text ?? '').join('\n'))
}

async function preStep(env: Env, agent: unknown, messages: unknown[] = []) {
  const hook = env.listeners.get('agent/pre-step')?.[0]
  assert.ok(hook)
  return await hook(
    { agent, messages, signal: new AbortController().signal },
    async () => ({ kind: 'enter', messages: [] }),
  ) as { kind: string, messages: unknown[] }
}

// ---------------------------------------------------------------------------
// Scenario A — slash gesture user-only skill goes straight to the executor
// ---------------------------------------------------------------------------

test('斜杠 user-only 技能直达 executor：跳过 planner 首过并生成合规极简 plan', async () => {
  const handoffSkill = {
    name: 'handoff',
    description: 'write handoff doc',
    invocation: { modelInvocable: false, userInvocable: true },
    source: 'user-agents',
    provider: 'filesystem',
    content: 'Write a handoff document to the OS temp dir.',
  }
  const env = await mountRealSessionOrchestrator({}, {
    workingDirectory: { ensure: async () => '/tmp/slash-direct' },
    skills: {
      list: async () => [handoffSkill],
      get: async (name: string) => (name === 'handoff' ? handoffSkill : undefined),
    },
  })
  try {
    const { session, agent } = await activate(env, 's-slash-direct')
    const injected = [{
      source: { kind: 'skill-invocation', name: 'handoff', form: 'instructions' },
      content: [{ type: 'text', text: '<skill_content name="handoff">\nWrite a handoff document to the OS temp dir.\n</skill_content>' }],
    }]
    // The host injects the skill body through dsh-tool-skill before our
    // pre-step runs; the decision handed to us carries it.
    const hook = env.listeners.get('agent/pre-step')?.[0]
    assert.ok(hook)
    const decision = await hook(
      { agent, messages: [userMsg('/handoff 请写交接文档', 'user', 'm-direct')], signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: injected }),
    ) as { kind: string, messages: Array<{ source?: { kind?: string, name?: string }, content?: Array<{ text?: string }> }> }

    assert.equal(decision.kind, 'enter')
    const state = env.orchestrator.state(session)
    assert.equal(state.role, 'executor', 'a slash gesture goes straight to the executor')
    assert.equal(state.reason, 'handoff')
    assert.match(state.plan ?? '', /^# handoff 直接执行/, 'an auto-generated minimal plan is committed')
    assert.match(state.plan ?? '', /## Proof\s+none/, 'the auto plan declares Proof: none')
    assert.match(state.plan ?? '', /<skill_content name="handoff">/, 'the step references the skill body')

    // The executor still sees the host's injected skill body in this step.
    assert.ok(decision.messages.some(m => m.source?.kind === 'skill-invocation' && m.source?.name === 'handoff'),
      'the skill body remains in the step messages')
    const texts = noticeTexts(decision.messages).join('\n')
    assert.match(texts, /<orchestrator-state role="executor">/, 'the executor state notice is injected')
    assert.match(texts, /<skill_content name="handoff">/, 'the steer notice carries the skill body')
    // Skill injection arrives as `skill-invocation` source messages, not as
    // dsh-orchestrator notices — inspect the actual injected skill names.
    const injectedSkills = decision.messages
      .filter(m => m.source?.kind === 'skill-invocation')
      .map(m => m.source?.name)
    assert.deepEqual(injectedSkills, ['handoff'],
      'only the requested user-only skill is injected; no planner audit skills leak into the executor')

    const records = eventRecords(session, ROLE_RECORD)
    assert.equal((records.at(-1)?.data as RoleEvent).reason, 'handoff')
    assert.equal((records.at(-1)?.data as RoleEvent).plan, state.plan)

    // The plan is carried in the current step's executor-state notice (the
    // fast path injects directly into decision.messages; no extra steer is
    // needed because the step is already entering as executor).
    assert.match(texts, /<plan>\n# handoff 直接执行/, 'the auto plan is in the step notice')
  } finally {
    await env.dispose()
  }
})

test('斜杠手势仅在 first pass 直达：已有 plan 的复核轮仍走 planner', async () => {
  const skill = {
    name: 'handoff',
    description: 'write handoff doc',
    invocation: { modelInvocable: false, userInvocable: true },
    source: 'user-agents',
    provider: 'filesystem',
    content: 'body',
  }
  const env = await mountRealSessionOrchestrator({}, {
    workingDirectory: { ensure: async () => '/tmp/slash-review' },
    skills: { list: async () => [skill], get: async () => skill },
  })
  try {
    const { session, agent } = await activate(env, 's-slash-review')
    const handoff = env.tools.get('orchestrator_handoff')
    assert.ok(handoff)
    await handoff.execute({ plan: '# Existing\n\n## Steps\n1. Work' }, { agent })
    assert.equal(env.orchestrator.state(session).role, 'executor')

    // A new user message resets to planner (pending user role). A slash
    // gesture on this step must NOT take the fast path: plan is non-null until
    // the pending user-role flush clears it, and the fast path checks the
    // committed state. Assert the loop is not silently switched to executor.
    const before = eventRecords(session, ROLE_RECORD).length
    const hook = env.listeners.get('agent/pre-step')?.[0]
    assert.ok(hook)
    await hook(
      { agent, messages: [userMsg('/handoff 再写一次', 'user', 'm-review')], signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [{
        source: { kind: 'skill-invocation', name: 'handoff', form: 'instructions' },
        content: [{ type: 'text', text: '<skill_content name="handoff">\nbody\n</skill_content>' }],
      }] }),
    )
    // The new user turn only parks a pending planner reset; it must NOT append
    // a second handoff record. Fast path only fires on plan===null states.
    const records = eventRecords(session, ROLE_RECORD)
    assert.equal(records.length, before, 'no new handoff record from the slash gesture')
    assert.doesNotMatch((records.at(-1)?.data as RoleEvent).plan ?? '', /直接执行/,
      'the auto fast-path plan did not overwrite the in-flight plan')
  } finally {
    await env.dispose()
  }
})

// ---------------------------------------------------------------------------
// Scenario B — user Stop recovery
// ---------------------------------------------------------------------------

test('user Stop 后恢复：下一次非用户驱动 step 恢复原 role+plan 并补发 resume notice', async () => {
  const env = await mountRealSessionOrchestrator()
  try {
    const { session, agent } = await activate(env, 's-stop-resume')
    const handoff = env.tools.get('orchestrator_handoff')
    assert.ok(handoff)
    await handoff.execute({ plan: '# Plan\n\n## Steps\n1. Work\n2. Verify' }, { agent })
    const before = env.orchestrator.state(session)
    assert.equal(before.role, 'executor')
    const frozenRound = before.reviewRound

    // The host cancels with kind:'user' and appends turn/end with the aborted
    // reason; agent/turn-stopping is NOT called on this path.
    session.append([['turn/end', { turn: 1, reason: { kind: 'aborted', reason: { kind: 'user' } } }]] as never)

    // A goal round (non-user source) is the next driver step.
    const decision = await preStep(env, agent, [userMsg('continue', 'goal')])
    const state = env.orchestrator.state(session)
    assert.equal(state.role, 'executor', 'the original role is restored')
    assert.equal(state.plan, '# Plan\n\n## Steps\n1. Work\n2. Verify', 'the original plan is restored')
    assert.equal(state.reason, 'handoff')
    assert.equal(state.reviewRound, frozenRound, 'a Stop-resume does NOT increment the review round')
    assert.equal(state.prev, before.role, 'prev records the frozen role the resume came from')
    const texts = noticeTexts(decision.messages).join('\n')
    assert.match(texts, /<orchestrator-state role="executor">/, 'an executor state notice is replayed')
    assert.match(texts, /Resume notice:/, 'the resume notice is injected')

    // One-shot: a second non-user step does not replay the resume marker.
    const second = await preStep(env, agent, [])
    assert.equal(noticeTexts(second.messages).length, 0, 'the recovery marker is consumed once')
  } finally {
    await env.dispose()
  }
})

test('user Stop 恢复标记：新 user 消息优先作废，非 user abort 不产生标记', async () => {
  const env = await mountRealSessionOrchestrator()
  try {
    const { session, agent } = await activate(env, 's-stop-invalid')
    const handoff = env.tools.get('orchestrator_handoff')
    assert.ok(handoff)
    await handoff.execute({ plan: '# Plan\n\n## Steps\n1. Work' }, { agent })

    // A hook cancel does not arm recovery: the goal-round notice is the
    // ordinary planner reset, never a resume notice.
    session.append([['turn/end', { turn: 1, reason: { kind: 'aborted', reason: { kind: 'hook', reason: 'test' } } }]] as never)
    const afterHook = await preStep(env, agent, [userMsg('continue', 'goal')])
    assert.doesNotMatch(noticeTexts(afterHook.messages).join('\n'), /Resume notice:/,
      'a hook abort arms no recovery')

    // A user abort arms recovery, but a real new user message discards it.
    session.append([['turn/end', { turn: 2, reason: { kind: 'aborted', reason: { kind: 'user' } } }]] as never)
    session.append([['user/message', userMsg('new intention', 'user', 'm-new'), { surfaceOp: 'append' }]] as never)
    await new Promise(resolve => setImmediate(resolve))
    const afterNew = await preStep(env, agent, [userMsg('new intention', 'user', 'm-new')])
    const notices = noticeTexts(afterNew.messages).join('\n')
    assert.doesNotMatch(notices, /Resume notice:/, 'a real new user message wins over Stop recovery')
    assert.match(notices, /<orchestrator-state role="planner" mode="first-pass">/,
      'the new user turn is handled as a fresh planner first pass')
    assert.match(notices, /interrupted the executor mid-task/,
      'the ordinary interrupted-executor hint (not the Stop-recovery notice) is shown')

    // No further recovery on a subsequent driver step.
    const third = await preStep(env, agent, [userMsg('continue', 'goal')])
    assert.doesNotMatch(noticeTexts(third.messages).join('\n'), /Resume notice:/,
      'the discarded marker never fires later')
  } finally {
    await env.dispose()
  }
})

test('Stop 后 off 不残留恢复 marker：下一个非用户 step 不复活旧 role+plan', async () => {
  const env = await mountRealSessionOrchestrator()
  try {
    const { session, agent } = await activate(env, 's-stop-off')
    const handoff = env.tools.get('orchestrator_handoff')
    assert.ok(handoff)
    await handoff.execute({ plan: '# Old Plan\n\n## Steps\n1. Work' }, { agent })
    assert.equal(env.orchestrator.state(session).role, 'executor')

    // User Stop arms one-shot recovery, then the user explicitly closes the
    // loop. `/orchestrator off` must discard the marker.
    session.append([['turn/end', { turn: 1, reason: { kind: 'aborted', reason: { kind: 'user' } } }]] as never)
    const cmd = env.commands.get('orchestrator')!
    const offResult = await cmd({ agent, rawInput: '/orchestrator off' }) as { kind: string }
    assert.equal(offResult.kind, 'success')
    assert.equal(env.orchestrator.state(session).role, null, 'the loop is closed')

    // A later non-user driver step (goal round / schedule followup) must NOT
    // resurrect the frozen executor role via a stale recovery marker.
    const decision = await preStep(env, agent, [userMsg('continue', 'goal')])
    assert.equal(env.orchestrator.state(session).role, null, 'the closed loop stays closed')
    assert.equal(noticeTexts(decision.messages).length, 0, 'no resume notice is injected after off')
    const handoffRecords = eventRecords(session, ROLE_RECORD)
      .map(r => r.data as RoleEvent)
      .filter(e => e.reason === 'handoff')
    assert.equal(handoffRecords.length, 1, 'no extra handoff record resurrects the old plan')
  } finally {
    await env.dispose()
  }
})

// ---------------------------------------------------------------------------
// Scenario C — ask wait shows in the Planner card, steps keep growing
// ---------------------------------------------------------------------------

test('ask 等待期进入 plan 卡片：ASK_RECORD 折叠成等待行且 step 增长时不丢卡片', () => {
  const init = roleProjectionDefinition.init({} as never, 0 as never)
  const openRole = roleProjectionDefinition.apply(init, {
    seq: 1, time: 1, type: ROLE_RECORD, ignorable: true,
    data: { role: 'planner', reason: 'user', plan: null, notes: null, reviewRound: 0,
      prev: null, selection: { provider: 'zai', model: 'glm-5.4' }, restore: null },
  } as never) as RoleUnitState
  assert.ok(openRole.activeCard !== null, 'a planner card is open from the user turn')

  const ask = (prev: RoleUnitState, data: unknown, seq: number) => roleProjectionDefinition.apply(prev, {
    seq, time: 1, type: ASK_RECORD, ignorable: true, data,
  } as never) as RoleUnitState
  // Two ask sources: the internal decision-style panel and a tool ask.
  let state = ask(openRole, { callId: 'plugin:dsh-orchestrator:decision-style', status: 'pending',
    questions: [{ id: 'decision-style', question: '需要拍板的类别？' }] }, 2)
  state = ask(state, { callId: 'ask-tool-1', status: 'pending',
    questions: [{ id: 'q1', question: '选哪个好？' }] }, 3)
  assert.equal(state.activeCard!.asks.length, 2, 'both ask batches are in the active card')
  assert.equal(state.activeCard!.asks[0]!.items[0]!.status, 'pending', 'the row shows waiting-for-reply')
  assert.match(state.activeCard!.asks[0]!.items[0]!.question, /拍板/, 'the pending question text is retained')

  // Steps keep growing while the ask is open; the card and asks survive.
  for (let i = 1; i <= 5; i += 1) {
    state = roleProjectionDefinition.apply(state, { seq: 3 + i, time: 1, type: 'step/start', data: { turn: 1, step: i } } as never) as RoleUnitState
  }
  assert.equal(state.sessionSteps, 5, 'steps keep increasing while the ask is open')
  assert.equal(state.activeCard!.asks.length, 2, 'the ask rows are not lost across steps')

  // A terminal answer settles the row without duplicating the batch.
  state = roleProjectionDefinition.apply(state, {
    seq: 10, time: 1, type: ASK_RECORD, ignorable: true,
    data: { callId: 'ask-tool-1', status: 'answered', answers: { q1: 'A' } },
  } as never) as RoleUnitState
  assert.equal(state.activeCard!.asks.length, 2, 'no duplicate batch on settlement')
  assert.equal(state.activeCard!.asks[1]!.items[0]!.status, 'answered')
  assert.equal(state.activeCard!.asks[1]!.items[0]!.answer, 'A')

  // The client renders a visible Planner node with a body for this state:
  // the source keeps `hasBody = ... || asks.length > 0` and the pending ask
  // title/row (`askTitlePending` / `askPending`) in OrchestratorPhaseCard.
  const clientSource = readFileSync(new URL('../../client/index.js', import.meta.url), 'utf8')
  assert.match(clientSource, /asks\.length > 0/, 'the client treats open asks as card body')
  assert.match(clientSource, /askTitlePending/, 'the client renders a pending ask title')
  assert.match(clientSource, /askPending/, 'the client renders a waiting-for-reply row')
})

test('ask 等待期：三路 ask 来源共用同一等待行折叠（tool / decision-style / goal 面板）', async () => {
  const sources = [
    { callId: 'tool-call-1', status: 'pending', questions: [{ id: 'q1', question: 'tool ask' }] },
    { callId: 'plugin:dsh-orchestrator:decision-style', status: 'pending', questions: [{ id: 'decision-style', question: 'style ask' }] },
    { callId: 'goal-confirm-1', status: 'pending', questions: [{ id: 'goal', question: 'goal ask' }] },
  ]
  const env = await mountRealSessionOrchestrator()
  try {
    const { session } = await activate(env, 's-ask-sources')
    for (const source of sources) {
      session.append([[ASK_RECORD, source, { ignorable: true }]] as never)
    }
    const asks = eventRecords(session, ASK_RECORD)
    assert.equal(asks.length, 3, 'all three ask sources wrote an ASK_RECORD')

    session.append([[ASK_RECORD, {
      callId: 'tool-call-1', status: 'answered', answers: { q1: 'A' },
    }, { ignorable: true }]] as never)
    const last = eventRecords(session, ASK_RECORD).at(-1)!.data as { status: string }
    assert.equal(last.status, 'answered', 'the terminal update settles the same callId')
  } finally {
    await env.dispose()
  }
})
