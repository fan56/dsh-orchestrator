import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Context } from '@deepseek-ai/cordis'
import SessionStore from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import { Config } from '../config.js'
import { comboValues } from '../workspace.js'
import Orchestrator, {
  AUTO_EFFORT,
  HANDOFF,
  ORCHESTRATOR_REASONING,
  OrchestratorAdapter,
  ROUTE,
  describeOrchestratorError,
} from '../index.js'
import { roleDataOf, roleProjectionDefinition } from '../projection.js'
import { makeConfig, makeFakeAgent, makeRawConfig, mountRealSessionOrchestrator } from './harness.js'

async function mountOrchestrator(options: {
  resolveModelInfo?: (provider: string, model: string) => Promise<unknown>
  stateOf?: (session: unknown) => unknown
  config?: Record<string, unknown>
  skills?: { register?: (skill: unknown) => () => void, list: (options?: unknown) => Promise<unknown[]>, get: (name: string, options?: unknown) => Promise<unknown> }
  workingDirectory?: { ensure: (agent: unknown, signal?: AbortSignal) => Promise<string> }
  sandboxPolicy?: { resolve: (request?: unknown) => { mode: 'read-only' | 'workspace-write' | 'danger-full-access' } }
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
  const guards: Array<(exec: unknown) => unknown> = []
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
    guard: (fn: (exec: unknown) => unknown) => { guards.push(fn) },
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
  if (options.skills !== undefined) ctx.provide('skills', options.skills as never)
  if (options.workingDirectory !== undefined) ctx.provide('workingDirectory', options.workingDirectory as never)
  if (options.sandboxPolicy !== undefined) ctx.provide('sandboxPolicy', options.sandboxPolicy as never)

  const fiber = ctx.plugin(Orchestrator, makeRawConfig(options.config))
  await fiber.await()

  return {
    ctx,
    fiber,
    listeners,
    tools,
    guards,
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

// ---- v0.2.0–v0.2.5 regression coverage (2026-12-03) ----

test('roleDenial: executor ask_user_question is denied at both layers with a planner-routed reason', async () => {
  const env = await mountOrchestrator()
  try {
    const preExecute = env.listeners.get('tools/pre-execute')?.[0]
    assert.ok(preExecute)
    assert.equal(env.guards.length, 1, 'a second guard layer is registered')
    const guard = env.guards[0]
    assert.ok(guard)
    // Make state() report the executor role via the injected projection.
    env.setState({ ...roleProjectionDefinition.init({} as never, 0 as never), role: 'executor', reason: 'handoff' })
    const session = { header: { id: 's-deny', delegationDepth: 0 } }
    const agent = { session, model: { current: () => ({ provider: ROUTE, model: 'orchestrator' }), select: () => {} } }

    const denied = await preExecute({ agent, name: 'ask_user_question', arguments: {} }, async () => ({ kind: 'allow' })) as { kind: string, reason: string }
    assert.equal(denied.kind, 'deny')
    assert.match(denied.reason, /planner/i)
    assert.match(denied.reason, /stop/i)
    const guardResult = guard({ agent, name: 'ask_user_question', arguments: {} }) as string | undefined
    assert.ok(guardResult)
    assert.equal(guardResult, denied.reason, 'both layers deny with the same reason')

    // The executor's real work is unrestricted.
    assert.deepEqual(await preExecute({ agent, name: 'bash', arguments: {} }, async () => ({ kind: 'allow' })), { kind: 'allow' })
    assert.equal(guard({ agent, name: 'bash', arguments: {} }), undefined)
  } finally {
    await env.fiber.dispose()
  }
})

// ---- working_directory cd: sandbox-aware planner policy (2026-12-06) ----

test('roleDenial: working_directory cd follows the session sandbox and an explicit user approval', async () => {
  const mk = (mode: 'read-only' | 'workspace-write' | 'danger-full-access' | undefined) =>
    mode === undefined ? {} : { sandboxPolicy: { resolve: () => ({ mode }) } }
  // danger-full-access: cd passes with no approval.
  {
    const env = await mountOrchestrator(mk('danger-full-access'))
    try {
      const preExecute = env.listeners.get('tools/pre-execute')?.[0]!
      const guard = env.guards[0]!
      env.setState({ ...roleProjectionDefinition.init({} as never, 0 as never), role: 'planner', reason: 'activate' })
      const session = { header: { id: 's-dfa', delegationDepth: 0 } }
      const agent = { session, model: { current: () => ({ provider: ROUTE, model: 'orchestrator' }), select: () => {} } }
      assert.deepEqual(await preExecute({ agent, name: 'working_directory', arguments: { cd: '/tmp' } }, async () => ({ kind: 'allow' })), { kind: 'allow' })
      assert.equal(guard({ agent, name: 'working_directory', arguments: { cd: '/tmp' } }), undefined)
      // Reading the current directory passes in every mode.
      assert.deepEqual(await preExecute({ agent, name: 'working_directory', arguments: {} }, async () => ({ kind: 'allow' })), { kind: 'allow' })
    } finally {
      await env.fiber.dispose()
    }
  }
  // workspace-write: cd denied with the ask_user_question route, then allowed
  // after the prescribed approval answer; a different target stays denied.
  {
    const env = await mountOrchestrator(mk('workspace-write'))
    try {
      const preExecute = env.listeners.get('tools/pre-execute')?.[0]!
      const guard = env.guards[0]!
      env.setState({ ...roleProjectionDefinition.init({} as never, 0 as never), role: 'planner', reason: 'activate' })
      const session = { header: { id: 's-ww', delegationDepth: 0 } }
      const agent = { session, model: { current: () => ({ provider: ROUTE, model: 'orchestrator' }), select: () => {} } }

      const denied = await preExecute({ agent, name: 'working_directory', arguments: { cd: '/tmp' } }, async () => ({ kind: 'allow' })) as { kind: string, reason: string }
      assert.equal(denied.kind, 'deny')
      assert.match(denied.reason, /ask_user_question/)
      assert.match(denied.reason, /workspace-write/)
      assert.match(denied.reason, /session state/)
      assert.equal(guard({ agent, name: 'working_directory', arguments: { cd: '/tmp' } }), denied.reason, 'both layers deny with the same reason')

      // The user approves through the prescribed ask question → retry passes.
      const onResult = env.listeners.get('tools/result')?.[0]!
      assert.ok(onResult, 'tools/result listener is registered')
      const askArgs = {
        questions: [{ id: 'cd-approval', question: '允许把工作目录切到 /tmp 吗？', options: [{ label: '允许切换' }, { label: '拒绝' }] }],
      }
      const askValue = { answers: [{ id: 'cd-approval', selected: ['允许切换'] }] }
      onResult({ agent, name: 'ask_user_question', arguments: askArgs }, { value: askValue })
      assert.deepEqual(await preExecute({ agent, name: 'working_directory', arguments: { cd: '/tmp' } }, async () => ({ kind: 'allow' })), { kind: 'allow' })
      // The approval covers exactly its target, nothing else.
      assert.ok(guard({ agent, name: 'working_directory', arguments: { cd: '/etc' } }), 'a different target stays denied')
    } finally {
      await env.fiber.dispose()
    }
  }
  // A missing sandboxPolicy service degrades to restricted (denied, ask path).
  {
    const env = await mountOrchestrator()
    try {
      const preExecute = env.listeners.get('tools/pre-execute')?.[0]!
      env.setState({ ...roleProjectionDefinition.init({} as never, 0 as never), role: 'planner', reason: 'activate' })
      const session = { header: { id: 's-nosvc', delegationDepth: 0 } }
      const agent = { session, model: { current: () => ({ provider: ROUTE, model: 'orchestrator' }), select: () => {} } }
      const denied = await preExecute({ agent, name: 'working_directory', arguments: { cd: '/tmp' } }, async () => ({ kind: 'allow' })) as { kind: string, reason: string }
      assert.equal(denied.kind, 'deny')
      assert.match(denied.reason, /ask_user_question/)
    } finally {
      await env.fiber.dispose()
    }
  }
})

test('roleDenial: a non-affirming cd-approval answer drops the pending target', async () => {
  const env = await mountOrchestrator({ sandboxPolicy: { resolve: () => ({ mode: 'workspace-write' }) } })
  try {
    const preExecute = env.listeners.get('tools/pre-execute')?.[0]!
    const onResult = env.listeners.get('tools/result')?.[0]!
    env.setState({ ...roleProjectionDefinition.init({} as never, 0 as never), role: 'planner', reason: 'activate' })
    const session = { header: { id: 's-skip', delegationDepth: 0 } }
    const agent = { session, model: { current: () => ({ provider: ROUTE, model: 'orchestrator' }), select: () => {} } }
    const askArgs = { questions: [{ id: 'cd-approval', question: '允许把工作目录切到 /tmp 吗？', options: [{ label: '允许切换' }, { label: '拒绝' }] }] }
    const call = async () => (await preExecute({ agent, name: 'working_directory', arguments: { cd: '/tmp' } }, async () => ({ kind: 'allow' })) as { kind: string }).kind

    // A skipped answer (empty selected) is not permission, and drops the
    // pending target so a stale affirm right after it cannot grant anything.
    assert.equal(await call(), 'deny', 'arms the pending target')
    onResult({ agent, name: 'ask_user_question', arguments: askArgs }, { value: { answers: [{ id: 'cd-approval', selected: [] }] } })
    onResult({ agent, name: 'ask_user_question', arguments: askArgs }, { value: { answers: [{ id: 'cd-approval', selected: ['允许切换'] }] } })
    assert.equal(await call(), 'deny', 'a skip then a stale affirm grants nothing')

    // The same for an explicit rejection.
    assert.equal(await call(), 'deny', 're-arms the pending target')
    onResult({ agent, name: 'ask_user_question', arguments: askArgs }, { value: { answers: [{ id: 'cd-approval', selected: ['拒绝'] }] } })
    onResult({ agent, name: 'ask_user_question', arguments: askArgs }, { value: { answers: [{ id: 'cd-approval', selected: ['允许切换'] }] } })
    assert.equal(await call(), 'deny', 'a rejection then a stale affirm grants nothing')
  } finally {
    await env.fiber.dispose()
  }
})

test('roleDenial: planner writes stay denied, subagent sessions bypass both layers, and stepRole survives handoff', async () => {
  const env = await mountOrchestrator()
  try {
    const preExecute = env.listeners.get('tools/pre-execute')?.[0]
    assert.ok(preExecute)
    const guard = env.guards[0]
    assert.ok(guard)

    // planner role: bash is denied; reads are allowed.
    env.setState({ ...roleProjectionDefinition.init({} as never, 0 as never), role: 'planner', reason: 'activate' })
    const session = { header: { id: 's-planner', delegationDepth: 0 } }
    const agent = { session, model: { current: () => ({ provider: ROUTE, model: 'orchestrator' }), select: () => {} } }
    const denied = await preExecute({ agent, name: 'bash', arguments: {} }, async () => ({ kind: 'allow' })) as { kind: string, reason: string }
    assert.equal(denied.kind, 'deny')
    assert.match(denied.reason, /planner role does not run the work/)
    assert.ok(guard({ agent, name: 'bash', arguments: {} }))
    assert.deepEqual(await preExecute({ agent, name: 'read', arguments: {} }, async () => ({ kind: 'allow' })), { kind: 'allow' })

    // Subagent sessions (delegationDepth > 0) bypass role policy entirely.
    const child = { header: { id: 's-child', delegationDepth: 1 } }
    const childAgent = { session: child, model: { current: () => ({}), select: () => {} } }
    assert.deepEqual(await preExecute({ agent: childAgent, name: 'bash', arguments: {} }, async () => ({ kind: 'allow' })), { kind: 'allow' })
    assert.equal(guard({ agent: childAgent, name: 'bash', arguments: {} }), undefined)

    // stepRole captured by pre-step outranks a live executor role after handoff:
    // a write in the same assistant message stays denied.
    const preStep = env.listeners.get('agent/pre-step')?.[0]
    assert.ok(preStep)
    env.setState({ ...roleProjectionDefinition.init({} as never, 0 as never), role: 'planner', reason: 'activate' })
    await preStep(
      { agent, messages: [], signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [] }),
    )
    env.setState({ ...roleProjectionDefinition.init({} as never, 0 as never), role: 'executor', reason: 'handoff' })
    const afterHandoff = await preExecute({ agent, name: 'bash', arguments: {} }, async () => ({ kind: 'allow' })) as { kind: string, reason: string }
    assert.equal(afterHandoff.kind, 'deny', 'stepRole planner wins over the new executor role')
    assert.match(afterHandoff.reason, /planner role does not run the work/)
  } finally {
    await env.fiber.dispose()
  }
})

test('Adapter.stream routes session-title and compaction to the planner even while executor is active', async () => {
  const env = await mountOrchestrator()
  try {
    const planner = { provider: 'zai', model: 'glm-5.4' }
    const executor = { provider: 'opencode', model: 'hy4-flash' }
    const session = { header: { id: 's-purpose', delegationDepth: 0 } }
    const adapter = new OrchestratorAdapter(env.ctx as never, makeConfig({
      planner: { ...planner, effort: '' },
      executor: { ...executor, effort: '' },
    }))
    adapter.setRole(session as never, 'executor', {
      planner: { ...planner, reasoningEffort: '' as never },
      executor: { ...executor, reasoningEffort: '' as never },
    })
    const seen: Array<{ provider: string, model: string }> = []
    const origStream = env.ctx.llm.stream.bind(env.ctx.llm)
    ;(env.ctx.llm as unknown as { stream: unknown }).stream = (opts: Record<string, unknown>) => {
      seen.push({ provider: String(opts.provider), model: String(opts.model) })
      return origStream(opts as never)
    }
    const base = { provider: ROUTE, model: 'orchestrator', messages: [] }
    const consume = async (opts: Record<string, unknown>) => {
      // Consume the async iterable so the forwarding happens.
      for await (const _chunk of adapter.stream(opts as never)) { void _chunk }
    }
    await consume({ ...base, sessionId: 's-purpose', purpose: 'conversation' })
    await consume({ ...base, sessionId: 's-purpose', purpose: 'session-title' })
    await consume({ ...base, sessionId: 's-purpose', purpose: 'compaction' })
    assert.equal(seen[0]?.provider, executor.provider, 'normal replies go to the executor')
    assert.equal(seen[1]?.provider, planner.provider, 'session-title goes to the planner')
    assert.equal(seen[2]?.provider, planner.provider, 'compaction goes to the planner')

    // A session-less request has no role and falls back to the planner.
    await consume({ ...base, purpose: 'conversation' })
    assert.equal(seen[3]?.provider, planner.provider)

    // An executor that is not configured also falls back to the planner.
    const plannerOnly = new OrchestratorAdapter(env.ctx as never, makeConfig({
      planner: { ...planner, effort: '' },
      executor: { provider: '', model: '', effort: '' },
    }))
    plannerOnly.setRole(session as never, 'executor')
    const consumePlannerOnly = async (opts: Record<string, unknown>) => {
      for await (const _chunk of plannerOnly.stream(opts as never)) { void _chunk }
    }
    await consumePlannerOnly({ ...base, sessionId: 's-purpose' })
    assert.equal(seen[4]?.provider, planner.provider)
  } finally {
    await env.fiber.dispose()
  }
})

test('/orchestrator on|off queue pending flags during an open turn and command failures are surfaced', async () => {
  const env = await mountOrchestrator({ stateOf: () => { throw new Error('state exploded') } })
  try {
    const cmd = env.commands.get('orchestrator')
    assert.ok(cmd)
    const agent = {
      session: { header: { id: 's-cmd', delegationDepth: 0 } },
      model: { current: () => ({ provider: 'remote', model: 'normal' }), select: () => {} },
    }
    const failed = await cmd({ agent, rawInput: 'status', signal: new AbortController().signal }) as { kind: string, text: string }
    assert.equal(failed.kind, 'error')
    assert.match(failed.text, /dsh-orchestrator \(command\) failed/)
    assert.match(failed.text, /state exploded/)
    assert.equal(env.warnings.length, 1, 'the failure is logged once')
  } finally {
    await env.fiber.dispose()
  }
})

test('a failure recorded by a non-pre-step hook surfaces once at the next pre-step and deduplicates', async () => {
  // A projection that throws on read makes `this.state(session)` fail inside
  // the model/selection microtask, which queues a failure via recordFailure.
  const env = await mountOrchestrator({ stateOf: () => { throw new Error('state exploded') } })
  try {
    const onSession = env.listeners.get('session/event')?.[0]
    assert.ok(onSession)
    const session = { header: { id: 's-hook', delegationDepth: 0 } }
    onSession(session, { type: 'model/selection', data: { provider: 'remote', model: 'm' } })
    await new Promise(resolve => setImmediate(resolve))
    assert.ok(env.warnings.some(w => w.map(String).join(' ').includes('dsh-orchestrator (selection-change) failed')), 'selection-change failure recorded')

    const preStep = env.listeners.get('agent/pre-step')?.[0]
    assert.ok(preStep)
    const agent = {
      session,
      model: { current: () => ({ provider: ROUTE, model: 'orchestrator' }), select: () => {} },
    }
    const decision = await preStep(
      { agent, messages: [], signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [] }),
    ) as { kind: string, messages: Array<{ content: Array<{ text: string }> }> }
    assert.equal(decision.kind, 'enter')
    assert.ok(decision.messages.some(m => m.content.some(c => /dsh-orchestrator \((pre-step|selection-change)\) failed/.test(c.text))), 'queued failure surfaced as a notice')
    const second = await preStep(
      { agent, messages: [], signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [] }),
    ) as { kind: string, messages: unknown[] }
    assert.equal(second.messages.length, 0, 'the same notice is deduplicated')
  } finally {
    await env.fiber.dispose()
  }
})

/** All role records committed to a real session, in log order. */
function roleRecordsOf(session: { eventAt: (seq: never) => unknown }): Array<{ seq: number, data: NonNullable<ReturnType<typeof roleDataOf>> }> {
  const out: Array<{ seq: number, data: NonNullable<ReturnType<typeof roleDataOf>> }> = []
  for (let seq = 1; ; seq += 1) {
    const event = session.eventAt(seq as never) as { seq: number, data: unknown } | undefined
    if (event === undefined) break
    const data = roleDataOf(event as never)
    if (data !== undefined) out.push({ seq, data })
  }
  return out
}

async function activateReal(env: Awaited<ReturnType<typeof mountRealSessionOrchestrator>>, id: string, initial = { provider: 'zai', model: 'glm-5.4' }) {
  const session = env.ctx.sessions.create(id as never)
  const agent = makeFakeAgent(session, initial)
  env.agents.set(session.header.id, agent)
  agent.model.select({ provider: ROUTE, model: 'orchestrator' })
  await new Promise(resolve => setImmediate(resolve))
  return { session, agent }
}

const userMsg = (text: string, kind = 'user') => ({ source: { kind }, content: [{ type: 'text', text }] })

/**
 * Mark the current plan's todos completed. The 0.5.2 stop guard resumes a loop
 * whose review reply is neither a handoff nor a delivery while todos remain
 * open, so any test that expects the OLD "stop closes the loop" behaviour must
 * first show the plan as finished.
 */
function finishPlanTodos(session: { append: (...args: never[]) => unknown }): void {
  const append = session.append as unknown as (inputs: unknown) => unknown
  append.call(session, [['todo/write', { todos: [{ content: 'Do it', status: 'completed' }] }]])
}

const GLM_COMBO = {
  planner: { provider: 'g', model: 'glm-plan', effort: 'max' },
  executor: { provider: 'g', model: 'glm-exec', effort: 'low' },
}

test('bare /orchestrator on activates the default combo; orchestrator-orchestrator is rejected', async () => {
  const env = await mountRealSessionOrchestrator({ combos: { glm: GLM_COMBO } })
  try {
    const session = env.ctx.sessions.create('s-bare-on' as never)
    const agent = makeFakeAgent(session, { provider: 'zai', model: 'glm-5.4' })
    env.agents.set(session.header.id, agent)
    const cmd = env.commands.get('orchestrator')
    assert.ok(cmd)
    const bare = await cmd({ agent, rawInput: 'on', signal: new AbortController().signal }) as { kind: string, text: string }
    assert.equal(bare.kind, 'success')
    assert.equal(env.orchestrator.state(session).role, 'planner')
    const status = await cmd({ agent, rawInput: 'status', signal: new AbortController().signal }) as { kind: string, text: string }
    assert.match(status.text, /combo: orchestrator\./)
    const bad = await cmd({ agent, rawInput: 'on orchestrator-orchestrator', signal: new AbortController().signal }) as { kind: string, text: string }
    assert.equal(bad.kind, 'error')
    assert.match(bad.text, /Unknown combination/)
  } finally {
    await env.dispose()
  }
})

test('a missing or unready named combo fails loudly instead of falling back to the default routes', async () => {
  const env = await mountOrchestrator({
    config: {
      combos: {
        broken: { planner: { provider: 'g', model: 'x', effort: '' }, executor: { provider: '', model: '', effort: '' } },
      },
    },
  })
  try {
    const config = makeConfig({
      combos: {
        broken: { planner: { provider: 'g', model: 'x', effort: '' }, executor: { provider: '', model: '', effort: '' } },
      },
    })
    const adapter = new OrchestratorAdapter(env.ctx as never, config)
    const session = { header: { id: 's-unready', delegationDepth: 0 } }
    await assert.rejects(
      async () => { for await (const _ of adapter.stream({ provider: ROUTE, model: 'orchestrator-broken', sessionId: 's-unready', messages: [] } as never)) { /* drain */ } },
      /combination orchestrator-broken is not configured/,
    )
    assert.equal(env.streamCalls.length, 0)
    await assert.rejects(() => adapter.resolveModel(ROUTE, 'orchestrator-broken'), /combination orchestrator-broken is not configured/)
    await assert.rejects(() => adapter.resolveModel(ROUTE, 'orchestrator-nope'), /available:/)
  } finally {
    await env.fiber.dispose()
  }
})

test('listModels filters reserved, invalid and unusable combos', async () => {
  const env = await mountOrchestrator({
    config: {
      combos: {
        orchestrator: GLM_COMBO,
        Bad_Name: GLM_COMBO,
        same: { planner: { provider: 'g', model: 'x', effort: 'hi' }, executor: { provider: 'g', model: 'x', effort: 'hi' } },
        glm: GLM_COMBO,
      },
    },
  })
  try {
    const config = makeConfig({
      combos: {
        orchestrator: GLM_COMBO,
        Bad_Name: GLM_COMBO,
        same: { planner: { provider: 'g', model: 'x', effort: 'hi' }, executor: { provider: 'g', model: 'x', effort: 'hi' } },
        glm: GLM_COMBO,
      },
    })
    const adapter = new OrchestratorAdapter(env.ctx as never, config)
    assert.deepEqual((await adapter.listModels(ROUTE)).map(m => m.id), ['orchestrator', 'orchestrator-glm'])
  } finally {
    await env.fiber.dispose()
  }
})

test('switching combos while active keeps the record count and restore, including mid-turn', async () => {
  const env = await mountRealSessionOrchestrator({ combos: { glm: GLM_COMBO } })
  try {
    const session = env.ctx.sessions.create('s-mid-switch' as never)
    const agent = makeFakeAgent(session, { provider: 'zai', model: 'glm-5.4' })
    env.agents.set(session.header.id, agent)
    const cmd = env.commands.get('orchestrator')
    assert.ok(cmd)
    await cmd({ agent, rawInput: 'on glm', signal: new AbortController().signal })
    await new Promise(resolve => setImmediate(resolve))
    const before = roleRecordsOf(session)
    const restoreBefore = before.at(-1)?.data.restore
    // Instant switch while idle: no off/activate, restore unchanged.
    await cmd({ agent, rawInput: 'on orchestrator', signal: new AbortController().signal })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(roleRecordsOf(session).length, before.length)
    assert.deepEqual(roleRecordsOf(session).at(-1)?.data.restore, restoreBefore)
    // Mid-turn switch: queued until the next pre-step.
    env.setOpenTurn(5)
    agent.model.select({ provider: ROUTE, model: 'orchestrator-glm' })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(roleRecordsOf(session).length, before.length)
    env.setOpenTurn(null)
    const preStep = env.listeners.get('agent/pre-step')?.[0]
    assert.ok(preStep)
    await preStep({ agent, messages: [], signal: new AbortController().signal }, async () => ({ kind: 'enter', messages: [] }))
    const status = await cmd({ agent, rawInput: 'status', signal: new AbortController().signal }) as { kind: string, text: string }
    assert.match(status.text, /combo: orchestrator-glm/)
  } finally {
    await env.dispose()
  }
})

test('a mid-turn combo switch followed by a real model switch does not resurrect the loop', async () => {
  const env = await mountRealSessionOrchestrator({ combos: { glm: GLM_COMBO } })
  try {
    const session = env.ctx.sessions.create('s-combo-off-race' as never)
    const planner = { provider: 'zai', model: 'glm-5.4' }
    const agent = makeFakeAgent(session, planner)
    env.agents.set(session.header.id, agent)
    const cmd = env.commands.get('orchestrator')
    assert.ok(cmd)
    await cmd({ agent, rawInput: 'on glm', signal: new AbortController().signal })
    await new Promise(resolve => setImmediate(resolve))
    env.setOpenTurn(5)
    // Queue a combo switch, then switch to a real model mid-turn: `/off` and
    // model switches must win over the queued combo at the next pre-step.
    agent.model.select({ provider: ROUTE, model: 'orchestrator' })
    await new Promise(resolve => setImmediate(resolve))
    agent.model.select(planner)
    await new Promise(resolve => setImmediate(resolve))
    env.setOpenTurn(null)
    const preStep = env.listeners.get('agent/pre-step')?.[0]
    assert.ok(preStep)
    await preStep({ agent, messages: [], signal: new AbortController().signal }, async () => ({ kind: 'enter', messages: [] }))
    assert.equal(env.orchestrator.state(session).role, null)
    assert.equal(env.orchestrator.state(session).reason, 'off')
    assert.deepEqual(agent.model.current(), planner)
    assert.notEqual(agent.selectedHistory.at(-1)?.provider, ROUTE)
  } finally {
    await env.dispose()
  }
})

test('switching back to the active combo mid-turn cancels the queued switch', async () => {
  const env = await mountRealSessionOrchestrator({ combos: { glm: GLM_COMBO } })
  try {
    const session = env.ctx.sessions.create('s-combo-back' as never)
    const agent = makeFakeAgent(session, { provider: 'zai', model: 'glm-5.4' })
    env.agents.set(session.header.id, agent)
    const cmd = env.commands.get('orchestrator')
    assert.ok(cmd)
    await cmd({ agent, rawInput: 'on glm', signal: new AbortController().signal })
    await new Promise(resolve => setImmediate(resolve))
    env.setOpenTurn(5)
    agent.model.select({ provider: ROUTE, model: 'orchestrator' })
    await new Promise(resolve => setImmediate(resolve))
    agent.model.select({ provider: ROUTE, model: 'orchestrator-glm' })
    await new Promise(resolve => setImmediate(resolve))
    env.setOpenTurn(null)
    const preStep = env.listeners.get('agent/pre-step')?.[0]
    assert.ok(preStep)
    const next = async () => preStep({ agent, messages: [], signal: new AbortController().signal }, async () => ({ kind: 'enter', messages: [] }))
    await next()
    const status = await cmd({ agent, rawInput: 'status', signal: new AbortController().signal }) as { kind: string, text: string }
    assert.match(status.text, /combo: orchestrator-glm/)
    await next()
    const again = await cmd({ agent, rawInput: 'status', signal: new AbortController().signal }) as { kind: string, text: string }
    assert.match(again.text, /combo: orchestrator-glm/)
  } finally {
    await env.dispose()
  }
})

test('a restarted session keeps its virtual combo instead of falling back silently', async () => {
  const env = await mountRealSessionOrchestrator({ combos: { glm: GLM_COMBO } })
  try {
    const session = env.ctx.sessions.create('s-restart' as never)
    // A fresh plugin instance has no in-memory combo record; the session log
    // still carries the named virtual selection.
    const agent = makeFakeAgent(session, { provider: ROUTE, model: 'orchestrator-glm' })
    env.agents.set(session.header.id, agent)
    const preStep = env.listeners.get('agent/pre-step')?.[0]
    assert.ok(preStep)
    await preStep({ agent, messages: [], signal: new AbortController().signal }, async () => ({ kind: 'enter', messages: [] }))
    assert.deepEqual(agent.selectedHistory, [], 'no virtual rewrite to the default combo')
    const cmd = env.commands.get('orchestrator')
    assert.ok(cmd)
    const status = await cmd({ agent, rawInput: 'status', signal: new AbortController().signal }) as { kind: string, text: string }
    assert.match(status.text, /combo: orchestrator-glm/)
    const config = makeConfig({ combos: { glm: GLM_COMBO } })
    const adapter = new OrchestratorAdapter(env.ctx as never, config)
    await assert.rejects(() => adapter.resolveModel(ROUTE, 'orchestrator-Bad_Name'), /not configured/)
  } finally {
    await env.dispose()
  }
})

test('B1: a mid-turn combo switch is applied at turn-stopping while the turn is still open', async () => {
  const env = await mountRealSessionOrchestrator({ combos: { glm: GLM_COMBO } })
  try {
    const session = env.ctx.sessions.create('s-b1-mid-switch-stopping' as never)
    const agent = makeFakeAgent(session, { provider: 'zai', model: 'glm-5.4' })
    env.agents.set(session.header.id, agent)
    const cmd = env.commands.get('orchestrator')
    assert.ok(cmd)
    await cmd({ agent, rawInput: 'on', signal: new AbortController().signal })
    await new Promise(resolve => setImmediate(resolve))
    const before = roleRecordsOf(session).map(record => [record.data.role, record.data.reason])

    // Queue a switch to the named combo mid-turn. The switch is deferred until
    // the turn stops; `turn-stopping` fires before `turn/end` is appended, so
    // `hasOpenTurn` is still true and must NOT suppress the queued switch.
    env.setOpenTurn(5)
    agent.model.select({ provider: ROUTE, model: 'orchestrator-glm' })
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(roleRecordsOf(session).map(record => [record.data.role, record.data.reason]), before, 'switch deferred while the turn is open')

    const turnStopping = env.listeners.get('agent/turn-stopping')?.[0]
    assert.ok(turnStopping)
    turnStopping({ agent, signal: new AbortController().signal })
    const status = await cmd({ agent, rawInput: 'status', signal: new AbortController().signal }) as { kind: string, text: string }
    assert.match(status.text, /combo: orchestrator-glm/, 'queued combo switch applied at turn-stopping')
    const after = roleRecordsOf(session).map(record => [record.data.role, record.data.reason])
    assert.deepEqual(after, [...before, ['planner', 'done']], 'switch adds no off/activate record, only the normal completion')
  } finally {
    await env.dispose()
  }
})

test('B2: atStepStart routes the next user step with the combo switched during the turn', async () => {
  const env = await mountRealSessionOrchestrator({ combos: { glm: GLM_COMBO } })
  try {
    const session = env.ctx.sessions.create('s-b2-route-after-switch' as never)
    const agent = makeFakeAgent(session, { provider: 'zai', model: 'glm-5.4' })
    env.agents.set(session.header.id, agent)
    const cmd = env.commands.get('orchestrator')
    assert.ok(cmd)
    await cmd({ agent, rawInput: 'on', signal: new AbortController().signal })
    await new Promise(resolve => setImmediate(resolve))

    // Queue the combo switch mid-turn, then let it land at turn-stopping.
    env.setOpenTurn(5)
    agent.model.select({ provider: ROUTE, model: 'orchestrator-glm' })
    await new Promise(resolve => setImmediate(resolve))
    const turnStopping = env.listeners.get('agent/turn-stopping')?.[0]
    assert.ok(turnStopping)
    turnStopping({ agent, signal: new AbortController().signal })
    env.setOpenTurn(null)

    // The next user step's planner route must come from the NEW combo. Without
    // the fix, `values` was resolved before `switchCombo` and picked 'glm-5.4'.
    const preStep = env.listeners.get('agent/pre-step')?.[0]
    assert.ok(preStep)
    await preStep({ agent, messages: [userMsg('next')], signal: new AbortController().signal }, async () => ({ kind: 'enter', messages: [] }))
    session.append([['user/message', userMsg('next'), { surfaceOp: 'append' }]] as never)
    await new Promise(resolve => setImmediate(resolve))
    const status = await cmd({ agent, rawInput: 'status', signal: new AbortController().signal }) as { kind: string, text: string }
    assert.match(status.text, /combo: orchestrator-glm/)
    assert.equal(env.orchestrator.state(session).selection?.model, 'glm-plan', 'planner route from the switched combo')
  } finally {
    await env.dispose()
  }
})

test('B3: values() prefers the live current selection over a stale lastSelection', async () => {
  const env = await mountRealSessionOrchestrator({ combos: { glm: GLM_COMBO } })
  try {
    const session = env.ctx.sessions.create('s-b3-restart-current' as never)
    const agent = makeFakeAgent(session, { provider: 'zai', model: 'glm-5.4' })
    env.agents.set(session.header.id, agent)
    const cmd = env.commands.get('orchestrator')
    assert.ok(cmd)
    await cmd({ agent, rawInput: 'on glm', signal: new AbortController().signal })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(env.orchestrator.state(session).role, 'planner')
    assert.deepEqual(agent.model.current(), { provider: ROUTE, model: 'orchestrator-glm' })

    // Simulate a restarted active session: the in-memory combo record is gone
    // and `lastSelection` still points at the old default combo, while the live
    // model selection is the named combo. `values()` must use `current` first.
    const internal = env.orchestrator as unknown as {
      comboOfSession: WeakMap<object, string>,
      lastSelection: WeakMap<object, { provider: string, model: string }>,
    }
    internal.comboOfSession.delete(session)
    internal.lastSelection.set(session, { provider: ROUTE, model: 'orchestrator' })

    // `handoff` and `systemPrompt` resolve their routes via values(session, ..., current).
    // With the fix the live named combo's planner route wins over the stale
    // default combo recorded in lastSelection.
    const values = (env.orchestrator as unknown as {
      values: (session: unknown, model?: string, current?: unknown) => { planner: { model: string } }
    }).values(session, undefined, agent.model.current())
    assert.equal(values.planner.model, 'glm-plan', 'live selection wins over stale lastSelection')

    const status = await cmd({ agent, rawInput: 'status', signal: new AbortController().signal }) as { kind: string, text: string }
    assert.match(status.text, /combo: orchestrator-glm/)
  } finally {
    await env.dispose()
  }
})

test('off clears the combo so a later on re-activates cleanly', async () => {
  const env = await mountRealSessionOrchestrator({ combos: { glm: GLM_COMBO } })
  try {
    const session = env.ctx.sessions.create('s-off-on' as never)
    const agent = makeFakeAgent(session, { provider: 'zai', model: 'glm-5.4' })
    env.agents.set(session.header.id, agent)
    const cmd = env.commands.get('orchestrator')
    assert.ok(cmd)
    await cmd({ agent, rawInput: 'on glm', signal: new AbortController().signal })
    await new Promise(resolve => setImmediate(resolve))
    const off = await cmd({ agent, rawInput: 'off', signal: new AbortController().signal }) as { kind: string, text: string }
    assert.equal(off.kind, 'success')
    const status = await cmd({ agent, rawInput: 'status', signal: new AbortController().signal }) as { kind: string, text: string }
    assert.match(status.text, /Orchestrator is off\./)
    const again = await cmd({ agent, rawInput: 'on glm', signal: new AbortController().signal }) as { kind: string, text: string }
    assert.equal(again.kind, 'success')
    assert.equal(env.orchestrator.state(session).role, 'planner')
  } finally {
    await env.dispose()
  }
})

test('named combos: listModels, resolveModel and stream follow the selected combination', async () => {
  const env = await mountOrchestrator({
    config: {
      combos: {
        glm: GLM_COMBO,
        broken: { planner: { provider: 'g', model: 'x', effort: '' }, executor: { provider: '', model: '', effort: '' } },
      },
    },
  })
  try {
    const config = makeConfig({
      combos: {
        glm: GLM_COMBO,
        broken: { planner: { provider: 'g', model: 'x', effort: '' }, executor: { provider: '', model: '', effort: '' } },
      },
    })
    const adapter = new OrchestratorAdapter(env.ctx as never, config)
    assert.deepEqual((await adapter.listModels(ROUTE)).map(m => [m.id, m.name]), [
      ['orchestrator', 'Orchestrator'],
      ['orchestrator-glm', 'Orchestrator · glm'],
    ])
    const disabled = new OrchestratorAdapter(env.ctx as never, makeConfig({ enabled: false }))
    assert.deepEqual(await disabled.listModels(ROUTE), [])

    const resolved = await adapter.resolveModel(ROUTE, 'orchestrator-glm')
    assert.equal(resolved.name, 'Orchestrator · glm')
    assert.equal(resolved.id, 'orchestrator-glm')
    assert.deepEqual(env.streamCalls, [])
    const values = comboValues(config, 'orchestrator-glm')!
    const routes = Object.fromEntries((['planner', 'executor'] as const).map(role => [role, {
      provider: values[role].provider,
      model: values[role].model,
      reasoningEffort: values[role].effort,
    }]))
    const session = { header: { id: 's-glm', delegationDepth: 0 } }
    adapter.setRole(session as never, 'executor', routes)
    for await (const _ of adapter.stream({ provider: ROUTE, model: 'orchestrator-glm', sessionId: 's-glm', messages: [] } as never)) { /* drain */ }
    assert.equal(env.streamCalls.length, 1)
    assert.deepEqual(
      (({ provider, model, reasoningEffort }) => ({ provider, model, reasoningEffort }))(env.streamCalls[0] as never),
      { provider: 'g', model: 'glm-exec', reasoningEffort: 'low' },
    )
  } finally {
    await env.fiber.dispose()
  }
})

test('/orchestrator on <combo> selects the named virtual model, status shows the combo, unknown names are listed', async () => {
  const env = await mountRealSessionOrchestrator({ combos: { glm: GLM_COMBO } })
  try {
    const session = env.ctx.sessions.create('s-combo-cmd' as never)
    const agent = makeFakeAgent(session, { provider: 'zai', model: 'glm-5.4' })
    env.agents.set(session.header.id, agent)
    const cmd = env.commands.get('orchestrator')
    assert.ok(cmd)

    const bad = await cmd({ agent, rawInput: 'on nope', signal: new AbortController().signal }) as { kind: string, text: string }
    assert.equal(bad.kind, 'error')
    assert.match(bad.text, /Unknown combination.*orchestrator.*glm/)
    const onGlm = await cmd({ agent, rawInput: 'on glm', signal: new AbortController().signal }) as { kind: string, text: string }
    assert.equal(onGlm.kind, 'success')
    assert.match(onGlm.text, /orchestrator-glm/)
    assert.deepEqual(agent.selectedHistory, [{ provider: ROUTE, model: 'orchestrator-glm' }])
    assert.equal(env.orchestrator.state(session).role, 'planner')

    const status = await cmd({ agent, rawInput: 'status', signal: new AbortController().signal }) as { kind: string, text: string }
    assert.match(status.text, /combo: orchestrator-glm/)

    // Switching the combo while active: routes switch in place — no off/activate
    // churn, no extra records, and the original restore selection survives.
    const beforeSwitch = roleRecordsOf(session).length
    const restoreBefore = roleRecordsOf(session).at(-1)?.data.restore
    agent.model.select({ provider: ROUTE, model: 'orchestrator' })
    await new Promise(resolve => setImmediate(resolve))
    const records = roleRecordsOf(session).map(r => [r.data.reason, r.data.role])
    assert.equal(records.length, beforeSwitch)
    assert.deepEqual(roleRecordsOf(session).at(-1)?.data.restore, restoreBefore)
    const back = await cmd({ agent, rawInput: 'status', signal: new AbortController().signal }) as { kind: string, text: string }
    assert.match(back.text, /combo: orchestrator(\.|$)/)
  } finally {
    await env.dispose()
  }
})

test('pendingUserRole: user-turn pre-step defers ROLE_RECORD until user/message commits, with the record after the prompt', async () => {
  const env = await mountRealSessionOrchestrator()
  try {
    const { session, agent } = await activateReal(env, 's-flush-order')
    const before = roleRecordsOf(session).length
    const preStep = env.listeners.get('agent/pre-step')?.[0]
    assert.ok(preStep)
    await preStep(
      { agent, messages: [userMsg('next turn')], signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [] }),
    )
    assert.equal(roleRecordsOf(session).length, before, 'pre-step alone writes no ROLE_RECORD')

    // Append the user message on the session, then let the microtask flush.
    const appended = session.append([['user/message', userMsg('next turn'), { surfaceOp: 'append' }]] as never)
    const userSeq = Number(appended[0]?.seq)
    assert.ok(Number.isFinite(userSeq))
    await Promise.resolve()
    const records = roleRecordsOf(session)
    assert.equal(records.length, before + 1, 'one ROLE_RECORD written after flush')
    assert.ok(records.at(-1)!.seq > userSeq, 'the ROLE_RECORD seq follows the user/message seq')
    assert.equal(records.at(-1)!.data.reason, 'user')
    assert.equal(records.at(-1)!.data.role, 'planner')
  } finally {
    await env.dispose()
  }
})

test('pendingUserRole: steering flushes but other source kinds do not', async () => {
  const env = await mountRealSessionOrchestrator()
  try {
    const { session, agent } = await activateReal(env, 's-flush-kinds')
    const preStep = env.listeners.get('agent/pre-step')?.[0]
    assert.ok(preStep)

    // A non-user/steering source kind does not flush.
    await preStep(
      { agent, messages: [userMsg('next')], signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [] }),
    )
    const before = roleRecordsOf(session).length
    session.append([['user/message', userMsg('internal', 'compaction'), { surfaceOp: 'append' }]] as never)
    await Promise.resolve()
    assert.equal(roleRecordsOf(session).length, before, 'a non-user/steering message leaves the flush pending')

    // A steering message does flush.
    session.append([['user/message', userMsg('redirect', 'steering'), { surfaceOp: 'append' }]] as never)
    await Promise.resolve()
    assert.equal(roleRecordsOf(session).length, before + 1, 'steering commits the deferred role record')
  } finally {
    await env.dispose()
  }
})

test('pendingUserRole: turn-stopping, handoff and the next pre-step each flush a pending transition', async () => {
  for (const trigger of ['turn-stopping', 'handoff', 'pre-step'] as const) {
    const env = await mountRealSessionOrchestrator()
    try {
      const { session, agent } = await activateReal(env, `s-flush-${trigger}`)
      const preStep = env.listeners.get('agent/pre-step')?.[0]
      assert.ok(preStep)
      await preStep(
        { agent, messages: [userMsg('next')], signal: new AbortController().signal },
        async () => ({ kind: 'enter', messages: [] }),
      )
      const before = roleRecordsOf(session).length
      if (trigger === 'turn-stopping') {
        const hook = env.listeners.get('agent/turn-stopping')?.[0]
        assert.ok(hook)
        hook({ agent, signal: new AbortController().signal })
      } else if (trigger === 'handoff') {
        // The handoff tool flushes pendingUserRole before reading state.
        const handoff = env.tools.get('orchestrator_handoff')
        assert.ok(handoff)
        await handoff.execute({ plan: '# Plan\n\n## Steps\n1. Do the work' }, { agent })
      } else {
        await preStep(
          { agent, messages: [], signal: new AbortController().signal },
          async () => ({ kind: 'enter', messages: [] }),
        )
      }
      const after = roleRecordsOf(session)
      assert.ok(after.length > before, `${trigger} flushes the pending role record`)
      assert.equal(after[before]!.data.reason, 'user', 'the first new record is the flushed user-turn transition')
    } finally {
      await env.dispose()
    }
  }
})

test('pendingUserRole: aborted turn clears the pending transition without writing a record; off() clears it too', async () => {
  const env = await mountRealSessionOrchestrator()
  try {
    const { session, agent } = await activateReal(env, 's-flush-abort')
    const preStep = env.listeners.get('agent/pre-step')?.[0]
    assert.ok(preStep)
    await preStep(
      { agent, messages: [userMsg('next')], signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [] }),
    )
    const before = roleRecordsOf(session).length
    const hook = env.listeners.get('agent/turn-stopping')?.[0]
    assert.ok(hook)
    const aborted = new AbortController()
    aborted.abort()
    hook({ agent, signal: aborted.signal })
    assert.equal(roleRecordsOf(session).length, before, 'an aborted turn does not flush the deferred record')

    // A later normal user message must not resurrect the abandoned pending record.
    session.append([['user/message', userMsg('later'), { surfaceOp: 'append' }]] as never)
    await Promise.resolve()
    assert.equal(roleRecordsOf(session).length, before, 'pending was cleared on abort')

    // off() also clears a pending user role: queue one, then switch to a real model.
    await preStep(
      { agent, messages: [userMsg('next again')], signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [] }),
    )
    agent.model.select({ provider: 'zai', model: 'glm-5.4' })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(env.orchestrator.state(session).role, null)
    const afterOff = roleRecordsOf(session).length
    session.append([['user/message', userMsg('after off'), { surfaceOp: 'append' }]] as never)
    await Promise.resolve()
    assert.equal(roleRecordsOf(session).length, afterOff, 'no stale flush after off()')
  } finally {
    await env.dispose()
  }
})

test('deferForUser activation: user turn with no role records the deferred planner role and flushes with restore', async () => {
  const env = await mountRealSessionOrchestrator()
  try {
    const session = env.ctx.sessions.create('s-defer-activate' as never)
    const realRoute = { provider: 'zai', model: 'glm-5.4' }
    const agent = makeFakeAgent(session, realRoute)
    env.agents.set(session.header.id, agent)
    env.setOpenTurn(5)
    // Toggle on mid-turn: activation queues in pendingActivate, which makes
    // the next user pre-step activate even though the real route is selected.
    agent.model.select({ provider: ROUTE, model: 'orchestrator' })
    await new Promise(resolve => setImmediate(resolve))
    const before = roleRecordsOf(session).length
    const preStep = env.listeners.get('agent/pre-step')?.[0]
    assert.ok(preStep)
    // A first user turn with pendingActivate activates while deferring the
    // ROLE_RECORD until user/message lands.
    const decision = await preStep(
      { agent, messages: [userMsg('first')], signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [] }),
    ) as { kind: string, messages: unknown[] }
    assert.equal(decision.kind, 'enter')
    assert.equal(roleRecordsOf(session).length, before, 'activation is deferred')
    // The step may carry the planner's injected built-in skills; what must NOT
    // be here is a failure/notice message (stepRole is already planner).
    assert.equal(noticeMessages(decision.messages).length, 0, 'no failure notice expected')

    session.append([['user/message', userMsg('first'), { surfaceOp: 'append' }]] as never)
    await Promise.resolve()
    const state = env.orchestrator.state(session)
    assert.equal(state.role, 'planner')
    assert.equal(state.reason, 'activate')
    assert.deepEqual(state.restore, realRoute, 'restore is the route the loop replaced')
    const records = roleRecordsOf(session)
    assert.equal(records.at(-1)!.data.reason, 'activate')
  } finally {
    await env.dispose()
  }
})

test('atSelectionChanged: mid-turn virtual selection queues activation and selecting it again clears pendingOff', async () => {
  const env = await mountRealSessionOrchestrator()
  try {
    const session = env.ctx.sessions.create('s-mid-activate' as never)
    const realRoute = { provider: 'zai', model: 'glm-5.4' }
    const agent = makeFakeAgent(session, realRoute)
    env.agents.set(session.header.id, agent)
    env.setOpenTurn(5)
    const before = roleRecordsOf(session).length
    // Mid-turn toggle ON: no immediate activation (pendingActivate).
    agent.model.select({ provider: ROUTE, model: 'orchestrator' })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(roleRecordsOf(session).length, before)
    assert.equal(env.orchestrator.state(session).role, null)

    // Pre-step consumes pendingActivate; with deferForUser it stays deferred.
    const preStep = env.listeners.get('agent/pre-step')?.[0]
    assert.ok(preStep)
    const decision = await preStep(
      { agent, messages: [userMsg('activate')], signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [] }),
    ) as { kind: string, messages: Array<{ content: Array<{ text: string }> }> }
    assert.equal(decision.kind, 'enter')
    assert.equal(noticeMessages(decision.messages).length, 0, 'activation succeeded without a notice')
    session.append([['user/message', userMsg('activate'), { surfaceOp: 'append' }]] as never)
    await Promise.resolve()
    assert.equal(env.orchestrator.state(session).role, 'planner')

    // A manual model switch mid-turn queues pendingOff; selecting the virtual
    // route again clears it and keeps the loop active through the next pre-step.
    agent.model.select(realRoute)
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(env.orchestrator.state(session).role, 'planner', 'pendingOff does not close mid-turn')
    agent.model.select({ provider: ROUTE, model: 'orchestrator' })
    await new Promise(resolve => setImmediate(resolve))
    const preStep2 = await preStep(
      { agent, messages: [], signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [] }),
    ) as { kind: string, messages: unknown[] }
    assert.equal(preStep2.messages.length, 0)
    assert.equal(env.orchestrator.state(session).role, 'planner', 'pendingOff was cleared by the virtual selection')
    env.setOpenTurn(null)
  } finally {
    await env.dispose()
  }
})

test('atSelectionChanged: a non-virtual selection while inactive clears pendingActivate; legacy restore re-anchors at pre-step', async () => {
  const env = await mountRealSessionOrchestrator()
  try {
    // 1) pendingActivate is cleared by a non-virtual selection while role is null.
    const session = env.ctx.sessions.create('s-clear-activate' as never)
    const realRoute = { provider: 'zai', model: 'glm-5.4' }
    const agent = makeFakeAgent(session, realRoute)
    env.agents.set(session.header.id, agent)
    env.setOpenTurn(3)
    agent.model.select({ provider: ROUTE, model: 'orchestrator' }) // queue pendingActivate
    await new Promise(resolve => setImmediate(resolve))
    agent.model.select(realRoute) // non-virtual while inactive
    await new Promise(resolve => setImmediate(resolve))
    env.setOpenTurn(null)
    const preStep = env.listeners.get('agent/pre-step')?.[0]
    assert.ok(preStep)
    const countBefore = agent.selectedHistory.length
    await preStep(
      { agent, messages: [userMsg('next')], signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [] }),
    )
    assert.equal(agent.selectedHistory.length, countBefore, 'no virtual re-select: pendingActivate was cleared')
    assert.equal(env.orchestrator.state(session).role, null)

    // 2) A legacy log (restore === null) with the real route in the selection
    // re-anchors the virtual route at pre-step rather than closing the loop.
    const legacy = env.ctx.sessions.create('s-legacy' as never)
    const legacyAgent = makeFakeAgent(legacy, realRoute)
    env.agents.set(legacy.header.id, legacyAgent)
    // Activate through the virtual route so a planner record exists, then
    // emulate a legacy record by folding a restore-less activate record.
    legacyAgent.model.select({ provider: ROUTE, model: 'orchestrator' })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(env.orchestrator.state(legacy).role, 'planner')
    // A non-virtual selection equal to state.selection with restore=null is
    // re-anchored: re-select the virtual route and verify pre-step keeps active.
    legacyAgent.model.select({ provider: ROUTE, model: 'orchestrator' })
    await new Promise(resolve => setImmediate(resolve))
    await preStep(
      { agent: legacyAgent, messages: [userMsg('next')], signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [] }),
    )
    assert.equal(env.orchestrator.state(legacy).role, 'planner', 'legacy activation stays active')
  } finally {
    await env.dispose()
  }
})

test('turn-stopping: executor without queued steer becomes review with a steer message', async () => {
  const env = await mountRealSessionOrchestrator()
  try {
    const { session, agent } = await activateReal(env, 's-stop-review')
    const handoff = env.tools.get('orchestrator_handoff')
    assert.ok(handoff)
    await handoff.execute({ plan: '# Plan\n\n## Steps\n1. Do the work' }, { agent })
    assert.equal(env.orchestrator.state(session).role, 'executor')

    const hook = env.listeners.get('agent/turn-stopping')?.[0]
    assert.ok(hook)
    hook({ agent, signal: new AbortController().signal })
    const state = env.orchestrator.state(session)
    assert.equal(state.role, 'planner')
    assert.equal(state.reason, 'review')
    assert.ok(agent.steered.length > 0, 'a review steer was queued')
  } finally {
    await env.dispose()
  }
})

test('turn-stopping: a queued nextStep prevents the executor-to-review transition', async () => {
  const env = await mountRealSessionOrchestrator()
  try {
    const { session, agent } = await activateReal(env, 's-stop-steer')
    const handoff = env.tools.get('orchestrator_handoff')
    assert.ok(handoff)
    await handoff.execute({ plan: '# Plan\n\n## Steps\n1. Do the work' }, { agent })
    agent.inbox.nextStep.push({ kind: 'steer' })
    const hook = env.listeners.get('agent/turn-stopping')?.[0]
    assert.ok(hook)
    hook({ agent, signal: new AbortController().signal })
    assert.equal(env.orchestrator.state(session).role, 'executor', 'the queued steer wins')
    assert.equal(env.orchestrator.state(session).reason, 'handoff')
  } finally {
    await env.dispose()
  }
})

test('turn-stopping: pendingOff closes the loop without a done record', async () => {
  const env = await mountRealSessionOrchestrator()
  try {
    const { session, agent } = await activateReal(env, 's-stop-off')
    // Queue pendingOff through a mid-turn selection back to the real route.
    env.setOpenTurn(10)
    agent.model.select({ provider: 'zai', model: 'glm-5.4' })
    await new Promise(resolve => setImmediate(resolve))
    env.setOpenTurn(null)
    const before = roleRecordsOf(session).length
    const hook = env.listeners.get('agent/turn-stopping')?.[0]
    assert.ok(hook)
    hook({ agent, signal: new AbortController().signal })
    assert.equal(env.orchestrator.state(session).role, null)
    assert.equal(env.orchestrator.state(session).reason, 'off')
    assert.equal(roleRecordsOf(session).at(-1)!.data.reason, 'off')
    assert.ok(!roleRecordsOf(session).slice(before).some(r => r.data.reason === 'done'))
  } finally {
    await env.dispose()
  }
})

test('turn-stopping: aborted planner/review with a plan writes done with abortedSummary; aborted without a plan does not', async () => {
  const env = await mountRealSessionOrchestrator()
  try {
    // With a plan and review reason, an aborted turn closes with a done card.
    const { session, agent } = await activateReal(env, 's-stop-abort-plan')
    const handoff = env.tools.get('orchestrator_handoff')
    assert.ok(handoff)
    await handoff.execute({ plan: '# Plan\n\n## Steps\n1. Do it' }, { agent })
    const hook = env.listeners.get('agent/turn-stopping')?.[0]
    assert.ok(hook)
    hook({ agent, signal: new AbortController().signal }) // executor → review
    assert.equal(env.orchestrator.state(session).reason, 'review')
    const aborted = new AbortController()
    aborted.abort()
    hook({ agent, signal: aborted.signal })
    const done = roleRecordsOf(session).filter(r => r.data.reason === 'done')
    assert.equal(done.length, 1)
    assert.ok(done[0]!.data.summary && /中断|aborted/i.test(done[0]!.data.summary))

    // Without a plan (pure direct answer), an aborted turn writes no done.
    const plain = await activateReal(env, 's-stop-abort-direct')
    const before = roleRecordsOf(plain.session).length
    const aborted2 = new AbortController()
    aborted2.abort()
    hook({ agent: plain.agent, signal: aborted2.signal })
    assert.equal(roleRecordsOf(plain.session).length, before)
  } finally {
    await env.dispose()
  }
})

test('direct done: a planned turn closes with done but without the direct flag', async () => {
  const env = await mountRealSessionOrchestrator()
  try {
    const { session, agent } = await activateReal(env, 's-planned-done')
    const handoff = env.tools.get('orchestrator_handoff')
    assert.ok(handoff)
    await handoff.execute({ plan: '# Plan\n\n## Steps\n1. Do it' }, { agent })
    const hook = env.listeners.get('agent/turn-stopping')?.[0]
    assert.ok(hook)
    hook({ agent, signal: new AbortController().signal }) // → review
    // Mark the plan finished so the 0.5.2 stop guard sees a completed plan and
    // lets the round close: this test is about the `direct` flag, not the guard.
    finishPlanTodos(session)
    hook({ agent, signal: new AbortController().signal }) // review → done
    const done = roleRecordsOf(session).filter(r => r.data.reason === 'done')
    assert.equal(done.length, 1)
    assert.equal(done[0]!.data.direct, undefined, 'a planned loop is not a direct answer')
  } finally {
    await env.dispose()
  }
})

// ---- 0.5.2 stop guards ----------------------------------------------------

/** Append one planner assistant message: the step text the guards read. */
function plannerSays(session: { append: (...args: never[]) => unknown }, text: string): void {
  const append = session.append as unknown as (inputs: unknown) => unknown
  append.call(session, [['assistant/message', { message: { role: 'assistant', content: [{ type: 'text', text }] } }, { surfaceOp: 'append' }]])
}

/** Put the loop into the review phase through the public turn-stopping path. */
async function toReview(env: Awaited<ReturnType<typeof mountRealSessionOrchestrator>>, agent: { steer: (m: unknown) => void }) {
  const hook = env.listeners.get('agent/turn-stopping')?.[0]
  assert.ok(hook)
  hook({ agent, signal: new AbortController().signal })
}

async function planAndReview(env: Awaited<ReturnType<typeof mountRealSessionOrchestrator>>, agent: { steer: (m: unknown) => void }, plan = '# Plan\n\n## Steps\n1. Do it\n2. Verify it') {
  const handoff = env.tools.get('orchestrator_handoff')
  assert.ok(handoff)
  await handoff.execute({ plan }, { agent })
  await toReview(env, agent) // executor done → review
}

const lastSteer = (agent: { steered: unknown[] }): string =>
  JSON.stringify(agent.steered.at(-1) ?? '')

/** The loop's own notices in a pre-step decision (skill injections are not notices). */
function noticeMessages(messages: readonly unknown[]): unknown[] {
  return messages.filter(m => (m as { source?: { kind?: string } }).source?.kind === 'dsh-orchestrator')
}

test('stop guard: a review reply with neither handoff nor delivery resumes the executor once', async () => {
  const env = await mountRealSessionOrchestrator()
  try {
    const { session, agent } = await activateReal(env, 's-guard-resume')
    await planAndReview(env, agent)
    assert.equal(env.orchestrator.state(session).reason, 'review')

    // The exact phrasing that used to end the round mid-plan.
    plannerSays(session, '审查通过，继续执行。')
    const hook = env.listeners.get('agent/turn-stopping')?.[0]
    assert.ok(hook)
    hook({ agent, signal: new AbortController().signal })

    const state = env.orchestrator.state(session)
    assert.equal(state.role, 'executor', 'the loop resumes instead of closing')
    assert.equal(state.reason, 'handoff')
    assert.match(lastSteer(agent), /Resume notice/)
    assert.equal(roleRecordsOf(session).filter(r => r.data.reason === 'done').length, 0, 'no done was written')

    // Still unfinished on the next review → the guard does not loop forever.
    await toReview(env, agent)
    plannerSays(session, '审查通过，继续执行。')
    hook({ agent, signal: new AbortController().signal })
    const after = roleRecordsOf(session).filter(r => r.data.reason === 'done')
    assert.equal(after.length, 1, 'only one automatic resume per turn')
    assert.equal(env.orchestrator.state(session).reason, 'done')
  } finally {
    await env.dispose()
  }
})

test('stop guard: an explicit delivery, or a completed plan, closes the round', async () => {
  for (const variant of ['delivery-text', 'all-todos'] as const) {
    const env = await mountRealSessionOrchestrator()
    try {
      const { session, agent } = await activateReal(env, `s-guard-done-${variant}`)
      await planAndReview(env, agent)
      if (variant === 'delivery-text') plannerSays(session, '已完成全部验证，测试全绿。')
      else finishPlanTodos(session)
      const hook = env.listeners.get('agent/turn-stopping')?.[0]
      assert.ok(hook)
      hook({ agent, signal: new AbortController().signal })
      const state = env.orchestrator.state(session)
      assert.equal(state.reason, 'done', `${variant} must close the round`)
      assert.equal(roleRecordsOf(session).filter(r => r.data.reason === 'done').length, 1)
    } finally {
      await env.dispose()
    }
  }
})

test('stop guard: questions written into the reply body are sent back to the planner', async () => {
  const env = await mountRealSessionOrchestrator()
  try {
    const { session, agent } = await activateReal(env, 's-guard-questions')
    await planAndReview(env, agent)
    plannerSays(session, '❓ **Q1** - **Scope**: which files?\n\n➡️ all of them')
    const hook = env.listeners.get('agent/turn-stopping')?.[0]
    assert.ok(hook)
    hook({ agent, signal: new AbortController().signal })

    const state = env.orchestrator.state(session)
    assert.equal(state.role, 'planner', 'the planner is asked to re-ask, not closed')
    assert.equal(state.reason, 'review', 'the reason is preserved')
    assert.match(lastSteer(agent), /ask_user_question/)
    assert.equal(roleRecordsOf(session).filter(r => r.data.reason === 'done').length, 0)

    // A real ask in the step means the prose is fine and the round may close.
    ;(session.append as unknown as (inputs: unknown) => unknown)([['tool/call', { turn: 1, step: 1, name: 'ask_user_question', callId: 'q1' }]])
    finishPlanTodos(session)
    plannerSays(session, '❓ **Q1** - already asked through the tool.')
    hook({ agent, signal: new AbortController().signal })
    assert.equal(env.orchestrator.state(session).reason, 'done', 'a real ask is not intercepted')
  } finally {
    await env.dispose()
  }
})

test('stop guard: exhausted review rounds close the round instead of resuming', async () => {
  const env = await mountRealSessionOrchestrator({ maxReviewRounds: 1 })
  try {
    const { session, agent } = await activateReal(env, 's-guard-exhausted')
    await planAndReview(env, agent)
    // Spend the only review round with a genuine send-back.
    const handoff = env.tools.get('orchestrator_handoff')
    assert.ok(handoff)
    await handoff.execute({ plan: '# Plan\n\n## Steps\n1. Do it\n2. Verify it', notes: 'step 2 is missing' }, { agent })
    assert.equal(env.orchestrator.state(session).reviewRound, 1)
    await toReview(env, agent)

    plannerSays(session, '审查通过，继续执行。')
    const hook = env.listeners.get('agent/turn-stopping')?.[0]
    assert.ok(hook)
    hook({ agent, signal: new AbortController().signal })
    assert.equal(env.orchestrator.state(session).reason, 'done', 'no rounds left to resume into')
  } finally {
    await env.dispose()
  }
})

/**
 * Drive a loop to `rounds` completed review rounds, then report whether one
 * more handoff is accepted. Every round is spent with a genuine send-back, so
 * `reviewRound` advances exactly once per round.
 */
async function handoffAcceptedAt(sessionId: string, rounds: number): Promise<{ accepted: boolean, message: string }> {
  const env = await mountRealSessionOrchestrator({ maxReviewRounds: 25 })
  try {
    const { agent } = await activateReal(env, sessionId)
    await planAndReview(env, agent)
    const handoff = env.tools.get('orchestrator_handoff')
    assert.ok(handoff)
    for (let i = 0; i < rounds; i += 1) {
      await handoff.execute({ plan: '# Plan\n\n## Steps\n1. Do it', notes: `round ${i + 1} short` }, { agent })
      await toReview(env, agent)
    }
    try {
      await handoff.execute({ plan: '# Plan\n\n## Steps\n1. Do it', notes: 'one more' }, { agent })
      return { accepted: true, message: '' }
    } catch (error: unknown) {
      return { accepted: false, message: error instanceof Error ? error.message : String(error) }
    }
  } finally {
    await env.dispose()
  }
}

test('review rounds: the 0.6.0 default is 10 and the hard ceiling clamps 25 to 20', async () => {
  // The configured 25 proves the clamp: without `limit(.., 1, 20)` the 20th
  // round would be accepted and the 25th would be the first rejection.
  const at19 = await handoffAcceptedAt('s-rounds-19', 19)
  assert.equal(at19.accepted, true, `round 19 must still accept a handoff; got ${at19.message}`)

  const at20 = await handoffAcceptedAt('s-rounds-20', 20)
  assert.equal(at20.accepted, false, 'round 20 must be rejected: the ceiling is 20')
  assert.equal(at20.message, 'review rounds exhausted (20); report the outcome to the user')
})

test('goal round enters as a planner turn after the guard stood down', async () => {
  const env = await mountRealSessionOrchestrator()
  try {
    env.ctx.provide('goals', { get: () => ({ phase: 'active', activation: 'armed' }) } as never)
    const { session, agent } = await activateReal(env, 's-goal-round-planner')
    const previousPlan = '# PREVIOUS PLAN\n\n## Steps\n1. Ship it'
    await planAndReview(env, agent, previousPlan)

    // 1. The planner ends the review round with a bare reply. The guard must
    //    stand down (the driver owns continuation) WITHOUT writing `done`:
    //    a `done` here leaves role=planner and the plan in place
    //    (projection.ts:579-581) while closing the card, so the goal round
    //    that follows would run as a read-only planner.
    plannerSays(session, '审查通过，继续执行。')
    const hook = env.listeners.get('agent/turn-stopping')?.[0]
    assert.ok(hook)
    hook({ agent, signal: new AbortController().signal })

    const afterStop = env.orchestrator.state(session)
    assert.notEqual(afterStop.reason, 'done', 'the guard must not close the round when the driver owns continuation')
    assert.equal(afterStop.reason, 'review', 'the reason stays review so the round is still open')
    assert.notEqual(afterStop.activeCard, null, 'the phase card stays open for the incoming goal round')
    assert.equal(afterStop.role, 'planner')
    assert.equal(roleRecordsOf(session).filter(r => r.data.reason === 'done').length, 0, 'no done was written')

    // 1b. What the goal round's step 1 actually runs with. The host assembles
    //     the system prompt BEFORE `agent/pre-step` and never recomputes it, so
    //     rendering here (before `preStep` runs) is the real step-1 text: the
    //     previous round's REVIEW prompt, still carrying its plan.
    const stepOne = env.roleSectionText(agent)
    assert.match(stepOne, /## Current plan/, 'step 1 reopens the previous plan')
    assert.ok(stepOne.includes(previousPlan), 'step 1 renders the previous plan text')
    assert.doesNotMatch(stepOne, /## Requirement audit \(first pass\)/, 'step 1 is not the first pass')

    // 2. The driver then follows up with a goal-round message. It must be
    //    admitted as a planner turn (a fresh user turn), not silently dropped:
    //    `atStepStart` only recorded `source.kind === 'user'` before 0.6.0.
    const preStep = env.listeners.get('agent/pre-step')?.[0]
    assert.ok(preStep)
    const before = roleRecordsOf(session).length
    const goalMessage = {
      id: 'goal-round-1',
      source: { kind: 'goal', goalId: 'g1', revision: 1, round: 1 },
      content: [{ type: 'text', text: 'Continue working toward the objective.' }],
    }
    const decision = await preStep(
      { agent, messages: [goalMessage], signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [] }),
    ) as { kind: string }
    assert.equal(decision.kind, 'enter')

    // The role record is deferred until the message lands on the log, exactly
    // as for a user turn, so the planner card is anchored below the prompt.
    ;(session.append as unknown as (inputs: unknown) => unknown)([[
      'user/message',
      { id: 'goal-round-1', source: { kind: 'goal', goalId: 'g1', revision: 1, round: 1 }, content: [{ type: 'text', text: 'Continue working toward the objective.' }] },
      { surfaceOp: 'append' },
    ]])
    await new Promise(resolve => setImmediate(resolve))

    const added = roleRecordsOf(session).slice(before)
    assert.equal(added.length, 1, 'the goal round starts exactly one planner turn')
    assert.equal(added[0].data.role, 'planner')
    assert.equal(added[0].data.reason, 'user')
    assert.notEqual(env.orchestrator.state(session).activeCard, null, 'the planner card is open for the goal round')

    // 3. From step 2 the same goal round plans afresh: the committed user turn
    //    drops the plan (plan null, reviewRound 0), so the assembled prompt
    //    flips to the first-pass audit with no trace of the previous plan.
    const stepTwo = env.roleSectionText(agent)
    assert.match(stepTwo, /## Requirement audit \(first pass\)/, 'step 2 is a first pass')
    assert.ok(!stepTwo.includes(previousPlan), 'step 2 no longer carries the previous plan')
    assert.doesNotMatch(stepTwo, /## Current plan/)
  } finally {
    await env.dispose()
  }
})

test('stop guard: an armed goal hands continuation to the goal-round-driver; every other goal leaves the guard in charge', async () => {
  // `active` + `armed` is the one pair the dsh goal-round-driver continues on
  // its own (`agent/status → idle` → `agent.followup`). The guard must stay out
  // so the same round is not driven twice.
  {
    const env = await mountRealSessionOrchestrator()
    try {
      env.ctx.provide('goals', { get: () => ({ phase: 'active', activation: 'armed' }) } as never)
      const { session, agent } = await activateReal(env, 's-guard-goal-armed')
      await planAndReview(env, agent)
      plannerSays(session, '已完成全部验证。')
      const steerCount = agent.steered.length
      const hook = env.listeners.get('agent/turn-stopping')?.[0]
      assert.ok(hook)
      hook({ agent, signal: new AbortController().signal })
      const state = env.orchestrator.state(session)
      // NOT `done`: closing here would clear activeCard while leaving
      // role/plan in place, so the driver's next goal round would run as a
      // read-only planner (B1). The round stays open; the goal-round test
      // below covers what happens when that round arrives.
      assert.equal(state.reason, 'review', 'the round stays open for the incoming goal round')
      assert.equal(state.role, 'planner')
      assert.notEqual(state.activeCard, null, 'the phase card stays open')
      assert.equal(roleRecordsOf(session).filter(r => r.data.reason === 'done').length, 0, 'no done was written')
      assert.equal(agent.steered.length, steerCount, 'the guard must not steer when the driver owns continuation')
    } finally {
      await env.dispose()
    }
  }

  // `active` + `disarmed`: no driver will continue it, so the guard keeps its
  // 0.5.2 role — even past delivery wording.
  {
    const env = await mountRealSessionOrchestrator()
    try {
      env.ctx.provide('goals', { get: () => ({ phase: 'active', activation: 'disarmed' }) } as never)
      const { session, agent } = await activateReal(env, 's-guard-goal-disarmed')
      await planAndReview(env, agent)
      plannerSays(session, '已完成全部验证。')
      const hook = env.listeners.get('agent/turn-stopping')?.[0]
      assert.ok(hook)
      hook({ agent, signal: new AbortController().signal })
      const state = env.orchestrator.state(session)
      assert.equal(state.reason, 'handoff', 'a disarmed active goal must still be resumed by the guard')
      assert.equal(state.role, 'executor')
      assert.match(lastSteer(agent), /Resume notice/)
    } finally {
      await env.dispose()
    }
  }

  // Phase-only views (pre-0.6.0 callers, and a goal service that predates
  // activation) are not the driver's job: only `active` outranks the wording.
  for (const [phase, expectDone] of [['active', false], ['complete', true], ['paused', true]] as const) {
    const env = await mountRealSessionOrchestrator()
    try {
      env.ctx.provide('goals', { get: () => ({ phase }) } as never)
      const { session, agent } = await activateReal(env, `s-guard-goal-${phase}`)
      await planAndReview(env, agent)
      plannerSays(session, '已完成全部验证。')
      const hook = env.listeners.get('agent/turn-stopping')?.[0]
      assert.ok(hook)
      hook({ agent, signal: new AbortController().signal })
      const state = env.orchestrator.state(session)
      if (expectDone) assert.equal(state.reason, 'done', `goal ${phase} must allow closing`)
      else assert.equal(state.reason, 'handoff', `goal ${phase} must keep the loop open`)
    } finally {
      await env.dispose()
    }
  }

  // No goal service at all must not throw and must fall back to plan-only rules.
  const env = await mountRealSessionOrchestrator()
  try {
    const { session, agent } = await activateReal(env, 's-guard-goal-absent')
    await planAndReview(env, agent)
    plannerSays(session, '已完成全部验证。')
    const hook = env.listeners.get('agent/turn-stopping')?.[0]
    assert.ok(hook)
    hook({ agent, signal: new AbortController().signal })
    assert.equal(env.orchestrator.state(session).reason, 'done')
  } finally {
    await env.dispose()
  }
})

test('planner skill injection: user mention loads user-only skills, transitive dependencies, deduplicates decision.messages, and skips executor steps', async () => {
  // Deliberately NOT the built-in names: a bundled name is always read from the
  // package (0.5.2), so these fixtures must use names only the service serves.
  const skillBodies = new Map([
    ['alpha-skill', {
      name: 'alpha-skill',
      description: 'Interview',
      invocation: { modelInvocable: false, userInvocable: true },
      source: 'user-agents',
      provider: 'filesystem',
      resourceBase: { kind: 'directory', path: '/tmp/skills/alpha-skill' },
      content: 'Call the Skill tool with "gamma-skill".',
    }],
    ['beta-skill', {
      name: 'beta-skill',
      description: 'Wayfinding',
      invocation: { modelInvocable: false, userInvocable: true },
      source: 'user-agents',
      provider: 'filesystem',
      content: [
        'Chart the map.',
        'Call the Skill tool twice, for "gamma-skill" and "delta-skill".',
        'Resolved by a subagent that calls the Skill tool with "epsilon-skill".',
        'Or by calling the Skill tool with "prototype".',
      ].join('\n'),
    }],
    ['gamma-skill', {
      name: 'gamma-skill',
      description: 'Grilling',
      invocation: { modelInvocable: true, userInvocable: true },
      source: 'user-agents',
      provider: 'filesystem',
      content: 'Model-invocable grilling.',
    }],
    ['delta-skill', {
      name: 'delta-skill',
      description: 'Domain modeling',
      invocation: { modelInvocable: true, userInvocable: true },
      source: 'user-agents',
      provider: 'filesystem',
      content: 'Build the domain model.',
    }],
  ])
  const env = await mountRealSessionOrchestrator({}, {
    workingDirectory: { ensure: async () => '/tmp/work' },
    skills: {
      list: async () => [...skillBodies.values()],
      get: async (name: string) => skillBodies.get(name),
    },
  })
  try {
    const { session, agent } = await activateReal(env, 's-skill-mention')
    const preStep = env.listeners.get('agent/pre-step')?.[0]
    assert.ok(preStep)

    // 1. A user message mentioning "alpha-skill" and "beta-skill" injects both plus
    //    their transitive deps (gamma-skill, delta-skill), skipping the uninstalled
    //    epsilon-skill. The five package built-ins follow, since the plan is null.
    const d1 = await preStep(
      { agent, messages: [userMsg('用 alpha-skill 和 beta-skill 审一下')], signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [] }),
    ) as { kind: string, messages: Array<{ source: { kind: string, name?: string, form?: string }, content: Array<{ text: string }> }> }
    assert.equal(d1.kind, 'enter')
    const mentioned = d1.messages.filter(m => (m.source.name ?? '').endsWith('-skill'))
    assert.deepEqual(
      mentioned.map(m => [m.source.kind, m.source.name, m.source.form]),
      [
        // The two mentioned skills first, then the transitive deps they pulled in.
        ['skill-invocation', 'alpha-skill', 'instructions'],
        ['skill-invocation', 'beta-skill', 'instructions'],
        ['skill-invocation', 'gamma-skill', 'instructions'],
        ['skill-invocation', 'delta-skill', 'instructions'],
      ],
    )
    for (const m of mentioned) {
      assert.match(m.content[0]!.text, new RegExp(`<skill_content name="${m.source.name}">`), m.source.name)
    }
    assert.match(mentioned[0]!.content[0]!.text, /Call the Skill tool with "gamma-skill"/, 'alpha-skill body')
    // The package built-ins still ride along on a plan-less first pass.
    assert.deepEqual(
      d1.messages.filter(m => !(m.source.name ?? '').endsWith('-skill')).map(m => m.source.name),
      ['grill-me', 'grill-with-docs', 'grilling', 'domain-modeling', 'wayfinder'],
    )

    // 2. When decision.messages already carries alpha-skill (e.g. a slash gesture),
    //    it is not duplicated and its dep gamma-skill is not re-injected.
    const d2 = await preStep(
      { agent, messages: [userMsg('/alpha-skill 审一下')], signal: new AbortController().signal },
      async () => ({
        kind: 'enter',
        messages: [{
          source: { kind: 'skill-invocation', name: 'alpha-skill', form: 'instructions' },
          content: [{ type: 'text', text: '<skill_content name="alpha-skill">\nCall the Skill tool with "gamma-skill".\n</skill_content>' }],
        }],
      }),
    ) as { kind: string, messages: Array<{ source: { kind: string, name?: string } }> }
    // `d2.messages` starts with the preset skill-invocation (a slash gesture the
    // host already injected), so drop exactly that one and check the tail.
    const appended = d2.messages.slice(1).map(m => m.source.name ?? '').filter(Boolean)
    assert.equal(appended.filter(n => n === 'alpha-skill').length, 0, 'alpha-skill is already present, not re-injected')
    assert.equal(new Set(appended).size, appended.length, 'no duplicate injection')

    // 3. Flush user role and hand off; the executor step must NOT inject planner skills.
    session.append([['user/message', userMsg('用 alpha-skill 和 beta-skill 审一下'), { surfaceOp: 'append' }]] as never)
    await Promise.resolve()
    const handoff = env.tools.get('orchestrator_handoff')
    assert.ok(handoff)
    await handoff.execute({ plan: '# Plan\n\n## Steps\n1. Work' }, { agent })
    assert.equal(env.orchestrator.state(session).role, 'executor')
    const dExec = await preStep(
      { agent, messages: [userMsg('用 alpha-skill 继续', 'steering')], signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [] }),
    ) as { kind: string, messages: Array<{ source: { kind: string, name?: string } }> }
    assert.equal(dExec.messages.filter(m => (m.source.name ?? '').endsWith('-skill')).length, 0, 'no user skills for the executor')
  } finally {
    await env.dispose()
  }
})

test('planner skill injection: cyclic dependencies terminate cleanly and inject each skill once', async () => {
  const cyclic = new Map([
    ['alpha-skill', {
      name: 'alpha-skill',
      description: 'Alpha',
      invocation: { modelInvocable: false, userInvocable: true },
      source: 'user-agents',
      provider: 'filesystem',
      content: 'Call the Skill tool with "beta-skill".',
    }],
    ['beta-skill', {
      name: 'beta-skill',
      description: 'Beta',
      invocation: { modelInvocable: true, userInvocable: true },
      source: 'user-agents',
      provider: 'filesystem',
      content: 'Call the Skill tool with "alpha-skill".',
    }],
  ])
  const env = await mountRealSessionOrchestrator({}, {
    skills: {
      list: async () => [...cyclic.values()],
      get: async (name: string) => cyclic.get(name),
    },
  })
  try {
    const { agent } = await activateReal(env, 's-skill-cycle')
    const preStep = env.listeners.get('agent/pre-step')?.[0]
    assert.ok(preStep)
    const d = await preStep(
      { agent, messages: [userMsg('用 alpha-skill 跑一下')], signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [] }),
    ) as { kind: string, messages: Array<{ source: { kind: string, name?: string } }> }
    // The plan is still null, so the five package built-ins ride along; the
    // cycle itself must terminate with each fixture injected exactly once.
    assert.deepEqual(
      d.messages.filter(m => (m.source.name ?? '').endsWith('-skill')).map(m => [m.source.kind, m.source.name]),
      [
        ['skill-invocation', 'alpha-skill'],
        ['skill-invocation', 'beta-skill'],
      ],
    )
    assert.deepEqual(
      d.messages.filter(m => !(m.source.name ?? '').endsWith('-skill')).map(m => m.source.name),
      ['grill-me', 'grill-with-docs', 'grilling', 'domain-modeling', 'wayfinder'],
    )
  } finally {
    await env.dispose()
  }
})

test('planner skill injection: plannerSkills injects on fresh user message and skips once visible on session surface', async () => {
  // A configured planner skill is a USER skill name: never a built-in, which
  // would be read from the package instead of the service.
  const zetaSkill = {
    name: 'zeta-skill',
    description: 'Wayfinding',
    invocation: { modelInvocable: false, userInvocable: true },
    source: 'user-agents',
    provider: 'filesystem',
    content: 'Zeta instructions',
  }
  const env = await mountRealSessionOrchestrator(
    { plannerSkills: ['zeta-skill'] },
    {
      skills: {
        list: async () => [zetaSkill],
        get: async (name: string) => (name === 'zeta-skill' ? zetaSkill : undefined),
      },
    },
  )
  try {
    const { session, agent } = await activateReal(env, 's-skill-configured')
    const preStep = env.listeners.get('agent/pre-step')?.[0]
    assert.ok(preStep)

    const configured = (d: { messages: Array<{ source: { kind: string, name?: string } }> }) =>
      d.messages.filter(m => m.source.name === 'zeta-skill').map(m => m.source.kind)
    const d1 = await preStep(
      { agent, messages: [userMsg('hello')], signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [] }),
    ) as { kind: string, messages: Array<{ source: { kind: string, name?: string } }> }
    assert.deepEqual(configured(d1), ['skill-invocation'], 'the configured skill is injected')

    // `visibleSkillInvocationsIn` reads appended skill-invocation messages off
    // the session surface; this harness's fake session does expose them, so the
    // second call sees the entry as already visible and skips it.
    session.append([['user/message', {
      source: { kind: 'skill-invocation', name: 'zeta-skill', form: 'instructions' },
      content: [{ type: 'text', text: '<skill_content name="zeta-skill">...</skill_content>' }],
    }, { surfaceOp: 'append' }]] as never)
    const d2 = await preStep(
      { agent, messages: [userMsg('next')], signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [] }),
    ) as { kind: string, messages: Array<{ source: { kind: string, name?: string } }> }
    // Once the skill-invocation is visible on the session surface the
    // configured entry is NOT injected again (the plan-less built-ins still are).
    assert.deepEqual(configured(d2), [], 'skipped once visible on the session surface')
  } finally {
    await env.dispose()
  }
})

test('planner skill injection: skills.list errors degrade gracefully without blocking the step or emitting error notices', async () => {
  const env = await mountRealSessionOrchestrator({}, {
    skills: {
      list: async () => { throw new Error('disk offline') },
      get: async () => undefined,
    },
  })
  try {
    const { agent } = await activateReal(env, 's-skill-error')
    const preStep = env.listeners.get('agent/pre-step')?.[0]
    assert.ok(preStep)
    const d = await preStep(
      { agent, messages: [userMsg('用 grill me 审一下')], signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [] }),
    ) as { kind: string, messages: unknown[] }
    assert.equal(d.kind, 'enter')
    assert.equal(d.messages.length, 0)
  } finally {
    await env.dispose()
  }
})

test('bundled skills are never registered with the skills service (0.5.2: invisible to the user)', async () => {
  const registered: unknown[] = []
  const env = await mountRealSessionOrchestrator({}, {
    skills: {
      register: (skill: unknown) => { registered.push(skill); return () => {} },
      list: async () => [],
      get: async () => undefined,
    },
  })
  try {
    // Registration used to happen synchronously inside ctx.plugin(); nothing
    // must land there any more, so the loop's own skills stay out of `/skill`.
    assert.equal(registered.length, 0, `no bundled skill may be registered, got: ${JSON.stringify(registered)}`)
    const logger = (env.ctx as unknown as { logger?: { buffer?: Array<{ type: string, args: unknown[] }> } }).logger
    const buffered = logger?.buffer ?? []
    assert.ok(
      !buffered.some(m => String(m.args[0]).includes('bundled skills')),
      `no bundled-skills log line expected, got: ${JSON.stringify(buffered.map(m => [m.type, ...m.args.map(String)]))}`,
    )
  } finally {
    await env.dispose()
  }
})

test('bundled skills: without a skills service the plugin mounts cleanly and still injects the built-ins from the package', async () => {
  const env = await mountRealSessionOrchestrator({}, {})
  try {
    const { session, agent } = await activateReal(env, 's-no-skills')
    const preStep = env.listeners.get('agent/pre-step')?.[0]
    assert.ok(preStep)
    session.append([['user/message', userMsg('帮我实现登录页'), { surfaceOp: 'append' }]] as never)
    await Promise.resolve()
    const d = await preStep(
      { agent, messages: [userMsg('帮我实现登录页')], signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [] }),
    ) as { kind: string, messages: Array<{ source: { kind: string, name?: string } }> }
    assert.equal(d.kind, 'enter')
    // The five planner audit skills come straight from the package, no service needed.
    assert.deepEqual(
      d.messages.map(m => [m.source.kind, m.source.name]),
      [
        ['skill-invocation', 'grill-me'],
        ['skill-invocation', 'grill-with-docs'],
        ['skill-invocation', 'grilling'],
        ['skill-invocation', 'domain-modeling'],
        ['skill-invocation', 'wayfinder'],
      ],
    )
  } finally {
    await env.dispose()
  }
})

test('bundled skills: planner first pass preloads the built-in audit set; executor gets only the proof skill when the plan demands it', async () => {
  // The skills service here serves DECOY bodies under the built-in names: the
  // package text must win every time, so that is what the assertions read.
  const body = (name: string) => ({
    name,
    description: name,
    invocation: { modelInvocable: false, userInvocable: true },
    source: 'user-agents',
    provider: 'filesystem',
    content: `DECOY body of ${name}.`,
  })
  const bodies = new Map(['grill-me', 'grill-with-docs', 'grilling', 'domain-modeling', 'wayfinder', 'proof-it-works', 'research', 'prototype']
    .map(n => [n, body(n)]))
  const env = await mountRealSessionOrchestrator({}, {
    skills: {
      register: () => () => {},
      list: async () => [...bodies.values()],
      get: async (name: string) => bodies.get(name),
    },
  })
  try {
    const { session, agent } = await activateReal(env, 's-builtin-preload')
    const preStep = env.listeners.get('agent/pre-step')?.[0]
    assert.ok(preStep)

    // 1. Planner first pass (plan === null): exactly the five built-in audit skills, no proof skill.
    session.append([['user/message', userMsg('帮我实现登录页'), { surfaceOp: 'append' }]] as never)
    await Promise.resolve()
    const d1 = await preStep(
      { agent, messages: [userMsg('帮我实现登录页')], signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [] }),
    ) as { kind: string, messages: Array<{ source: { kind: string, name?: string, form?: string }, content: unknown }> }
    assert.deepEqual(
      d1.messages.map(m => [m.source.kind, m.source.name, m.source.form]),
      [
        ['skill-invocation', 'grill-me', 'instructions'],
        ['skill-invocation', 'grill-with-docs', 'instructions'],
        ['skill-invocation', 'grilling', 'instructions'],
        ['skill-invocation', 'domain-modeling', 'instructions'],
        ['skill-invocation', 'wayfinder', 'instructions'],
      ],
    )
    // Package text, never the decoy: frontmatter stripped, vendored marker kept.
    for (const m of d1.messages) {
      const text = (m.content as Array<{ type: string, text?: string }>).find(b => b.type === 'text')?.text ?? ''
      assert.doesNotMatch(text, /DECOY/, `${m.source.name}: the skills service copy must not win`)
      assert.doesNotMatch(text, /\n---\nname:/, `${m.source.name}: frontmatter stripped`)
      assert.match(text, /<skill_content name="[a-z-]+">/, `${m.source.name}: canonical wrapper`)
    }
    const grilling = (d1.messages[2]!.content as Array<{ type: string, text?: string }>).find(b => b.type === 'text')?.text ?? ''
    assert.match(grilling, /vendored from mattpocock\/skills@/)

    // 2. Hand off with a proof-requiring plan: the executor's first step gets ONLY proof-it-works.
    for (const m of d1.messages) session.append([['user/message', m, { surfaceOp: 'append' }]] as never)
    await Promise.resolve()
    const handoff = env.tools.get('orchestrator_handoff')
    assert.ok(handoff)
    await handoff.execute({ plan: '# Plan\n## Goal\nx\n## Proof\nrequired\n## Re-plan triggers\n- none' }, { agent })
    assert.equal(env.orchestrator.state(session).role, 'executor')
    const dExec = await preStep(
      { agent, messages: [userMsg('Handoff accepted', 'steering')], signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [] }),
    ) as { kind: string, messages: Array<{ source: { kind: string, name?: string, form?: string }, content: unknown }> }
    assert.deepEqual(
      dExec.messages.map(m => [m.source.kind, m.source.name, m.source.form]),
      [['skill-invocation', 'proof-it-works', 'instructions']],
    )
    const proofText = (dExec.messages[0]!.content as Array<{ type: string, text?: string }>).find(b => b.type === 'text')?.text ?? ''
    assert.doesNotMatch(proofText, /DECOY/)
    assert.match(proofText, /\$DSH_PROOF_HOME/, 'the package proof skill, not the decoy')

    // 3. A plan WITHOUT proof: executor gets nothing.
    const env2 = await mountRealSessionOrchestrator({}, {
      skills: { register: () => () => {}, list: async () => [...bodies.values()], get: async (name: string) => bodies.get(name) },
    })
    try {
      const s2 = await activateReal(env2, 's-builtin-noproof')
      const preStep2 = env2.listeners.get('agent/pre-step')?.[0]
      assert.ok(preStep2)
      await env2.tools.get('orchestrator_handoff')!.execute({ plan: '# Plan\n## Goal\nx\n## Steps\n1. a' }, { agent: s2.agent })
      const dExec2 = await preStep2(
        { agent: s2.agent, messages: [userMsg('Handoff accepted', 'steering')], signal: new AbortController().signal },
        async () => ({ kind: 'enter', messages: [] }),
      ) as { kind: string, messages: unknown[] }
      assert.equal(dExec2.messages.length, 0)
    } finally {
      await env2.dispose()
    }
  } finally {
    await env.dispose()
  }
})

test('bundled skills: planner review pass injects proof-it-works when the plan declared proof', async () => {
  const proof = { name: 'proof-it-works', description: 'proof', invocation: { modelInvocable: true, userInvocable: true }, source: 'runtime', provider: 'dsh-orchestrator', content: 'DECOY proof gate.' }
  const env = await mountRealSessionOrchestrator({}, {
    skills: { register: () => () => {}, list: async () => [proof], get: async (name: string) => (name === 'proof-it-works' ? proof : undefined) },
  })
  try {
    const { session, agent } = await activateReal(env, 's-builtin-review')
    const handoff = env.tools.get('orchestrator_handoff')
    assert.ok(handoff)
    await handoff.execute({ plan: '# Plan\n## Goal\nx\n## Proof\nrequired' }, { agent })
    assert.equal(env.orchestrator.state(session).role, 'executor')
    // Return to the planner for review through the public turn-stopping path.
    const stopHook = env.listeners.get('agent/turn-stopping')?.[0]
    assert.ok(stopHook)
    stopHook({ agent, signal: new AbortController().signal })
    const reviewState = env.orchestrator.state(session)
    assert.equal(reviewState.role, 'planner')
    assert.equal(reviewState.reason, 'review')
    assert.ok(agent.steered.length > 0, 'a review steer was queued')
    const preStep = env.listeners.get('agent/pre-step')?.[0]
    assert.ok(preStep)
    const d = await preStep(
      { agent, messages: [userMsg('Executor stopped. Review.', 'steering')], signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [] }),
    ) as { kind: string, messages: Array<{ source: { kind: string, name?: string }, content: unknown }> }
    assert.deepEqual(d.messages.map(m => [m.source.kind, m.source.name]), [['skill-invocation', 'proof-it-works']])
    const text = (d.messages[0]!.content as Array<{ type: string, text?: string }>).find(b => b.type === 'text')?.text ?? ''
    assert.doesNotMatch(text, /DECOY/)
    assert.match(text, /\$DSH_PROOF_HOME/)
  } finally {
    await env.dispose()
  }
})

// --- off-cleanup: restore the real model, stay closed, keep the decision layer out ---

test('/orchestrator off re-selects the real model the loop replaced', async () => {
  const env = await mountRealSessionOrchestrator()
  try {
    // A replaced model distinct from the configured planner route: an
    // assertion for the planner route alone could not tell a real hand-back
    // from the `activate()` fallback.
    const replaced = { provider: 'zai', model: 'glm-4.6' }
    const session = env.ctx.sessions.create('s-off-restore' as never)
    const agent = makeFakeAgent(session, replaced)
    env.agents.set(session.header.id, agent)
    // A real host records the pre-activation model in `model/selection`; the
    // fake agent starts at it without appending, so write the event first —
    // that is the snapshot `atSelectionChanged` uses as `previous` restore.
    session.append('model/selection', replaced)
    agent.model.select({ provider: ROUTE, model: 'orchestrator' })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(env.orchestrator.state(session).role, 'planner')
    const cmd = env.commands.get('orchestrator')
    assert.ok(cmd)
    const off = await cmd({ agent, rawInput: 'off', signal: new AbortController().signal }) as { kind: string }
    assert.equal(off.kind, 'success')
    // The LAST select is the hand-back to the replaced model (the fake's
    // earlier select was the virtual route). Harness note:
    // `makeFakeAgent.model.select` updates `current()` synchronously, the
    // same commit semantics as the host's AgentModel.
    assert.deepEqual(agent.selectedHistory.at(-1), replaced, 'the badge returns to the replaced model, not the planner route')
    assert.equal(agent.model.current().provider, 'zai')
    assert.equal(env.orchestrator.state(session).role, null)
  } finally {
    await env.dispose()
  }
})

test('off stays off on the next user pre-step: no reactivation, no new activate record', async () => {
  const env = await mountRealSessionOrchestrator()
  try {
    const { session, agent } = await activateReal(env, 's-off-stays-off')
    const before = roleRecordsOf(session)
    const cmd = env.commands.get('orchestrator')
    assert.ok(cmd)
    await cmd({ agent, rawInput: 'off', signal: new AbortController().signal })
    const afterOff = roleRecordsOf(session)
    assert.equal(afterOff.at(-1)?.data.reason, 'off')
    const preStep = env.listeners.get('agent/pre-step')?.[0]
    assert.ok(preStep)
    await preStep(
      { agent, messages: [userMsg('just chatting')], signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [] }),
    )
    assert.equal(env.orchestrator.state(session).role, null, 'the virtual route must not resurrect the loop')
    assert.equal(roleRecordsOf(session).length, afterOff.length, 'no new activate record')
    assert.equal(roleRecordsOf(session).at(-1)?.data.reason, 'off', 'the off record stays last')
    assert.ok(before.length > 0)
  } finally {
    await env.dispose()
  }
})

test('a fresh session on the virtual route still activates on its first message', async () => {
  const env = await mountRealSessionOrchestrator()
  try {
    // No role record yet: the desktop default model is the virtual route.
    const session = env.ctx.sessions.create('s-fresh-virtual' as never)
    const agent = makeFakeAgent(session, { provider: ROUTE, model: 'orchestrator' })
    env.agents.set(session.header.id, agent)
    const preStep = env.listeners.get('agent/pre-step')?.[0]
    assert.ok(preStep)
    await preStep(
      { agent, messages: [userMsg('hello')], signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [] }),
    )
    // A user turn defers the role record until the user message commits.
    session.append([['user/message', userMsg('hello'), { surfaceOp: 'append' }]] as never)
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(env.orchestrator.state(session).role, 'planner', 'fresh sessions still default into the loop')
  } finally {
    await env.dispose()
  }
})

test('a legacy session with restore=null closes without selecting a model', async () => {
  const env = await mountRealSessionOrchestrator()
  try {
    const { session, agent } = await activateReal(env, 's-legacy-off')
    // Fold a restore-less activate record into the projection: legacy logs
    // predate the restore snapshot and must still close without a select call.
    const orc = env.orchestrator as unknown as {
      transition: (s: unknown, role: string | null, reason: string, patch: unknown) => unknown
    }
    orc.transition(session, 'planner', 'activate', {
      plan: null, notes: null, selection: { provider: 'zai', model: 'glm-5.4' }, restore: null,
    })
    const before = agent.selectedHistory.length
    const cmd = env.commands.get('orchestrator')
    assert.ok(cmd)
    const off = await cmd({ agent, rawInput: 'off', signal: new AbortController().signal }) as { kind: string }
    assert.equal(off.kind, 'success', 'no throw')
    assert.equal(agent.selectedHistory.length, before, 'no model select for a null restore')
    assert.equal(env.orchestrator.state(session).role, null)
  } finally {
    await env.dispose()
  }
})

test('a done loop still serves an ordinary user turn (role stays planner, no off record)', async () => {
  const env = await mountRealSessionOrchestrator()
  try {
    const { session, agent } = await activateReal(env, 's-done-reactivate')
    const orc = env.orchestrator as unknown as {
      transition: (s: unknown, role: string | null, reason: string, patch?: unknown) => unknown
    }
    orc.transition(session, 'planner', 'done', { plan: null, summary: 'finished' })
    const state = env.orchestrator.state(session)
    assert.equal(state.role, 'planner')
    const last = state.history.at(-1)
    assert.equal(last?.reason, 'done')
    // Re-select the virtual route so the auto-activate gate can fire.
    agent.model.select({ provider: ROUTE, model: 'orchestrator' })
    await new Promise(resolve => setImmediate(resolve))
    const preStep = env.listeners.get('agent/pre-step')?.[0]
    assert.ok(preStep)
    await preStep(
      { agent, messages: [userMsg('another ask')], signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [] }),
    )
    assert.equal(env.orchestrator.state(session).role, 'planner')
    assert.notEqual(env.orchestrator.state(session).history.at(-1)?.reason, 'off')
  } finally {
    await env.dispose()
  }
})

test('already-closed session with the virtual route still selected: /off hands back the real model', async () => {
  const env = await mountRealSessionOrchestrator()
  try {
    const { session, agent } = await activateReal(env, 's-closed-virtual')
    const cmd = env.commands.get('orchestrator')
    assert.ok(cmd)
    await cmd({ agent, rawInput: 'off', signal: new AbortController().signal })
    // Re-apply the virtual route without going through `atSelectionChanged`
    // (which would legitimately re-activate as a toggle check): mimic a client
    // that re-applied the default model after the close by writing only an
    // off record and keeping the virtual route selected on the fake agent.
    const orc = env.orchestrator as unknown as {
      transition: (s: unknown, role: string | null, reason: string, patch: unknown) => unknown
    }
    orc.transition(session, null, 'off', { plan: null, selection: null })
    // A fresh fake agent whose current() is already the virtual route (no
    // model/selection event, so nothing can re-activate); its empty
    // selectedHistory also isolates the hand-back assertion.
    const silent = makeFakeAgent(session, { provider: ROUTE, model: 'orchestrator' })
    env.agents.set(session.header.id, silent)
    const off = await cmd({ agent: silent, rawInput: 'off', signal: new AbortController().signal }) as { kind: string }
    assert.equal(off.kind, 'success')
    assert.deepEqual(silent.selectedHistory.at(-1), { provider: 'zai', model: 'glm-5.4' }, 'restore applied on the already-closed path')
    assert.equal(env.orchestrator.state(session).role, null, 'still closed')
  } finally {
    await env.dispose()
  }
})

test('after off, handoff and git_inspect gates are closed for the real model', async () => {
  const env = await mountRealSessionOrchestrator()
  try {
    const { session, agent } = await activateReal(env, 's-off-tools')
    const cmd = env.commands.get('orchestrator')
    assert.ok(cmd)
    await cmd({ agent, rawInput: 'off', signal: new AbortController().signal })
    const modelSelection = agent.model.current()
    for (const name of [HANDOFF, 'git_inspect']) {
      const when = env.toolWhen.get(name)
      assert.ok(when, `${name} registers a visibility gate`)
      assert.equal(when({ agent, modelSelection }), false, `${name} is hidden after off`)
    }
    assert.equal(env.orchestrator.state(session).role, null)
  } finally {
    await env.dispose()
  }
})

test('off clears the recorded decision style so the next activation asks again', async () => {
  const env = await mountRealSessionOrchestrator()
  try {
    const { session, agent } = await activateReal(env, 's-off-style')
    const orc = env.orchestrator as unknown as {
      decisionStyle: WeakMap<object, { asked: boolean, answered: boolean, categories: string[] }>
    }
    orc.decisionStyle.set(session, { asked: true, answered: true, categories: ['技术问题'] })
    assert.ok(orc.decisionStyle.get(session), 'the style was recorded')
    const cmd = env.commands.get('orchestrator')
    assert.ok(cmd)
    await cmd({ agent, rawInput: 'off', signal: new AbortController().signal })
    assert.equal(orc.decisionStyle.get(session), undefined, 'a fresh activation gets a fresh first ask')
    const on = await cmd({ agent, rawInput: 'on', signal: new AbortController().signal }) as { kind: string }
    assert.equal(on.kind, 'success')
    assert.equal(orc.decisionStyle.get(session), undefined, 'on does not restore a stale style')
  } finally {
    await env.dispose()
  }
})
