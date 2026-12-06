/**
 * Decision style (plan-execution gate): the once-per-session multi-select ask
 * before the first plan executes, the no-response degrade, the planner-visible
 * injection, and the planner re-ask overwrite. The loop itself is driven
 * through the real handoff tool and the real turn-stopping listener on a real
 * session store, exactly like orchestrator.test.ts / planner-store.test.ts.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { HANDOFF, ROUTE } from '../index.js'
import { makeFakeAgent, mountRealSessionOrchestrator } from './harness.js'
import {
  DECISION_STYLE_CATEGORIES,
  DECISION_STYLE_ID,
  decisionStyleQuestion,
  decisionStyleText,
  decisionStyleUnanswered,
  styleFromAnswers,
} from '../decision-style.js'

type Env = Awaited<ReturnType<typeof mountRealSessionOrchestrator>>

const PLAN = '# Plan\n\n## Steps\n1. Do it\n2. Verify it'

interface AskRecord {
  questions: unknown[]
  signal?: AbortSignal
}

/** A userQuestions stub that records each panel and answers from a script. */
function makeAskStub(replies: Array<{ selected?: string[], custom?: string } | undefined> = []) {
  const calls: AskRecord[] = []
  const service = {
    ask: async (request: AskRecord) => {
      calls.push(request)
      const reply = replies[calls.length - 1]
      if (reply === undefined) return { answers: [] }
      return { answers: [{ id: DECISION_STYLE_ID, selected: reply.selected ?? [], ...(reply.custom === undefined ? {} : { custom: reply.custom }) }] }
    },
  }
  return { service, calls }
}

async function activate(env: Env, id: string) {
  const session = env.ctx.sessions.create(id as never)
  const agent = makeFakeAgent(session, { provider: 'zai', model: 'glm-5.4' })
  env.agents.set(session.header.id, agent)
  agent.model.select({ provider: ROUTE, model: 'orchestrator' })
  await new Promise(resolve => setImmediate(resolve))
  return { session, agent }
}

/** The turn-stopping listener, the loop's real executor → review driver. */
function turnStopping(env: Env): (agent: unknown) => void {
  const hook = env.listeners.get('agent/turn-stopping')?.[0]
  assert.ok(hook)
  return agent => hook({ agent, signal: new AbortController().signal })
}

test('decision style: the panel is multi-select with the three fixed categories', () => {
  const question = decisionStyleQuestion()
  assert.equal(question.id, DECISION_STYLE_ID)
  assert.equal(question.multiSelect, true)
  assert.deepEqual(question.options?.map(o => o.label), [...DECISION_STYLE_CATEGORIES])
  assert.match(question.detail ?? '', /Other/)
})

test('decision style: the answer folds selected labels and typed free text, deduplicated', () => {
  const style = styleFromAnswers([
    { id: 'other-question', selected: ['噪音'] },
    { id: DECISION_STYLE_ID, selected: ['技术问题', '安全问题'], custom: '发布节奏、 技术问题' },
  ])
  assert.deepEqual(style, { asked: true, answered: true, categories: ['技术问题', '安全问题', '发布节奏'] })
  // A batch without the question id never touches the style.
  assert.equal(styleFromAnswers([{ id: 'cd-approval', selected: ['允许切换'] }]), undefined)
  assert.equal(styleFromAnswers(undefined), undefined)
})

test('decision style: the no-response degrade answers nothing and stays agent-decided', () => {
  assert.deepEqual(decisionStyleUnanswered(), { asked: true, answered: false, categories: [] })
  assert.match(decisionStyleText(decisionStyleUnanswered()), /未得到回应/)
  assert.match(decisionStyleText({ asked: true, answered: true, categories: [] }), /未勾选任何类别/)
  assert.equal(decisionStyleText(undefined), '')
  assert.match(decisionStyleText({ asked: true, answered: true, categories: ['技术问题'] }), /技术问题/)
})

test('decision style: the first handoff asks once, records the picks, and the planner sees them', async () => {
  const ask = makeAskStub([{ selected: ['技术问题', '安全问题'], custom: '发布节奏' }])
  const env = await mountRealSessionOrchestrator({}, { userQuestions: ask.service })
  try {
    const { session, agent } = await activate(env, 's-style-first')
    const handoff = env.tools.get(HANDOFF)
    assert.ok(handoff)

    const result = await handoff.execute({ plan: PLAN }, { agent }) as { reviewRound: number }
    assert.equal(result.reviewRound, 0, 'the handoff itself is unaffected by the ask')
    assert.equal(env.orchestrator.state(session).role, 'executor')

    // Exactly one panel, the prescribed one, before the plan committed.
    assert.equal(ask.calls.length, 1)
    assert.equal(ask.calls[0].questions.length, 1)
    const panel = ask.calls[0].questions[0] as { id?: string, multiSelect?: boolean }
    assert.equal(panel.id, DECISION_STYLE_ID)
    assert.equal(panel.multiSelect, true)

    // Back to the planner (review): the picks are visible in the role section.
    turnStopping(env)(agent)
    assert.equal(env.orchestrator.state(session).role, 'planner')
    const prompt = env.roleSectionText(agent)
    assert.match(prompt, /## Session decision style/)
    assert.match(prompt, /需要用户拍板的类别：技术问题、安全问题、发布节奏/)
    assert.match(prompt, /其余类别由你 \/ plan 自行决策/)
  } finally {
    await env.dispose()
  }
})

test('decision style: later plans in the same session never re-ask', async () => {
  const ask = makeAskStub([{ selected: ['需求变化'] }])
  const env = await mountRealSessionOrchestrator({}, { userQuestions: ask.service })
  try {
    const { session, agent } = await activate(env, 's-style-once')
    const handoff = env.tools.get(HANDOFF)
    assert.ok(handoff)

    await handoff.execute({ plan: PLAN }, { agent })
    assert.equal(ask.calls.length, 1, 'the first plan asked')

    // Send-back: a new handoff of the SAME session must not re-ask.
    turnStopping(env)(agent)
    const sendBack = await handoff.execute({ plan: PLAN, notes: 'verify step 2' }, { agent }) as { reviewRound: number }
    assert.equal(sendBack.reviewRound, 1)
    assert.equal(ask.calls.length, 1, 'the send-back did not re-ask')

    // And a later plan in the same session still does not re-ask: the recorded
    // style short-circuits every subsequent handoff of this session.
    turnStopping(env)(agent)
    await handoff.execute({ plan: PLAN }, { agent })
    assert.equal(ask.calls.length, 1, 'a later plan did not re-ask either')
    assert.equal(env.orchestrator.state(session).role, 'executor')
  } finally {
    await env.dispose()
  }
})

test('decision style: no response degrades to all-agent decisions without breaking the handoff', async () => {
  const ask = makeAskStub() // the panel comes back empty (skipped)
  const rejecting = {
    ask: async (request: AskRecord) => {
      ask.calls.push(request)
      throw new DOMException('cancelled', 'AbortError')
    },
  }
  const env = await mountRealSessionOrchestrator({}, { userQuestions: rejecting })
  try {
    const { session, agent } = await activate(env, 's-style-degrade')
    const handoff = env.tools.get(HANDOFF)
    assert.ok(handoff)

    const result = await handoff.execute({ plan: PLAN }, { agent }) as { reviewRound: number }
    assert.deepEqual(result, { reviewRound: 0, truncated: false }, 'the handoff proceeds on an abort')
    assert.equal(env.orchestrator.state(session).role, 'executor')
    assert.equal(ask.calls.length, 1)

    turnStopping(env)(agent)
    const prompt = env.roleSectionText(agent)
    assert.match(prompt, /## Session decision style/)
    assert.match(prompt, /未得到回应：本会话所有类别的决策由你（planner）\/ plan 自行决策/)

    // The degrade is recorded: the send-back does not ask again.
    const sendBack = await handoff.execute({ plan: PLAN, notes: 'again' }, { agent }) as { reviewRound: number }
    assert.equal(sendBack.reviewRound, 1)
    assert.equal(ask.calls.length, 1)
  } finally {
    await env.dispose()
  }
})

test('decision style: a mount without the question UI degrades the same way', async () => {
  const env = await mountRealSessionOrchestrator()
  try {
    const { session, agent } = await activate(env, 's-style-no-ui')
    const handoff = env.tools.get(HANDOFF)
    assert.ok(handoff)
    const result = await handoff.execute({ plan: PLAN }, { agent }) as { reviewRound: number }
    assert.equal(result.reviewRound, 0)
    turnStopping(env)(agent)
    assert.match(env.roleSectionText(agent), /所有类别的决策由你（planner）\/ plan 自行决策/)
  } finally {
    await env.dispose()
  }
})

test('decision style: the planner re-ask overwrites the session selection', async () => {
  const ask = makeAskStub([{ selected: ['技术问题'] }])
  const env = await mountRealSessionOrchestrator({}, { userQuestions: ask.service })
  try {
    const { session, agent } = await activate(env, 's-style-reask')
    const handoff = env.tools.get(HANDOFF)
    assert.ok(handoff)
    await handoff.execute({ plan: PLAN }, { agent })

    // The planner is back (review) and re-asks through its own tool.
    turnStopping(env)(agent)
    assert.equal(env.orchestrator.state(session).role, 'planner')
    const toolsResult = env.listeners.get('tools/result')?.at(-1)
    assert.ok(toolsResult, 'the re-ask watcher is registered')

    // An unrelated ask_user_question must not touch the style…
    toolsResult(
      { agent, name: 'ask_user_question', arguments: { questions: [{ id: 'cd-approval', question: 'switch?' }] } },
      { value: { answers: [{ id: 'cd-approval', selected: ['允许切换'] }] } },
    )
    assert.match(env.roleSectionText(agent), /需要用户拍板的类别：技术问题。/)

    // …then the prescribed re-ask overwrites it.
    toolsResult(
      { agent, name: 'ask_user_question', arguments: { questions: [{ id: DECISION_STYLE_ID, multiSelect: true }] } },
      { value: { answers: [{ id: DECISION_STYLE_ID, selected: ['需求变化'], custom: '成本' }] } },
    )
    const prompt = env.roleSectionText(agent)
    assert.match(prompt, /需要用户拍板的类别：需求变化、成本。/)
    assert.doesNotMatch(prompt, /技术问题。/)

    // An executor-side ask result is ignored: the planner owns the style.
    const sendBack = await handoff.execute({ plan: PLAN, notes: 'fix it' }, { agent }) as { reviewRound: number }
    assert.equal(sendBack.reviewRound, 1)
    assert.equal(env.orchestrator.state(session).role, 'executor')
    toolsResult(
      { agent, name: 'ask_user_question', arguments: { questions: [{ id: DECISION_STYLE_ID }] } },
      { value: { answers: [{ id: DECISION_STYLE_ID, selected: ['安全问题'] }] } },
    )
    turnStopping(env)(agent)
    assert.match(env.roleSectionText(agent), /需要用户拍板的类别：需求变化、成本。/, 'the executor-side result did not overwrite')
  } finally {
    await env.dispose()
  }
})
