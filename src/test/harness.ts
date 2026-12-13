/**
 * The shared test harness: a real cordis context with the orchestrator mounted
 * on the host services it expects, plus a fake Agent that records what the loop
 * asks it to do.
 *
 * Extracted from orchestrator.test.ts so the decision-layer tests drive the
 * exact same mount. Behaviour is unchanged by the move — this file only adds
 * the `export` keywords and takes its imports from the modules it uses.
 */
import { Context } from '@deepseek-ai/cordis'
import { SessionId } from '@deepseek-ai/dsh-session'
import type { Session } from '@deepseek-ai/dsh-session'
// dsh 0.3.0 seam: `@deepseek-ai/dsh-session` is types/guards only. The store
// plugin (`ctx.sessions`) is `@deepseek-ai/dsh-session-store`, the abstract
// `ctx.sessionData` service it prepares sessions over is provided by
// `@deepseek-ai/dsh-session-data-persisted`, and `sessions.create(id)` became
// `sessionData.create(id, meta)` → `sessions.prepare(data, { mode })` →
// `enter` → `announce` (the same steps the host's agent loop takes).
import SessionStore from '@deepseek-ai/dsh-session-store'
import PersistedSessionData from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import { Config } from '../config.js'
import Orchestrator, { ROUTE } from '../index.js'

export function makeRawConfig(overrides: Record<string, unknown> = {}) {
  return {
    enabled: true,
    workspaceScoped: false,
    planner: { provider: 'zai', model: 'glm-5.4', effort: 'high' },
    executor: { provider: 'zai', model: 'glm-5.3-flash', effort: 'low' },
    ...overrides,
  }
}

export function makeConfig(overrides: Record<string, unknown> = {}) {
  return Config(makeRawConfig(overrides))
}

export async function mountRealSessionOrchestrator(
  overrides: Record<string, unknown> = {},
  services: {
    skills?: { register?: (skill: unknown) => () => void, list: (options?: unknown) => Promise<unknown[]>, get: (name: string, options?: unknown) => Promise<unknown> }
    workingDirectory?: { ensure?: (agent: unknown, signal?: AbortSignal) => Promise<string>, get?: (session: unknown) => string }
    sandboxPolicy?: { resolve: (request?: unknown) => { mode: 'read-only' | 'workspace-write' | 'danger-full-access' } }
    userQuestions?: { ask: (request: { questions: unknown[], agent?: unknown, signal?: AbortSignal }) => Promise<{ answers?: Array<{ id: string, selected?: string[], custom?: string }> }> }
    /** Settings stub; every `mutate(ns, ops)` call is recorded so a test can assert the config write. */
    settings?: { mutate: (ns: string, ops: readonly { op: string, path: readonly string[], value?: unknown }[]) => Promise<void> }
  } = {},
) {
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
  const tools = new Map<string, { execute: (args: unknown, exec: unknown) => Promise<unknown> }>()
  /**
   * Per-Agent tool visibility, keyed by tool name (off-cleanup gate tests).
   * dsh 0.3.0 removed the registration-time `when` predicate: the plugin now
   * includes an `AgentToolRegistry` and calls `set(agent, names)`, so the
   * answer for one agent is `registry.get(name, agent)`. The callable keeps the
   * old `({ agent }) => boolean` shape so gate tests read the same.
   */
  const toolWhen = new Map<string, (context: { agent: unknown, modelSelection: unknown }) => boolean>()
  const commands = new Map<string, (inv: { agent: unknown, rawInput: string, signal?: AbortSignal }) => Promise<unknown>>()
  const sessionsFiber = ctx.plugin(SessionStore)
  const dataFiber = ctx.plugin(PersistedSessionData)
  const projFiber = ctx.plugin(SessionProjectionRegistry)
  // Capture the registered prompt sections so a test can render the exact text
  // a step would run with — the host assembles them once, before `pre-step`.
  const sections = new Map<string, { name: string, text: (context: { agent: unknown }) => string }>()
  ctx.provide('systemPrompt', {
    getSectionOrder: () => 100,
    section: (section: { name: string, text: (context: { agent: unknown }) => string }) => {
      sections.set(section.name, section)
      return () => {}
    },
  } as never)
  ctx.provide('tools', {
    register: (tool: { name: string, execute: (args: unknown, exec: unknown) => Promise<unknown> }) => {
      tools.set(tool.name, tool)
    },
    // dsh 0.3.0 per-Agent seam: an `AgentToolRegistry` exposes each tool to an
    // Agent only after `set(agent, names)`; `get(name, agent)` is that answer.
    // The definitions stay reachable unconditionally (as the unscoped view lists
    // them), so tests call the bodies exactly as before; only the gate reads
    // the per-Agent set.
    include: (registry: { get: (name: string, scope?: unknown) => unknown, getAll: (scope?: unknown) => readonly { name: string, execute: (args: unknown, exec: unknown) => Promise<unknown> }[] }) => {
      for (const tool of registry.getAll()) {
        tools.set(tool.name, tool)
        toolWhen.set(tool.name, (context) => registry.get(tool.name, context.agent) !== undefined)
      }
      return () => {}
    },
    guard: () => {},
  } as never)
  ctx.provide('llm', {
    registerAdapter: () => {},
    resolveModelInfo: async () => ({}),
    stream: () => (async function* () {})(),
  } as never)
  ctx.provide('agents', {
    get: (id: string) => agents.get(id),
    list: () => [...agents.values()],
    turnBoundaryOf: () => ({ openTurnStartSeq }),
  } as never)
  ctx.provide('commands', {
    register: (cmd: { name: string, handler: (inv: { agent: unknown, rawInput: string, signal?: AbortSignal }) => Promise<unknown> }) => { commands.set(cmd.name, cmd.handler) },
  } as never)
  if (services.skills !== undefined) ctx.provide('skills', services.skills as never)
  if (services.workingDirectory !== undefined) ctx.provide('workingDirectory', services.workingDirectory as never)
  if (services.sandboxPolicy !== undefined) ctx.provide('sandboxPolicy', services.sandboxPolicy as never)
  if (services.userQuestions !== undefined) ctx.provide('userQuestions', services.userQuestions as never)
  if (services.settings !== undefined) ctx.provide('settings', services.settings as never)

  const orcFiber = ctx.plugin(Orchestrator, makeRawConfig({
    planner: { provider: 'zai', model: 'glm-5.4', effort: '' },
    executor: { provider: 'opencode', model: 'hy4-flash', effort: 'high' },
    ...overrides,
  }))
  await dataFiber.await()
  await sessionsFiber.await()
  await projFiber.await()
  await orcFiber.await()
  const orchestrator = ctx.get('orchestrator') as Orchestrator
  return {
    ctx,
    orchestrator,
    listeners,
    agents,
    tools,
    toolWhen,
    commands,
    /** The orchestrator fiber itself, so a test can dispose/remount ONLY the loop (a restart). */
    orcFiber,
    /** Render `orchestrator:role` exactly as `systemPrompt.assemble()` would. */
    roleSectionText: (agent: unknown) => sections.get('orchestrator:role')?.text({ agent }) ?? '',
    setOpenTurn: (seq: number | null) => { openTurnStartSeq = seq },
    dispose: async () => {
      await orcFiber.dispose()
      await projFiber.dispose()
      await sessionsFiber.dispose()
      await dataFiber.dispose()
    },
  }
}

/**
 * A real, live, top-level session in the mounted store — the 0.3.0 form of the
 * old `sessions.create(id)`: data first, then a store-owned Session, entered
 * and announced (appends are refused until the announcement completes). Like
 * the old call it records no `cwd`, so the workspace config layer stays
 * covered by its own tests rather than by the process cwd.
 */
export async function createSession(env: Pick<Awaited<ReturnType<typeof mountRealSessionOrchestrator>>, 'ctx'>, id: string): Promise<Session> {
  const data = await env.ctx.sessionData.create(SessionId(id))
  const session = env.ctx.sessions.prepare(data, { mode: 'create' })
  env.ctx.sessions.enter(session)
  env.ctx.sessions.announce(session)
  return session
}

export function makeFakeAgent(session: { header: { id: string }, append: (type: string, data: unknown) => unknown }, initial: { provider: string, model: string, reasoningEffort?: string }) {
  let current = initial
  const selectedHistory: Array<{ provider: string, model: string, reasoningEffort?: string }> = []
  const steered: unknown[] = []
  return {
    session,
    inbox: { nextStep: [] as unknown[] },
    selectedHistory,
    steered,
    steer: (message: unknown) => { steered.push(message) },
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

