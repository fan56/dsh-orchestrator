/**
 * Decision style (plan-execution gate): the once-per-session multi-select ask
 * at the session's GOAL-SETTING moment (the `create_goal` entry, before the
 * planner writes the first plan), the goal-less handoff fallback (judged by
 * `state.plan === null`), the two degrade classes (explicit empty selection vs
 * no real answer), the timeout and external-stop branches, the planner-visible
 * injection, the planner re-ask overwrite, and the host's late
 * `user-question-reply` channel. The loop itself is driven through the real
 * pre-execute waterfall, the real handoff tool and the real turn-stopping
 * listener on a real session store, exactly like orchestrator.test.ts.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import Orchestrator, { HANDOFF, ROUTE } from '../index.js'
import { makeFakeAgent, makeRawConfig, mountRealSessionOrchestrator, createSession } from './harness.js'
import type { AskUserQuestionAnswerItem } from '@deepseek-ai/dsh-user-questions'
import {
  askStyleFromCategories,
  DECISION_STYLE_ASK_TIMEOUT_MS,
  DECISION_STYLE_CATEGORIES,
  DECISION_STYLE_ID,
  decisionStyleQuestion,
  decisionStyleText,
  decisionStyleUnanswered,
  styleFromAnswers,
  styleFromAskStyle,
  styleFromFirstAsk,
} from '../decision-style.js'

type Env = Awaited<ReturnType<typeof mountRealSessionOrchestrator>>

const PLAN = '# Plan\n\n## Steps\n1. Do it\n2. Verify it'

interface AskRecord {
  questions: unknown[]
  agent?: unknown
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

/**
 * A userQuestions stub whose ask hangs until its signal aborts. While the ask
 * is pending it holds a live interval handle: a real open panel keeps the
 * host's event loop alive, but the loop's deadline signal
 * (`AbortSignal.timeout`) runs an UNREF'D timer that cannot keep the loop
 * alive by itself. Without this handle a fully idle loop drains before the
 * deadline can fire — the ask promise stays pending forever and node:test
 * cancels the run ("Promise resolution is still pending but the event loop
 * has already resolved").
 */
function makeHangingAskStub() {
  const calls: AskRecord[] = []
  const service = {
    ask: (request: AskRecord) => new Promise<never>((_resolve, reject) => {
      calls.push(request)
      const keepAlive = setInterval(() => {}, 1000)
      request.signal?.addEventListener('abort', () => {
        clearInterval(keepAlive)
        reject(new Error('ask cancelled'))
      }, { once: true })
    }),
  }
  return { service, calls }
}

async function activate(env: Env, id: string) {
  const session = await createSession(env, id)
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

/**
 * Run the `tools/pre-execute` waterfall the way the pipeline does: each
 * listener receives a `next` that invokes the following one; the final `next`
 * is the pipeline's own "allow". Records whether the pipeline stage was
 * reached at all.
 */
async function preExecute(env: Env, exec: Record<string, unknown>): Promise<{ result: { kind?: string }, reachedBody: boolean }> {
  const hooks = env.listeners.get('tools/pre-execute') ?? []
  let reachedBody = false
  const run = async (index: number): Promise<{ kind?: string }> => {
    if (index >= hooks.length) {
      reachedBody = true
      return { kind: 'allow' }
    }
    const hook = hooks[index]
    assert.ok(hook)
    return await hook(exec, () => run(index + 1)) as { kind?: string }
  }
  const result = await run(0)
  return { result, reachedBody }
}

/** Dispatch ONE event through EVERY registered listener of that event (never pick one by index). */
function dispatchAll(env: Env, event: string, ...args: unknown[]): void {
  for (const hook of env.listeners.get(event) ?? []) hook(...args)
}

/**
 * A real new user round: the pre-step admits the user message as a planner
 * turn (deferred record) and the `user/message` append flushes it — the loop's
 * genuine "new intent" boundary, which clears `state.plan`.
 */
async function newUserRound(env: Env, agent: { session: { append: (type: string, data: unknown, opts?: unknown) => unknown } }, text: string): Promise<void> {
  const preStep = env.listeners.get('agent/pre-step')?.[0]
  assert.ok(preStep)
  await preStep(
    {
      agent,
      messages: [{ source: { kind: 'user' }, content: [{ type: 'text', text }] }],
      signal: new AbortController().signal,
    },
    async () => ({ kind: 'enter', messages: [] }),
  )
  agent.session.append('user/message', { source: { kind: 'user' }, content: [{ type: 'text', text }] }, { surfaceOp: 'append' })
  await new Promise(resolve => setImmediate(resolve))
}

/** The goal-setting drive: run the waterfall as if the planner called `create_goal`. */
function createGoalExec(agent: unknown, signal?: AbortSignal): Record<string, unknown> {
  return { agent, name: 'create_goal', arguments: { objective: 'ship it' }, ...(signal === undefined ? {} : { signal }) }
}

test('decision style: the panel is multi-select with the three fixed categories, asked at goal setting', () => {
  const question = decisionStyleQuestion()
  assert.equal(question.id, DECISION_STYLE_ID)
  assert.equal(question.multiSelect, true)
  assert.deepEqual(question.options?.map(o => o.label), [...DECISION_STYLE_CATEGORIES])
  assert.match(question.detail ?? '', /Other/)
  // The moved timing is user-visible: goal setting, before the first plan.
  assert.match(question.detail ?? '', /设定会话目标时/)
  assert.match(question.detail ?? '', /第一个 plan 之前/)
})

test('askStyle parse: empty means not configured, none means explicit nothing, a list means categories', () => {
  // '' (and whitespace) is the ONLY "not configured" signal — it is what lets
  // the one-time panel run.
  assert.equal(styleFromAskStyle(''), undefined)
  assert.equal(styleFromAskStyle('   '), undefined)
  assert.equal(styleFromAskStyle(undefined), undefined)

  // 'none' is an explicit, answered "check nothing".
  assert.deepEqual(styleFromAskStyle('none'), { asked: true, answered: true, categories: [] })
  assert.deepEqual(styleFromAskStyle('NONE'), { asked: true, answered: true, categories: [] })

  // A list, on either separator, trimmed and de-duplicated.
  assert.deepEqual(styleFromAskStyle('安全问题、需求变化'), { asked: true, answered: true, categories: ['安全问题', '需求变化'] })
  assert.deepEqual(styleFromAskStyle('安全问题, 需求变化，安全问题'), { asked: true, answered: true, categories: ['安全问题', '需求变化'] })
  // A custom category is just another entry.
  assert.deepEqual(styleFromAskStyle('发布节奏'), { asked: true, answered: true, categories: ['发布节奏'] })
})

test('askStyle encode: an empty selection writes none, never the not-configured sentinel', () => {
  // '' would mean "not configured" and make the next session ask all over again.
  assert.equal(askStyleFromCategories([]), 'none')
  assert.equal(askStyleFromCategories(['  ', '']), 'none')
  assert.equal(askStyleFromCategories(['安全问题', '需求变化']), '安全问题、需求变化')
  assert.equal(askStyleFromCategories(['安全问题', '安全问题']), '安全问题', 'de-duplicated')

  // Round-trip: every encoded value parses back to the same style.
  for (const categories of [[], ['安全问题'], ['安全问题', '需求变化']]) {
    const encoded = askStyleFromCategories(categories)
    const parsed = styleFromAskStyle(encoded)
    assert.deepEqual(parsed?.categories, categories, `round-trip for ${JSON.stringify(categories)} via ${encoded}`)
  }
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

test('decision style: styleFromAnswers tolerates malformed batches', () => {
  type Item = AskUserQuestionAnswerItem
  // Non-string / empty / whitespace labels are dropped; dedupe runs on the TRIMMED label.
  const style = styleFromAnswers([{ id: DECISION_STYLE_ID, selected: ['技术问题', '  技术问题  ', 42, null, '', '  安全问题'] }] as unknown as Item[])
  assert.deepEqual(style, { asked: true, answered: true, categories: ['技术问题', '安全问题'] })
  // A missing / non-array selected folds to the explicit empty selection.
  assert.deepEqual(styleFromAnswers([{ id: DECISION_STYLE_ID }] as unknown as Item[]), { asked: true, answered: true, categories: [] })
  assert.deepEqual(styleFromAnswers([{ id: DECISION_STYLE_ID, selected: 'nope' }] as unknown as Item[]), { asked: true, answered: true, categories: [] })
  // A null entry inside the batch, a null custom, free text split and deduplicated.
  assert.deepEqual(
    styleFromAnswers([null, { id: DECISION_STYLE_ID, selected: ['需求变化'], custom: null }] as unknown as Item[]),
    { asked: true, answered: true, categories: ['需求变化'] },
  )
  assert.deepEqual(
    styleFromAnswers([{ id: DECISION_STYLE_ID, custom: '成本、性能；成本' }] as unknown as Item[]),
    { asked: true, answered: true, categories: ['成本', '性能'] },
  )
})

test('decision style: the first ask folds ANY real panel return; only a missing batch degrades', () => {
  // Explicit "check nothing": empty selection is an ANSWER, not a degrade.
  assert.deepEqual(styleFromFirstAsk([{ id: DECISION_STYLE_ID, selected: [] }]), { asked: true, answered: true, categories: [] })
  // The panel skipped without any item: still a real pass over the shown panel.
  assert.deepEqual(styleFromFirstAsk([]), { asked: true, answered: true, categories: [] })
  assert.deepEqual(styleFromFirstAsk([{ id: 'cd-approval', selected: ['允许切换'] }]), { asked: true, answered: true, categories: [] })
  // No answer batch at all = not a real response; the caller records the degrade.
  assert.equal(styleFromFirstAsk(undefined), undefined)
  assert.equal(styleFromFirstAsk('nope'), undefined)
})

test('decision style: the no-response degrade answers nothing and stays agent-decided', () => {
  assert.deepEqual(decisionStyleUnanswered(), { asked: true, answered: false, categories: [] })
  assert.match(decisionStyleText(decisionStyleUnanswered()), /未得到回应/)
  assert.match(decisionStyleText({ asked: true, answered: true, categories: [] }), /未勾选任何类别/)
  assert.equal(decisionStyleText(undefined), '')
  const withPicks = decisionStyleText({ asked: true, answered: true, categories: ['技术问题'] })
  assert.match(withPicks, /技术问题/)
  // The unchecked-category rule states its own scope.
  assert.match(withPicks, /仅限 plan 级决策类别/)
  assert.match(withPicks, /不覆盖 cd-approval/)
  assert.match(withPicks, /用户的显式要求/)
})

/** Run a steady pre-step and return all `dsh-orchestrator` tail notice texts. */
async function flushPreStepNotices(env: Awaited<ReturnType<typeof mountRealSessionOrchestrator>>, agent: unknown): Promise<string[]> {
  const preStep = env.listeners.get('agent/pre-step')?.[0]
  assert.ok(preStep)
  const d = await preStep(
    { agent, messages: [], signal: new AbortController().signal },
    async () => ({ kind: 'enter', messages: [] }),
  ) as { messages: Array<{ source?: { kind?: string }, content?: Array<{ type?: string, text?: string }> }> }
  return d.messages
    .filter(m => m.source?.kind === 'dsh-orchestrator')
    .map(m => (m.content ?? []).map(b => b.text ?? '').join('\n'))
}

test('decision style: the goal-setting ask lands before the first plan, and the handoff never re-asks', async () => {
  const ask = makeAskStub([{ selected: ['技术问题', '安全问题'], custom: '发布节奏' }])
  const env = await mountRealSessionOrchestrator({}, { userQuestions: ask.service })
  try {
    const { session, agent } = await activate(env, 's-style-goal')

    // The planner is up, no plan written yet: the goal tool fires the panel.
    const promptBefore = env.roleSectionText(agent)
    assert.doesNotMatch(promptBefore, /需要用户拍板的类别/, 'no gate before the ask')
    const { result, reachedBody } = await preExecute(env, createGoalExec(agent))
    assert.equal(result.kind, 'allow', 'the goal proceeds after the ask')
    assert.equal(reachedBody, true)
    assert.equal(ask.calls.length, 1)
    const panel = ask.calls[0].questions[0] as { id?: string, multiSelect?: boolean }
    assert.equal(panel.id, DECISION_STYLE_ID)
    assert.equal(panel.multiSelect, true)

    // System prompt stays byte-identical (cache-invariant); style arrives via tail notice on the next step.
    assert.equal(env.roleSectionText(agent), promptBefore)
    const notices = await flushPreStepNotices(env, agent)
    assert.equal(notices.length, 1)
    assert.match(notices[0]!, /## Session decision style/)
    assert.match(notices[0]!, /需要用户拍板的类别：技术问题、安全问题、发布节奏/)
    // A second steady pre-step does NOT re-emit the style notice.
    assert.equal((await flushPreStepNotices(env, agent)).length, 0)

    // The first handoff does not ask again — the goal already did.
    const handoff = env.tools.get(HANDOFF)
    assert.ok(handoff)
    const handed = await handoff.execute({ plan: PLAN }, { agent }) as { reviewRound: number }
    assert.equal(handed.reviewRound, 0)
    assert.equal(env.orchestrator.state(session).role, 'executor')
    assert.equal(ask.calls.length, 1, 'the handoff did not re-ask after the goal ask')
  } finally {
    await env.dispose()
  }
})

test('decision style: a session without a goal asks at its first handoff (plan === null) and never again', async () => {
  const ask = makeAskStub([{ selected: ['需求变化'] }])
  const env = await mountRealSessionOrchestrator({}, { userQuestions: ask.service })
  try {
    const { session, agent } = await activate(env, 's-style-fallback')
    const handoff = env.tools.get(HANDOFF)
    assert.ok(handoff)

    // Goal-less session: the first handoff is the last moment before the first
    // plan commits, so the fallback asks there — judged by plan === null.
    const handed = await handoff.execute({ plan: PLAN }, { agent }) as { reviewRound: number }
    assert.equal(handed.reviewRound, 0)
    assert.equal(ask.calls.length, 1)
    assert.equal(env.orchestrator.state(session).role, 'executor')

    // A send-back (plan !== null) never re-asks.
    turnStopping(env)(agent)
    const sendBack = await handoff.execute({ plan: PLAN, notes: 'verify step 2' }, { agent }) as { reviewRound: number }
    assert.equal(sendBack.reviewRound, 1)
    assert.equal(ask.calls.length, 1)
  } finally {
    await env.dispose()
  }
})

test('decision style: a full second plan in the same session never re-asks', async () => {
  // The REAL "second plan": the first plan runs its full round (handoff →
  // executor → review), a NEW user round starts (plan cleared), a NEW goal is
  // set, and the second handoff commits a new plan — exactly one ask overall.
  const ask = makeAskStub([{ selected: ['技术问题'] }])
  const env = await mountRealSessionOrchestrator({}, { userQuestions: ask.service })
  try {
    const { session, agent } = await activate(env, 's-style-second')
    const handoff = env.tools.get(HANDOFF)
    assert.ok(handoff)

    // Round 1: goal ask, then the first plan.
    assert.equal((await preExecute(env, createGoalExec(agent))).result.kind, 'allow')
    assert.equal(ask.calls.length, 1)
    await handoff.execute({ plan: PLAN }, { agent })
    assert.equal(env.orchestrator.state(session).plan, PLAN)

    // The executor reports; the planner reviews (the round ran its course).
    turnStopping(env)(agent)
    assert.equal(env.orchestrator.state(session).role, 'planner')

    // Round 2: a new user round clears the plan; a new goal is set; the second
    // plan hands off — the recorded style short-circuits every ask.
    await newUserRound(env, agent, 'round two: another change')
    assert.equal(env.orchestrator.state(session).plan, null, 'the new round starts plan-less')
    assert.equal((await preExecute(env, createGoalExec(agent))).result.kind, 'allow', 'the second goal proceeds')
    const second = await handoff.execute({ plan: PLAN }, { agent }) as { reviewRound: number }
    assert.equal(second.reviewRound, 0, 'the second plan is a fresh first handoff')
    assert.equal(env.orchestrator.state(session).role, 'executor')
    assert.equal(ask.calls.length, 1, 'exactly one ask across both plans and both goals')
  } finally {
    await env.dispose()
  }
})

test('decision style: an empty panel return is an explicit all-agent answer, not a degrade', async () => {
  // The panel really rendered and came back with no selection: answered:true.
  const env = await mountRealSessionOrchestrator({}, { userQuestions: makeAskStub().service })
  try {
    const { agent } = await activate(env, 's-style-empty')
    const sysBefore = env.roleSectionText(agent)
    assert.equal((await preExecute(env, createGoalExec(agent))).result.kind, 'allow')
    assert.equal(env.roleSectionText(agent), sysBefore)
    const notices = await flushPreStepNotices(env, agent)
    assert.equal(notices.length, 1)
    assert.match(notices[0]!, /## Session decision style/)
    assert.match(notices[0]!, /用户未勾选任何类别/)
    assert.doesNotMatch(notices[0]!, /未得到回应/)
    // The handoff proceeds; the degrade is recorded once.
    const handoff = env.tools.get(HANDOFF)
    assert.ok(handoff)
    await handoff.execute({ plan: PLAN }, { agent })
  } finally {
    await env.dispose()
  }
})

test('decision style: the 5-minute deadline degrades to unanswered without blocking the goal', async () => {
  const hanging = makeHangingAskStub()
  const env = await mountRealSessionOrchestrator({}, { userQuestions: hanging.service })
  // Inject a short deadline: the ask never returns on its own, the loop gives up.
  ;(env.orchestrator as unknown as { decisionStyleAskDeadlineMs: number }).decisionStyleAskDeadlineMs = 40
  try {
    const { agent } = await activate(env, 's-style-timeout')
    const controller = new AbortController()
    const { result, reachedBody } = await preExecute(env, createGoalExec(agent, controller.signal))
    assert.equal(result.kind, 'allow', 'the goal proceeds after the timeout')
    assert.equal(reachedBody, true)
    assert.equal(hanging.calls.length, 1)
    // The host signal never aborted — this was the deadline, not a user stop:
    // the unanswered degrade is recorded and emitted via tail notice.
    const notices = await flushPreStepNotices(env, agent)
    assert.equal(notices.length, 1)
    assert.match(notices[0]!, /## Session decision style/)
    assert.match(notices[0]!, /未得到回应：本会话所有类别的决策由你（planner）\/ plan 自行决策/)
    assert.doesNotMatch(notices[0]!, /用户未勾选任何类别/)
    // And the recorded degrade short-circuits later asks.
    const handoff = env.tools.get(HANDOFF)
    assert.ok(handoff)
    await handoff.execute({ plan: PLAN }, { agent })
    assert.equal(hanging.calls.length, 1)
  } finally {
    await env.dispose()
  }
})

test('decision style: an external stop during the goal ask yields — no unanswered record, no forced goal', async () => {
  const hanging = makeHangingAskStub()
  const env = await mountRealSessionOrchestrator({}, { userQuestions: hanging.service })
  try {
    const { agent } = await activate(env, 's-style-stop')
    const controller = new AbortController()
    const pending = preExecute(env, createGoalExec(agent, controller.signal))
    // The user presses Stop while the panel is up.
    controller.abort()
    const { result, reachedBody } = await pending
    assert.equal(result.kind, 'cancel', 'the goal tool call is cancelled, not forced through')
    assert.equal(reachedBody, false, 'create_goal never ran')
    // Nothing recorded: a later moment may still ask — the panel outcome was
    // discarded, not degraded.
    assert.equal((await flushPreStepNotices(env, agent)).length, 0)

    // The session is still unasked: swap the service's ask (same object the
    // loop holds) and the next goal-setting asks properly.
    const ask = makeAskStub([{ selected: ['安全问题'] }])
    ;(hanging.service as { ask: unknown }).ask = ask.service.ask
    const second = await preExecute(env, createGoalExec(agent))
    assert.equal(second.result.kind, 'allow')
    assert.equal(ask.calls.length, 1)
    const notices = await flushPreStepNotices(env, agent)
    assert.match(notices[0] ?? '', /需要用户拍板的类别：安全问题。/)
  } finally {
    await env.dispose()
  }
})

test('decision style: an already-aborted signal yields before any panel; the handoff aborts too', async () => {
  const ask = makeAskStub([{ selected: ['技术问题'] }])
  const env = await mountRealSessionOrchestrator({}, { userQuestions: ask.service })
  try {
    const { session, agent } = await activate(env, 's-style-preabort')
    // Goal path: the pre-aborted signal yields before asking.
    const controller = new AbortController()
    controller.abort()
    const { result, reachedBody } = await preExecute(env, createGoalExec(agent, controller.signal))
    assert.equal(result.kind, 'cancel')
    assert.equal(reachedBody, false)
    assert.equal(ask.calls.length, 0, 'no panel for an already-stopped step')
    assert.equal((await flushPreStepNotices(env, agent)).length, 0)

    // Handoff fallback with an aborted signal: the handoff aborts instead of
    // committing the plan, and nothing is recorded.
    const handoff = env.tools.get(HANDOFF)
    assert.ok(handoff)
    await assert.rejects(
      () => handoff.execute({ plan: PLAN }, { agent, signal: controller.signal }),
      (error: Error) => error.name === 'AbortError',
    )
    assert.notEqual(env.orchestrator.state(session).role, 'executor', 'the plan was not committed')
    assert.equal(env.orchestrator.state(session).plan, null)
    assert.equal((await flushPreStepNotices(env, agent)).length, 0)
    assert.equal(ask.calls.length, 0)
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
    const steerText = JSON.stringify(agent.steered.at(-1) ?? '')
    assert.match(steerText, /所有类别的决策由你（planner）\/ plan 自行决策/)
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

    // Dispatch through EVERY tools/result listener — no index picking.
    const toolsResultAll = () => {
      const hooks = env.listeners.get('tools/result') ?? []
      assert.ok(hooks.length >= 2, 'the cd-approval and decision-style watchers both registered')
      return (exec: unknown, result: unknown) => {
        for (const hook of hooks) hook(exec, result)
      }
    }
    const fire = toolsResultAll()

    // An unrelated ask_user_question must not touch the style…
    fire(
      { agent, name: 'ask_user_question', arguments: { questions: [{ id: 'cd-approval', question: 'switch?' }] } },
      { value: { answers: [{ id: 'cd-approval', selected: ['允许切换'] }] } },
    )
    assert.equal((await flushPreStepNotices(env, agent)).length, 0)

    // …an empty re-ask selection is the EXPLICIT all-agent answer (answered:true)…
    fire(
      { agent, name: 'ask_user_question', arguments: { questions: [{ id: DECISION_STYLE_ID, multiSelect: true }] } },
      { value: { answers: [{ id: DECISION_STYLE_ID, selected: [] }] } },
    )
    assert.match((await flushPreStepNotices(env, agent))[0] ?? '', /用户未勾选任何类别/)

    // …then a real re-ask overwrites it.
    fire(
      { agent, name: 'ask_user_question', arguments: { questions: [{ id: DECISION_STYLE_ID, multiSelect: true }] } },
      { value: { answers: [{ id: DECISION_STYLE_ID, selected: ['需求变化'], custom: '成本' }] } },
    )
    const reaskNotices = await flushPreStepNotices(env, agent)
    assert.match(reaskNotices[0] ?? '', /需要用户拍板的类别：需求变化、成本。/)
    assert.doesNotMatch(reaskNotices[0] ?? '', /技术问题。/)

    // An executor-side ask result is ignored: the planner owns the style.
    const sendBack = await handoff.execute({ plan: PLAN, notes: 'fix it' }, { agent }) as { reviewRound: number }
    assert.equal(sendBack.reviewRound, 1)
    assert.equal(env.orchestrator.state(session).role, 'executor')
    await flushPreStepNotices(env, agent)
    fire(
      { agent, name: 'ask_user_question', arguments: { questions: [{ id: DECISION_STYLE_ID }] } },
      { value: { answers: [{ id: DECISION_STYLE_ID, selected: ['安全问题'] }] } },
    )
    turnStopping(env)(agent)
    assert.match(JSON.stringify(agent.steered.at(-1) ?? ''), /需要用户拍板的类别：需求变化、成本。/, 'the executor-side result did not overwrite')
  } finally {
    await env.dispose()
  }
})

test('decision style: a late user-question-reply updates the session selection', async () => {
  const env = await mountRealSessionOrchestrator({}, { userQuestions: makeAskStub([{ selected: ['技术问题'] }]).service })
  try {
    const { session, agent } = await activate(env, 's-style-late')
    await preExecute(env, createGoalExec(agent))
    assert.match((await flushPreStepNotices(env, agent))[0] ?? '', /需要用户拍板的类别：技术问题。/)

    // The host's late channel: the user answers the still-open panel after the
    // loop moved on; the reply lands as a user/message with a JSON batch. The
    // append flows through the REAL session/event dispatch (projection included).
    const batch = {
      kind: 'answer_to_pending_question',
      tool: 'ask_user_question',
      callId: 'call-1',
      questions: [{ id: DECISION_STYLE_ID }],
      answers: [{ id: DECISION_STYLE_ID, selected: ['需求变化', ' 安全问题 '], custom: '成本' }],
    }
    session.append('user/message', {
      source: { kind: 'user-question-reply', callId: 'call-1', outcome: 'answered' },
      content: [{ type: 'text', text: JSON.stringify(batch) }],
    } as never, { surfaceOp: 'append' })
    assert.match((await flushPreStepNotices(env, agent))[0] ?? '', /需要用户拍板的类别：需求变化、安全问题、成本。/)

    // An unrelated late reply never touches the style…
    const other = { kind: 'answer_to_pending_question', tool: 'ask_user_question', callId: 'call-2', answers: [{ id: 'cd-approval', selected: ['拒绝'] }] }
    session.append('user/message', {
      source: { kind: 'user-question-reply', callId: 'call-2', outcome: 'answered' },
      content: [{ type: 'text', text: JSON.stringify(other) }],
    } as never, { surfaceOp: 'append' })
    // …and neither does a malformed body.
    session.append('user/message', {
      source: { kind: 'user-question-reply', callId: 'call-3', outcome: 'answered' },
      content: [{ type: 'text', text: 'not json' }],
    } as never, { surfaceOp: 'append' })
    assert.equal((await flushPreStepNotices(env, agent)).length, 0)
  } finally {
    await env.dispose()
  }
})

test('decision style: two sessions on one instance ask and record independently', async () => {
  const ask = makeAskStub([{ selected: ['技术问题'] }, { selected: ['安全问题'] }])
  const env = await mountRealSessionOrchestrator({}, { userQuestions: ask.service })
  try {
    const a = await activate(env, 's-style-a')
    const b = await activate(env, 's-style-b')

    // Each session's goal ask carries ITS OWN agent and gets its own answer.
    assert.equal((await preExecute(env, createGoalExec(a.agent))).result.kind, 'allow')
    assert.equal((await preExecute(env, createGoalExec(b.agent))).result.kind, 'allow')
    assert.equal(ask.calls.length, 2)
    assert.equal(ask.calls[0].agent, a.agent)
    assert.equal(ask.calls[1].agent, b.agent)

    const noticeA = (await flushPreStepNotices(env, a.agent))[0] ?? ''
    assert.match(noticeA, /需要用户拍板的类别：技术问题。/)
    assert.doesNotMatch(noticeA, /安全问题。/)
    const noticeB = (await flushPreStepNotices(env, b.agent))[0] ?? ''
    assert.match(noticeB, /需要用户拍板的类别：安全问题。/)
    assert.doesNotMatch(noticeB, /技术问题。/)

    // And the second handoffs stay ask-free on both sessions.
    const handoff = env.tools.get(HANDOFF)
    assert.ok(handoff)
    await handoff.execute({ plan: PLAN }, { agent: a.agent })
    await handoff.execute({ plan: PLAN }, { agent: b.agent })
    assert.equal(ask.calls.length, 2)
  } finally {
    await env.dispose()
  }
})

test('decision style: after a restart the first send-back never re-asks (plan, not reviewRound, judges)', async () => {
  const ask = makeAskStub([{ selected: ['技术问题'] }])
  const env = await mountRealSessionOrchestrator({}, { userQuestions: ask.service })
  try {
    const { session, agent } = await activate(env, 's-style-restart')
    const handoff = env.tools.get(HANDOFF)
    assert.ok(handoff)
    // Round 1: the goal-less fallback asks at the first handoff; the plan
    // commits; the executor reports and the planner reviews — the state now
    // carries plan !== null with reviewRound 0 (exactly the shape a restart
    // in the executor phase replays).
    await handoff.execute({ plan: PLAN }, { agent })
    assert.equal(ask.calls.length, 1)
    turnStopping(env)(agent)
    assert.equal(env.orchestrator.state(session).reviewRound, 0)
    assert.equal(env.orchestrator.state(session).plan, PLAN)

    // RESTART: dispose only the loop fiber — the in-memory style WeakMap dies
    // with it while the session log replays into a fresh mount.
    await env.orcFiber.dispose()
    const fiber = env.ctx.plugin(Orchestrator, makeRawConfig({
      planner: { provider: 'zai', model: 'glm-5.4', effort: '' },
      executor: { provider: 'opencode', model: 'hy4-flash', effort: 'high' },
    }))
    await fiber.await()

    // The restarted loop replays reviewRound 0 with a plan: the first send-back
    // must NOT pop the panel — this exact shape used to ask again when the ask
    // was judged by reviewRound === 0.
    const remounted = env.tools.get(HANDOFF)
    assert.ok(remounted)
    assert.notEqual(remounted, handoff, 'the remount replaced the tool')
    const sendBack = await remounted.execute({ plan: PLAN, notes: 'fix step 2' }, { agent }) as { reviewRound: number }
    assert.equal(sendBack.reviewRound, 1)
    assert.equal(ask.calls.length, 1, 'no ask after the restart')
    assert.equal(env.orchestrator.state(session).role, 'executor')
  } finally {
    await env.dispose()
  }
})

test('decision style: the deadline default is five minutes', () => {
  assert.equal(DECISION_STYLE_ASK_TIMEOUT_MS, 5 * 60 * 1000)
})

// ---------------------------------------------------------------------------
// askStyle: configuration first, the panel only as the one-time fallback.
// ---------------------------------------------------------------------------

/** A settings stub that records every mutate call. */
function makeSettingsStub() {
  const writes: Array<{ ns: string, ops: Array<{ op: string, path: string[], value?: unknown }> }> = []
  return {
    writes,
    service: {
      mutate: async (ns: string, ops: readonly { op: string, path: readonly string[], value?: unknown }[]) => {
        writes.push({ ns, ops: ops.map(op => ({ op: op.op, path: [...op.path], ...(op.value === undefined ? {} : { value: op.value }) })) })
      },
    },
  }
}

test('askStyle: a configured global value means the panel is never shown', async () => {
  const ask = makeAskStub([{ selected: ['技术问题'] }])
  const settings = makeSettingsStub()
  const env = await mountRealSessionOrchestrator(
    { askStyle: '安全问题、需求变化' },
    { userQuestions: ask.service, settings: settings.service },
  )
  try {
    const { agent } = await activate(env, 's-askstyle-global')
    const { reachedBody } = await preExecute(env, createGoalExec(agent))
    assert.equal(reachedBody, true, 'the goal call proceeds')
    assert.equal(ask.calls.length, 0, 'a configured ask style never shows the panel')
    assert.equal(settings.writes.length, 0, 'nothing to persist: config already answered')
    // The configured categories reach the planner through the tail state notice
    // (the static system prompt stays byte-identical for cache invariance).
    const notices = await flushPreStepNotices(env, agent)
    assert.match(notices[0] ?? '', /## Session decision style/)
    assert.match(notices[0] ?? '', /需要用户拍板的类别：安全问题、需求变化/)
  } finally {
    await env.dispose()
  }
})

test('askStyle: a workspace override beats the global value, and none means no asking', async () => {
  // `resolveValues` reads the session header's cwd, which `sessions.create()`
  // leaves unset and frozen — so the workspace layer is covered directly by
  // workspace.test.ts ("askStyle resolves workspace → global"), and this test
  // pins the loop's behaviour for the resolved value: 'none' means no panel.
  const ask = makeAskStub([{ selected: ['技术问题'] }])
  const settings = makeSettingsStub()
  const env = await mountRealSessionOrchestrator(
    { askStyle: 'none' },
    { userQuestions: ask.service, settings: settings.service },
  )
  try {
    const { agent } = await activate(env, 's-askstyle-none')
    const { reachedBody } = await preExecute(env, createGoalExec(agent))
    assert.equal(reachedBody, true)
    assert.equal(ask.calls.length, 0, "a resolved 'none' suppresses the panel")
    const notices = await flushPreStepNotices(env, agent)
    assert.match(notices[0] ?? '', /不要为它们调用 ask_user_question/)
  } finally {
    await env.dispose()
  }
})

test('askStyle: neither layer configured asks ONCE and writes the answer to the global layer', async () => {
  const ask = makeAskStub([{ selected: ['安全问题', '需求变化'] }])
  const settings = makeSettingsStub()
  const env = await mountRealSessionOrchestrator(
    {},
    { userQuestions: ask.service, settings: settings.service },
  )
  try {
    const { agent } = await activate(env, 's-askstyle-once')
    await preExecute(env, createGoalExec(agent))
    assert.equal(ask.calls.length, 1, 'unconfigured: the panel runs once')
    assert.deepEqual(settings.writes, [{
      ns: 'dsh-orchestrator',
      ops: [{ op: 'set', path: ['askStyle'], value: '安全问题、需求变化' }],
    }], 'a real answer is persisted to the GLOBAL layer')

    // A second moment in the same session never asks again.
    const handoff = env.tools.get(HANDOFF)
    assert.ok(handoff)
    await handoff.execute({ plan: PLAN }, { agent })
    assert.equal(ask.calls.length, 1, 'at most one panel per session')
    assert.equal(settings.writes.length, 1, 'and only one global write')
  } finally {
    await env.dispose()
  }
})

test('askStyle: an explicit empty selection is persisted as none, not as "not configured"', async () => {
  const ask = makeAskStub([{ selected: [] }])
  const settings = makeSettingsStub()
  const env = await mountRealSessionOrchestrator(
    {},
    { userQuestions: ask.service, settings: settings.service },
  )
  try {
    const { agent } = await activate(env, 's-askstyle-empty')
    await preExecute(env, createGoalExec(agent))
    assert.equal(ask.calls.length, 1)
    assert.deepEqual(settings.writes[0]?.ops, [{ op: 'set', path: ['askStyle'], value: 'none' }],
      'checking nothing must not leave the config empty, or the next session asks again')
  } finally {
    await env.dispose()
  }
})

test('askStyle: a timeout / no-UI degrade records the session style but writes NO config', async () => {
  const settings = makeSettingsStub()
  // No userQuestions service at all: the panel cannot be shown.
  const env = await mountRealSessionOrchestrator({}, { settings: settings.service })
  try {
    const { agent } = await activate(env, 's-askstyle-noui')
    const { reachedBody } = await preExecute(env, createGoalExec(agent))
    assert.equal(reachedBody, true, 'the degrade never blocks the goal')
    assert.equal(settings.writes.length, 0, 'a degrade must never bake "unanswered" into the config')
    const notices = await flushPreStepNotices(env, agent)
    assert.match(notices[0] ?? '', /本会话所有类别的决策由你/)
  } finally {
    await env.dispose()
  }
})

test('askStyle: a failed settings write keeps the session answer and never throws', async () => {
  const ask = makeAskStub([{ selected: ['安全问题'] }])
  const env = await mountRealSessionOrchestrator(
    {},
    {
      userQuestions: ask.service,
      settings: { mutate: async () => { throw new Error('settings refused') } },
    },
  )
  try {
    const { agent } = await activate(env, 's-askstyle-write-fail')
    const { reachedBody } = await preExecute(env, createGoalExec(agent))
    assert.equal(reachedBody, true, 'a refused write must not break the goal path')
    const notices = await flushPreStepNotices(env, agent)
    assert.match(notices[0] ?? '', /需要用户拍板的类别：安全问题/, 'the session still has its answer')
  } finally {
    await env.dispose()
  }
})
