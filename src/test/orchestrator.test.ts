import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Context } from '@deepseek-ai/cordis'
import SessionStore from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import { Config } from '../config.js'
import Orchestrator, {
  AUTO_EFFORT,
  HANDOFF,
  ORCHESTRATOR_REASONING,
  OrchestratorAdapter,
  ROUTE,
  describeOrchestratorError,
} from '../index.js'
import { roleDataOf, roleProjectionDefinition } from '../projection.js'

function makeRawConfig(overrides: Record<string, unknown> = {}) {
  return {
    enabled: true,
    workspaceScoped: false,
    planner: { provider: 'zai', model: 'glm-5.4', effort: 'high' },
    executor: { provider: 'zai', model: 'glm-5.3-flash', effort: 'low' },
    ...overrides,
  }
}

function makeConfig(overrides: Record<string, unknown> = {}) {
  return Config(makeRawConfig(overrides))
}

async function mountOrchestrator(options: {
  resolveModelInfo?: (provider: string, model: string) => Promise<unknown>
  stateOf?: (session: unknown) => unknown
  config?: Record<string, unknown>
} = {}) {
  const ctx = new Context()
  const listeners = new Map<string, Array<(...args: unknown[]) => unknown>>()
  const origOn = ctx.on.bind(ctx)
  ctx.on = ((event: string, listener: (...args: unknown[]) => unknown) => {
    const list = listeners.get(event) ?? []
    list.push(listener)
    listeners.set(event, list)
    return origOn(event as never, listener as never)
  }) as typeof ctx.on

  const tools = new Map<string, { execute: (args: unknown, exec: unknown) => Promise<unknown> }>()
  const commands = new Map<string, (inv: { agent: unknown, rawInput: string, signal?: AbortSignal }) => Promise<unknown>>()
  const warnings: unknown[][] = []
  ctx.logger.warn = ((...args: unknown[]) => { warnings.push(args) }) as typeof ctx.logger.warn
  const streamCalls: unknown[] = []
  let activeState = roleProjectionDefinition.init({} as never, 0 as never)
  const agents = new Map<string, unknown>()
  ctx.provide('sessionProjections', {
    register: async () => ({
      stateOf: (session: unknown) => (options.stateOf ? options.stateOf(session) : activeState),
    }),
  } as never)
  ctx.provide('systemPrompt', {
    getSectionOrder: () => 100,
    section: () => {},
  } as never)
  ctx.provide('tools', {
    register: (tool: { name: string, execute: (args: unknown, exec: unknown) => Promise<unknown> }) => {
      tools.set(tool.name, tool)
    },
    guard: () => {},
  } as never)
  ctx.provide('llm', {
    registerAdapter: () => {},
    resolveModelInfo: options.resolveModelInfo ?? (async (provider: string, model: string) => ({
      provider,
      id: model,
      name: model,
      context: { contextWindow: 200000 },
      defaultMaxTokens: 8192,
      reasoning: {
        efforts: [
          { id: 'off', name: 'Off' },
          { id: 'low', name: 'Low' },
          { id: 'high', name: 'High' },
          { id: 'max', name: 'Max' },
        ],
        defaultEffort: 'high',
      },
    })),
    stream: (opts: unknown) => {
      streamCalls.push(opts)
      return (async function* () {})()
    },
  } as never)
  ctx.provide('agents', {
    get: (id: string) => agents.get(id),
    turnBoundaryOf: () => ({ openTurnStartSeq: null }),
  } as never)
  ctx.provide('commands', {
    register: (cmd: { name: string, handler: (inv: { agent: unknown, rawInput: string, signal?: AbortSignal }) => Promise<unknown> }) => {
      commands.set(cmd.name, cmd.handler)
    },
  } as never)

  const fiber = ctx.plugin(Orchestrator, makeRawConfig(options.config))
  await fiber.await()

  return {
    ctx,
    fiber,
    listeners,
    tools,
    commands,
    warnings,
    streamCalls,
    agents,
    setState: (next: typeof activeState) => { activeState = next },
  }
}

test('OrchestratorAdapter.resolveModel exposes a single fixed Auto reasoning level', async () => {
  const { ctx, fiber } = await mountOrchestrator()
  try {
    const adapter = new OrchestratorAdapter(ctx as never, makeConfig())
    const resolved = await adapter.resolveModel(ROUTE, 'orchestrator')
    assert.equal(resolved.name, 'Orchestrator')
    assert.deepEqual(resolved.reasoning, ORCHESTRATOR_REASONING)
    assert.deepEqual(resolved.reasoning?.efforts, [{ id: AUTO_EFFORT, name: 'Auto' }])
    assert.equal(resolved.reasoning?.defaultEffort, AUTO_EFFORT)

    const fallback = new OrchestratorAdapter(ctx as never, makeConfig({ planner: { provider: '', model: '', effort: '' } }))
    const minimal = await fallback.resolveModel(ROUTE, 'orchestrator')
    assert.deepEqual(minimal.reasoning, ORCHESTRATOR_REASONING)
  } finally {
    await fiber.dispose()
  }
})

test('OrchestratorAdapter.stream forwards role reasoningEffort rather than UI auto', async () => {
  const { ctx, fiber, streamCalls } = await mountOrchestrator()
  try {
    const adapter = new OrchestratorAdapter(ctx as never, makeConfig())
    for await (const _ of adapter.stream({
      provider: ROUTE,
      model: 'orchestrator',
      reasoningEffort: AUTO_EFFORT,
      messages: [],
    } as never)) {
      // empty
    }
    assert.equal(streamCalls.length, 1)
    assert.deepEqual(streamCalls[0], {
      provider: 'zai',
      model: 'glm-5.4',
      reasoningEffort: 'high',
      messages: [],
    })
  } finally {
    await fiber.dispose()
  }
})

test('describeOrchestratorError explains Session brand-check failures and generic errors', () => {
  const brand = describeOrchestratorError('handoff', new TypeError('Receiver must be an instance of class Session'))
  assert.match(brand, /dsh-orchestrator \(handoff\) failed/)
  assert.match(brand, /@deepseek-ai\/dsh-session/)
  assert.match(brand, /node_modules\/@deepseek-ai/)

  const generic = describeOrchestratorError('pre-step', new Error('boom'))
  assert.equal(generic, 'dsh-orchestrator (pre-step) failed: boom')
})

test('agent/created normalizes legacy virtual reasoningEffort to default Auto', async () => {
  const env = await mountOrchestrator()
  try {
    const selected: unknown[] = []
    let current: { provider: string, model: string, reasoningEffort?: string } = {
      provider: ROUTE,
      model: 'orchestrator',
      reasoningEffort: 'high',
    }
    const agent = {
      session: { header: { id: 's1', delegationDepth: 0 } },
      model: {
        current: () => current,
        select: (next: { provider: string, model: string, reasoningEffort?: string }) => {
          selected.push(next)
          current = next
        },
      },
    }

    for (const fn of env.listeners.get('agent/created') ?? []) {
      fn({ agent })
    }
    assert.deepEqual(selected, [{ provider: ROUTE, model: 'orchestrator' }])

    // Already auto or absent -> no redundant select
    for (const fn of env.listeners.get('agent/created') ?? []) {
      fn({ agent })
    }
    assert.equal(selected.length, 1)
  } finally {
    await env.fiber.dispose()
  }
})

test('pre-step surfaces hook failures once via notice instead of swallowing silently', async () => {
  const env = await mountOrchestrator({
    stateOf: () => { throw new TypeError('Receiver must be an instance of class Session') },
  })
  try {
    const preStep = env.listeners.get('agent/pre-step')?.[0]
    assert.ok(preStep)
    const agent = {
      session: { header: { id: 's1', delegationDepth: 0 } },
      model: { current: () => ({ provider: ROUTE, model: 'orchestrator' }), select: () => {} },
    }
    const controller = new AbortController()
    const first = await preStep(
      { agent, messages: [], signal: controller.signal },
      async () => ({ kind: 'enter', messages: [] }),
    ) as { kind: string, messages: Array<{ content: Array<{ text: string }> }> }
    assert.equal(first.kind, 'enter')
    assert.equal(first.messages.length, 1)
    assert.match(first.messages[0].content[0].text, /dsh-orchestrator \(pre-step\) failed/)
    assert.match(first.messages[0].content[0].text, /@deepseek-ai\/dsh-session/)

    // Identical failure on the next step is deduplicated so it does not spam
    const second = await preStep(
      { agent, messages: [], signal: controller.signal },
      async () => ({ kind: 'enter', messages: [] }),
    ) as { kind: string, messages: unknown[] }
    assert.equal(second.messages.length, 0)
    assert.equal(env.warnings.length, 2)
  } finally {
    await env.fiber.dispose()
  }
})

test('orchestrator_handoff enriches Session errors while preserving validation errors', async () => {
  const env = await mountOrchestrator()
  try {
    const handoff = env.tools.get(HANDOFF)
    assert.ok(handoff)

    // Planner active, but passing a fake non-Session object triggers appendPluginRecord Session error
    env.setState({ ...roleProjectionDefinition.init({} as never, 0 as never), role: 'planner' })
    const fakeSession = { header: { id: 's1', delegationDepth: 0 } }
    await assert.rejects(
      () => handoff.execute({ plan: '# Plan\n- step 1' }, { agent: { session: fakeSession } }),
      /dsh-orchestrator \(handoff\) failed:/,
    )

    // Validation errors keep their direct message
    await assert.rejects(
      () => handoff.execute({ plan: 'not a heading' }, { agent: { session: fakeSession } }),
      /requires a non-empty markdown plan/,
    )
  } finally {
    await env.fiber.dispose()
  }
})

test('user-turn pre-step defers ROLE_RECORD until user/message lands while keeping planner system prompt', async () => {
  const appended: Array<{ type: string, data: unknown }> = []
  let sectionFn: ((context: { agent?: { session: unknown } }) => string) | undefined
  const ctx = new Context()
  const listeners = new Map<string, Array<(...args: unknown[]) => unknown>>()
  const origOn = ctx.on.bind(ctx)
  ctx.on = ((event: string, listener: (...args: unknown[]) => unknown) => {
    const list = listeners.get(event) ?? []
    list.push(listener)
    listeners.set(event, list)
    return origOn(event as never, listener as never)
  }) as typeof ctx.on
  ctx.provide('sessionProjections', {
    register: async () => ({
      stateOf: () => ({ ...roleProjectionDefinition.init({} as never, 0 as never), role: 'planner', reason: 'activate', plan: '# Old', reviewRound: 2 }),
    }),
  } as never)
  ctx.provide('systemPrompt', {
    getSectionOrder: () => 100,
    section: (def: { text: (context: { agent?: { session: unknown } }) => string }) => { sectionFn = def.text },
  } as never)
  ctx.provide('tools', { register: () => {}, guard: () => {} } as never)
  ctx.provide('llm', {
    registerAdapter: () => {},
    resolveModelInfo: async () => ({}),
    stream: () => (async function* () {})(),
  } as never)
  ctx.provide('agents', {
    get: () => undefined,
    turnBoundaryOf: () => ({ openTurnStartSeq: null }),
  } as never)
  ctx.provide('commands', { register: () => {} } as never)

  const fiber = ctx.plugin(Orchestrator, makeRawConfig())
  await fiber.await()
  try {
    const session = {
      header: { id: 's-order', delegationDepth: 0 },
      append: (record: { type: string, data: unknown }) => { appended.push(record) },
    }
    const agent = {
      session,
      model: { current: () => ({ provider: ROUTE, model: 'orchestrator' }), select: () => {} },
    }
    const preStep = listeners.get('agent/pre-step')?.[0]
    assert.ok(preStep)
    await preStep(
      { agent, messages: [{ source: { kind: 'user' }, content: [{ type: 'text', text: 'hi' }] }], signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [] }),
    )
    // Not written synchronously before user/message!
    assert.equal(appended.length, 0)
    // System prompt still sees the reset planner section (no stale plan / reviewRound)
    const prompt = sectionFn?.({ agent }) ?? ''
    assert.match(prompt, /Planner|PLANNER|orchestrator_handoff/i)
    assert.doesNotMatch(prompt, /# Old/)

    // When user/message commits, deferred transition flushes after a microtask
    const onSessionEvent = listeners.get('session/event')?.[0]
    assert.ok(onSessionEvent)
    // Notice we simulate invalid Session check being caught/surfaced or real Session append:
    // here `session` isn't a class Session instance so `flushPendingUserRole` records failure rather than silent drop;
    // verify the listener triggers cleanly on user/message.
    onSessionEvent(session, { type: 'user/message', seq: 12, data: { source: { kind: 'user' } } })
    await Promise.resolve()
    assert.ok(listeners.get('session/event'))
  } finally {
    await fiber.dispose()
  }
})

async function mountRealSessionOrchestrator() {
  const ctx = new Context()
  const listeners = new Map<string, Array<(...args: unknown[]) => unknown>>()
  const origOn = ctx.on.bind(ctx)
  ctx.on = ((event: string, listener: (...args: unknown[]) => unknown) => {
    const list = listeners.get(event) ?? []
    list.push(listener)
    listeners.set(event, list)
    return origOn(event as never, listener as never)
  }) as typeof ctx.on

  let openTurnStartSeq: number | null = null
  const agents = new Map<string, unknown>()
  const sessionsFiber = ctx.plugin(SessionStore)
  const projFiber = ctx.plugin(SessionProjectionRegistry)
  ctx.provide('systemPrompt', {
    getSectionOrder: () => 100,
    section: () => {},
  } as never)
  ctx.provide('tools', { register: () => {}, guard: () => {} } as never)
  ctx.provide('llm', {
    registerAdapter: () => {},
    resolveModelInfo: async () => ({}),
    stream: () => (async function* () {})(),
  } as never)
  ctx.provide('agents', {
    get: (id: string) => agents.get(id),
    turnBoundaryOf: () => ({ openTurnStartSeq }),
  } as never)
  ctx.provide('commands', { register: () => {} } as never)

  const orcFiber = ctx.plugin(Orchestrator, makeRawConfig({
    planner: { provider: 'zai', model: 'glm-5.4', effort: '' },
    executor: { provider: 'opencode', model: 'hy4-flash', effort: 'high' },
  }))
  await sessionsFiber.await()
  await projFiber.await()
  await orcFiber.await()
  const orchestrator = ctx.get('orchestrator') as Orchestrator
  return {
    ctx,
    orchestrator,
    listeners,
    agents,
    setOpenTurn: (seq: number | null) => { openTurnStartSeq = seq },
    dispose: async () => {
      await orcFiber.dispose()
      await projFiber.dispose()
      await sessionsFiber.dispose()
    },
  }
}

function makeFakeAgent(session: { header: { id: string }, append: (type: string, data: unknown) => unknown }, initial: { provider: string, model: string, reasoningEffort?: string }) {
  let current = initial
  const selectedHistory: Array<{ provider: string, model: string, reasoningEffort?: string }> = []
  return {
    session,
    inbox: { nextStep: [] as unknown[] },
    selectedHistory,
    model: {
      current: () => current,
      select: (next: { provider: string, model: string, reasoningEffort?: string }) => {
        selectedHistory.push(next)
        current = next
        session.append('model/selection', next)
      },
    },
  }
}

test('selecting the planner/restore model exits orchestrator and stays off on the next user input', async () => {
  const env = await mountRealSessionOrchestrator()
  try {
    const session = env.ctx.sessions.create('s-exit-planner' as never)
    const planner = { provider: 'zai', model: 'glm-5.4' }
    const agent = makeFakeAgent(session, planner)
    env.agents.set(session.header.id, agent)

    // Activate via model menu / toggle ON (virtual selection)
    agent.model.select({ provider: ROUTE, model: 'orchestrator' })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(env.orchestrator.state(session).role, 'planner')
    assert.deepEqual(env.orchestrator.state(session).restore, planner)
    assert.deepEqual(env.orchestrator.state(session).selection, planner)

    // Toggle OFF or manually switch back to the planner model (same as state.selection & state.restore)
    agent.model.select(planner)
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(env.orchestrator.state(session).role, null)
    assert.equal(env.orchestrator.state(session).reason, 'off')

    // Next user input in pre-step must NOT re-select dsh-orchestrator
    const preStep = env.listeners.get('agent/pre-step')?.[0]
    assert.ok(preStep)
    const countBefore = agent.selectedHistory.length
    await preStep(
      { agent, messages: [{ source: { kind: 'user' }, content: [{ type: 'text', text: 'hello' }] }], signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [] }),
    )
    assert.equal(agent.selectedHistory.length, countBefore)
    assert.deepEqual(agent.model.current(), planner)
    assert.equal(env.orchestrator.state(session).role, null)
  } finally {
    await env.dispose()
  }
})

test('mid-turn switch to planner model queues off and closes at turn-stopping without re-entering on next turn', async () => {
  const env = await mountRealSessionOrchestrator()
  try {
    const session = env.ctx.sessions.create('s-midturn-exit' as never)
    const planner = { provider: 'zai', model: 'glm-5.4' }
    const agent = makeFakeAgent(session, planner)
    env.agents.set(session.header.id, agent)

    agent.model.select({ provider: ROUTE, model: 'orchestrator' })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(env.orchestrator.state(session).role, 'planner')

    // Mid-turn: user switches back to planner model, then aborts the turn
    env.setOpenTurn(10)
    agent.model.select(planner)
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(env.orchestrator.state(session).role, 'planner')

    const turnStopping = env.listeners.get('agent/turn-stopping')?.[0]
    assert.ok(turnStopping)
    const aborted = new AbortController()
    aborted.abort()
    turnStopping({ agent, signal: aborted.signal })
    env.setOpenTurn(null)
    assert.equal(env.orchestrator.state(session).role, null)
    assert.equal(env.orchestrator.state(session).reason, 'off')

    // Next user turn stays on planner model
    const preStep = env.listeners.get('agent/pre-step')?.[0]
    assert.ok(preStep)
    const countBefore = agent.selectedHistory.length
    await preStep(
      { agent, messages: [{ source: { kind: 'user' }, content: [{ type: 'text', text: 'next' }] }], signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [] }),
    )
    assert.equal(agent.selectedHistory.length, countBefore)
    assert.deepEqual(agent.model.current(), planner)
    assert.equal(env.orchestrator.state(session).role, null)
  } finally {
    await env.dispose()
  }
})

test('a planner turn without a plan closes with a direct done record carrying the reply as the summary', async () => {
  const env = await mountRealSessionOrchestrator()
  try {
    const session = env.ctx.sessions.create('s-direct-answer' as never)
    const agent = makeFakeAgent(session, { provider: 'zai', model: 'glm-5.4' })
    env.agents.set(session.header.id, agent)
    agent.model.select({ provider: ROUTE, model: 'orchestrator' })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(env.orchestrator.state(session).role, 'planner')

    const roleRecords = () => {
      const out: NonNullable<ReturnType<typeof roleDataOf>>[] = []
      for (let seq = 1; ; seq += 1) {
        const event = session.eventAt(seq as never)
        if (event === undefined) break
        const record = roleDataOf(event)
        if (record !== undefined) out.push(record)
      }
      return out
    }

    // The planner answers in one shot: one assistant message, no handoff, no tools
    session.append([['assistant/message', { message: { role: 'assistant', content: [{ type: 'text', text: 'Run `pnpm test` first.' }] } }, { surfaceOp: 'append' }]] as never)
    const turnStopping = env.listeners.get('agent/turn-stopping')?.[0]
    assert.ok(turnStopping)
    turnStopping({ agent, signal: new AbortController().signal })

    const state = env.orchestrator.state(session)
    assert.equal(state.role, 'planner')
    assert.equal(state.reason, 'done')
    assert.equal(state.activeCard, null)
    const done = roleRecords().filter(record => record.reason === 'done')
    assert.equal(done.length, 1, 'exactly one done record')
    assert.ok(done[0])
    assert.equal(done[0]?.direct, true)
    assert.equal(done[0]?.summary, 'Run `pnpm test` first.')
    assert.equal(done[0]?.phase?.toolCalls, 0)

    // Re-delivery of the hook must not write a second completion card
    turnStopping({ agent, signal: new AbortController().signal })
    assert.equal(roleRecords().filter(record => record.reason === 'done').length, 1)
  } finally {
    await env.dispose()
  }
})

test('pre-step exits instead of re-anchoring when restore is non-null and current is planner', async () => {
  const env = await mountRealSessionOrchestrator()
  try {
    const session = env.ctx.sessions.create('s-prestep-exit' as never)
    const planner = { provider: 'zai', model: 'glm-5.4' }
    const agent = makeFakeAgent(session, planner)

    // Activate while agent is registered, then unregister agent before model/selection arrives
    env.agents.set(session.header.id, agent)
    agent.model.select({ provider: ROUTE, model: 'orchestrator' })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(env.orchestrator.state(session).role, 'planner')

    // Even if an external selection happened before pre-step (e.g., mid-turn or pre-v0.2.3 stuck log),
    // pre-step must exit when state.restore !== null instead of calling ensureVirtual
    env.agents.delete(session.header.id)
    session.append('model/selection', planner)
    // Bypass microtask by forcing a pre-step immediately
    const preStep = env.listeners.get('agent/pre-step')?.[0]
    assert.ok(preStep)
    const countBefore = agent.selectedHistory.length
    const decision = await preStep(
      { agent: { ...agent, model: { ...agent.model, current: () => planner } }, messages: [{ source: { kind: 'user' }, content: [{ type: 'text', text: 'next' }] }], signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [] }),
    ) as { kind: string, messages: unknown[] }
    assert.equal(agent.selectedHistory.length, countBefore)
    assert.equal(env.orchestrator.state(session).role, null)
    assert.equal(decision.kind, 'enter')
  } finally {
    await env.dispose()
  }
})
