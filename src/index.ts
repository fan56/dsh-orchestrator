/**
 * dsh-orchestrator — loop-layer role switching (wayfinder tickets 003 / 004 v2 / 009).
 *
 * A `orchestrator/role` log event + session projection records the current
 * role (planner | executor | inactive). The plugin switches the agent's model
 * at the step boundary (`agent/pre-step`), enforces the planner's read-only
 * rule at `tools/pre-execute`, renders the role prompt as a system-prompt
 * section, and returns control to the planner on `agent/turn-stopping`.
 *
 * The virtual route `dsh-orchestrator` is only a trigger: when a step is
 * about to run on it, the shim rewrites the selection to the real planner
 * model and activates the loop. The passthrough adapter below is a safety
 * fallback for the case the shim never sees the step.
 */
import { Context, Service } from '@deepseek-ai/cordis'
import { LlmAdapter, ReasoningEffortId, createUserMessage } from '@deepseek-ai/dsh-llm'
import type {
  GenerateOptions,
  LlmModelInfo,
  LlmProviderInfo,
  LlmResolvedModelInfo,
  StreamChunk,
  UserMessage,
} from '@deepseek-ai/dsh-llm'
import type { Agent, ModelSelection, PreStepDecision } from '@deepseek-ai/dsh-agent'
import { appendPluginRecord } from '@deepseek-ai/dsh-session'
import type { Session } from '@deepseek-ai/dsh-session'
import type { ProjectionHandle } from '@deepseek-ai/dsh-session-projection'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { CommandDefinitionId } from '@deepseek-ai/dsh-commands'
import { Config } from './config.js'
import type { Config as OrchestratorConfig } from './config.js'
import { nextReviewRound, roleEvent, roleProjectionDefinition, sameSelection } from './projection.js'
import { PLAN_MAX_CHARS, PLANNER_ALLOWED_TOOLS, ROLE_RECORD } from './types.js'
import type { Role, RoleEvent, RoleSelection, RoleUnitState } from './types.js'
import { NOTICES, executorSection, plannerSection } from './prompts.js'
import type { AskUserQuestionAnswerItem, AskUserQuestionItem } from '@deepseek-ai/dsh-user-questions'
import type { LlmCatalog, WizardValues } from './wizard.js'
import { modelQuestions, opsFromAnswers, parseRoutePick, pick, routeQuestions } from './wizard.js'

export { Config } from './config.js'
export type { Config as OrchestratorConfig } from './config.js'
export type * from './types.js'

declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap {
    'dsh-orchestrator': { kind: 'dsh-orchestrator' } & ContextFormed
  }
}
import type { ContextFormed } from '@deepseek-ai/dsh-llm'

export const name = 'dsh-orchestrator'
export const ROUTE = 'dsh-orchestrator'
export const HANDOFF = 'orchestrator_handoff'

const HANDOFF_DESCRIPTION
  = 'Planner only. Hand the plan to the executor model, which carries it out from the next step. '
  + 'Call it once per plan. After the executor returns (review), call it again with the same plan '
  + 'and `notes` describing what to fix; otherwise answer the user.'

/** A configured route with a non-empty provider and model, or `undefined`. */
function routeOf(route: { provider: { get(): string }, model: { get(): string }, effort: { get(): string } }): RoleSelection | undefined {
  const provider = route.provider.get()
  const model = route.model.get()
  if (provider === '' || model === '') return undefined
  const effort = route.effort.get()
  return { provider, model, ...(effort === '' ? {} : { reasoningEffort: ReasoningEffortId(effort) }) }
}

function notice(text: string): UserMessage {
  return createUserMessage({
    content: [{ type: 'text', text }],
    source: { kind: 'dsh-orchestrator', form: 'notice', summary: text },
  })
}

function withNotice(decision: PreStepDecision, text: string): PreStepDecision {
  return decision.kind === 'enter' ? { ...decision, messages: [...decision.messages, notice(text)] } : decision
}

function depthOf(session: Session): number {
  return session.header.delegationDepth ?? 0
}

/**
 * Passthrough for the one step the shim cannot reach: the loop captures the
 * step's selection before `agent/pre-step` runs (`agent-loop agent.ts:294`),
 * so a route picked in the picker serves its first step here. The request is
 * forwarded to the planner route with the planner's effort; later steps run
 * on the real route directly. The session title request follows the same
 * path.
 */
class OrchestratorAdapter extends LlmAdapter {
  constructor(
    private readonly ctx: Context,
    private readonly config: OrchestratorConfig,
  ) {
    super()
  }

  override providerInfo(provider: string): LlmProviderInfo {
    return { id: provider, name: 'Orchestrator' }
  }

  override listModels(_provider: string): Promise<readonly LlmModelInfo[]> {
    return Promise.resolve(this.config.enabled.get()
      ? [{ provider: ROUTE, id: 'orchestrator', name: 'Orchestrator' }]
      : [])
  }

  override resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> {
    return Promise.resolve({ provider, id: model, name: 'Orchestrator' })
  }

  override stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    const planner = routeOf(this.config.planner)
    if (planner === undefined || planner.provider === ROUTE) {
      throw new Error('dsh-orchestrator: planner route not configured (run /orchestrator config)')
    }
    return this.ctx.llm.stream({ ...options, provider: planner.provider, model: planner.model, reasoningEffort: planner.reasoningEffort })
  }
}

/**
 * `ctx.orchestrator`: owns the role projection, the step-boundary role switch,
 * the role prompt section, the handoff tool and the `/orchestrator on|off|status`
 * commands. Prompt assembly reads the projection; await plugin activation
 * before running an agent.
 */
export default class Orchestrator extends Service {
  static inject = ['llm', 'tools', 'systemPrompt', 'sessionProjections', 'agents']
  /**
   * cordis reads the schema off the default export (`unwrapExports` prefers
   * `module.default`), so a module-level `Config` export is never consulted.
   * Without this the YAML config arrives as a plain object and every
   * `Volatile.get()` call throws. Keep both: the class static is the one that
   * counts, the module export stays for direct `Config({})` callers.
   */
  static Config = Config

  private readonly config: OrchestratorConfig
  private handle: ProjectionHandle<RoleUnitState> | undefined
  /** `/orchestrator on` issued during an open turn: activate at the next accepted pre-step. */
  private readonly pendingActivate = new WeakSet<Session>()
  /** `/orchestrator off` issued during an open turn: deactivate at the next accepted pre-step. */
  private readonly pendingOff = new WeakSet<Session>()

  constructor(ctx: Context, config: OrchestratorConfig = Config({})) {
    super(ctx, 'orchestrator')
    this.config = config
  }

  protected async [Service.init](): Promise<void> {
    const ctx = this.ctx
    this.handle = await ctx.sessionProjections.register(roleProjectionDefinition)

    ctx.systemPrompt.section({
      name: 'orchestrator:role',
      order: ctx.systemPrompt.getSectionOrder('PLAN_POLICY') + 10,
      text: (context) => {
        if (context.agent === undefined) return ''
        const state = this.state(context.agent.session)
        if (state.role === 'planner') {
          return plannerSection({
            plan: state.plan,
            reviewRound: state.reviewRound,
            maxReviewRounds: this.config.maxReviewRounds.get(),
            interrupted: state.reason === 'user' && state.prev === 'executor',
            planTruncated: state.planTruncated === true,
          })
        }
        if (state.role === 'executor' && state.plan !== null) {
          return executorSection(state.plan, state.notes, state.planTruncated === true)
        }
        return ''
      },
    })

    ctx.on('agent/pre-step', async (
      { agent, messages, signal },
      next,
    ): Promise<PreStepDecision> => {
      const decision = await next()
      if (decision.kind === 'reject' || signal.aborted) return decision
      const session = agent.session
      if (depthOf(session) !== 0) return decision
      try {
        return this.atStepStart(agent, messages, decision)
      } catch (error: unknown) {
        ctx.logger.warn('dsh-orchestrator: step-boundary check failed: %o', error)
        return decision
      }
    })

    ctx.on('agent/turn-stopping', ({ agent, signal }) => {
      if (signal.aborted) return
      const session = agent.session
      if (depthOf(session) !== 0) return
      const state = this.state(session)
      if (state.role !== 'executor') return
      try {
        const planner = routeOf(this.config.planner)
        if (planner === undefined) return
        this.transition(session, 'planner', 'review', { selection: planner })
        agent.model.select(planner)
        agent.steer(notice(NOTICES.review))
      } catch (error: unknown) {
        ctx.logger.warn('dsh-orchestrator: review hand-back failed: %o', error)
      }
    })

    ctx.on('tools/pre-execute', async (exec, next) => {
      const agent = exec.agent
      if (agent === undefined || depthOf(agent.session) !== 0) return next()
      if (this.state(agent.session).role !== 'planner' || PLANNER_ALLOWED_TOOLS.has(exec.name)) return next()
      return {
        kind: 'deny',
        reason: `The planner role is read-only: "${exec.name}" is denied. Allowed: ${[...PLANNER_ALLOWED_TOOLS].join(', ')}. Explore, then call ${HANDOFF}(plan) to hand the work to the executor, or answer the user.`,
      }
    })

    ctx.tools.register(defineTool({
      name: HANDOFF,
      description: HANDOFF_DESCRIPTION,
      parameters: {
        plan: { type: 'string', required: true, description: 'The complete plan as markdown, starting with a # heading.' },
        notes: { type: 'string', description: 'Review notes: what the executor must fix on a send-back. Omit on the first handoff.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            reviewRound: { type: 'number', required: true },
            truncated: { type: 'boolean', required: true },
          },
        },
        render: (_args, { reviewRound, truncated }) => [{
          type: 'text',
          text: (reviewRound === 0
            ? 'Handoff accepted — the executor takes over from the next step.'
            : `Sent back to the executor (review round ${reviewRound}) — it resumes from the next step.`)
            + (truncated ? ' The plan was truncated to the length limit.' : ''),
        }],
      },
      execute: async (args, exec) => {
        const agent = exec.agent
        if (agent === undefined) throw new Error(`${HANDOFF} needs an agent`)
        const state = this.state(agent.session)
        if (state.role !== 'planner') {
          throw new Error('executor cannot hand off; finish or stop')
        }
        const max = this.config.maxReviewRounds.get()
        if (state.reviewRound >= max) {
          throw new Error(`review rounds exhausted (${max}); report the outcome to the user`)
        }
        const plan = args.plan.trim()
        if (!/^#\s+\S/.test(plan)) {
          throw new Error(`${HANDOFF} requires a non-empty markdown plan starting with a # heading`)
        }
        const executor = routeOf(this.config.executor)
        if (executor === undefined) {
          throw new Error('no executor model configured (run /orchestrator config)')
        }
        const truncated = plan.length > PLAN_MAX_CHARS
        const notes = args.notes?.trim() || null
        const event = this.transition(agent.session, 'executor', 'handoff', {
          plan: truncated ? plan.slice(0, PLAN_MAX_CHARS) : plan,
          planTruncated: truncated,
          notes,
          selection: executor,
        })
        agent.model.select(executor)
        return { reviewRound: event.reviewRound, truncated }
      },
    }), {
      when: ({ agent, modelSelection }) => depthOf(agent.session) === 0 && (
        this.state(agent.session).role === 'planner'
        || modelSelection.provider === ROUTE
        || this.pendingActivate.has(agent.session)
      ),
    })

    ctx.llm.registerAdapter([ROUTE], new OrchestratorAdapter(ctx, this.config))

    ctx.inject(['commands'], (commandCtx) => {
      commandCtx.commands.register({
        definitionId: '@aiwayds/dsh-orchestrator' as CommandDefinitionId,
        name: 'orchestrator',
        description: 'Planner → executor loop: on | off | status | config',
        input: { hint: '[on|off|status|config]' },
        handler: (invocation) => this.command(invocation.agent, invocation.rawInput.trim(), invocation.signal),
      })
    })
  }

  /**
   * `/orchestrator config` (ticket 010): two ask_user_question panels, then
   * one `settings.mutate` into this entry's config section. Without a UI
   * that provides `userQuestions` the wizard explains and changes nothing.
   */
  private async wizard(agent: Agent, signal: AbortSignal | undefined): Promise<CommandResult> {
    const ask = this.ctx.get('userQuestions')
    const llm = this.ctx.llm
    if (ask === undefined) {
      return { kind: 'error', text: 'This UI has no question panel; set planner / executor in Settings → Plugins → dsh-orchestrator instead.' }
    }
    const current: WizardValues = {
      planner: { provider: this.config.planner.provider.get(), model: this.config.planner.model.get(), effort: this.config.planner.effort.get() },
      executor: { provider: this.config.executor.provider.get(), model: this.config.executor.model.get(), effort: this.config.executor.effort.get() },
      executorStepCap: this.config.executorStepCap.get(),
      toolFailThreshold: this.config.toolFailThreshold.get(),
      maxReviewRounds: this.config.maxReviewRounds.get(),
    }
    const catalog: LlmCatalog = {
      providers: () => llm.listProviders().map(p => p.id),
      models: async (provider) => {
        const models = await Promise.all((await llm.listModels(provider)).map(async (m) => {
          const info = await llm.resolveModelInfo(provider, m.id).catch(() => undefined)
          return { id: m.id, name: m.name, efforts: (info?.reasoning?.efforts ?? []).map(e => e.id), defaultEffort: info?.reasoning?.defaultEffort ?? '' }
        }))
        return models
      },
    }
    const panel = async (questions: AskUserQuestionItem[]): Promise<AskUserQuestionAnswerItem[]> => {
      const answer = await ask.ask({ questions, agent, ...(signal === undefined ? {} : { signal }) })
      return (answer.answers ?? []).map(a => ({ ...a, selected: a.selected ?? [] }))
    }
    const askPanel = async (questions: AskUserQuestionItem[]): Promise<AskUserQuestionAnswerItem[] | CommandResult> => {
      try {
        const answers = await panel(questions)
        return answers.every(a => pick(a) === '') ? { kind: 'success', text: 'Orchestrator config unchanged (everything skipped).' } : answers
      } catch (error: unknown) {
        if (isAbort(error) || signal?.aborted) return { kind: 'success', text: 'Orchestrator config cancelled; nothing was written.' }
        throw error
      }
    }
    const first = await askPanel(routeQuestions(catalog, current, 'Orchestrator config (1/2)'))
    if (!Array.isArray(first)) return first
    const routes = {
      planner: parseRoutePick(pick(first.find(a => a.id === 'planner-route')) || `${current.planner.provider}/${current.planner.model}`),
      executor: parseRoutePick(pick(first.find(a => a.id === 'executor-route')) || `${current.executor.provider}/${current.executor.model}`),
    }
    const { questions } = await modelQuestions(catalog, current, routes, 'Orchestrator config (2/2)')
    const second = await askPanel(questions)
    if (!Array.isArray(second)) return second
    const result = opsFromAnswers(current, first, second)
    if ('error' in result) return { kind: 'error', text: `Orchestrator config not written: ${result.error}` }
    const settings = this.ctx.get('settings')
    if (settings === undefined) return { kind: 'error', text: 'Settings service unavailable; config not written.' }
    await settings.mutate(name, result.ops)
    return { kind: 'success', text: `Orchestrator config saved (effective from the next step):\n${result.summary.map(l => `  ${l}`).join('\n')}\nNext: /orchestrator on, or pick "Orchestrator" in the model picker.` }
  }

  /** Current role state of a session (projection fold). */
  state(session: Session): RoleUnitState {
    if (this.handle === undefined) {
      throw new Error('dsh-orchestrator is not ready; await plugin activation before running an agent')
    }
    return this.handle.stateOf(session)
  }

  /** Append a role transition; counters reset with the event. */
  private transition(session: Session, role: Role | null, reason: RoleEvent['reason'], patch: Parameters<typeof roleEvent>[3] = {}): RoleEvent {
    const event = roleEvent(this.state(session), role, reason, patch)
    appendPluginRecord(session, ROLE_RECORD, event)
    return event
  }

  private hasOpenTurn(session: Session): boolean {
    return this.ctx.agents.turnBoundaryOf(session).openTurnStartSeq !== null
  }

  /** All step-boundary rules (004 v2 decision table), in order. */
  private atStepStart(agent: Agent, messages: readonly UserMessage[], decision: PreStepDecision): PreStepDecision {
    const session = agent.session
    const state = this.state(session)
    const current = agent.model.current()

    if (this.pendingOff.has(session)) {
      this.pendingOff.delete(session)
      if (state.role !== null) this.transition(session, null, 'off', { plan: null, selection: null })
      return decision
    }
    if (state.role === null) {
      if (current?.provider === ROUTE || this.pendingActivate.has(session)) return this.activate(agent, decision)
      return decision
    }
    // Active: a selection the plugin did not make is the user switching models.
    if (state.selection !== null && !sameSelection(current, state.selection)) {
      if (current?.provider === ROUTE || this.pendingActivate.has(session)) return this.activate(agent, decision)
      this.transition(session, null, 'model-changed', { plan: null, selection: null })
      return withNotice(decision, NOTICES.modelChanged)
    }
    if (messages.some(message => message.source.kind === 'user')) {
      const planner = routeOf(this.config.planner)
      this.transition(session, 'planner', 'user', { plan: null, notes: null, selection: planner ?? null })
      if (planner !== undefined) agent.model.select(planner)
      return decision
    }
    if (state.role === 'executor') {
      const planner = routeOf(this.config.planner)
      if (planner === undefined) return decision
      if (state.consecutiveFailures >= this.config.toolFailThreshold.get()) {
        this.transition(session, 'planner', 'tool-failures', { selection: planner })
        agent.model.select(planner)
        return withNotice(decision, NOTICES.failures(state.consecutiveFailures))
      }
      if (state.executorSteps >= this.config.executorStepCap.get()) {
        this.transition(session, 'planner', 'progress', { selection: planner })
        agent.model.select(planner)
        return withNotice(decision, NOTICES.progress(state.executorSteps))
      }
    }
    return decision
  }

  /** Activation from the shim (virtual route selected) or `/orchestrator on`. */
  private activate(agent: Agent, decision: PreStepDecision): PreStepDecision {
    const session = agent.session
    this.pendingActivate.delete(session)
    const planner = routeOf(this.config.planner)
    const executor = routeOf(this.config.executor)
    const current = agent.model.current()
    // Shim: never let a request run on the virtual route.
    if (current?.provider === ROUTE && planner !== undefined && planner.provider !== ROUTE) agent.model.select(planner)
    if (!this.config.enabled.get()) return decision
    if (planner === undefined || planner.provider === ROUTE) return decision
    if (executor === undefined) return withNotice(decision, NOTICES.notConfigured)
    if (sameSelection(planner, executor)) return withNotice(decision, NOTICES.sameModel)
    this.transition(session, 'planner', 'activate', { plan: null, notes: null, selection: planner })
    agent.model.select(planner)
    return decision
  }

  /** `/orchestrator on|off|status|config`; `config` opens the ticket-010 wizard. */
  private async command(agent: Agent, input: string, signal: AbortSignal | undefined): Promise<CommandResult> {
    const session = agent.session
    const [verb] = input.split(/\s+/)
    if (verb === 'config') return this.wizard(agent, signal)
    if (verb === 'status' || verb === undefined) {
      const state = this.state(session)
      if (state.role === null) return { kind: 'success', text: 'Orchestrator is off.' }
      const round = state.plan === null ? '' : `, review round ${state.reviewRound}/${this.config.maxReviewRounds.get()}`
      return { kind: 'success', text: `Orchestrator: ${state.role} (${state.reason}${round}), ${state.executorSteps} executor steps, ${state.consecutiveFailures} consecutive failures.` }
    }
    if (verb === 'on') {
      if (!this.config.enabled.get()) return { kind: 'error', text: 'Orchestrator is disabled (config `enabled`).' }
      const planner = routeOf(this.config.planner)
      const executor = routeOf(this.config.executor)
      if (planner === undefined || planner.provider === ROUTE) return { kind: 'error', text: 'No planner model configured (run /orchestrator config).' }
      if (executor === undefined) return { kind: 'error', text: 'No executor model configured (run /orchestrator config).' }
      if (sameSelection(planner, executor)) return { kind: 'error', text: 'Planner and executor are the same model; nothing to orchestrate.' }
      if (this.hasOpenTurn(session)) {
        this.pendingActivate.add(session)
        this.pendingOff.delete(session)
        return { kind: 'success', text: 'Activating the orchestrator from the next step.' }
      }
      this.transition(session, 'planner', 'activate', { plan: null, notes: null, selection: planner })
      agent.model.select(planner)
      return { kind: 'success', text: 'Orchestrator on — you are the planner. Use /orchestrator off to leave.' }
    }
    if (verb === 'off') {
      if (this.hasOpenTurn(session)) {
        this.pendingOff.add(session)
        this.pendingActivate.delete(session)
        return { kind: 'success', text: 'Deactivating the orchestrator from the next step.' }
      }
      if (this.state(session).role !== null) this.transition(session, null, 'off', { plan: null, selection: null })
      return { kind: 'success', text: 'Orchestrator is off.' }
    }
    return { kind: 'error', text: 'Usage: /orchestrator on|off|status|config' }
  }
}

type CommandResult = { kind: 'success' | 'error', text: string }

function isAbort(error: unknown): boolean {
  return error instanceof Error && (error.name === 'AbortError' || error.name === 'CancellationError')
}
