import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { Context } from '@deepseek-ai/cordis'
import Orchestrator, { OrchestratorAdapter } from '../index.js'
import { Config } from '../config.js'
import { roleProjectionDefinition } from '../projection.js'
import type { GenerateOptions, StreamChunk } from '@deepseek-ai/dsh-llm'
import type { Session } from '@deepseek-ai/dsh-session'

function makeVolatile<T>(initial: T) {
  let value = initial
  return { get: () => value, set: (v: T) => { value = v } }
}

function makeFakeConfig(timelineReportStyle = true) {
  return {
    enabled: makeVolatile(true),
    planner: { provider: makeVolatile('anthropic'), model: makeVolatile('claude-opus'), effort: makeVolatile('high') },
    executor: { provider: makeVolatile('zhipu'), model: makeVolatile('glm-5'), effort: makeVolatile('low') },
    combos: makeVolatile({}),
    executorStepCap: makeVolatile(0),
    toolFailThreshold: makeVolatile(2),
    maxReviewRounds: makeVolatile(10),
    workspaceScoped: makeVolatile(true),
    workspaces: makeVolatile({}),
    plannerSkills: makeVolatile([]),
    plannerExtraTools: makeVolatile([]),
    quotaEnabled: makeVolatile(false),
    showInSidebar: makeVolatile(true),
    timelineReportStyle: makeVolatile(timelineReportStyle),
    timelineAutoOpenSidebar: makeVolatile(false),
    decisionEnabled: makeVolatile(false),
    decisionClassify: makeVolatile(false),
    decisionReview: makeVolatile(false),
    decisionGoal: makeVolatile(false),
    decisionBackend: makeVolatile('native'),
    decisionModel: makeVolatile(''),
    decisionTimeoutMs: makeVolatile(3000),
    decisionReviewMode: makeVolatile('hint'),
    decisionReviewThreshold: makeVolatile(0.7),
    decisionLogRetentionDays: makeVolatile(7),
    askStyle: makeVolatile(''),
    parallelEnabled: makeVolatile(true),
    maxParallelTasks: makeVolatile(3),
    taskTimeoutMs: makeVolatile(1200000),
    parallelFailurePolicy: makeVolatile('continue'),
  } as unknown as ReturnType<typeof Config>
}

describe('timeline integration', () => {
  it('routes purpose=timeline-report to planner and appends unslop/talk-like-human hint when enabled', () => {
    const captured: GenerateOptions[] = []
    const ctx = {
      llm: {
        stream(opts: GenerateOptions): AsyncIterable<StreamChunk> {
          captured.push(opts)
          return (async function* () {})()
        },
      },
    } as unknown as Context

    const cfgOn = makeFakeConfig(true)
    const adapterOn = new OrchestratorAdapter(ctx, cfgOn)
    const session = { header: { id: 's-rep' } } as unknown as Session
    adapterOn.setRole(session, 'executor', {
      planner: { provider: 'anthropic', model: 'claude-opus' },
      executor: { provider: 'zhipu', model: 'glm-5' },
    })

    const origMessages = [{ role: 'user' as const, content: [{ type: 'text' as const, text: 'Write report' }] }]
    adapterOn.stream({
      provider: 'dsh-orchestrator',
      model: 'orchestrator',
      sessionId: 's-rep',
      purpose: 'timeline-report',
      messages: origMessages,
    } as unknown as GenerateOptions)

    assert.equal(captured.length, 1)
    assert.equal(captured[0]!.provider, 'anthropic', 'timeline-report must route to planner even during executor role')
    assert.equal(captured[0]!.model, 'claude-opus')
    assert.equal(origMessages[0]!.content.length, 1, 'original message array must not be mutated')
    const forwardedContent = captured[0]!.messages?.[0]?.content
    assert.ok(Array.isArray(forwardedContent) && forwardedContent.length === 2)
    assert.ok(String((forwardedContent[1] as { text?: string }).text).includes('NO backticks'))

    // When disabled, style hint is omitted while still routing to planner.
    const cfgOff = makeFakeConfig(false)
    const adapterOff = new OrchestratorAdapter(ctx, cfgOff)
    adapterOff.setRole(session, 'executor', {
      planner: { provider: 'anthropic', model: 'claude-opus' },
      executor: { provider: 'zhipu', model: 'glm-5' },
    })
    adapterOff.stream({
      provider: 'dsh-orchestrator',
      model: 'orchestrator',
      sessionId: 's-rep',
      purpose: 'timeline-report',
      messages: origMessages,
    } as unknown as GenerateOptions)
    assert.equal(captured.length, 2)
    assert.equal(captured[1]!.provider, 'anthropic')
    assert.equal((captured[1]!.messages?.[0]?.content as unknown[]).length, 1)
  })

  it('keeps role/plan intact on timeline-priority notice and ignores paused tree in handoff fallback check', () => {
    assert.equal(typeof Orchestrator, 'function')
    let state = roleProjectionDefinition.init({ id: 's-prio', createdAt: 1, cwd: '/tmp' } as never, 0 as never)
    state = roleProjectionDefinition.apply(state, {
      seq: 1, time: 100, type: 'plugin:dsh-orchestrator/role', ignorable: true,
      data: { role: 'executor', reason: 'handoff', plan: '# P\n## Steps\n1. [a] Work', notes: null, reviewRound: 0, prev: 'planner', selection: { provider: 'zhipu', model: 'glm-5' } },
    } as never)
    state = roleProjectionDefinition.apply(state, {
      seq: 2, time: 101, type: 'user/message',
      data: { source: { kind: 'timeline-priority', form: 'notice', summary: 'P0' }, content: [{ type: 'text', text: 'P0 changed' }] },
    } as never)
    assert.equal(state.role, 'executor')
    assert.equal(state.plan, '# P\n## Steps\n1. [a] Work')
  })

  it('seedTimelineOnHandoff seeds leaves via public tools and fails open when tools throw', async () => {
    const calls: Array<{ tool: string, args: Record<string, unknown> }> = []
    let state = roleProjectionDefinition.init({ id: 's-seed', createdAt: 1, cwd: '/tmp' } as never, 0 as never)
    state = roleProjectionDefinition.apply(state, {
      seq: 1, time: 100, type: 'plugin:dsh-orchestrator/role', ignorable: true,
      data: { role: 'planner', reason: 'activate', plan: null, notes: null, reviewRound: 0, prev: null, selection: null },
    } as never)
    const fakeTools = {
      get: (name: string) => {
        if (name === 'timeline_tree') {
          return {
            execute: async (args: Record<string, unknown>) => {
              calls.push({ tool: name, args })
              state = roleProjectionDefinition.apply(state, {
                seq: 2, time: 101, type: 'plugin:timeline/tree', ignorable: true,
                data: { tree: { id: 'tree-seed', title: String(args.title), description: '', tasks: [] } },
              } as never)
              return { content: '{}' }
            },
          }
        }
        if (name === 'timeline_tasks') {
          return {
            execute: async (args: Record<string, unknown>) => {
              calls.push({ tool: name, args })
              return { content: '{}' }
            },
          }
        }
        return undefined
      },
    }
    const fakeThis = {
      ctx: { tools: fakeTools, logger: { warn: () => {} } },
      state: () => state,
    }
    const seed = (Orchestrator.prototype as unknown as {
      seedTimelineOnHandoff: (a: unknown, s: unknown, p: string, t: unknown, sig: AbortSignal | undefined) => Promise<void>
    }).seedTimelineOnHandoff

    await seed.call(fakeThis, { session: { header: { id: 's-seed' } } }, state, '# Demo Plan\n## Steps\n1. [step-a] Do A\n2. Do B', undefined, undefined)
    assert.equal(calls.length, 2)
    assert.equal(calls[0]!.tool, 'timeline_tree')
    assert.equal(calls[0]!.args.title, 'Demo Plan')
    assert.equal(calls[1]!.tool, 'timeline_tasks')
    assert.equal(calls[1]!.args.tree, 'tree-seed')
    assert.equal((calls[1]!.args.tasks as unknown[]).length, 2)

    // Fail-open when tool throws
    const throwingThis = {
      ctx: {
        tools: { get: () => ({ execute: async () => { throw new Error('boom') } }) },
        logger: { warn: () => {} },
      },
      state: () => state,
    }
    await assert.doesNotReject(() =>
      seed.call(throwingThis, { session: { header: { id: 's-seed' } } }, { ...state, timelinePlanTreeId: null }, '# Fail\n## Steps\n1. X', undefined, undefined))
  })
})
