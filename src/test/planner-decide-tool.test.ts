import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ROUTE } from '../index.js'
import {
  DECIDE,
  formatDecisionToolText,
  normalizeDecisionQuestions,
  scanOutboundSecrets,
} from '../planner-decide-tool.js'
import { parsePlanProofMode } from '../skills.js'
import { createSession, makeFakeAgent, mountRealSessionOrchestrator } from './harness.js'

function userMsg(text: string, kind: 'user' | 'steering' = 'user') {
  return {
    id: `${kind}-${Math.random().toString(36).slice(2, 8)}`,
    source: { kind },
    content: [{ type: 'text', text }],
  }
}

test('normalizeDecisionQuestions validates choice, noul (bilateral auto-fill), and score', () => {
  const ok = normalizeDecisionQuestions({
    proof_tier: {
      type: 'choice',
      instructions: 'Which proof tier fits?',
      criteria: {
        full: 'High-risk runtime change',
        quick: 'Focused fix with unit tests',
        none: 'Docs only',
      },
    },
    needs_clarify: {
      type: 'noul',
      instructions: 'Does the request have unresolved ambiguity?',
    },
    risk_score: {
      type: 'score',
      instructions: 'How risky is this change?',
      criteria: ['Low — trivial', 'Medium — scoped', 'High — cross-cutting'],
    },
  })
  assert.equal(ok.ok, true)
  if (!ok.ok) return
  assert.deepEqual(ok.questions.needs_clarify?.criteria, {
    true: 'Does the request have unresolved ambiguity?',
    false: 'NOT: Does the request have unresolved ambiguity?',
  })

  assert.equal(normalizeDecisionQuestions({}).ok, false)
  assert.equal(normalizeDecisionQuestions({
    bad: { type: 'choice', instructions: 'x', criteria: { only_one: 'desc' } },
  }).ok, false)
  assert.equal(normalizeDecisionQuestions({
    bad: { type: 'score', instructions: 'x', criteria: ['only-one'] },
  }).ok, false)
  assert.equal(normalizeDecisionQuestions({
    bad: { type: 'noul', instructions: 'x', criteria: { true: 'yes' } },
  }).ok, false)
  assert.equal(normalizeDecisionQuestions({
    '1bad': { type: 'noul', instructions: 'x' },
  }).ok, false)
  const nine: Record<string, unknown> = {}
  for (let i = 0; i < 9; i += 1) nine[`q${i}`] = { type: 'noul', instructions: 'x' }
  assert.equal(normalizeDecisionQuestions(nine).ok, false)
})

test('scanOutboundSecrets blocks credential patterns without echoing secrets and allows short prose', () => {
  assert.equal(scanOutboundSecrets('Please discuss how to set an sk-or-v1- key in env.'), undefined)
  assert.equal(scanOutboundSecrets('Normal planning state for a button fix.'), undefined)

  const samples: Array<[string, string]> = [
    ['jwt', 'token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U'],
    ['openrouter_key', `sk-or-v1-${'a'.repeat(24)}`],
    ['anthropic_key', `sk-ant-${'b'.repeat(24)}`],
    ['openai_project_key', `sk-proj-${'c'.repeat(24)}`],
    ['openai_key', `sk-${'d'.repeat(24)}`],
    ['github_token', `ghp_${'e'.repeat(24)}`],
    ['github_pat', `github_pat_${'f'.repeat(24)}`],
    ['gitlab_pat', `glpat-${'g'.repeat(24)}`],
    ['google_api_key', `AIza${'h'.repeat(24)}`],
    ['aws_access_key', 'AKIAIOSFODNN7EXAMPLE'],
    ['pem_private_key', '-----BEGIN RSA PRIVATE KEY-----\nsecret'],
  ]
  for (const [expected, text] of samples) {
    const hit = scanOutboundSecrets(text)
    assert.ok(hit !== undefined, `expected ${expected} to be blocked`)
    assert.equal(hit.pattern, expected)
  }
})

test('formatDecisionToolText formats ok answers and failures cleanly', () => {
  const okText = formatDecisionToolText({
    ok: true,
    model: 'jev-1.14',
    latencyMs: 42,
    truncated: false,
    answers: {
      tier: { kind: 'choice', value: 'quick', confidence: 0.91, probabilities: { full: 0.05, quick: 0.91, none: 0.04 } },
      ambiguous: { kind: 'noul', value: 0.12 },
      risk: { kind: 'score', value: 0.8, legend: 'Low', confidence: 0.77, probabilities: { Low: 0.8, High: 0.2 } },
    },
  })
  assert.match(okText, /Decision \(jev-1\.14, 42ms\):/)
  assert.match(okText, /tier: choice=quick \(conf=0\.91\)/)
  assert.match(okText, /ambiguous: noul=0\.12/)
  assert.match(okText, /risk: score=0\.80 \(Low\) \(conf=0\.77\)/)

  const errText = formatDecisionToolText({ ok: false, code: 'secret_blocked', message: 'matched jwt' })
  assert.match(errText, /orchestrator_decide unavailable \(secret_blocked\): matched jwt/)
  assert.match(errText, /Fall back and decide directly/)
})

test('orchestrator_decide mounts only when decisionEnabled=true, stays KV-cache invariant, and works without site switches', async () => {
  const preStepOf = (env: Awaited<ReturnType<typeof mountRealSessionOrchestrator>>) => env.listeners.get('agent/pre-step')?.[0]!
  const preExecOf = (env: Awaited<ReturnType<typeof mountRealSessionOrchestrator>>) => env.listeners.get('tools/pre-execute')?.[0]!
  const orchestratorNotices = (messages: readonly unknown[]) =>
    (messages as Array<{ source?: { kind?: string }, content?: Array<{ text?: string }> }>)
      .filter(m => m.source?.kind === 'dsh-orchestrator')
      .map(m => (m.content ?? []).map(b => b.text ?? '').join('\n'))

  // 1. Disabled → tool is NOT mounted, pre-execute denies with fallback guidance, zero decision notices on cold activation.
  const envOff = await mountRealSessionOrchestrator({ decisionEnabled: false })
  try {
    const session = await createSession(envOff, 's-decide-off')
    const agent = makeFakeAgent(session, { provider: ROUTE, model: 'orchestrator' })
    envOff.agents.set(session.header.id, agent)
    const d = await preStepOf(envOff)(
      { agent, messages: [userMsg('implement x')], signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [] }),
    ) as { messages: unknown[] }
    assert.equal(orchestratorNotices(d.messages).length, 0)
    assert.equal(envOff.toolWhen.get(DECIDE)?.({ agent, modelSelection: undefined }), false)
    const deny = await preExecOf(envOff)(
      { agent, name: DECIDE, arguments: {}, signal: new AbortController().signal },
      async () => ({ kind: 'allow' }),
    ) as { kind: string, reason?: string }
    assert.equal(deny.kind, 'deny')
    assert.match(deny.reason ?? '', /decide directly/)
  } finally {
    await envOff.dispose()
  }

  // 1b. Enabled with invalid backend/model pairing (`native` + `gemini-decision-1`) → NOT mounted and denied.
  const envBad = await mountRealSessionOrchestrator({
    decisionEnabled: true,
    decisionBackend: 'native',
    decisionModel: 'gemini-decision-1',
  })
  try {
    const session = await createSession(envBad, 's-decide-bad-pair')
    const agent = makeFakeAgent(session, { provider: 'zai', model: 'glm-5.4' })
    envBad.agents.set(session.header.id, agent)
    agent.model.select({ provider: ROUTE, model: 'orchestrator' })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(envBad.toolWhen.get(DECIDE)?.({ agent, modelSelection: undefined }), false)
    const deny = await preExecOf(envBad)(
      { agent, name: DECIDE, arguments: {}, signal: new AbortController().signal },
      async () => ({ kind: 'allow' }),
    ) as { kind: string, reason?: string }
    assert.equal(deny.kind, 'deny')
    assert.match(deny.reason ?? '', /decide directly/)
  } finally {
    await envBad.dispose()
  }

  // 2. Enabled with all 3 automatic sites OFF → mounted stably across Planner ↔ Executor.
  let fetchCount = 0
  let failNext = false
  let lastBody: Record<string, unknown> | undefined
  const env = await mountRealSessionOrchestrator({
    decisionEnabled: true,
    decisionClassify: false,
    decisionReview: false,
    decisionGoal: false,
    decisionBackend: 'go',
    decisionModel: 'jev-1.14',
  })
  const orch = env.orchestrator as unknown as {
    decisionApiKeyOverride?: string
    decisionFetchImpl?: typeof fetch
    caller(): { getStats(): { calls: number, failures: number, skipped: number, bySite: Record<string, number> } }
  }
  const savedGoKey = process.env.OPENCODE_GO_API_KEY
  process.env.OPENCODE_GO_API_KEY = 'test-key'
  orch.decisionApiKeyOverride = 'test-key'
  orch.decisionFetchImpl = (async (_url, init) => {
    fetchCount += 1
    if (failNext) return new Response('boom', { status: 500 })
    lastBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
    return new Response(JSON.stringify({
      model: 'jev-1.14',
      answers: {
        tier: { type: 'choice', choice: 'quick', confidence: 0.88, probabilities: { full: 0.08, quick: 0.88, none: 0.04 } },
        ambiguous: { type: 'noul', noul: 0.15 },
      },
      usage: { input_tokens: 100, output_tokens: 10 },
    }), { status: 200, headers: { 'content-type': 'application/json' } })
  }) as typeof fetch

  try {
    const session = await createSession(env, 's-decide-on')
    const agent = makeFakeAgent(session, { provider: 'zai', model: 'glm-5.4' })
    env.agents.set(session.header.id, agent)
    agent.model.select({ provider: ROUTE, model: 'orchestrator' })
    await new Promise(resolve => setImmediate(resolve))

    assert.equal(env.toolWhen.get(DECIDE)?.({ agent, modelSelection: undefined }), true)
    const decideTool = env.tools.get(DECIDE)
    assert.ok(decideTool)

    // Secret in state is blocked BEFORE network call.
    const blocked = await decideTool.execute({
      state: `token is sk-or-v1-${'z'.repeat(24)}`,
      questions: { ambiguous: { type: 'noul', instructions: 'is ambiguous?' } },
    }, { agent, signal: new AbortController().signal }) as { ok: boolean, code?: string, message?: string, fallback?: string }
    assert.equal(blocked.ok, false)
    assert.equal(blocked.code, 'secret_blocked')
    assert.equal(blocked.fallback, 'decide_directly')
    assert.equal(fetchCount, 0)
    assert.doesNotMatch(blocked.message ?? '', /zzzz/)

    // Valid planner call hits the backend, auto-fills bilateral noul, increments calls (not bySite).
    const res = await decideTool.execute({
      state: 'Fix a typo in parseDuration helper with existing unit tests.',
      questions: {
        tier: { type: 'choice', instructions: 'Proof tier?', criteria: { full: 'Heavy', quick: 'Fast', none: 'None' } },
        ambiguous: { type: 'noul', instructions: 'Any ambiguity?' },
      },
    }, { agent, signal: new AbortController().signal }) as { ok: boolean, model?: string, answers?: Record<string, { kind: string, value: unknown }> }
    assert.equal(res.ok, true)
    assert.equal(fetchCount, 1)
    assert.equal(res.model, 'jev-1.14')
    assert.equal(res.answers?.tier?.value, 'quick')
    assert.equal(res.answers?.ambiguous?.value, 0.15)
    assert.deepEqual(
      ((lastBody?.questions as Record<string, { criteria?: unknown }>).ambiguous)?.criteria,
      { true: 'Any ambiguity?', false: 'NOT: Any ambiguity?' },
    )
    const stats = orch.caller().getStats()
    assert.equal(stats.calls, 1)
    assert.deepEqual(stats.bySite, { classify: 0, review: 0, goal: 0 })

    // Fail-open on HTTP 500.
    failNext = true
    const failed = await decideTool.execute({
      state: 'Small change.',
      questions: { ambiguous: { type: 'noul', instructions: 'Any ambiguity?' } },
    }, { agent, signal: new AbortController().signal }) as { ok: boolean, code?: string, fallback?: string }
    assert.equal(failed.ok, false)
    assert.equal(failed.fallback, 'decide_directly')
    assert.ok(typeof failed.code === 'string' && failed.code !== '')

    // Hand off with explicit proofMode: 'quick' overriding `## Proof: full` in markdown.
    const handoff = env.tools.get('orchestrator_handoff')!
    await handoff.execute({
      plan: '# Quick fix\n## Goal\nx\n## Proof\nfull\n## Steps\n1. Fix',
      proofMode: 'quick',
    }, { agent, signal: new AbortController().signal })
    assert.equal(env.orchestrator.state(session).role, 'executor')
    assert.equal(parsePlanProofMode(env.orchestrator.state(session).plan ?? ''), 'quick')
    // Tool remains stably mounted for KV-cache invariance even during executor role.
    assert.equal(env.toolWhen.get(DECIDE)?.({ agent, modelSelection: undefined }), true)

    // Executor call is denied both by pre-execute policy and inside execute().
    const preExec = env.listeners.get('tools/pre-execute')?.[0]
    assert.ok(preExec)
    const deny = await preExec(
      { agent, name: DECIDE, arguments: {}, signal: new AbortController().signal },
      async () => ({ kind: 'allow' }),
    ) as { kind: string }
    assert.equal(deny.kind, 'deny')
    await assert.rejects(
      () => decideTool.execute({ state: 'x', questions: { a: { type: 'noul', instructions: 'y' } } }, { agent }),
      /executor cannot call orchestrator_decide/,
    )

    // Executor pre-step does NOT receive `proof-it-works` under proofMode: 'quick'.
    const preStep = env.listeners.get('agent/pre-step')?.[0]
    assert.ok(preStep)
    const execStep = await preStep(
      { agent, messages: [userMsg('Handoff accepted', 'steering')], signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [] }),
    ) as { messages: unknown[] }
    assert.equal(execStep.messages.length, 0)
  } finally {
    if (savedGoKey === undefined) delete process.env.OPENCODE_GO_API_KEY
    else process.env.OPENCODE_GO_API_KEY = savedGoKey
    await env.dispose()
  }
})

test('orchestrator_decide hot-toggle true -> false unmounts tool, emits one fallback notice, and denies calls', async () => {
  const env = await mountRealSessionOrchestrator({
    decisionEnabled: true,
    decisionBackend: 'go',
    decisionModel: 'jev-1.14',
  })
  try {
    const session = await createSession(env, 's-decide-toggle')
    const agent = makeFakeAgent(session, { provider: 'zai', model: 'glm-5.4' })
    env.agents.set(session.header.id, agent)
    agent.model.select({ provider: ROUTE, model: 'orchestrator' })
    await new Promise(resolve => setImmediate(resolve))

    const preStep = env.listeners.get('agent/pre-step')?.[0]!
    const preExec = env.listeners.get('tools/pre-execute')?.[0]!
    const noticesOf = (messages: readonly unknown[]) =>
      (messages as Array<{ source?: { kind?: string }, content?: Array<{ text?: string }> }>)
        .filter(m => m.source?.kind === 'dsh-orchestrator')
        .map(m => (m.content ?? []).map(b => b.text ?? '').join('\n'))

    assert.equal(env.toolWhen.get(DECIDE)?.({ agent, modelSelection: undefined }), true)
    const onStep = await preStep({ agent, messages: [], signal: new AbortController().signal }, async () => ({ kind: 'enter', messages: [] })) as { messages: unknown[] }
    assert.match(noticesOf(onStep.messages)[0] ?? '', /Decision tool available: `orchestrator_decide` \(go\/jev-1\.14\)/)
    const steadyOn = await preStep({ agent, messages: [], signal: new AbortController().signal }, async () => ({ kind: 'enter', messages: [] })) as { messages: unknown[] }
    assert.equal(noticesOf(steadyOn.messages).length, 0)

    // Hot-disable decisionEnabled and sync tools.
    const config = (env.orchestrator as unknown as { config: Record<string, unknown> }).config
    config.decisionEnabled = { get: () => false }
    ;(env.orchestrator as unknown as { syncAgentTools(a: unknown): void }).syncAgentTools(agent)

    assert.equal(env.toolWhen.get(DECIDE)?.({ agent, modelSelection: undefined }), false)
    const deny = await preExec({ agent, name: DECIDE, arguments: {}, signal: new AbortController().signal }, async () => ({ kind: 'allow' })) as { kind: string, reason?: string }
    assert.equal(deny.kind, 'deny')
    assert.match(deny.reason ?? '', /decide directly/)

    const offStep = await preStep({ agent, messages: [], signal: new AbortController().signal }, async () => ({ kind: 'enter', messages: [] })) as { messages: unknown[] }
    const offNotices = noticesOf(offStep.messages)
    assert.equal(offNotices.length, 1)
    assert.match(offNotices[0]!, /Decision tool unavailable/)

    const steadyOff = await preStep({ agent, messages: [], signal: new AbortController().signal }, async () => ({ kind: 'enter', messages: [] })) as { messages: unknown[] }
    assert.equal(noticesOf(steadyOff.messages).length, 0)
  } finally {
    await env.dispose()
  }
})
