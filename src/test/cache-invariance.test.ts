import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Context } from '@deepseek-ai/cordis'
import { LlmAdapter, LlmRuntime, MessageId, createUserMessage } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, RequestMessage, StreamChunk } from '@deepseek-ai/dsh-llm'
import { OrchestratorAdapter, ROUTE, restoreReplayMessageSources } from '../index.js'
import { plannerStateNotice } from '../prompts.js'
import { makeConfig, makeFakeAgent, mountRealSessionOrchestrator, createSession } from './harness.js'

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

/**
 * Hot-config seam: `Volatile` leaves have no public setter; replace the live
 * reference's getter to model a `settings/document-updated` swap in place.
 */
function setExtraTools(
  env: Awaited<ReturnType<typeof mountRealSessionOrchestrator>>,
  tools: readonly string[],
) {
  const config = (env.orchestrator as unknown as { config: Record<string, unknown> }).config
  config.plannerExtraTools = { get: () => tools }
}

test('cache-invariance: plannerExtraTools keeps system prompt byte-identical and injects tail notice once on activation and hot config change', async () => {
  const env = await mountRealSessionOrchestrator({ plannerExtraTools: ['webfetch', 'compress'] })
  try {
    const session = await createSession(env, 's-cache-extra-activate')
    const agent = makeFakeAgent(session, { provider: ROUTE, model: 'orchestrator' })
    env.agents.set(session.header.id, agent)
    const baseline = env.roleSectionText(agent)

    const msg = userMsg('implement feature x')
    const decision = await runPreStep(env, agent, [msg])
    const notices = noticeTexts(decision.messages)
    assert.equal(notices.length, 1, 'cold activation with extra tools injects one tail notice')
    assert.equal(notices[0], '<orchestrator-state role="planner">\nExtra allowed tools (configured): webfetch / compress.\n</orchestrator-state>')
    assert.equal(env.roleSectionText(agent), baseline, 'notice never touches the static system prompt')

    session.append([['user/message', msg, { surfaceOp: 'append' }]] as never)
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(env.roleSectionText(agent), baseline)

    // The step after the flush must not repeat the notice (tracking survives flushPendingUserRole).
    const step2 = await runPreStep(env, agent, [])
    assert.equal(noticeTexts(step2.messages).length, 0, 'no duplicate extra-tools notice after user message flush')

    // Hot config change → one fresh tail notice on the next planner step, prompt still byte-identical.
    setExtraTools(env, ['webfetch', 'compress', 'acp_status'])
    const hot = await runPreStep(env, agent, [])
    const hotNotices = noticeTexts(hot.messages)
    assert.equal(hotNotices.length, 1, 'hot config change emits one update notice')
    assert.match(hotNotices[0]!, /Extra allowed tools \(configured\): webfetch \/ compress \/ acp_status\./)
    assert.equal(env.roleSectionText(agent), baseline)
    const steady = await runPreStep(env, agent, [])
    assert.equal(noticeTexts(steady.messages).length, 0, 'steady step after the update stays silent')
  } finally {
    await env.dispose()
  }
})

test('cache-invariance: clearing plannerExtraTools mid-session emits one clear notice and zero notices on subsequent steady steps', async () => {
  const env = await mountRealSessionOrchestrator({ plannerExtraTools: ['webfetch'] })
  try {
    const session = await createSession(env, 's-cache-extra-clear')
    const agent = makeFakeAgent(session, { provider: 'zai', model: 'glm-5.4' })
    env.agents.set(session.header.id, agent)
    agent.model.select({ provider: ROUTE, model: 'orchestrator' })
    await new Promise(resolve => setImmediate(resolve))

    const first = await runPreStep(env, agent, [])
    assert.match(noticeTexts(first.messages)[0] ?? '', /Extra allowed tools \(configured\): webfetch\./)
    const steadyBefore = await runPreStep(env, agent, [])
    assert.equal(noticeTexts(steadyBefore.messages).length, 0)

    setExtraTools(env, [])
    const cleared = await runPreStep(env, agent, [])
    const clearedNotices = noticeTexts(cleared.messages)
    assert.equal(clearedNotices.length, 1, 'clearing emits one notice')
    assert.equal(clearedNotices[0], '<orchestrator-state role="planner">\nExtra allowed tools (configured): none (built-in allowlist only).\n</orchestrator-state>')
    for (let i = 0; i < 2; i += 1) {
      const steady = await runPreStep(env, agent, [])
      assert.equal(noticeTexts(steady.messages).length, 0, `steady step ${i} after clear stays silent`)
    }
  } finally {
    await env.dispose()
  }
})

test('cache-invariance: built-in tool names in plannerExtraTools emit no redundant extra-tools notice', async () => {
  const env = await mountRealSessionOrchestrator({ plannerExtraTools: ['read', 'web_fetch', 'working_directory'] })
  try {
    const session = await createSession(env, 's-cache-extra-builtin')
    const agent = makeFakeAgent(session, { provider: ROUTE, model: 'orchestrator' })
    env.agents.set(session.header.id, agent)
    const baseline = env.roleSectionText(agent)

    const msg = userMsg('implement feature x')
    const decision = await runPreStep(env, agent, [msg])
    assert.equal(noticeTexts(decision.messages).length, 0, 'built-in names alone emit no extra-tools notice')
    session.append([['user/message', msg, { surfaceOp: 'append' }]] as never)
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(noticeTexts((await runPreStep(env, agent, [])).messages).length, 0)

    // Adding another built-in name changes nothing effective.
    setExtraTools(env, ['read', 'web_fetch', 'working_directory', 'glob'])
    assert.equal(noticeTexts((await runPreStep(env, agent, [])).messages).length, 0)

    // A mix renders only the non-built-in name, never the built-in ones.
    setExtraTools(env, ['read', 'webfetch'])
    const mixed = await runPreStep(env, agent, [])
    const mixedNotices = noticeTexts(mixed.messages)
    assert.equal(mixedNotices.length, 1)
    assert.equal(mixedNotices[0], '<orchestrator-state role="planner">\nExtra allowed tools (configured): webfetch.\n</orchestrator-state>')
    assert.equal(env.roleSectionText(agent), baseline)
  } finally {
    await env.dispose()
  }
})

test('cache-invariance: step 1 pre-activation and step 2 post-activation share byte-identical system prompt', async () => {
  const env = await mountRealSessionOrchestrator()
  try {
    const session = await createSession(env, 's-cache-step1')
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
    const session = await createSession(env, 's-cache-lifecycle')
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
      const session = await createSession(env, `s-sync-${mode}`)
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
    const session = await createSession(env, 's-user-interrupt')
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
    const session = await createSession(env, 's-steady-zero')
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
    const session = await createSession(env, 's-summary-short')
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
    const session = await createSession(env, 's-stepcap-zero')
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

test('cache-invariance: parallel DAG handoff and TASK_RECORD updates preserve byte-identical system prompt', async () => {
  const env = await mountRealSessionOrchestrator({ parallelEnabled: true })
  try {
    const session = await createSession(env, 's-cache-parallel')
    const agent = makeFakeAgent(session, { provider: 'zai', model: 'glm-5.4' })
    env.agents.set(session.header.id, agent)
    agent.model.select({ provider: ROUTE, model: 'orchestrator' })
    await new Promise(resolve => setImmediate(resolve))

    const sys0 = env.roleSectionText(agent)
    const handoff = env.tools.get('orchestrator_handoff')!
    await handoff.execute({
      dependencyAnalysis: 't1 and t2 modify separate modules.',
      tasks: [
        { id: 't1', dependsOn: [], writes: ['src/a.ts'], title: 'A', instruction: 'Edit src/a.ts thoroughly', verify: 'pnpm test' },
        { id: 't2', dependsOn: [], writes: ['src/b.ts'], title: 'B', instruction: 'Edit src/b.ts thoroughly', verify: 'pnpm test' },
      ],
      plan: '# Parallel\n## Steps\n1. A\n2. B',
    }, { agent, signal: new AbortController().signal })
    assert.equal(env.roleSectionText(agent), sys0)

    ;(env.orchestrator as unknown as { recordTask: (s: unknown, p: unknown) => void }).recordTask(session, {
      op: 'update',
      task: { id: 't1', status: 'running', toolCalls: 2 },
    })
    assert.equal(env.roleSectionText(agent), sys0)
  } finally {
    await env.dispose()
  }
})

test('plannerStateNotice: extra-tools line covers first-pass and review across non-empty, cleared, and unconfigured', () => {
  const modes = [
    {
      label: 'first-pass',
      view: { plan: null, reviewRound: 0, maxReviewRounds: 2, interrupted: false, planTruncated: false },
    },
    {
      label: 'review',
      view: { plan: '# Plan\n## Steps\n1. x', reviewRound: 1, maxReviewRounds: 2, interrupted: false, planTruncated: false },
    },
  ]
  for (const { label, view } of modes) {
    const configured = plannerStateNotice({ ...view, extraTools: ['webfetch', 'compress'] })
    assert.match(configured, /Extra allowed tools \(configured\): webfetch \/ compress\./, `${label}: configured tools listed`)
    const cleared = plannerStateNotice({ ...view, extraTools: [], extraToolsCleared: true })
    assert.match(cleared, /Extra allowed tools \(configured\): none \(built-in allowlist only\)\./, `${label}: cleared state noted`)
    const unconfigured = plannerStateNotice({ ...view, extraTools: [] })
    assert.doesNotMatch(unconfigured, /Extra allowed tools/, `${label}: never-configured stays silent`)
  }
})

test('cache-invariance: executor handback via review/progress/tool-failures carries the extra-tools line once and steady steps repeat nothing', async () => {
  for (const mode of ['review', 'progress', 'tool-failures'] as const) {
    const env = await mountRealSessionOrchestrator({
      plannerExtraTools: ['webfetch', 'compress'],
      executorStepCap: 2,
      toolFailThreshold: 2,
    })
    try {
      const session = await createSession(env, `s-extra-handback-${mode}`)
      const agent = makeFakeAgent(session, { provider: 'zai', model: 'glm-5.4' })
      env.agents.set(session.header.id, agent)
      agent.model.select({ provider: ROUTE, model: 'orchestrator' })
      await new Promise(resolve => setImmediate(resolve))

      const handoff = env.tools.get('orchestrator_handoff')!
      await handoff.execute({ plan: '# Plan\n\n## Steps\n1. Run check' }, { agent })
      assert.equal(env.orchestrator.state(session).role, 'executor')
      const steeredBefore = agent.steered.length

      let noticeText = ''
      if (mode === 'review') {
        const stopHook = env.listeners.get('agent/turn-stopping')?.[0]
        assert.ok(stopHook)
        await stopHook({ agent, signal: new AbortController().signal })
        assert.equal(env.orchestrator.state(session).role, 'planner')
        assert.equal(env.orchestrator.state(session).reason, 'review')
        const steered = noticeTexts(agent.steered.slice(steeredBefore))
        assert.equal(steered.length, 1, 'review steer carries one notice')
        noticeText = steered[0]!
      } else if (mode === 'progress') {
        for (let i = 0; i < 2; i += 1) {
          session.append([['step/start', { turn: 1, step: i + 1 }]] as never)
        }
        const decision = await runPreStep(env, agent, [])
        assert.equal(env.orchestrator.state(session).reason, 'progress')
        const notices = noticeTexts(decision.messages)
        assert.equal(notices.length, 1, 'progress handback carries one notice')
        noticeText = notices[0]!
      } else {
        for (let i = 0; i < 2; i += 1) {
          session.append([['tool/call', { turn: 1, step: i + 1, name: 'bash', callId: `f-${i}` }]] as never)
          session.append([['tool/result', {
            turn: 1,
            step: i + 1,
            message: { role: 'tool', source: { kind: 'tool', callId: `f-${i}`, toolName: 'bash' }, isError: true, content: [{ type: 'text', text: 'fail' }] },
          }, { surfaceOp: 'append' }]] as never)
        }
        const decision = await runPreStep(env, agent, [])
        assert.equal(env.orchestrator.state(session).reason, 'tool-failures')
        const notices = noticeTexts(decision.messages)
        assert.equal(notices.length, 1, 'tool-failures handback carries one notice')
        noticeText = notices[0]!
      }
      assert.match(noticeText, /Extra allowed tools \(configured\): webfetch \/ compress\./, `${mode}: handback notice lists the configured extra tools`)
      for (let i = 0; i < 2; i += 1) {
        const steady = await runPreStep(env, agent, [])
        assert.equal(noticeTexts(steady.messages).length, 0, `${mode}: steady step ${i} repeats nothing`)
      }
    } finally {
      await env.dispose()
    }
  }
})

test('cache-invariance: clearing extra tools shows the built-in-allowlist-only line on the executor handback notice', async () => {
  const env = await mountRealSessionOrchestrator({ plannerExtraTools: ['webfetch'] })
  try {
    const session = await createSession(env, 's-extra-handback-clear')
    const agent = makeFakeAgent(session, { provider: 'zai', model: 'glm-5.4' })
    env.agents.set(session.header.id, agent)
    agent.model.select({ provider: ROUTE, model: 'orchestrator' })
    await new Promise(resolve => setImmediate(resolve))

    const activated = await runPreStep(env, agent, [])
    assert.match(noticeTexts(activated.messages)[0] ?? '', /Extra allowed tools \(configured\): webfetch\./)
    const handoff = env.tools.get('orchestrator_handoff')!
    await handoff.execute({ plan: '# Plan\n\n## Steps\n1. Check' }, { agent })

    const steeredBefore = agent.steered.length
    setExtraTools(env, [])
    const stopHook = env.listeners.get('agent/turn-stopping')?.[0]
    assert.ok(stopHook)
    await stopHook({ agent, signal: new AbortController().signal })
    const steered = noticeTexts(agent.steered.slice(steeredBefore))
    assert.equal(steered.length, 1, 'a cleared list emits one handback notice')
    assert.match(steered[0]!, /Extra allowed tools \(configured\): none \(built-in allowlist only\)\./)

    const steady = await runPreStep(env, agent, [])
    assert.equal(noticeTexts(steady.messages).length, 0, 'steady step after the clear notice repeats nothing')
  } finally {
    await env.dispose()
  }
})

test('cache-invariance: Stop recovery restores the planner notice with extra tools and steady steps repeat nothing', async () => {
  const env = await mountRealSessionOrchestrator({ plannerExtraTools: ['webfetch'] })
  try {
    const session = await createSession(env, 's-extra-stop-resume')
    const agent = makeFakeAgent(session, { provider: 'zai', model: 'glm-5.4' })
    env.agents.set(session.header.id, agent)
    agent.model.select({ provider: ROUTE, model: 'orchestrator' })
    await new Promise(resolve => setImmediate(resolve))

    await runPreStep(env, agent, [])
    const handoff = env.tools.get('orchestrator_handoff')!
    await handoff.execute({ plan: '# Plan\n\n## Steps\n1. Work' }, { agent })
    const stopHook = env.listeners.get('agent/turn-stopping')?.[0]
    assert.ok(stopHook)
    await stopHook({ agent, signal: new AbortController().signal })
    assert.equal(env.orchestrator.state(session).role, 'planner')
    assert.equal(env.orchestrator.state(session).reason, 'review')

    session.append([['turn/end', { turn: 1, reason: { kind: 'aborted', reason: { kind: 'user' } } }]] as never)
    const decision = await runPreStep(env, agent, [userMsg('continue', 'goal')])
    assert.equal(env.orchestrator.state(session).role, 'planner', 'Stop recovery restores the planner role')
    const notices = noticeTexts(decision.messages)
    assert.equal(notices.length, 1, 'Stop recovery injects one planner notice')
    assert.match(notices[0]!, /Extra allowed tools \(configured\): webfetch\./, 'the restored notice re-announces extra tools')
    assert.match(notices[0]!, /Resume notice:/)

    const steady = await runPreStep(env, agent, [])
    assert.equal(noticeTexts(steady.messages).length, 0, 'steady step after Stop recovery repeats nothing')
  } finally {
    await env.dispose()
  }
})

test('cache-invariance: orchestrator_run_tasks stays mounted identically across Planner/Executor transitions and task settlement', async () => {
  const env = await mountRealSessionOrchestrator(
    { parallelEnabled: true },
    {
      subagents: {
        maxActiveSubagents: 4,
        capacityOf: () => ({ running: 0, limit: 4 }),
        startActivation: async () => ({
          childId: 'child-1',
          name: 't1',
          result: Promise.resolve({ output: [], stopReason: 'completed' }),
          dispose: async () => {},
        }),
      },
    },
  )
  const visibleToolSet = (agent: unknown) => ['orchestrator_handoff', 'git_inspect', 'orchestrator_run_tasks']
    .filter(name => env.toolWhen.get(name)?.({ agent, modelSelection: undefined }) === true)
    .sort()

  try {
    const session = await createSession(env, 's-cache-run-tasks-invariant')
    const agent = makeFakeAgent(session, { provider: 'zai', model: 'glm-5.4' })
    env.agents.set(session.header.id, agent)
    agent.model.select({ provider: ROUTE, model: 'orchestrator' })
    await new Promise(resolve => setImmediate(resolve))

    const expected = ['git_inspect', 'orchestrator_handoff', 'orchestrator_run_tasks']
    // 1. Initial Planner step (before any handoff)
    assert.deepEqual(visibleToolSet(agent), expected)
    // Planner trying to call orchestrator_run_tasks must still be denied by pre-execute policy
    const denied = await runPreExecute(env, agent, 'orchestrator_run_tasks', {})
    assert.equal(denied.kind, 'deny')

    // 2. Parallel DAG handoff → Executor
    await env.tools.get('orchestrator_handoff')!.execute({
      dependencyAnalysis: 't1 and t2 are independent.',
      tasks: [
        { id: 't1', dependsOn: [], writes: ['src/a.ts'], title: 'A', instruction: 'Edit src/a.ts', verify: 'pnpm test' },
        { id: 't2', dependsOn: [], writes: ['src/b.ts'], title: 'B', instruction: 'Edit src/b.ts', verify: 'pnpm test' },
      ],
      plan: '# Parallel\n## Steps\n1. A\n2. B',
    }, { agent, signal: new AbortController().signal })
    assert.equal(env.orchestrator.state(session).role, 'executor')
    assert.deepEqual(visibleToolSet(agent), expected)

    // 3. Mid-Executor TASK_RECORD updates leaving zero pending subagent tasks
    const recordTask = (env.orchestrator as unknown as { recordTask: (s: unknown, p: unknown) => void }).recordTask.bind(env.orchestrator)
    recordTask(session, { op: 'update', task: { id: 't1', status: 'running', toolCalls: 1 } })
    assert.deepEqual(visibleToolSet(agent), expected)
    recordTask(session, { op: 'update', task: { id: 't1', status: 'completed', verifyPassed: true } })
    recordTask(session, { op: 'update', task: { id: 't2', status: 'completed', verifyPassed: true } })
    assert.deepEqual(visibleToolSet(agent), expected)

    // 4. Return to Planner review pass
    const stopHook = env.listeners.get('agent/turn-stopping')?.[0]
    assert.ok(stopHook)
    await stopHook({ agent, signal: new AbortController().signal })
    assert.equal(env.orchestrator.state(session).role, 'planner')
    assert.deepEqual(visibleToolSet(agent), expected)
  } finally {
    await env.dispose()
  }
})

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child)
  }
  return value
}

function makePiAiAssistantMessage(provider = 'digitalvolvo-ext', model = 'volvo-auto', id = 'asst-1'): RequestMessage {
  return {
    id: MessageId(id),
    role: 'assistant',
    content: [{ type: 'reasoning', text: 'thinking' }, { type: 'text', text: 'ok' }],
    source: {
      kind: 'model',
      provider: ROUTE,
      model: 'orchestrator',
      replayState: {
        response: {
          kind: 'pi-ai',
          version: 2,
          api: 'openai-responses',
          provider,
          model,
          responseId: 'resp_1',
          stopReason: 'toolUse',
        },
        blocks: [
          { type: 'reasoning', thinkingSignature: '{"id":"rs_1","encrypted_content":"enc_1"}' },
          { type: 'text', textSignature: '{"v":1,"id":"msg_1"}' },
        ],
      },
    },
  }
}

test('cache-invariance: restoreReplayMessageSources restores pi-ai v2 provider/model without mutating frozen input', () => {
  const original = deepFreeze([
    makePiAiAssistantMessage('digitalvolvo-ext', 'volvo-auto', 'asst-pi-1'),
    createUserMessage({ content: [{ type: 'text', text: 'next' }], source: { kind: 'user' } }),
  ] as RequestMessage[])

  const restored = restoreReplayMessageSources(original, { provider: 'digitalvolvo-ext', model: 'volvo-auto' })
  assert.ok(restored)
  assert.notEqual(restored, original)
  const assistant = restored[0]
  assert.equal(assistant?.role, 'assistant')
  if (assistant?.role === 'assistant') {
    assert.equal(assistant.source.provider, 'digitalvolvo-ext')
    assert.equal(assistant.source.model, 'volvo-auto')
    assert.deepEqual(assistant.source.replayState, (original[0] as Extract<RequestMessage, { role: 'assistant' }>).source.replayState)
  }
  assert.equal(restored[1], original[1], 'non-assistant message keeps original reference')
  assert.equal((original[0] as Extract<RequestMessage, { role: 'assistant' }>).source.provider, ROUTE, 'frozen input is not mutated')

  const seen: GenerateOptions[] = []
  const ctx = new Context()
  ctx.provide('llm', {
    stream(options: GenerateOptions) {
      seen.push(options)
      return (async function * () {})()
    },
  } as never)
  const adapter = new OrchestratorAdapter(
    ctx,
    makeConfig({
      planner: { provider: 'digitalvolvo-ext', model: 'volvo-auto', effort: 'max' },
      executor: { provider: 'digitalvolvo-ext', model: 'volvo-auto', effort: 'low' },
    }),
  )
  void adapter.stream({ provider: ROUTE, model: 'orchestrator', messages: original } as GenerateOptions)
  assert.equal(seen.length, 1)
  const forwardedAssistant = seen[0]!.messages[0]
  assert.equal(forwardedAssistant?.role, 'assistant')
  if (forwardedAssistant?.role === 'assistant') {
    assert.equal(forwardedAssistant.source.provider, 'digitalvolvo-ext')
    assert.equal(forwardedAssistant.source.model, 'volvo-auto')
    assert.ok(forwardedAssistant.source.replayState !== undefined)
  }
})

test('cache-invariance: restoreReplayMessageSources handles deepseek-messages model-only response envelopes', () => {
  const deepseekMsg: RequestMessage = deepFreeze({
    id: MessageId('asst-ds-1'),
    role: 'assistant',
    content: [{ type: 'reasoning', text: 'plan' }],
    source: {
      kind: 'model',
      provider: ROUTE,
      model: 'orchestrator',
      replayState: {
        response: { kind: 'deepseek-messages', version: 1, model: 'deepseek-chat' },
        blocks: [{ type: 'reasoning', signature: 'sig_1' }],
      },
    },
  })

  const matched = restoreReplayMessageSources([deepseekMsg], { provider: 'deepseek-account', model: 'deepseek-chat' })
  assert.ok(matched)
  assert.equal((matched[0] as Extract<RequestMessage, { role: 'assistant' }>).source.provider, 'deepseek-account')
  assert.equal((matched[0] as Extract<RequestMessage, { role: 'assistant' }>).source.model, 'deepseek-chat')

  const mismatchedInput = [deepseekMsg]
  const mismatched = restoreReplayMessageSources(mismatchedInput, { provider: 'deepseek-account', model: 'deepseek-reasoner' })
  assert.equal(mismatched, mismatchedInput, 'mismatched model leaves message untouched')
})

test('cache-invariance: restoreReplayMessageSources passes through untouched messages and guards against ROUTE loops', () => {
  const user: RequestMessage = createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'hi' }] })
  const foreign: RequestMessage = {
    id: MessageId('asst-foreign'),
    role: 'assistant',
    content: [{ type: 'text', text: 'ok' }],
    source: {
      kind: 'model',
      provider: 'digitalvolvo-ext',
      model: 'volvo-auto',
      replayState: { response: { provider: 'digitalvolvo-ext', model: 'volvo-auto' } },
    },
  }
  const missingReplay: RequestMessage = {
    id: MessageId('asst-missing'),
    role: 'assistant',
    content: [{ type: 'text', text: 'ok' }],
    source: { kind: 'model', provider: ROUTE, model: 'orchestrator' },
  }
  const malformedReplay: RequestMessage = {
    id: MessageId('asst-malformed'),
    role: 'assistant',
    content: [{ type: 'text', text: 'ok' }],
    source: { kind: 'model', provider: ROUTE, model: 'orchestrator', replayState: { response: [] } },
  }
  const routeLoop: RequestMessage = makePiAiAssistantMessage(ROUTE, 'orchestrator', 'asst-loop')

  const input = [user, foreign, missingReplay, malformedReplay, routeLoop]
  const out = restoreReplayMessageSources(input, { provider: 'digitalvolvo-ext', model: 'volvo-auto' })
  assert.equal(out, input, 'no-op pass returns original array reference')
})

test('cache-invariance: LlmRuntime.forAdapter preserves replayState for target adapter and still strips cross-adapter replayState', async () => {
  class RecordingAdapter extends LlmAdapter {
    readonly calls: GenerateOptions[] = []
    override providerInfo(provider: string) {
      return { id: provider, name: provider }
    }
    override listModels() {
      return Promise.resolve([])
    }
    override resolveModel(provider: string, model: string) {
      return Promise.resolve({
        provider,
        id: model,
        name: model,
        reasoning: { efforts: [{ id: 'low' as never, name: 'Low' }, { id: 'max' as never, name: 'Max' }] },
      })
    }
    override async * stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
      this.calls.push(options)
      yield { type: 'finish', reason: { kind: 'stop' } }
    }
  }

  const ctx = new Context()
  const runtimeFiber = await ctx.plugin(LlmRuntime)
  try {
    const target = new RecordingAdapter()
    const other = new RecordingAdapter()
    ctx.llm.registerAdapter(['digitalvolvo-ext'], target)
    ctx.llm.registerAdapter(['other-adapter'], other)
    const orchestrator = new OrchestratorAdapter(
      ctx,
      makeConfig({
        planner: { provider: 'digitalvolvo-ext', model: 'volvo-auto', effort: 'max' },
        executor: { provider: 'digitalvolvo-ext', model: 'volvo-auto', effort: 'low' },
      }),
    )
    ctx.llm.registerAdapter([ROUTE], orchestrator)

    const sameAdapterMsg = makePiAiAssistantMessage('digitalvolvo-ext', 'volvo-auto', 'asst-same')
    const crossAdapterMsg = makePiAiAssistantMessage('other-adapter', 'other-model', 'asst-cross')
    const user: RequestMessage = createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'go' }] })
    const messages = deepFreeze([sameAdapterMsg, crossAdapterMsg, user])

    const chunks: StreamChunk[] = []
    for await (const chunk of ctx.llm.stream({
      provider: ROUTE,
      model: 'orchestrator',
      messages,
    } as GenerateOptions)) {
      chunks.push(chunk)
    }

    assert.equal(target.calls.length, 1, `expected target stream call, got chunks: ${JSON.stringify(chunks)}`)
    const receivedSame = target.calls[0]!.messages[0]
    const receivedCross = target.calls[0]!.messages[1]
    assert.equal(receivedSame?.role, 'assistant')
    assert.equal(receivedCross?.role, 'assistant')
    if (receivedSame?.role === 'assistant') {
      assert.equal(receivedSame.source.provider, 'digitalvolvo-ext')
      assert.equal(receivedSame.source.model, 'volvo-auto')
      assert.deepEqual(
        receivedSame.source.replayState,
        (sameAdapterMsg as Extract<RequestMessage, { role: 'assistant' }>).source.replayState,
      )
    }
    if (receivedCross?.role === 'assistant') {
      assert.equal(receivedCross.source.provider, 'other-adapter')
      assert.equal(receivedCross.source.model, 'other-model')
      assert.equal(receivedCross.source.replayState, undefined, 'cross-adapter replayState must still be stripped by LlmRuntime.forAdapter')
    }
  } finally {
    await runtimeFiber.dispose()
  }
})
