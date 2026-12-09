import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ROUTE } from '../index.js'
import { makeFakeAgent, mountRealSessionOrchestrator } from './harness.js'

function userMsg(text: string, kind: 'user' | 'steering' | 'goal' = 'user') {
  return {
    id: `${kind}-${Math.random().toString(36).slice(2, 8)}`,
    source: { kind },
    content: [{ type: 'text', text }],
  }
}

function noticeTexts(messages: readonly unknown[]): string[] {
  return (messages as Array<{ source?: { kind?: string, summary?: string }, content?: Array<{ text?: string }> }>)
    .filter(m => m.source?.kind === 'dsh-orchestrator')
    .map(m => (m.content ?? []).map(b => b.text ?? '').join('\n'))
}

async function runPreStep(
  env: Awaited<ReturnType<typeof mountRealSessionOrchestrator>>,
  agent: unknown,
  messages: unknown[] = [],
) {
  const hook = env.listeners.get('agent/pre-step')?.[0]
  assert.ok(hook)
  return await hook(
    { agent, messages, signal: new AbortController().signal },
    async () => ({ kind: 'enter', messages: [] }),
  ) as { kind: string, messages: unknown[] }
}

async function runPreExecute(
  env: Awaited<ReturnType<typeof mountRealSessionOrchestrator>>,
  agent: unknown,
  name: string,
  args: unknown = {},
) {
  const hook = env.listeners.get('tools/pre-execute')?.[0]
  assert.ok(hook)
  return await hook(
    { agent, name, arguments: args, signal: new AbortController().signal },
    async () => ({ kind: 'allow' }),
  ) as { kind: string, reason?: string }
}

test('cache-invariance: step 1 pre-activation and step 2 post-activation share byte-identical system prompt', async () => {
  const env = await mountRealSessionOrchestrator()
  try {
    const session = env.ctx.sessions.create('s-cache-step1' as never)
    const agent = makeFakeAgent(session, { provider: ROUTE, model: 'orchestrator' })
    env.agents.set(session.header.id, agent)

    // Host assembles systemPrompt BEFORE pre-step runs (step 1).
    const beforeActivate = env.roleSectionText(agent)
    assert.ok(beforeActivate.length > 0, 'step 1 already mounts the static orchestrator prompt')

    const msg = userMsg('implement feature x')
    const decision = await runPreStep(env, agent, [msg])
    assert.equal(noticeTexts(decision.messages).length, 0, 'clean activation emits no redundant notice')
    session.append([['user/message', msg, { surfaceOp: 'append' }]] as never)
    await new Promise(resolve => setImmediate(resolve))

    const afterActivate = env.roleSectionText(agent)
    assert.equal(afterActivate, beforeActivate, 'step 2 system prompt is byte-identical to step 1')
  } finally {
    await env.dispose()
  }
})

test('cache-invariance: full lifecycle keeps system prompt byte-identical across all transitions', async () => {
  const env = await mountRealSessionOrchestrator({
    executorStepCap: 5,
    toolFailThreshold: 2,
    decisionEnabled: true,
    decisionReview: true,
    decisionReviewMode: 'hint',
  }, {
    userQuestions: {
      ask: async () => ({ answers: [{ id: 'decision-style', selected: ['技术问题'] }] }),
    },
  })
  // Stub decision fetch to return a review hint.
  ;(env.orchestrator as unknown as { decisionApiKeyOverride?: string }).decisionApiKeyOverride = 'k'
  ;(env.orchestrator as unknown as { decisionFetchImpl?: typeof fetch }).decisionFetchImpl = (async () => new Response(
    JSON.stringify({ choices: [{ message: { content: JSON.stringify({ verdict: 'send-back', confidence: 0.75, reason: 'missing check' }) } }] }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  )) as typeof fetch

  try {
    const session = env.ctx.sessions.create('s-cache-lifecycle' as never)
    const agent = makeFakeAgent(session, { provider: 'zai', model: 'glm-5.4' })
    env.agents.set(session.header.id, agent)
    agent.model.select({ provider: ROUTE, model: 'orchestrator' })
    await new Promise(resolve => setImmediate(resolve))

    const baseline = env.roleSectionText(agent)
    assert.ok(baseline.length > 0)
    const snapshots: string[] = [baseline]

    // 1. decisionStyle update via create_goal pre-execute
    const preExecHooks = env.listeners.get('tools/pre-execute') ?? []
    for (const h of preExecHooks) {
      await h({ agent, name: 'create_goal', arguments: {}, signal: new AbortController().signal }, async () => ({ kind: 'allow' }))
    }
    snapshots.push(env.roleSectionText(agent))

    // 2. goalActive toggle
    let goalOpen = true
    env.ctx.provide('goals', { get: () => ({ phase: goalOpen ? 'active' : 'complete', activation: 'disarmed' }) } as never)
    await runPreStep(env, agent, [])
    snapshots.push(env.roleSectionText(agent))

    // 3. handoff → executor
    const handoff = env.tools.get('orchestrator_handoff')!
    await handoff.execute({ plan: '# Plan\n\n## Steps\n1. Edit\n2. Test' }, { agent })
    snapshots.push(env.roleSectionText(agent))

    // 4. review with reviewHint (turn-stopping)
    const stopHook = env.listeners.get('agent/turn-stopping')?.[0]!
    await stopHook({ agent, signal: new AbortController().signal })
    snapshots.push(env.roleSectionText(agent))

    // 5. review step 2 (steady planner step)
    await runPreStep(env, agent, [])
    snapshots.push(env.roleSectionText(agent))

    // 6. send-back with notes
    await handoff.execute({ plan: '# Plan\n\n## Steps\n1. Edit\n2. Test', notes: 'run test' }, { agent })
    snapshots.push(env.roleSectionText(agent))

    // 7. progress review trigger
    for (let i = 0; i < 5; i += 1) {
      session.append([['step/start', { turn: 1, step: i + 1 }]] as never)
    }
    await runPreStep(env, agent, [])
    snapshots.push(env.roleSectionText(agent))

    // 8. goal completed + done
    goalOpen = false
    await runPreStep(env, agent, [])
    snapshots.push(env.roleSectionText(agent))
    session.append([['assistant/message', { message: { role: 'assistant', content: [{ type: 'text', text: '已完成全部验证。' }] } }, { surfaceOp: 'append' }]] as never)
    await stopHook({ agent, signal: new AbortController().signal })
    snapshots.push(env.roleSectionText(agent))

    for (let i = 0; i < snapshots.length; i += 1) {
      assert.equal(snapshots[i], baseline, `snapshot ${i} must stay byte-identical`)
    }

    // After /orchestrator off, the static section clears cleanly.
    const cmd = env.commands.get('orchestrator')!
    await cmd({ agent, rawInput: '/orchestrator off' })
    assert.equal(env.roleSectionText(agent), '')
  } finally {
    await env.dispose()
  }
})

test('cache-invariance: progress and tool-failures transitions fire synchronously in-step without steer double-miss', async () => {
  for (const mode of ['progress', 'tool-failures'] as const) {
    const env = await mountRealSessionOrchestrator({ executorStepCap: 3, toolFailThreshold: 2 })
    try {
      const session = env.ctx.sessions.create(`s-sync-${mode}` as never)
      const agent = makeFakeAgent(session, { provider: 'zai', model: 'glm-5.4' })
      env.agents.set(session.header.id, agent)
      agent.model.select({ provider: ROUTE, model: 'orchestrator' })
      await new Promise(resolve => setImmediate(resolve))

      const handoff = env.tools.get('orchestrator_handoff')!
      await handoff.execute({ plan: '# Plan\n\n## Steps\n1. Run check' }, { agent })
      assert.equal(env.orchestrator.state(session).role, 'executor')
      const steeredBefore = agent.steered.length

      if (mode === 'progress') {
        for (let i = 0; i < 3; i += 1) {
          session.append([['step/start', { turn: 1, step: i + 1 }]] as never)
        }
      } else {
        for (let i = 0; i < 2; i += 1) {
          session.append([['tool/call', { turn: 1, step: i + 1, name: 'bash', callId: `f-${i}` }]] as never)
          session.append([['tool/result', {
            turn: 1,
            step: i + 1,
            message: { role: 'tool', source: { kind: 'tool', callId: `f-${i}`, toolName: 'bash' }, isError: true, content: [{ type: 'text', text: 'fail' }] },
          }, { surfaceOp: 'append' }]] as never)
        }
      }

      const decision = await runPreStep(env, agent, [])
      assert.equal(agent.steered.length, steeredBefore, 'must NOT queue a delayed steer on nextStep')
      const notices = noticeTexts(decision.messages)
      assert.equal(notices.length, 1, 'current step immediately receives the review state notice')
      assert.match(notices[0]!, /<orchestrator-state role="planner" mode="review">/)
      assert.match(notices[0]!, /<plan>\n# Plan\n\n## Steps\n1\. Run check\n<\/plan>/)
      assert.match(notices[0]!, mode === 'progress' ? /Progress review: the executor has run 3 steps/ : /hit 2 consecutive tool failures/)

      // Route and tool guard must both reflect planner on THIS exact step.
      assert.equal(env.orchestrator.state(session).role, 'planner')
      assert.equal(env.orchestrator.state(session).reason, mode)
      const denyBash = await runPreExecute(env, agent, 'bash', { command: 'ls' })
      assert.equal(denyBash.kind, 'deny')
    } finally {
      await env.dispose()
    }
  }
})

test('cache-invariance: user interruption of executor enforces planner role and injects interrupted notice immediately', async () => {
  const env = await mountRealSessionOrchestrator()
  try {
    const session = env.ctx.sessions.create('s-user-interrupt' as never)
    const agent = makeFakeAgent(session, { provider: 'zai', model: 'glm-5.4' })
    env.agents.set(session.header.id, agent)
    agent.model.select({ provider: ROUTE, model: 'orchestrator' })
    await new Promise(resolve => setImmediate(resolve))

    const sysBefore = env.roleSectionText(agent)
    const handoff = env.tools.get('orchestrator_handoff')!
    await handoff.execute({ plan: '# Plan\n\n## Steps\n1. Edit' }, { agent })
    assert.equal(env.orchestrator.state(session).role, 'executor')

    const msg = userMsg('stop and change direction')
    const decision = await runPreStep(env, agent, [msg])
    assert.equal(env.roleSectionText(agent), sysBefore)
    const notices = noticeTexts(decision.messages)
    assert.equal(notices.length, 1)
    assert.match(notices[0]!, /<orchestrator-state role="planner" mode="first-pass">/)
    assert.match(notices[0]!, /interrupted the executor mid-task/)

    const denyEdit = await runPreExecute(env, agent, 'edit', {})
    assert.equal(denyEdit.kind, 'deny', 'planner read-only guard must apply immediately on the interrupting step')
  } finally {
    await env.dispose()
  }
})

test('cache-invariance: steady steps emit zero orchestrator notices', async () => {
  const env = await mountRealSessionOrchestrator()
  try {
    const session = env.ctx.sessions.create('s-steady-zero' as never)
    const agent = makeFakeAgent(session, { provider: 'zai', model: 'glm-5.4' })
    env.agents.set(session.header.id, agent)
    agent.model.select({ provider: ROUTE, model: 'orchestrator' })
    await new Promise(resolve => setImmediate(resolve))

    for (let i = 0; i < 3; i += 1) {
      const d = await runPreStep(env, agent, [])
      assert.equal(noticeTexts(d.messages).length, 0, `planner steady step ${i} emits no notices`)
    }

    const handoff = env.tools.get('orchestrator_handoff')!
    await handoff.execute({ plan: '# Plan\n\n## Steps\n1. Work' }, { agent })
    for (let i = 0; i < 3; i += 1) {
      const d = await runPreStep(env, agent, [])
      assert.equal(noticeTexts(d.messages).length, 0, `executor steady step ${i} emits no notices`)
    }
  } finally {
    await env.dispose()
  }
})

test('cache-invariance: multi-line notices carry a single-line bounded summary', async () => {
  const env = await mountRealSessionOrchestrator()
  try {
    const session = env.ctx.sessions.create('s-summary-short' as never)
    const agent = makeFakeAgent(session, { provider: 'zai', model: 'glm-5.4' })
    env.agents.set(session.header.id, agent)
    agent.model.select({ provider: ROUTE, model: 'orchestrator' })
    await new Promise(resolve => setImmediate(resolve))

    const handoff = env.tools.get('orchestrator_handoff')!
    await handoff.execute({ plan: `# Very long plan ${'x'.repeat(300)}\n\n## Steps\n1. Do work` }, { agent })
    const steered = agent.steered.at(-1) as { source?: { form?: string, summary?: string } }
    assert.equal(steered.source?.form, 'notice')
    assert.ok(typeof steered.source?.summary === 'string')
    assert.ok(steered.source.summary.length <= 160)
    assert.ok(!steered.source.summary.includes('\n'))
  } finally {
    await env.dispose()
  }
})

test('cache-invariance: executorStepCap=0 disables step-count progress interrupts while keeping tool-failure handback', async () => {
  const env = await mountRealSessionOrchestrator({ executorStepCap: 0, toolFailThreshold: 2 })
  try {
    const session = env.ctx.sessions.create('s-stepcap-zero' as never)
    const agent = makeFakeAgent(session, { provider: 'zai', model: 'glm-5.4' })
    env.agents.set(session.header.id, agent)
    agent.model.select({ provider: ROUTE, model: 'orchestrator' })
    await new Promise(resolve => setImmediate(resolve))

    const handoff = env.tools.get('orchestrator_handoff')!
    await handoff.execute({ plan: '# Plan\n\n## Steps\n1. Long task' }, { agent })
    assert.equal(env.orchestrator.state(session).role, 'executor')

    for (let i = 0; i < 100; i += 1) {
      session.append([['step/start', { turn: 1, step: i + 1 }]] as never)
    }
    const steady = await runPreStep(env, agent, [])
    assert.equal(noticeTexts(steady.messages).length, 0)
    assert.equal(env.orchestrator.state(session).role, 'executor')

    // Consecutive tool failures still hand back to planner immediately.
    for (let i = 0; i < 2; i += 1) {
      session.append([['tool/call', { turn: 1, step: 101 + i, name: 'bash', callId: `z-${i}` }]] as never)
      session.append([['tool/result', {
        turn: 1,
        step: 101 + i,
        message: { role: 'tool', source: { kind: 'tool', callId: `z-${i}`, toolName: 'bash' }, isError: true, content: [{ type: 'text', text: 'fail' }] },
      }, { surfaceOp: 'append' }]] as never)
    }
    const failDecision = await runPreStep(env, agent, [])
    assert.equal(env.orchestrator.state(session).role, 'planner')
    assert.equal(env.orchestrator.state(session).reason, 'tool-failures')
    assert.match(noticeTexts(failDecision.messages)[0] ?? '', /hit 2 consecutive tool failures/)
  } finally {
    await env.dispose()
  }
})
