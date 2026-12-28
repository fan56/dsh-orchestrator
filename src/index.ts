/**
 * dsh-orchestrator — loop-layer role switching (wayfinder tickets 003 / 004 v2 / 009).
 *
 * A `orchestrator/role` log event + session projection records the current
 * role (planner | executor | inactive). The plugin switches the role at the
 * step boundary (`agent/pre-step`), enforces the planner's capability rule at
 * `tools/pre-execute`, renders the role prompt as a system-prompt section, and
 * returns control to the planner on `agent/turn-stopping`.
 *
 * The virtual route `dsh-orchestrator` stays selected for the whole loop: the
 * model badge reads "Orchestrator" and the adapter below routes every request
 * to the role's real route (planner / executor). Role switches therefore never
 * touch the session's model selection, which also removes the one-step delay
 * an in-`pre-step` selection change used to cost.
 */
import { existsSync } from 'node:fs'
import { Context, Service } from '@deepseek-ai/cordis'
import { LlmAdapter, ReasoningEffortId, createUserMessage } from '@deepseek-ai/dsh-llm'
import type {
  GenerateOptions,
  LlmModelInfo,
  LlmProviderInfo,
  LlmResolvedModelInfo,
  RequestMessage,
  StreamChunk,
  UserMessage,
} from '@deepseek-ai/dsh-llm'
import type { Agent, ModelSelection, PreStepDecision } from '@deepseek-ai/dsh-agent'
import { SessionId } from '@deepseek-ai/dsh-session'
import type { Session, SessionEvent } from '@deepseek-ai/dsh-session'
import type { ProjectionHandle } from '@deepseek-ai/dsh-session-projection'
// dsh 0.3.0 split the store out of `@deepseek-ai/dsh-session`: that package is
// now types/guards only, and the `Session` class plus `appendPluginRecord`
// (the plugin-record seam the role records are written through) live in
// `@deepseek-ai/dsh-session-store` — the plugin that provides `ctx.sessions`.
import { appendPluginRecord, pluginRecordOf } from '@deepseek-ai/dsh-session-store'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { AgentToolRegistry } from '@deepseek-ai/dsh-tools/pipeline'
import type { CommandDefinitionId } from '@deepseek-ai/dsh-commands'
import { COMBO_PREFIX, Config, DEFAULT_COMBO } from './config.js'
import type { Config as OrchestratorConfig } from './config.js'
import { nextReviewRound, planTodosOf, roleEvent, roleProjectionDefinition, sameSelection } from './projection.js'
import { baseValues, comboValues, isVirtualModel, resolveValues } from './workspace.js'
import type { ConfigValues, RouteValues } from './workspace.js'
import { ASK_RECORD, PHASE_RECORD, PLAN_MAX_CHARS, ROLE_RECORD, SUMMARY_MAX_CHARS, TASK_RECORD } from './types.js'
import type { AskRecordPayload, PhaseTaskItem, PlanProofMode, PlanTaskSpec, Role, RoleEvent, RoleSelection, RoleUnitState, TaskRecordPayload, TaskResultSummary } from './types.js'
import { BUILTIN_SKILLS } from './builtin-skills.js'
import { NOTICES, decisionStyleStateNotice, decisionToolStateNotice, executorStateNotice, extraToolsStateNotice, goalStatusStateNotice, plannerStateNotice, staticOrchestratorPrompt } from './prompts.js'
import { allTodosCompleted, hasInlineQuestions, hasRunnableTimelineWork, isPlanWorkSettled, looksDelivered } from './guards.js'
import { formatTimelineReportStyleHint } from './timeline-fold.js'
import type { TaskTrackerMode } from './types.js'
import type {} from '@deepseek-ai/dsh-goal'
import type { GoalActivation, GoalPhase } from '@deepseek-ai/dsh-goal'
import { PLANNER_EXPLORATION_TOOLS, effectivePlannerExtraTools, executorDenialReason, plannerDenialReason } from './policy.js'
import type { PlannerToolContext } from './policy.js'
import { openPlannerPlanDir, planFileName, resultsFileName, reviewFileName, tasksFileName, writePlannerArtifact } from './planner-store.js'
import { validatePlanTasks } from './plan-validator.js'
import { writeScopeDenial } from './write-scope-guard.js'
import type { WriteScope } from './write-scope-guard.js'
import { runParallelTasks } from './parallel-runner.js'
import type { SubagentRuntimeLike } from './parallel-runner.js'
import { mountOrchestratorUiSurface } from './ui-surface.js'
import type { MountedOrchestratorUiSurface, OrchestratorUiMeta, OrchestratorUiSnapshot } from './ui-surface.js'
import { GIT_INSPECT, gitInspectTool } from './git-inspect.js'
import type { AskUserQuestionAnswerItem, AskUserQuestionItem } from '@deepseek-ai/dsh-user-questions'
import type {} from '@deepseek-ai/dsh-skill'
import type {} from '@deepseek-ai/dsh-working-directory'
import { QuotaService, registerQuotaRpc } from './quota-rpc.js'
import { resolveBackend } from './decision/backends.js'
import type { DecisionBackend } from './decision/backends.js'
import { isDecisionConfigured } from './decision/key.js'
import type { DecisionKeyDeps } from './decision/key.js'
import { decisionRouteLabels, decisionStatusText, DECISION_KEY_MISS_TTL_MS } from './decision/status.js'
import { decisionCaller } from './decision/caller.js'
import type { DecisionCaller } from './decision/caller.js'
import { resolveDecisionKey } from './decision/key.js'
import { DecisionLog, retentionDaysOf } from './decision/log.js'
import type { DecisionOutcome } from './decision/caller.js'
import { registerDecisionStatsRpc } from './decision-stats-rpc.js'
import { HIDDEN_TOOL_NAMES, registerToolCatalogRpc } from './tool-catalog-rpc.js'
import { UpgradeService, registerUpgradeRpc } from './upgrade-rpc.js'
import { plannerKindOf, reviewAgreement, goalAgreement, shouldRecord, PlannerToolScope } from './decision/compare.js'
import {
  CONFIG_NAMESPACE,
  readSnapshot,
  restoreConfigSnapshot,
  saveSnapshotIfChanged,
  snapshotFingerprint,
  snapshotPath,
  type SaveState,
} from './config-snapshot.js'
import {
  MAX_SKILL_INJECTIONS,
  PLANNER_INJECTABLE,
  collectBuiltinSkillQueue,
  isInvocable,
  readBuiltin,
  skillInvocationMessage,
  skillRunPlan,
  slashSkillNames,
} from './planner-skills.js'
import { DECIDE, createPlannerDecideTool } from './planner-decide-tool.js'
import {
  extractSkillDependencies,
  injectedSkillNamesIn,
  normalizeConfiguredSkills,
  truncatePlanPreservingProof,
  visibleSkillInvocationsIn,
} from './skills.js'
import type { LlmCatalog, WizardValues } from './wizard.js'
import { modelQuestions, opsFromAnswers, parseRoutePick, pick, routeQuestions } from './wizard.js'
import { askStyleFromCategories, DECISION_STYLE_ASK_TIMEOUT_MS, decisionStyleQuestion, decisionStyleText, decisionStyleUnanswered, styleFromAnswers, styleFromAskStyle, styleFromFirstAsk } from './decision-style.js'
import type { DecisionStyle } from './decision-style.js'

export { COMBO_PREFIX, Config, DEFAULT_COMBO } from './config.js'
export type { ComboConfig, Config as OrchestratorConfig } from './config.js'
export type * from './types.js'

import type {} from '@deepseek-ai/dsh-llm/types'

declare module '@deepseek-ai/dsh-llm/types' {
  interface MessageSourceMap {
    'dsh-orchestrator': { kind: 'dsh-orchestrator' } & ContextFormed
  }
}
import type { ContextFormed } from '@deepseek-ai/dsh-llm'

export const name = 'dsh-orchestrator'
export { DECIDE } from './planner-decide-tool.js'
export const ROUTE = 'dsh-orchestrator'
export const HANDOFF = 'orchestrator_handoff'
export const RUN_TASKS = 'orchestrator_run_tasks'
/**
 * Base planner tools (`orchestrator_handoff`, `git_inspect`). `orchestrator_decide`
 * is mounted alongside them whenever `decisionEnabled` is true, staying stable
 * across Planner ↔ Executor transitions for KV-cache invariance.
 */
const BASE_PLANNER_TOOL_NAMES: readonly string[] = [HANDOFF, GIT_INSPECT]
const PLANNER_TOOL_NAMES_WITH_DECIDE: readonly string[] = [HANDOFF, GIT_INSPECT, DECIDE]

const HANDOFF_DESCRIPTION
  = 'Planner only. Hand the plan to the executor model, which carries it out from the next step. '
  + 'Call it once per plan. After the executor returns (review), call it again with the same plan '
  + 'and `notes` describing what to fix; otherwise answer the user.'

/** A configured route with a non-empty provider and model, or `undefined`. The virtual route never counts. */
function routeOf(route: RouteValues): RoleSelection | undefined {
  const provider = route.provider
  const model = route.model
  if (provider === '' || model === '' || provider === ROUTE) return undefined
  const effort = route.effort
  return { provider, model, ...(effort === '' ? {} : { reasoningEffort: ReasoningEffortId(effort) }) }
}

/** A session's per-workspace route table, recorded when the role changes. */
interface SessionRoutes {
  planner?: RoleSelection
  executor?: RoleSelection
}

function notice(text: string, summary?: string): UserMessage {
  const shortSummary = (summary ?? (text.split('\n')[0] ?? text)).slice(0, 160)
  return createUserMessage({
    content: [{ type: 'text', text }],
    source: { kind: 'dsh-orchestrator', form: 'notice', summary: shortSummary },
  })
}

function withNotice(decision: PreStepDecision, text: string, summary?: string): PreStepDecision {
  return decision.kind === 'enter' ? { ...decision, messages: [...decision.messages, notice(text, summary)] } : decision
}

/** Clamp a config number into a sane range (the YAML/settings surface is untyped beyond `number`). */
function limit(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, Math.trunc(value)))
}

/**
 * The newest user-authored message in this step's batch, with the text the
 * classifier judges. `steering` and `goal` are deliberately excluded: a steer
 * belongs to the executor's current step, and a goal continuation is not a new
 * user ask — classifying either would reclassify a turn that already ran.
 */
function lastUserMessage(messages: readonly UserMessage[]): { id: string | undefined, text: string } | undefined {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (message === undefined || message.source.kind !== 'user') continue
    const text = message.content
      .filter((part): part is { type: 'text', text: string } => part.type === 'text')
      .map(part => part.text)
      .join('\n')
      .trim()
    if (text === '') continue
    // `UserMessage` has no seq (dsh-llm `MessageBase` carries `id` only), so
    // dedupe must key on the stable id. A monotonic counter would be wrong
    // here anyway: the host can present the same message more than once.
    return { id: message.id as string | undefined, text }
  }
  return undefined
}

/** Parse `{ id, question }` pairs out of an `ask_user_question` tool-call's raw arguments. */
function parseAskQuestionsFromArgs(raw: string | undefined): Array<{ id: string, question: string }> | undefined {
  if (typeof raw !== 'string' || raw === '') return undefined
  let obj: unknown
  try {
    obj = JSON.parse(raw)
  } catch {
    return undefined
  }
  if (typeof obj !== 'object' || obj === null) return undefined
  const questions = (obj as Record<string, unknown>)['questions']
  if (!Array.isArray(questions)) return undefined
  const out: Array<{ id: string, question: string }> = []
  for (const q of questions) {
    if (typeof q !== 'object' || q === null) continue
    const id = (q as Record<string, unknown>)['id']
    const question = (q as Record<string, unknown>)['question']
    if (typeof id === 'string' && typeof question === 'string') out.push({ id, question })
  }
  return out.length > 0 ? out : undefined
}

/**
 * The step's own signal plus a per-call deadline, whichever fires first.
 * A non-positive budget returns the caller's signal untouched rather than
 * inventing an already-fired timeout.
 */
function combinedSignal(signal: AbortSignal, ms: number): AbortSignal {
  if (!(ms > 0)) return signal
  return AbortSignal.any([signal, AbortSignal.timeout(ms)])
}

/** Longest user text handed to the goal call site. */
const GOAL_CONTEXT_MAX_CHARS = 2000

/** The decision deadline, clamped so a bad config value cannot park a step. */
function timeoutMsOf(value: number): number {
  return limit(value, 100, 60_000)
}

/**
 * The executor phase's own report text.
 *
 * `state.lastStepText` is NOT the executor's report: the projection only fills
 * it while the role is `planner` (projection.ts:821), so it stays empty through
 * the whole executor phase. Every assistant message does land in the phase
 * card's `replies` regardless of role (projection.ts:812-819), and each role
 * record opens a fresh card, so this card's replies are the executor phase's
 * messages. The report is the last non-empty one.
 */
function executorReportOf(state: RoleUnitState): string {
  const replies = state.activeCard?.replies ?? []
  for (let index = replies.length - 1; index >= 0; index -= 1) {
    const text = replies[index]?.text ?? ''
    if (text.trim() !== '') return text
  }
  return ''
}

function depthOf(session: Session): number {
  return session.header.delegationDepth ?? 0
}

/** The `cd` argument of a working_directory call, or undefined. */
function cdTargetOf(args: unknown): string | undefined {
  if (typeof args !== 'object' || args === null) return undefined
  const cd = (args as Record<string, unknown>)['cd']
  return typeof cd === 'string' ? cd : undefined
}

/**
 * Whether an ask_user_question call carries the prescribed "cd-approval"
 * question at all (regardless of the answer).
 */
function askHasCdApproval(args: unknown): boolean {
  if (typeof args !== 'object' || args === null) return false
  const questions = (args as Record<string, unknown>)['questions']
  if (!Array.isArray(questions)) return false
  return questions.some(q =>
    typeof q === 'object' && q !== null && (q as Record<string, unknown>)['id'] === 'cd-approval')
}

/**
 * Whether an ask_user_question call (its `arguments`, carrying the questions)
 * plus its canonical result (carrying `answers`) grants an explicit affirmative
 * for the pending `cd` target. Strict by design: a skipped question (empty
 * `selected`, no `custom`) is NOT permission; only an answer whose question id
 * is `cd-approval`, whose question text names the exact target, and whose
 * `selected` names the affirmative option counts.
 */
function askGrantsCd(args: unknown, value: unknown, target: string): boolean {
  if (typeof args !== 'object' || args === null) return false
  const questions = (args as Record<string, unknown>)['questions']
  if (!Array.isArray(questions)) return false
  const question = questions.find(q =>
    typeof q === 'object' && q !== null && (q as Record<string, unknown>)['id'] === 'cd-approval')
  if (question === undefined) return false
  const text = (question as Record<string, unknown>)['question']
  if (typeof text !== 'string' || !text.includes(target)) return false
  if (typeof value !== 'object' || value === null) return false
  const answers = (value as Record<string, unknown>)['answers']
  if (!Array.isArray(answers)) return false
  for (const item of answers) {
    if (typeof item !== 'object' || item === null) continue
    const rec = item as Record<string, unknown>
    if (rec['id'] !== 'cd-approval') continue
    const selected = rec['selected']
    return Array.isArray(selected) && selected.some(s => typeof s === 'string' && s.includes('允许切换'))
  }
  return false
}

/**
 * The loop's own selection: it stays selected while the loop is active, so the
 * badge reads "Orchestrator" for every step. The adapter below is what routes
 * each request to the role's real model.
 */
const VIRTUAL: RoleSelection = { provider: ROUTE, model: DEFAULT_COMBO }

/** Display name of a virtual model id. */
function comboName(model: string): string {
  return model === DEFAULT_COMBO ? 'Orchestrator' : `Orchestrator · ${model.slice(COMBO_PREFIX.length)}`
}

/** Bare combination names accepted by the model-menu picker (same口径 as the client regex). */
const COMBO_NAME = /^[a-z0-9][a-z0-9-]{0,31}$/

/** Both routes present, real (not the virtual provider) and different from each other. */
function usableRoutes(values: ConfigValues | undefined): boolean {
  if (values === undefined) return false
  const planner = routeOf(values.planner)
  const executor = routeOf(values.executor)
  return planner !== undefined && executor !== undefined
    && planner.provider !== ROUTE && executor.provider !== ROUTE
    && !sameSelection(planner, executor)
}

/** Bare combination names that are fully configured, default first. */
function availableCombos(config: OrchestratorConfig): string[] {
  const names = [DEFAULT_COMBO]
  for (const name of Object.keys(config.combos.get() ?? {})) {
    if (name === DEFAULT_COMBO || !COMBO_NAME.test(name)) continue
    if (usableRoutes(comboValues(config, `${COMBO_PREFIX}${name}`))) names.push(name)
  }
  return names
}

/** Normalize `/orchestrator on` arguments: bare names and full virtual ids both work. */
function comboModelArg(config: OrchestratorConfig, arg: string | undefined): { model?: string, names: string[] } {
  const names = availableCombos(config)
  if (arg === undefined || arg === '') return { model: DEFAULT_COMBO, names }
  const model = arg === DEFAULT_COMBO || arg.startsWith(COMBO_PREFIX) ? arg : `${COMBO_PREFIX}${arg}`
  // `orchestrator` is the default combo; the double-prefixed id is reserved and
  // must never name a second combination.
  if (model.slice(COMBO_PREFIX.length) === DEFAULT_COMBO) return { names }
  if (model !== DEFAULT_COMBO && !names.includes(model.slice(COMBO_PREFIX.length))) return { names }
  return { model, names }
}

/** Single fixed chat-UI think level: role-level reasoning comes from plugin config. */
export const AUTO_EFFORT = ReasoningEffortId('auto')
export const ORCHESTRATOR_REASONING: NonNullable<LlmResolvedModelInfo['reasoning']> = {
  efforts: [{ id: AUTO_EFFORT, name: 'Auto' }],
  defaultEffort: AUTO_EFFORT,
}

/** Format an internal hook/tool failure with actionable context for logs, tools, and notices. */
export function describeOrchestratorError(phase: string, error: unknown): string {
  const detail = error instanceof Error ? error.message : String(error)
  if (detail.includes('Receiver must be an instance of class Session')) {
    return `dsh-orchestrator (${phase}) failed: ${detail} — @aiwayds/dsh-orchestrator loaded a different @deepseek-ai/dsh-session instance than the host (remove any nested node_modules/@deepseek-ai inside the plugin or cross-host pnpm link, then restart).`
  }
  return `dsh-orchestrator (${phase}) failed: ${detail}`
}

/** Auxiliary requests keep the planner route: larger window, strongest model. */
const PLANNER_PURPOSES: ReadonlySet<string> = new Set(['session-title', 'compaction', 'timeline-report'])

/** Append concise unslop + talk-like-human writing rules to `timeline-report` requests without mutating the input array. */
function appendTimelineReportStyle(messages: GenerateOptions['messages']): GenerateOptions['messages'] {
  if (!Array.isArray(messages) || messages.length === 0) return messages
  let lastUserIdx = -1
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i]?.role === 'user') { lastUserIdx = i; break }
  }
  if (lastUserIdx === -1) return messages
  const target = messages[lastUserIdx]!
  const hint = formatTimelineReportStyleHint()
  const content = Array.isArray(target.content)
    ? [...target.content, { type: 'text' as const, text: hint }]
    : [{ type: 'text' as const, text: hint }]
  const next = messages.slice()
  next[lastUserIdx] = { ...target, content }
  return next
}

/** Tighter context/output capacity across both roles (absent = the other decides). */
function tighterCapacity(
  planner: LlmResolvedModelInfo,
  executor: LlmResolvedModelInfo | undefined,
): Pick<LlmResolvedModelInfo, 'context' | 'defaultMaxTokens'> {
  if (executor === undefined) return {}
  const windows = [planner.context?.contextWindow, executor.context?.contextWindow]
    .filter((n): n is number => typeof n === 'number')
  const caps = [planner.defaultMaxTokens, executor.defaultMaxTokens]
    .filter((n): n is number => typeof n === 'number')
  return {
    ...(windows.length === 0 ? {} : { context: { contextWindow: Math.min(...windows) } }),
    ...(caps.length === 0 ? {} : { defaultMaxTokens: Math.min(...caps) }),
  }
}

/**
 * Restore the real provider/model on virtual-route assistant messages carrying
 * a replay envelope, without mutating frozen input arrays or objects.
 *
 * Persisted history records `source.provider = 'dsh-orchestrator'` and
 * `source.model = 'orchestrator'`. Forwarding those unchanged causes
 * `LlmRuntime.forAdapter()` to treat them as foreign and strip `replayState`,
 * and downstream validators (`replayedAssistant()` / `validateReplay()`) to
 * degrade every assistant message to provider-neutral history.
 */
export function restoreReplayMessageSources(
  messages: RequestMessage[] | undefined,
  route: Pick<RoleSelection, 'provider' | 'model'>,
): RequestMessage[] | undefined {
  if (messages === undefined || messages.length === 0) return messages
  let changed = false
  const restored = messages.map((message): RequestMessage => {
    if (message.role !== 'assistant' || message.source.kind !== 'model' || message.source.provider !== ROUTE) {
      return message
    }
    const replayState = message.source.replayState
    if (typeof replayState !== 'object' || replayState === null || Array.isArray(replayState)) return message
    const response = (replayState as Record<string, unknown>)['response']
    if (typeof response !== 'object' || response === null || Array.isArray(response)) return message
    const respRecord = response as Record<string, unknown>
    const rawProvider = respRecord['provider']
    const rawModel = respRecord['model']
    const respProvider = typeof rawProvider === 'string' && rawProvider.length > 0 ? rawProvider : undefined
    const respModel = typeof rawModel === 'string' && rawModel.length > 0 ? rawModel : undefined
    let restoredProvider: string
    let restoredModel: string
    if (respProvider !== undefined && respModel !== undefined) {
      if (respProvider === ROUTE) return message
      restoredProvider = respProvider
      restoredModel = respModel
    } else if (respProvider === undefined && respModel !== undefined && respModel === route.model && route.provider !== ROUTE) {
      // Adapters such as llm-deepseek store only `model` on replayState.response
      // and only replay signatures when `response.model === targetModel`.
      restoredProvider = route.provider
      restoredModel = respModel
    } else {
      return message
    }
    changed = true
    return {
      ...message,
      source: {
        ...message.source,
        provider: restoredProvider,
        model: restoredModel,
      },
    }
  })
  return changed ? restored : messages
}

/**
 * Routes the virtual route's requests to the current role's real model. One
 * selection serves the whole loop, so role switching is a lookup here rather
 * than an `agent.model.select()` that would flip the badge on every step.
 */
export class OrchestratorAdapter extends LlmAdapter {
  /** Role of each live session; requests without one fall back to the planner. */
  private readonly roles = new Map<string, Role>()
  /**
   * Resolved routes of each live session. The loop resolves the workspace layer
   * at every transition (`/on`, a new turn, a handoff, a review) and records the
   * result here, so one virtual route can serve sessions whose workspaces point
   * at different planner/executor models.
   */
  private readonly routes = new Map<string, SessionRoutes>()
  /** Child session id → top-level orchestrated parent session id. */
  private readonly childToParent = new Map<string, string>()

  constructor(
    private readonly ctx: Context,
    private readonly config: OrchestratorConfig,
  ) {
    super()
  }

  /** Record the role and the routes this session's requests run as (called at every transition). */
  setRole(session: Session, role: Role | null, routes: SessionRoutes = {}): void {
    const id = String(session.header.id)
    if (role === null) this.roles.delete(id)
    else this.roles.set(id, role)
    this.routes.set(id, routes)
  }

  /** Associate a child subagent session with its active orchestrated parent session. */
  registerChild(childSessionId: string, parentSessionId: string): void {
    this.childToParent.set(childSessionId, parentSessionId)
  }

  /** Drop child mappings owned by a parent session when the orchestrator turns off. */
  unregisterParent(parentSessionId: string): void {
    for (const [childId, parentId] of this.childToParent) {
      if (parentId === parentSessionId) this.childToParent.delete(childId)
    }
  }

  /** The global layer; requests without a session have no workspace to resolve. */
  private global(): ConfigValues {
    return baseValues(this.config)
  }

  /** A named combo must be live and complete; a missing one is an error, never the global combo. */
  private namedComboValues(model: string): ConfigValues {
    if (!model.startsWith(COMBO_PREFIX) || model.slice(COMBO_PREFIX.length) === DEFAULT_COMBO
      || !COMBO_NAME.test(model.slice(COMBO_PREFIX.length))) {
      throw new Error(`dsh-orchestrator: combination ${model} is not configured (available: ${availableCombos(this.config).join(', ')})`)
    }
    const values = comboValues(this.config, model)
    if (values === undefined || !usableRoutes(values)) {
      throw new Error(`dsh-orchestrator: combination ${model} is not configured (available: ${availableCombos(this.config).join(', ')})`)
    }
    return values
  }

  /** Routes a request must run as. A named virtual model always resolves from config, never from the cached/global fallback. */
  private resolveRequestedValues(options: { sessionId?: unknown, model?: string }): SessionRoutes {
    const model = options.model
    if (model !== undefined && model !== DEFAULT_COMBO && isVirtualModel(model)) {
      const values = this.namedComboValues(model)
      return { planner: routeOf(values.planner)!, executor: routeOf(values.executor)! }
    }
    const rawId = options.sessionId === undefined ? undefined : String(options.sessionId)
    const parentId = rawId === undefined ? undefined : this.childToParent.get(rawId)
    const id = parentId ?? rawId
    const recorded = id === undefined ? undefined : this.routes.get(id)
    const global = this.global()
    const planner = recorded?.planner ?? routeOf(global.planner)
    if (planner === undefined || planner.provider === ROUTE) {
      throw new Error('dsh-orchestrator: planner route not configured (run /orchestrator config)')
    }
    const executor = recorded?.executor ?? routeOf(global.executor)
    return {
      planner,
      ...(executor !== undefined && executor.provider !== ROUTE ? { executor } : {}),
    }
  }

  /** Route one request: the role's model for conversation, the planner for auxiliary calls. */
  private routeFor(options: { sessionId?: unknown, purpose?: string, model?: string }): RoleSelection | undefined {
    const requested = this.resolveRequestedValues(options)
    if (options.purpose !== undefined && PLANNER_PURPOSES.has(options.purpose)) return requested.planner
    const id = options.sessionId === undefined ? undefined : String(options.sessionId)
    if (id !== undefined && this.childToParent.has(id)) {
      return requested.executor ?? requested.planner
    }
    const role = id === undefined ? undefined : this.roles.get(id)
    return role === 'executor' && requested.executor !== undefined ? requested.executor : requested.planner
  }

  override providerInfo(provider: string): LlmProviderInfo {
    return { id: provider, name: 'Orchestrator' }
  }

  override listModels(_provider: string): Promise<readonly LlmModelInfo[]> {
    if (!this.global().enabled) return Promise.resolve([])
    const models: LlmModelInfo[] = [{ provider: ROUTE, id: DEFAULT_COMBO, name: comboName(DEFAULT_COMBO) }]
    for (const name of Object.keys(this.config.combos.get() ?? {})) {
      if (name === DEFAULT_COMBO || !COMBO_NAME.test(name)) continue
      const id = `${COMBO_PREFIX}${name}`
      if (usableRoutes(comboValues(this.config, id))) models.push({ provider: ROUTE, id, name: comboName(id) })
    }
    return Promise.resolve(models)
  }

  override async resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> {
    // A named virtual model resolves from its own combo; a missing one fails
    // loudly instead of being served by the default (global) routes.
    const values = model !== DEFAULT_COMBO && isVirtualModel(model)
      ? this.namedComboValues(model)
      : comboValues(this.config, model) ?? this.global()
    const planner = routeOf(values.planner)
    if (planner !== undefined) {
      try {
        // Keep the real planner's capabilities (context, modalities, tool support);
        // only the display identity and fixed Auto reasoning effort belong to the virtual route.
        const info = await this.ctx.llm.resolveModelInfo(planner.provider, planner.model)
        const executor = routeOf(values.executor)
        const other = executor === undefined
          ? undefined
          : await this.ctx.llm.resolveModelInfo(executor.provider, executor.model).catch(() => undefined)
        return { ...info, ...tighterCapacity(info, other), provider, id: model, name: comboName(model), reasoning: ORCHESTRATOR_REASONING }
      } catch {
        // fall through to the minimal identity
      }
    }
    return { provider, id: model, name: comboName(model), reasoning: ORCHESTRATOR_REASONING }
  }

  override stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    // Pass the requested virtual model too: a deleted/incomplete combo must
    // fail here rather than forwarding the default combo's route.
    const route = this.routeFor(options)
    if (route === undefined || route.provider === ROUTE) {
      throw new Error('dsh-orchestrator: planner route not configured (run /orchestrator config)')
    }
    // maxTokens was computed for the previous model: forwarding it would impose
    // that cap on the target (e.g. 384000 on glm-5.4, limit 131072 → zhipu 1210).
    // The target's own defaultMaxTokens (pi-ai) must decide instead.
    const { maxTokens: _drop, ...forwarded } = options
    const replayed = restoreReplayMessageSources(forwarded.messages, route)
    const shouldStyleReport = options.purpose === 'timeline-report' && this.config.timelineReportStyle.get() !== false
    const messages = shouldStyleReport && replayed !== undefined ? appendTimelineReportStyle(replayed) : replayed
    return this.ctx.llm.stream({
      ...forwarded,
      ...(messages === forwarded.messages ? {} : { messages }),
      provider: route.provider,
      model: route.model,
      reasoningEffort: route.reasoningEffort,
    })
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
  /** Serves every request of the virtual route; owns the session → role table. */
  private readonly adapter: OrchestratorAdapter
  private handle: ProjectionHandle<RoleUnitState> | undefined
  /**
   * The planner's two tools (`orchestrator_handoff`, `git_inspect`), added per
   * Agent through `set(agent, names)`. dsh 0.3.0 removed the registration-time
   * `when` predicate from `ctx.tools.register()` in favour of this seam: a
   * provider registers its tools in an `AgentToolRegistry`, includes it in
   * `ctx.tools`, and calls `set()` whenever the inputs of its visibility rule
   * change — the rule itself is unchanged ({@link plannerToolVisible}).
   */
  private readonly plannerToolRegistry = new AgentToolRegistry()
  /** Executor-only parallel runner tool (`orchestrator_run_tasks`), gated per Agent. */
  private readonly executorToolRegistry = new AgentToolRegistry()
  /** Managed subagent child session id → root orchestrated session. */
  private readonly childToRoot = new Map<string, Session>()
  /** Managed subagent child session id → enforced write scope. */
  private readonly activeWorkerScopes = new Map<string, WriteScope>()
  /** Managed subagent child session id → progress event callbacks. */
  private readonly childEventListeners = new Map<string, Set<(event: SessionEvent) => void>>()
  /** Authoritative per-task summaries collected during the current executor round. */
  private readonly roundTaskResults = new WeakMap<Session, Map<string, TaskResultSummary>>()
  /** False until the boot restore has settled; no snapshot writes before then. */
  private restoreSettled = false
  /** Optional Tier-A declarative UI surface handle (active only under dsh-opentui). */
  private uiSurfaceMount: MountedOrchestratorUiSurface | undefined
  /** Most recent root session synced to `uiSurface` for lazy panel refreshes. */
  private lastUiSession: Session | undefined
  /** `/orchestrator on` issued during an open turn: activate at the next accepted pre-step. */
  private readonly pendingActivate = new WeakSet<Session>()
  /** `/orchestrator off` issued during an open turn: deactivate at the next accepted pre-step. */
  private readonly pendingOff = new WeakSet<Session>()
  /**
   * Role the current step actually runs with. The loop captures the step's
   * model and prompt BEFORE `agent/pre-step` runs, so a role change made here
   * only reaches the next step; policy checks inside the current step must use
   * this recorded role, not the freshly written state (a handoff followed by a
   * write in the same assistant message would otherwise pass).
   */
  private readonly stepRole = new WeakMap<Session, Role | null>()
  /** Previous `model/selection` per session, kept so an activation can record what the loop replaced. */
  private readonly lastSelection = new WeakMap<Session, ModelSelection>()
  /** Virtual model id (combination) that activated each session's loop. */
  private readonly comboOfSession = new WeakMap<Session, string>()
  /** Combo switch requested mid-turn while ON: applied at the next accepted pre-step (no off/activate churn). */
  private readonly pendingCombo = new WeakMap<Session, string>()
  /**
   * Sessions whose loop already auto-resumed once after a review-round reply
   * that was neither a handoff nor a delivery. One resume per turn: if the
   * resumed round still ends silently, that is the user's call, not a ping-pong.
   * Cleared by a user message (`flushPendingUserRole`) and by `off()`.
   */
  private readonly autoResumedOnce = new WeakSet<Session>()
  /**
   * Sessions already sent back for writing questions into the reply body.
   * One interception per turn, for the same reason: the second violation is
   * reported instead of looping.
   */
  private readonly resumedForQuestions = new WeakSet<Session>()
  /** Latest async/hook error queued to surface at the next step boundary. */
  private readonly pendingErrors = new WeakMap<Session, string>()
  /** Last error surfaced into a session, preventing identical per-step notice spam. */
  private readonly lastReportedErrors = new WeakMap<Session, string>()
  /**
   * User-turn planner transition captured in `agent/pre-step` (`atStepStart`),
   * deferred until `user/message` lands on the session log so the Planner
   * timeline card is anchored after the user prompt rather than above it.
   */
  private readonly pendingUserRole = new WeakMap<Session, {
    role: Role
    reason: 'activate' | 'user'
    prev: Role | null
    selection: RoleSelection
    restore?: RoleSelection
    /** Virtual model id of the combination this transition belongs to. */
    combo?: string
  }>()
  /**
   * Cached `isDecisionConfigured` per backend name. Each probe may fork a
   * `security` process, so `/orchestrator status` must not re-run it every
   * time; a missing key is cached too (with a short TTL) so a locked keychain
   * costs one probe per window instead of one per status call.
   */
  private readonly decisionKeyCache = new Map<string, { ok: boolean, at: number }>()
  /** The decision layer's runtime facade, built once and reused by every call site. */
  private decisionCallerInstance: DecisionCaller | undefined
  /** Which override combination the cached caller was built with (see `caller()`). */
  private decisionCallerStamp: string | undefined
  /**
   * Session → the id of the user message already classified. A user turn can be
   * presented to `agent/pre-step` more than once (resume, re-entry); the same
   * message must not be billed and injected twice.
   */
  private readonly classifiedId = new WeakMap<Session, string>()
  /**
   * Session → the id of the user message the goal site already asked about.
   * Same hazard as `classifiedId`: the host can present one step more than once
   * (resume, re-entry), and the goal question is billed per call, so a
   * re-presented first pass must not pay twice.
   */
  private readonly goalAskedId = new WeakMap<Session, string>()
  /** True when `decisionStyle` changed and has not yet been emitted via a tail notice. */
  private readonly dirtyDecisionStyle = new WeakSet<Session>()
  /** Last `goalActive` boolean communicated to the planner via a tail notice. */
  private readonly lastNotifiedGoalActive = new WeakMap<Session, boolean>()
  /** Canonical fingerprint (`extra.join('\0')`) of extra tools last notified to the planner. */
  private readonly lastNotifiedExtraTools = new WeakMap<Session, string>()
  /** Last resolved `orchestrator_decide` label notified to the planner (`''` = off/unconfigured). */
  private readonly lastNotifiedDecisionTool = new WeakMap<Session, string>()
  /**
   * A user Stop (`agent.cancel({kind:'user'})`) aborts the turn without ever
   * reaching `agent/turn-stopping`, so the role state stays frozen. Capture the
   * pre-abort role/plan here on `turn/end` so the next non-user-driven step
   * (goal round / steering / any continuation) can restore it. A real new
   * `source.kind==='user'` message wins and discards the marker. One-shot:
   * consumed by the first matching step, never re-armed — no ping-pong.
   */
  private readonly pendingAbortResume = new WeakMap<Session, {
    role: Role
    plan: string | null
    notes: string | null
    planTruncated: boolean
    selection: RoleSelection | null
    reviewRound: number
  }>()

  // ---- Decision telemetry (local-only, fail-open) ----------------------------
  /** One append-only file. Constructed once per plugin instance, with a live warn logger. */
  private readonly decisionLog: DecisionLog
  /** Outcome key → session, registered before a call and deleted by the hook. */
  private readonly outcomeSessions = new Map<string, Session>()
  /** Session → site → the one still-uncompared decision for this turn. */
  private readonly telemetryPending = new WeakMap<Session, Partial<Record<'classify' | 'review' | 'goal', TelemetryPending>>>()
  /** Tool names observed in the current planner step, per session. Weak, no leaks. */
  private readonly plannerTools = new WeakMap<Session, PlannerToolScope>()
  /** Tracks the (openSeq, sessionSteps) where the pre-exploration todo gate last fired, so it nudges at most one step per planner phase. */
  private readonly plannerTodoGateStep = new WeakMap<Session, { openSeq: number, step: number }>()
  /** The exact `cd` target the user approved through ask_user_question (per session). */
  private readonly cdApproved = new WeakMap<Session, string>()
  /** The `cd` target awaiting the user's approval, matched by the ask question text. */
  private readonly pendingCdPath = new WeakMap<Session, string>()
  /**
   * Decision style per activation (plan-execution gate): which categories of
   * decisions need the user's sign-off, asked once at the activation's
   * goal-setting moment (the `create_goal` entry) — before the planner writes
   * the first plan; a session that never sets a goal is asked before its first
   * plan commits at the handoff. Plugin-memory only — a WeakMap keyed by the
   * live Session, so it dies with the session and is never persisted; `off()`
   * clears it too, so a fresh activation (a new loop) asks again. Written by
   * the first-ask panel, the no-response degrade, the host's late
   * `user-question-reply` channel, and the planner's `decision-style` re-ask
   * (overwrite).
   */
  private readonly decisionStyle = new WeakMap<Session, DecisionStyle>()
  /**
   * The first-ask panel's unattended deadline in ms. Production default is
   * `DECISION_STYLE_ASK_TIMEOUT_MS` (5 minutes); tests overwrite this seam
   * with a short value to exercise the timeout branch for real.
   */
  private decisionStyleAskDeadlineMs = DECISION_STYLE_ASK_TIMEOUT_MS

  /**
   * Transport override for the decision layer. Undefined in production (the
   * host's global fetch, which honours the host proxy policy); tests assign a
   * fake so no assertion ever reaches a network.
   */
  protected decisionFetchImpl: typeof fetch | undefined
  /**
   * Key override for the decision layer. Undefined in production (the env →
   * credentials-ref → keychain chain resolves it); tests assign a value so no
   * assertion touches a real keychain or credentials service.
   */
  protected decisionApiKeyOverride: string | undefined

  constructor(ctx: Context, config: OrchestratorConfig = Config({})) {
    super(ctx, 'orchestrator')
    this.config = config
    this.adapter = new OrchestratorAdapter(ctx, config)
    this.decisionLog = new DecisionLog(undefined, this.ctx.logger)
    try {
      this.decisionLog.initialize(retentionDaysOf(this.config.decisionLogRetentionDays.get()))
    } catch (error: unknown) {
      this.ctx.logger.warn('dsh-orchestrator: decision log initialization failed: %o', error)
    }
  }

  private hasLegacyVirtualEffort(selection: ModelSelection | undefined): boolean {
    return selection?.provider === ROUTE
      && selection.reasoningEffort !== undefined
      && selection.reasoningEffort !== AUTO_EFFORT
  }

  /**
   * Keep the virtual route selected: it is the loop's badge and the adapter's entry.
   * Without a recorded combo, preserve the current virtual selection: the session
   * log is authoritative across a restart, and rewriting `orchestrator-<name>` to
   * the default here would bypass the adapter's explicit failure for a missing combo.
   */
  private ensureVirtual(agent: Agent, model?: string): void {
    const current = agent.model.current()
    const target = model ?? this.comboOfSession.get(agent.session)
      ?? (current?.provider === ROUTE && isVirtualModel(current.model) ? current.model : DEFAULT_COMBO)
    if (current?.provider !== ROUTE
      || this.hasLegacyVirtualEffort(current)
      || (current.provider === ROUTE && current.model !== target)) {
      agent.model.select({ provider: ROUTE, model: target })
    }
  }

  private recordFailure(session: Session, phase: string, error: unknown): string {
    const message = describeOrchestratorError(phase, error)
    this.ctx.logger.warn('%s: %o', message, error)
    this.pendingErrors.set(session, message)
    return message
  }

  private flushFailure(session: Session, decision: PreStepDecision): PreStepDecision {
    const pending = this.pendingErrors.get(session)
    if (pending === undefined) return decision
    this.pendingErrors.delete(session)
    if (this.lastReportedErrors.get(session) === pending) return decision
    this.lastReportedErrors.set(session, pending)
    return withNotice(decision, pending)
  }

  /**
   * Configuration of the combination this session activated. Named combos are
   * global; the workspace layer only applies to the default combination.
   * Falls back to the current virtual selection, then the default.
   */
  private values(session: Session, model?: string, current?: ModelSelection): ConfigValues {
    const id = model ?? this.comboOfSession.get(session)
      ?? (() => {
        const recorded = current ?? this.lastSelection.get(session)
        return recorded?.provider === ROUTE && isVirtualModel(recorded.model) ? recorded.model : DEFAULT_COMBO
      })()
    const values = comboValues(this.config, id)
    if (values === undefined) return { ...baseValues(this.config), planner: { provider: '', model: '', effort: '' }, executor: { provider: '', model: '', effort: '' } }
    if (id !== DEFAULT_COMBO) return values
    return resolveValues(this.config, session.header.cwd)
  }

  /**
   * The session's effective `askStyle`: workspace override → global, already
   * folded by `resolveValues`. `''` means neither layer configured it, which
   * is what lets the one-time panel run.
   *
   * Read through `this.values()` rather than the raw config so the workspace
   * layer applies exactly as it does for routes and limits.
   */
  private askStyleOf(session: Session): string {
    try {
      return this.values(session, DEFAULT_COMBO).askStyle
    } catch (error: unknown) {
      this.recordFailure(session, 'ask-style', error)
      return ''
    }
  }

  /**
   * The session's effective `plannerExtraTools`: workspace override → global,
   * already folded by `resolveValues`. Read with `DEFAULT_COMBO` like
   * `askStyleOf` so workspace overrides still apply under named combinations.
   */
  private plannerExtraToolsOf(session: Session): readonly string[] {
    try {
      return this.values(session, DEFAULT_COMBO).plannerExtraTools
    } catch (error: unknown) {
      this.recordFailure(session, 'planner-extra-tools', error)
      return []
    }
  }

  private hasTool(agent: Agent, toolName: string): boolean {
    const tools = this.ctx.tools as {
      get?: (name: string, scope?: object) => unknown
      getAll?: (scope?: object) => readonly { name: string }[]
    } | undefined
    if (tools === undefined) return false
    try {
      if (typeof tools.get === 'function' && tools.get(toolName, agent) !== undefined) return true
      if (typeof tools.getAll === 'function') {
        return tools.getAll(agent).some(tool => tool.name === toolName)
      }
    } catch { /* fall through */ }
    return false
  }

  private taskTrackerMode(agent: Agent): TaskTrackerMode {
    if (this.hasTool(agent, 'timeline_tree') && this.hasTool(agent, 'timeline_tasks')) {
      const svc = (this.ctx.get as (key: string) => unknown)('timeline') as { available?: (s: Session) => boolean } | undefined
      if (svc?.available === undefined || svc.available(agent.session)) return 'timeline'
    }
    return this.hasTool(agent, 'todo_write') ? 'todo' : 'none'
  }

  private currentAssistantHasAnyTool(session: Session, names: ReadonlySet<string>): boolean {
    try {
      const events = session.snapshotEvents()
      for (let i = events.length - 1; i >= 0; i -= 1) {
        const event = events[i]!
        if (event.type === 'assistant/message') {
          const content: unknown = (event.data as { message?: { content?: unknown } } | undefined)?.message?.content
          if (!Array.isArray(content)) return false
          return content.some((block) => {
            if (typeof block !== 'object' || block === null) return false
            const rec = block as { type?: unknown, name?: unknown }
            return (rec.type === 'tool-call' || rec.type === 'tool_call') && typeof rec.name === 'string' && names.has(rec.name)
          })
        }
        if (event.type === 'user/message' || event.type === 'step/start' || event.type === 'turn/start') return false
      }
    } catch { /* best-effort */ }
    return false
  }

  private requiredPlannerChecklist(agent: Agent, toolName: string): 'timeline' | 'todo' | undefined {
    if (!PLANNER_EXPLORATION_TOOLS.has(toolName)) return undefined
    const state = this.state(agent.session)
    const card = state.activeCard
    if (card === null || card.role !== 'planner') return undefined
    const tracker = this.taskTrackerMode(agent)
    if (tracker === 'timeline') {
      // Only gate first-pass exploration; review passes reuse the bound plan tree.
      if (state.plan !== null || state.timelinePlanTreeId !== null || card.timeline !== undefined) return undefined
      if (this.currentAssistantHasAnyTool(agent.session, new Set(['timeline_tree', 'timeline_tasks']))) return undefined
      const openSeq = card.openSeq
      const step = state.sessionSteps
      const gated = this.plannerTodoGateStep.get(agent.session)
      if (gated !== undefined && gated.openSeq === openSeq) {
        return gated.step >= step ? 'timeline' : undefined
      }
      this.plannerTodoGateStep.set(agent.session, { openSeq, step })
      return 'timeline'
    }
    if (tracker !== 'todo' || card.todos.length > 0) return undefined
    if (this.currentAssistantHasAnyTool(agent.session, new Set(['todo_write']))) return undefined
    const openSeq = card.openSeq
    const step = state.sessionSteps
    const gated = this.plannerTodoGateStep.get(agent.session)
    if (gated !== undefined && gated.openSeq === openSeq) {
      return gated.step >= step ? 'todo' : undefined
    }
    this.plannerTodoGateStep.set(agent.session, { openSeq, step })
    return 'todo'
  }

  /**
   * Hybrid fallback on handoff: if Timeline mode is active and the bound tree
   * still has no runnable leaves, seed them through the public `timeline_tree`
   * / `timeline_tasks` tools so the sidebar and Guard 2 stay accurate. Fails
   * open without blocking handoff if Timeline tools reject or throw.
   */
  private async seedTimelineOnHandoff(
    agent: Agent,
    state: RoleUnitState,
    plan: string,
    tasks: readonly PlanTaskSpec[] | undefined,
    signal: AbortSignal | undefined,
  ): Promise<void> {
    try {
      const treeTool = (this.ctx.tools as { get?: (name: string, scope?: object) => { execute?: (args: Record<string, unknown>, exec: Record<string, unknown>) => Promise<unknown> } | undefined }).get?.('timeline_tree', agent)
      const tasksTool = (this.ctx.tools as { get?: (name: string, scope?: object) => { execute?: (args: Record<string, unknown>, exec: Record<string, unknown>) => Promise<unknown> } | undefined }).get?.('timeline_tasks', agent)
      if (treeTool?.execute === undefined || tasksTool?.execute === undefined) return
      const seeds = tasks !== undefined && tasks.length > 0
        ? tasks.map(t => ({ id: t.id.slice(0, 80), title: t.title.slice(0, 120) }))
        : planTodosOf(plan).map(t => ({ id: `step-${t.no}`, title: t.text.replace(/^\[[^\]]+\]\s*/, '').slice(0, 120) || `Step ${t.no}` }))
      if (seeds.length === 0) return
      const execBase = { agent, signal: signal ?? new AbortController().signal }
      let treeId = state.timelinePlanTreeId
      if (treeId === null) {
        const heading = (plan.split('\n').find(line => /^#\s+\S/.test(line)) ?? 'Plan').replace(/^#\s+/, '').trim().slice(0, 120) || 'Plan'
        await treeTool.execute({ action: 'start', title: heading }, { ...execBase, callId: `orc-seed-tree-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` })
        treeId = this.state(agent.session).timelinePlanTreeId ?? this.state(agent.session).timelineActiveTreeId
      }
      if (treeId === null) return
      const existing = new Set(this.state(agent.session).timeline?.tasks.map(t => t.id) ?? [])
      const patch = seeds
        .filter(s => !existing.has(s.id))
        .map(s => ({ id: s.id, title: s.title, status: 'pending' }))
      if (patch.length === 0) return
      await tasksTool.execute({ tree: treeId, tasks: patch }, { ...execBase, callId: `orc-seed-tasks-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` })
    } catch (error: unknown) {
      this.ctx.logger.warn('dsh-orchestrator: timeline handoff fallback seeding skipped: %o', error)
    }
  }

  /** Compare the current effective extra tools against what the planner was last told. */
  private extraToolsSnapshot(session: Session): { tools: string[], fp: string, changed: boolean, cleared: boolean } {
    const tools = effectivePlannerExtraTools(this.plannerExtraToolsOf(session))
    const fp = tools.join('\0')
    const prev = this.lastNotifiedExtraTools.get(session)
    const changed = (prev !== undefined && prev !== fp) || (prev === undefined && fp !== '')
    const cleared = prev !== undefined && prev !== '' && fp === ''
    return { tools, fp, changed, cleared }
  }

  /** Compare current `orchestrator_decide` availability against what the planner was last told. */
  private decisionToolSnapshot(session: Session): { label: string, changed: boolean, cleared: boolean } {
    const label = this.activeDecisionToolLabel() ?? ''
    const prev = this.lastNotifiedDecisionTool.get(session)
    const changed = (prev !== undefined && prev !== label) || (prev === undefined && label !== '')
    const cleared = prev !== undefined && prev !== '' && label === ''
    return { label, changed, cleared }
  }

  /**
   * Write one answered ask style to the GLOBAL layer.
   *
   * Best-effort by design: the session style is already recorded in memory, so
   * a refused or unavailable write only means the NEXT session asks again —
   * never that this one loses its answer.
   */
  private async persistAskStyle(categories: readonly string[]): Promise<void> {
    const settings = this.ctx.get('settings')
    if (settings === undefined) return
    try {
      await settings.mutate(name, [{ op: 'set', path: ['askStyle'], value: askStyleFromCategories(categories) }])
    } catch (error: unknown) {
      this.ctx.logger.warn('dsh-orchestrator: could not persist askStyle (%s); the next session will ask again', error instanceof Error ? error.message : String(error))
    }
  }

  /**
   * The decision line `/orchestrator status` appends. The key probe runs only
   * while the master switch is on, and its answer is cached per backend so two
   * status calls in a row cost one `security` fork at most.
   */
  private async decisionStatus(): Promise<string> {
    const enabled = this.config.decisionEnabled.get() === true
    if (!enabled) return decisionStatusText({ enabled, backend: '', model: '', classify: false, review: false, goal: false, keyOk: false })
    // A bad config must not take the whole `/orchestrator status` report down:
    // the operator asking for status is usually asking *because* something is
    // wrong, and a throw here would hide every other line too. See
    // `decisionRouteLabels` for the `✗` wording.
    const route = decisionRouteLabels(this.config.decisionBackend.get(), this.config.decisionModel.get())
    if (route.error !== undefined) {
      this.ctx.logger.warn(`dsh-orchestrator: decision config rejected: ${route.error}`)
    }
    const keyOk = route.backend === undefined ? false : await this.decisionKeyOk(route.backend)
    const stats = this.caller().getStats()
    return decisionStatusText({
      enabled,
      backend: route.backendLabel,
      model: route.modelLabel,
      classify: this.config.decisionClassify.get() === true,
      review: this.config.decisionReview.get() === true,
      goal: this.config.decisionGoal.get() === true,
      keyOk,
      calls: stats.calls,
      failures: stats.failures,
      skipped: stats.skipped,
    })
  }

  /** Cached key probe. A miss is cached for 60s so a locked keychain is not re-forked per status call. */
  private async decisionKeyOk(backend: DecisionBackend): Promise<boolean> {
    const now = Date.now()
    const cached = this.decisionKeyCache.get(backend.name)
    if (cached !== undefined && (cached.ok || now - cached.at < DECISION_KEY_MISS_TTL_MS)) return cached.ok
    const ok = await isDecisionConfigured(backend, this.decisionKeyDeps())
    this.decisionKeyCache.set(backend.name, { ok, at: now })
    return ok
  }

  /**
   * Key sources for the decision layer. The credentials service is optional
   * (absent outside a dsh profile), so it is resolved lazily and a missing
   * service simply drops that leg from the chain.
   */
  private decisionKeyDeps(): DecisionKeyDeps {
    return {
      env: process.env,
      credentialResolver: (ref: string) => this.resolveCredentialRef(ref),
    }
  }

  /** Resolve one dsh credentials-service ref to its value; '' when no service or no entry. */
  private async resolveCredentialRef(ref: string): Promise<string | undefined> {
    const credentials = this.ctx.get('credentials') as
      | { resolve?: (name: string) => Promise<{ value?: string } | undefined> }
      | undefined
    const resolve = credentials?.resolve?.bind(credentials)
    if (resolve === undefined) return undefined
    try {
      const resolved = await resolve(ref)
      const value = resolved?.value
      return typeof value === 'string' && value !== '' ? value : undefined
    } catch {
      return undefined
    }
  }

  /**
   * The decision caller for this plugin instance (built lazily: it reads volatile config per call).
   *
   * Rebuilt when a test override changes, so assigning `decisionFetchImpl` or
   * `decisionApiKeyOverride` after the first call takes effect instead of
   * silently reusing a caller wired to the old deps.
   */
  private caller(): DecisionCaller {
    const stamp = `${this.decisionFetchImpl === undefined ? '-' : '+'}${this.decisionApiKeyOverride === undefined ? '-' : '+'}`
    if (this.decisionCallerInstance === undefined || this.decisionCallerStamp !== stamp) {
      this.decisionCallerStamp = stamp
      this.decisionCallerInstance = decisionCaller({
        config: this.config,
        keyDeps: this.decisionKeyDeps(),
        // Reuse the cached probe so a call and the status line never disagree.
        keyOk: backend => this.decisionKeyOkCached(backend),
        apiKey: async (backendName) => {
          if (this.decisionApiKeyOverride !== undefined) return this.decisionApiKeyOverride
          const backend = resolveBackend(backendName)
          return resolveDecisionKey(backend, this.decisionKeyDeps())
        },
        ...(this.decisionFetchImpl === undefined ? {} : { fetchImpl: this.decisionFetchImpl }),
        onResult: outcome => this.recordDecisionOutcome(outcome),
      })
    }
    return this.decisionCallerInstance
  }

  /** Synchronous, fail-open compare writer. */
  private writeCompare(eventId: string, session: Session, record: { site: 'classify' | 'review' | 'goal', plannerKind?: string | number, agreed?: boolean, note?: string, gated?: boolean }): void {
    try {
      this.decisionLog.compare({
        eventId, sessionId: String(session.id), site: record.site, kind: 'ok',
        ...(record.plannerKind === undefined ? {} : { plannerKind: record.plannerKind }),
        ...(record.agreed === undefined ? {} : { agreed: record.agreed }),
        ...(record.note === undefined ? {} : { note: record.note }),
        ...(record.gated === undefined ? {} : { gated: record.gated }),
      })
    } catch (error: unknown) {
      this.ctx.logger.warn('dsh-orchestrator: decision compare telemetry failed: %o', error)
    }
  }

  /** Synchronous, fail-open telemetry hook called by the caller after each attempt. */
  private recordDecisionOutcome(outcome: DecisionOutcome): void {
    const session = outcome.messageId === undefined ? undefined : this.outcomeSessions.get(outcome.messageId)
    if (outcome.messageId !== undefined) this.outcomeSessions.delete(outcome.messageId)
    if (this.config.decisionEnabled.get() !== true || session === undefined || outcome.messageId === undefined) return
    if (!shouldRecord(outcome.kind)) return
    try {
      this.decisionLog.pruneBeforeWrite(retentionDaysOf(this.config.decisionLogRetentionDays.get()))
      const review = outcome.site === 'review'
      const eventId = this.decisionLog.append({
        sessionId: String(session.id), messageId: review ? undefined : outcome.messageId,
        site: outcome.site, backend: this.config.decisionBackend.get(), model: outcome.model, kind: outcome.kind,
        ...(outcome.code === undefined ? {} : { code: outcome.code }),
        ...(outcome.primary === undefined ? {} : { primary: outcome.primary }),
        ...(outcome.confidence === undefined ? {} : { confidence: outcome.confidence }),
        ...(outcome.latencyMs === undefined ? {} : { latencyMs: outcome.latencyMs }),
        ...(outcome.truncated === undefined ? {} : { truncated: outcome.truncated }),
      })
      if (outcome.kind !== 'ok') return
      const pending = this.telemetryPending.get(session) ?? {}
      pending[outcome.site] = { eventId, primary: outcome.primary, messageId: review ? undefined : outcome.messageId }
      this.telemetryPending.set(session, pending)
    } catch (error: unknown) {
      this.ctx.logger.warn('dsh-orchestrator: decision telemetry failed: %o', error)
    }
  }

  private compareOnPlannerStop(session: Session, state: RoleUnitState): void {
    try {
      if (this.config.decisionEnabled.get() !== true) return
      const pending = this.telemetryPending.get(session)
      if (pending === undefined) return
      const text = state.lastStepText
      const tools = this.plannerTools.get(session)
      if (pending.classify !== undefined) {
        const item = pending.classify
        delete pending.classify
        const plannerKind = plannerKindOf(text)
        this.writeCompare(item.eventId, session, {
          site: 'classify', plannerKind,
          ...(item.primary === undefined || plannerKind === 'unparsed' ? {} : { agreed: String(item.primary).toLowerCase() === plannerKind }),
          ...(item.messageId === undefined ? {} : { note: item.messageId }),
        })
      }
      if (pending.review !== undefined) {
        const item = pending.review
        delete pending.review
        const didHandoff = tools?.has(HANDOFF) === true
        this.writeCompare(item.eventId, session, {
          site: 'review', plannerKind: didHandoff ? 'send-back' : 'accept',
          agreed: reviewAgreement(item.primary, didHandoff),
        })
      }
      if (pending.goal !== undefined) {
        const item = pending.goal
        delete pending.goal
        const didCreateGoal = tools?.has('create_goal') === true
        this.writeCompare(item.eventId, session, {
          site: 'goal', plannerKind: didCreateGoal ? 'create_goal' : 'none',
          agreed: goalAgreement(item.primary, didCreateGoal),
          ...(item.messageId === undefined ? {} : { note: item.messageId }),
        })
      }
      this.telemetryPending.delete(session)
      this.plannerTools.delete(session)
    } catch (error: unknown) {
      this.ctx.logger.warn('dsh-orchestrator: decision compare failed: %o', error)
    }
  }


  /** `decisionKeyOk` by backend *name*, for the caller's cache-shaped hook. */
  private async decisionKeyOkCached(backendName: string): Promise<boolean> {
    let backend: DecisionBackend
    try {
      backend = resolveBackend(backendName)
    } catch {
      return false
    }
    return this.decisionKeyOk(backend)
  }

  /**
   * Classify the incoming user turn, if the call site is armed.
   *
   * One classification per user message: `seq` comes from the newest message
   * the host handed us, and a re-entered pre-step for the same message must
   * neither re-bill the model nor inject a second notice. Any failure — off,
   * no key, timeout, HTTP — returns `decision` unchanged, which is exactly the
   * behaviour the plugin had before the layer existed.
   */
  private async classifyInput(
    session: Session,
    agent: Agent,
    messages: readonly UserMessage[],
    decision: PreStepDecision,
    signal: AbortSignal,
  ): Promise<PreStepDecision> {
    if (this.config.decisionEnabled.get() !== true || this.config.decisionClassify.get() !== true) return decision
    // The decision layer belongs to the loop: an ordinary model turn (or a
    // session the user closed) must not be billed or shown a classification.
    if (!this.decisionLayerActive(session, agent)) return decision
    // An aborted step will not run, so a verdict bought for it would be spent
    // and thrown away. Check before the dedupe marker so the message stays
    // eligible if the host presents it again with a live signal.
    if (signal.aborted) return decision
    const last = lastUserMessage(messages)
    if (last === undefined) return decision
    // One classification per message identity. A message without an id cannot
    // be proven new, so it is skipped rather than re-billed on every pre-step
    // the host presents it in.
    if (last.id === undefined || this.classifiedId.get(session) === last.id) return decision
    this.classifiedId.set(session, last.id)
    const timeout = this.config.decisionTimeoutMs.get()
    this.outcomeSessions.set(last.id, session)
    const result = await this.caller().classify(
      last.text,
      combinedSignal(signal, timeoutMsOf(timeout)),
      last.id,
    )
    const noticeText = this.caller().classifyNotice(result)
    return noticeText === undefined ? decision : withNotice(decision, noticeText)
  }

  /**
   * Screen the executor's report with the decision layer.
   *
   * Returns `{ gated: true }` only when the gate may close the round, which
   * requires ALL of: the master switch and the review site on; an executor
   * hand-back with a plan (`state.role === 'executor'`, `plan !== null`); the
   * `gate` mode; a verdict of `accept`; and confidence at or above the
   * threshold. Anything else returns `{ gated: false }`, and the caller's
   * control flow is byte-identical to the pre-decision-layer behaviour.
   *
   * In `hint` mode an ok verdict is stashed for the next planner prompt instead
   * (the planner's own text is NOT the report, so this is the only point in the
   * turn where a verdict about the report can be formed).
   */
  /**
   * The review site's synchronous precondition — whether a screening call is
   * even possible for this state. Kept separate from `screenReview` so the
   * turn-stopping listener can skip the `await` entirely when the layer is off:
   * an `async` listener that awaits unconditionally would resume in a microtask
   * even with nothing to do, which changes the timing existing callers rely on.
   */
  private reviewSiteArmed(state: RoleUnitState): boolean {
    if (this.config.decisionEnabled.get() !== true || this.config.decisionReview.get() !== true) return false
    if (state.role !== 'executor' || state.plan === null) return false
    return executorReportOf(state).trim() !== ''
  }

  private async screenReview(
    session: Session,
    agent: Agent,
    state: RoleUnitState,
    signal: AbortSignal,
  ): Promise<{ gated: boolean, confidence: number | undefined, report: string, reviewHint?: string }> {
    const report = executorReportOf(state)
    const idle = { gated: false, confidence: undefined, report }
    const caller = this.caller()
    const outcomeKey = `review:${session.id}`
    this.outcomeSessions.set(outcomeKey, session)
    const result = await caller.review(
      report,
      state.plan,
      combinedSignal(signal, timeoutMsOf(this.config.decisionTimeoutMs.get())),
      outcomeKey,
    )
    if (result.kind !== 'ok') return idle
    const confidence = result.confidence
    const verdictAnswer = result.answers['verdict']
    const verdict = verdictAnswer?.kind === 'choice' ? verdictAnswer.value : undefined
    if (this.config.decisionReviewMode.get() === 'hint') {
      const hint = caller.reviewHint(result)
      return { gated: false, confidence, report, ...(hint === undefined ? {} : { reviewHint: hint }) }
    }
    const threshold = this.config.decisionReviewThreshold.get()
    if (verdict !== 'accept' || confidence === undefined || confidence < threshold) {
      return { gated: false, confidence, report }
    }
    // An armed, active goal belongs to the host's `goal-round-driver`: writing
    // `done` here would clear `activeCard` while leaving `role` and `plan` in
    // place, so the next goal round would run as a read-only planner until
    // `maxGoalRounds`. The verdict degrades to a hint instead; the goal round's
    // own planner review decides completion. (The planner branch below guards
    // the same hazard with `driverOwnsContinuation`.)
    const goal = this.goalViewOf(agent)
    if (goal?.phase === 'active' && goal.activation === 'armed') {
      const hint = caller.reviewHint(result)
      return { gated: false, confidence, report, ...(hint === undefined ? {} : { reviewHint: hint }) }
    }
    const gatedPending = this.telemetryPending.get(session)?.review
    if (gatedPending !== undefined) {
      this.writeCompare(gatedPending.eventId, session, { site: 'review', gated: true, note: 'gate accepted' })
      delete this.telemetryPending.get(session)?.review
    }
    this.plannerTools.delete(session)
    return { gated: true, confidence, report }
  }

  /**
   * Pre-warm the goal hint for a first-pass planner turn.
   *
   * The host assembles the system prompt *before* `agent/pre-step`, so a hint
   * produced here cannot ride the prompt section — it is injected into the
   * step's messages instead (see the `withNotice` call in the pre-step
   * handler). Only a first pass (`plan === null`) asks: a review round is
   * judging an existing plan, and the "does this need a goal" question was
   * already answered when that plan was written. Nothing here creates or
   * updates a goal — a goal needs the user's confirmation, and `create_goal` is
   * the planner's call alone.
   */
  private async warmGoalHint(
    session: Session,
    agent: Agent,
    messages: readonly UserMessage[],
    signal: AbortSignal,
  ): Promise<string | undefined> {
    if (this.config.decisionEnabled.get() !== true || this.config.decisionGoal.get() !== true) return undefined
    if (!this.decisionLayerActive(session, agent)) return undefined
    if (this.state(session).plan !== null) return undefined
    // An aborted step is a step that will not run: paying for a verdict it can
    // never use is pure spend.
    if (signal.aborted) return undefined
    const last = lastUserMessage(messages)
    if (last === undefined) return undefined
    // One question per message identity; a re-presented first pass must not
    // re-bill. Set BEFORE the call for the same reason as `classifyInput`: a
    // host that re-enters this step would otherwise pay twice.
    if (last.id === undefined || this.goalAskedId.get(session) === last.id) return undefined
    this.goalAskedId.set(session, last.id)
    this.outcomeSessions.set(last.id, session)
    const result = await this.caller().goal(
      last.text.slice(0, GOAL_CONTEXT_MAX_CHARS),
      combinedSignal(signal, timeoutMsOf(this.config.decisionTimeoutMs.get())),
      last.id,
    )
    return this.caller().goalHint(result)
  }

  /** The role routes a resolved configuration points at; recorded with every transition. */
  private routesOf(values: ConfigValues): SessionRoutes {
    const planner = routeOf(values.planner)
    const executor = routeOf(values.executor)
    return {
      ...(planner === undefined ? {} : { planner }),
      ...(executor === undefined ? {} : { executor }),
    }
  }

  protected async [Service.init](): Promise<void> {
    const ctx = this.ctx
    if (!existsSync(new URL('../src', import.meta.url)) && existsSync(new URL('../node_modules/@deepseek-ai', import.meta.url))) {
      ctx.logger.warn('dsh-orchestrator: nested node_modules/@deepseek-ai detected inside installed plugin; this can cause dual-closure Session errors in Desktop')
    }
    // Restore must run after this fiber is ACTIVE: within [Service.init] the
    // fiber is LOADING and `settings.mutate` refuses the write (and boot-time
    // activation holds an HMR transaction). `appReady.onReady` fires from the
    // launcher only after the root fiber is ACTIVE and the loader is ready —
    // after the boot HMR transaction has closed. Fall back to a macrotask for
    // non-dsh contexts (bare cordis / tests) where no appReady is provided.
    const ready = ctx.get('appReady') as { onReady(listener: () => void): () => void } | undefined
    if (ready !== undefined) {
      ctx.effect(() => ready.onReady(() => { void this.restoreSnapshot() }))
    } else {
      setTimeout(() => { void this.restoreSnapshot() }, 0)
    }
    this.watchConfigForSnapshot()
    this.handle = await ctx.sessionProjections.register(roleProjectionDefinition)
    this.uiSurfaceMount = mountOrchestratorUiSurface(ctx, {
      getLatestView: () => this.buildUiSnapshot(this.lastUiSession),
    })
    ctx.effect(() => () => {
      this.uiSurfaceMount?.dispose()
      this.uiSurfaceMount = undefined
    }, 'dsh-orchestrator: uiSurface')

    ctx.on('agent/created', ({ agent }) => {
      try {
        if (depthOf(agent.session) !== 0) {
          this.registerSubagentFromHeader(agent.session)
          return undefined
        }
        // The agent's registry set is empty until the first sync: a session on
        // the virtual route (the desktop default) must see the planner tools
        // from its first step, before any role record exists.
        this.syncAgentTools(agent)
        // A restarted session the user closed must not be re-opened by a
        // legacy-effort rewrite: `ensureVirtual` appends a ROUTE selection,
        // which `atSelectionChanged` would otherwise treat as a toggle check.
        if (this.userClosed(agent.session)) return undefined
        if (this.hasLegacyVirtualEffort(agent.model.current())) {
          this.ensureVirtual(agent)
        }
      } catch (error: unknown) {
        this.recordFailure(agent.session, 'agent-created', error)
      }
      return undefined
    })

    // Register subagent lifecycle pairs early so even pre-first-step LLM calls
    // route child sessions to their parent's executor route and clean scopes on end.
    ;(ctx.on as (event: string, listener: (info: { id?: unknown, parentSessionId?: unknown }) => void) => void)(
      'subagent/start', (info) => {
        try {
          const childId = info?.id === undefined ? undefined : String(info.id)
          const parentId = info?.parentSessionId === undefined ? undefined : String(info.parentSessionId)
          if (childId === undefined || parentId === undefined) return
          const root = this.resolveRootByParentId(parentId)
          if (root !== undefined && this.state(root).role !== null) {
            this.childToRoot.set(childId, root)
            this.adapter.registerChild(childId, String(root.header.id))
          }
        } catch { /* best-effort */ }
      })
    ;(ctx.on as (event: string, listener: (info: { id?: unknown }) => void) => void)(
      'subagent/end', (info) => {
        try {
          const childId = info?.id === undefined ? undefined : String(info.id)
          if (childId === undefined) return
          this.activeWorkerScopes.delete(childId)
          this.childEventListeners.delete(childId)
        } catch { /* best-effort */ }
      })

    ctx.systemPrompt.section({
      name: 'orchestrator:role',
      order: ctx.systemPrompt.getSectionOrder('PLAN_POLICY') + 10,
      text: (context) => {
        if (context.agent === undefined) return ''
        const session = context.agent.session
        if (depthOf(session) !== 0) return ''
        const current = context.agent.model?.current()
        if (this.state(session).role !== null
          || this.pendingUserRole.has(session)
          || (!this.userClosed(session) && (current?.provider === ROUTE || this.pendingActivate.has(session)) && this.canActivate(session, current))) {
          return staticOrchestratorPrompt()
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
        // Classification runs before atStepStart so the notice is in the
        // decision the step actually enters with. It is advisory: an off,
        // failed, or timed-out call returns the decision untouched.
        const classified = await this.classifyInput(session, agent, messages, decision, signal)
        // Both hints ride notices, not the system-prompt section: the host
        // assembles the prompt BEFORE `pre-step` runs, so anything written to a
        // WeakMap here could never appear in this step's prompt. A notice is
        // part of the step's own message list, so ordering does not matter.
        const goalHint = await this.warmGoalHint(session, agent, messages, signal)
        const hinted = goalHint === undefined ? classified : withNotice(classified, goalHint)
        const nextDecision = this.atStepStart(agent, messages, hinted)
        const withSkills = await this.injectSkills(agent, messages, nextDecision, signal)
        return this.flushFailure(session, withSkills)
      } catch (error: unknown) {
        this.recordFailure(session, 'pre-step', error)
        return this.flushFailure(session, decision)
      }
    })

    // Instant activation from the model-menu toggle: the toggle and the picker
    // both commit through `session.selectModel`, whose only host-side effect is
    // a `model/selection` append. The pre-step rules would otherwise wait for
    // the user's next message before the loop actually turned on (or off).
    // Listeners run inside the append publication, so a role append here would
    // trip the session's reenter guard — defer to a microtask.
    ctx.on('session/event', (session, event) => {
      if (depthOf(session) !== 0) {
        const listeners = this.childEventListeners.get(String(session.header.id))
        if (listeners !== undefined) {
          for (const listener of listeners) {
            try { listener(event) } catch { /* best-effort */ }
          }
        }
        return
      }
      // A role or task record changes the role arm of the agent tool gates. The
      // projection has already folded this event (the sessionData drive runs
      // prepended), so `state()` here is the post-record role; the step that
      // follows captures its tools after this, so the gate lands in time.
      // A plugin record sits outside `SessionEventMap`, so the typed read is
      // `pluginRecordOf` (the same reader the projection uses on restore).
      const pluginType = pluginRecordOf(event)?.type
      if (pluginType === ROLE_RECORD || pluginType === TASK_RECORD) {
        const agent = ctx.agents.get(session.header.id)
        if (agent !== undefined) this.syncAgentTools(agent)
      }
      if (
        pluginType === ROLE_RECORD
        || pluginType === TASK_RECORD
        || pluginType === PHASE_RECORD
        || pluginType === ASK_RECORD
        || event.type === 'turn/start'
        || event.type === 'turn/end'
        || event.type === 'tool/call'
        || event.type === 'tool/result'
      ) {
        this.syncUiSurface(session)
      }
      // A real user message (including a late answer) wins over a pending
      // Stop-recovery marker: it is a fresh intent, not a continuation.
      if (event.type === 'user/message') {
        const kind = (event.data as { source?: { kind?: string } } | undefined)?.source?.kind
        if (kind === 'user' || kind === 'user-question-reply') this.pendingAbortResume.delete(session)
      }
      if (event.type === 'tool/call') {
        const data = event.data as { name?: string, callId?: string, arguments?: string }
        if (data.name === 'ask_user_question' && typeof data.callId === 'string') {
          // Unify the tool asks (planner's own questions, including the goal
          // confirmation panel the planner drives) into the ASK_RECORD path.
          // The projection's tool/call fold is idempotent with it (dedup by
          // callId), so this adds a durable record for replay/reload without
          // duplicating the card row. Deferred: we are inside append publication.
          const questions = parseAskQuestionsFromArgs(data.arguments)
          if (questions !== undefined) {
            queueMicrotask(() => {
              try {
                this.recordAsk(session, { callId: data.callId!, status: 'pending', questions })
              } catch (error: unknown) {
                this.recordFailure(session, 'ask-record', error)
              }
            })
          }
        }
        return
      }
      if (event.type === 'turn/end') {
        const reason = event.data.reason
        // Only the USER's Stop arms recovery. A hook/parent/disposed cancel,
        // an error or a max-tokens end all leave the loop alone (those are the
        // host's/disarmed-goal's business, see docs/notes/goal-driver-handoff.md).
        if (reason.kind === 'aborted' && reason.reason.kind === 'user') {
          const state = this.state(session)
          if (state.role !== null && state.plan !== null) {
            this.pendingAbortResume.set(session, {
              role: state.role,
              plan: state.plan,
              notes: state.notes,
              planTruncated: state.planTruncated === true,
              selection: state.selection,
              reviewRound: state.reviewRound,
            })
          } else {
            this.pendingAbortResume.delete(session)
          }
          this.pendingUserRole.delete(session)
        }
        return
      }
      if (event.type === 'user/message' && this.pendingUserRole.has(session)) {
        const data = event.data as { source?: { kind?: string } } | undefined
        // `goal` belongs here for the same reason it belongs in `atStepStart`:
        // the host driver's continuation is the anchor the pending planner
        // record waited for, so the card must land after it like any user turn.
        if (data?.source?.kind === 'user' || data?.source?.kind === 'steering' || data?.source?.kind === 'goal') {
          queueMicrotask(() => {
            try {
              this.flushPendingUserRole(session)
            } catch (error: unknown) {
              this.recordFailure(session, 'pre-step', error)
            }
          })
        }
        return
      }
      if (event.type !== 'model/selection') return
      const selection = event.data
      // The selection the loop replaced: `agent.model.current()` is already the
      // virtual route by the time the microtask runs, so the previous entry is
      // the only record of what the toggle must hand back on uncheck.
      const previous = this.lastSelection.get(session)
      this.lastSelection.set(session, selection)
      queueMicrotask(() => {
        try {
          const agent = ctx.agents.get(session.header.id)
          this.atSelectionChanged(session, agent, selection, previous)
          // The route arm of the tool gate: after the selection (and any
          // activation or off it triggered) the planner/executor tools follow it.
          if (agent !== undefined) this.syncAgentTools(agent)
        } catch (error: unknown) {
          this.recordFailure(session, 'selection-change', error)
        }
      })
    })

    ctx.on('agent/turn-stopping', async ({ agent, signal }) => {
      const session = agent.session
      if (depthOf(session) !== 0) return
      try {
        // An aborted turn still owes the user a closing card when the loop had
        // reached its review phase: the executor already finished and handed
        // back, so the plan's work is done even if the planner's final reply was
        // cut off. Without this the next user message clears `plan` and the
        // completion card can never appear for that loop.
        if (signal.aborted) {
          this.pendingUserRole.delete(session)
          this.pendingCombo.delete(session)
          const aborted = this.state(session)
          if (aborted.role === null) {
            this.pendingOff.delete(session)
            return
          }
          if (this.pendingOff.has(session) || (aborted.restore !== null && agent.model.current()?.provider !== ROUTE)) {
            this.off(session, agent)
            return
          }
          if (aborted.plan !== null && aborted.reason === 'review') {
            if (!this.values(session, undefined, agent.model.current()).enabled) return
            // Deliberately NO review-file write here: the planner's final reply
            // was cut off mid-stream, so there is no verdict to conclude the
            // round with — `NOTICES.abortedSummary` is a placeholder for the
            // card, not a review conclusion, and persisting it would forge one.
            this.transition(session, 'planner', 'done', { summary: NOTICES.abortedSummary })
          }
          return
        }
        this.flushPendingUserRole(session)
        const state = this.state(session)
        if (state.role === null) {
          this.pendingOff.delete(session)
          this.pendingCombo.delete(session)
          return
        }
        // A steer already queued by an earlier listener belongs to the current role.
        if (agent.inbox.nextStep.length > 0) return
        // Queued /off or a manual model switch during the turn closes the loop once the turn stops.
        // Both win over a queued combo switch: `off()` clears `pendingCombo`.
        if (this.pendingOff.has(session) || (state.restore !== null && agent.model.current()?.provider !== ROUTE)) {
          this.off(session, agent)
          return
        }
        // Pre-v0.2.0 logs without `restore` defer non-virtual selections to the next pre-step.
        if (agent.model.current()?.provider !== ROUTE) {
          this.pendingCombo.delete(session)
          return
        }
        // The turn has ended: apply a mid-turn combo switch that was queued by
        // `atSelectionChanged`. `turn-stopping` fires before `turn/end` is appended,
        // so `hasOpenTurn` is still true here and must not gate the switch.
        const pendingCombo = this.pendingCombo.get(session)
        this.pendingCombo.delete(session)
        if (pendingCombo !== undefined) this.switchCombo(session, agent, pendingCombo)
        // Resolve after `switchCombo`: `comboOfSession` must point at the new combo.
        const values = this.values(session, undefined, agent.model.current())
        if (!values.enabled) return

        if (state.role === 'executor') {
          const subagents = this.subagentsService()
          if (subagents !== undefined) {
            let activeChildren = 0
            try {
              activeChildren = subagents.capacityOf(agent).running
            } catch {
              activeChildren = 0
            }
            if (activeChildren > 0) return
          }
          const planner = routeOf(values.planner)
          if (planner === undefined) return
          const lastTaskResults = this.collectRoundTaskResults(session, state)
          const hasIncompleteTasks = (lastTaskResults !== undefined && lastTaskResults.some(r => r.status !== 'completed'))
            || state.taskItems.some(t => t.status !== 'completed')
          // The decision layer screens the executor's report HERE, at the moment
          // it hands back — `state.lastStepText` is the executor's report, which
          // is the only text a review verdict can legitimately be about. (Inside
          // the planner branch it would be the planner's own prose, which the
          // planner is about to review itself.)
          //
          // `hint` mode stashes an advisory line for the planner prompt and
          // changes nothing else. `gate` mode closes the round on a confident
          // accept, which is the pre-existing completion path, so the two stop
          // guards later in this listener — which only run on a planner round —
          // are never reached and cannot conflict with the verdict.
          // `await` sits INSIDE the true branch on purpose: with the layer off
          // this listener must stay synchronous end to end (sole reason it is
          // `async` at all is the armed path below).
          const rawScreening = this.reviewSiteArmed(state)
            ? await this.screenReview(session, agent, state, signal)
            : { gated: false, confidence: undefined, report: '' }
          const screening = hasIncompleteTasks && rawScreening.gated
            ? { ...rawScreening, gated: false }
            : rawScreening
          // A new planner step starts here: drop tool names from the previous
          // planner step so review comparison cannot see a stale handoff.
          this.plannerTools.delete(session)
          this.transition(session, 'planner', 'review', {
            selection: planner,
            ...(lastTaskResults === undefined ? {} : { lastTaskResults }),
          })
          this.adapter.setRole(session, 'planner', this.routesOf(values))
          if (screening.gated) {
            const base = formatSummary(screening.report)
            const summary = `[decision gate: accept ${screening.confidence?.toFixed(2) ?? 'n/a'}]${base === undefined ? '' : `\n${base}`}`
            // The gate's accept closes the round exactly like a planner-written
            // done, so it also concludes the round on disk: the verdict over the
            // executor's FULL report, untruncated (the file is the record).
            this.persistReviewStore(session, state.reviewRound, `[decision gate: accept ${screening.confidence?.toFixed(2) ?? 'n/a'}]\n${screening.report}`)
            this.transition(session, 'planner', 'done', { summary })
            return
          }
          const reviewNotice = this.buildPlannerNotice(session, agent, values, NOTICES.review, screening.reviewHint)
          agent.steer(notice(reviewNotice, NOTICES.review))
          return
        }

        if (state.role === 'planner') this.compareOnPlannerStop(session, state)

        // Planner finished the turn. Two guards run before the completion card,
        // because a reply with no tool call is the loop's ONLY "end of round"
        // signal — and the two ways a planner ends a round by accident are:
        //   1. it wrote its questions into the body instead of asking them;
        //   2. it concluded "review passed" mid-plan and just stopped.
        if (state.role === 'planner' && state.reason !== 'done' && state.activeCard !== null) {
          // Guard 1: questions in prose, none through the tool. Send the same
          // planner round back once so the ask actually reaches the user.
          const askingReasons: ReadonlySet<RoleEvent['reason']> = new Set(['review', 'progress', 'tool-failures', 'activate', 'user'])
          if (hasInlineQuestions(state.lastStepText)
            && !state.lastStepAsked
            && askingReasons.has(state.reason)
            && !this.resumedForQuestions.has(session)) {
            this.resumedForQuestions.add(session)
            this.transition(session, 'planner', state.reason, {
              plan: state.plan,
              notes: state.notes,
              selection: state.selection,
            })
            agent.steer(notice(NOTICES.interceptQuestions))
            return
          }

          // Guard 2: a review-phase return (or a progress / failure return) that
          // ends with neither a handoff nor a delivery, while the plan still has
          // unfinished todos. Undo the stop once: route back to the executor and
          // let the plan continue.
          const resumableReasons: ReadonlySet<RoleEvent['reason']> = new Set(['review', 'progress', 'tool-failures'])
          // An ACTIVE goal used to outrank the reply's wording unconditionally.
          // It no longer does: the dsh `goal-round-driver` already owns
          // continuation for an active goal, and it wins the race. On
          // `agent/status → idle` it queues the next goal round with
          // `agent.followup()` — a different trigger and a different API from
          // this guard's `agent.steer()` at `turn-stopping`. Steering here too
          // drove the same round twice (see docs/notes/goal-driver-handoff.md).
          //
          // So continuation has exactly one owner:
          //   active + armed   → the driver owns it; this guard stays out.
          //   active + disarmed → nobody else will continue (the driver only
          //                       acts while armed), so the guard keeps its
          //                       0.5.2 role even past delivery wording.
          //   paused / blocked / complete / no goal → plan-only rules, so a
          //                       goal a human paused never traps the loop.
          const goal = this.goalViewOf(agent)
          const driverOwnsContinuation = goal?.phase === 'active' && goal.activation === 'armed'
          const goalOutranksWording = goal?.phase === 'active'
          const unfinished = driverOwnsContinuation
            ? false
            : goalOutranksWording
              || (!looksDelivered(state.lastStepText) && !isPlanWorkSettled(state))
          const maxRounds = limit(values.maxReviewRounds, 1, 20)
          if (resumableReasons.has(state.reason)
            && unfinished
            && state.reviewRound < maxRounds
            && !this.autoResumedOnce.has(session)) {
            const executor = routeOf(values.executor)
            if (executor !== undefined) {
              this.autoResumedOnce.add(session)
              const event = this.transition(session, 'executor', 'handoff', {
                plan: state.plan,
                notes: state.notes,
                selection: executor,
                ...(state.planTruncated === true ? { planTruncated: true } : {}),
              })
              // The resume is a real handoff (a re-plan of the same plan): it
              // persists through the same store path as a model-driven one, so
              // the automatic path leaves no numbering gap on disk.
              this.persistHandoffStore(session, event, state.lastStepText)
              this.adapter.setRole(session, 'executor', this.routesOf(values))
              agent.steer(notice(executorStateNotice(
                NOTICES.resume,
                state.plan ?? '',
                state.notes,
                state.planTruncated === true,
                undefined,
                {
                  taskTracker: this.taskTrackerMode(agent),
                  treeId: state.timelinePlanTreeId,
                  treeTitle: state.timeline?.title ?? null,
                },
              ), 'Resume → EXECUTOR'))
              return
            }
          }

          // The driver owns continuation, so this turn must end with the round
          // still OPEN: return without writing `done`. A `done` here clears
          // `activeCard` while leaving `role` and `plan` in place
          // (projection.ts:579-581), and every later guard in this block is
          // gated on `reason !== 'done'` — so the goal round the driver feeds
          // next would run as a read-only planner and loop to `maxGoalRounds`.
          // `atStepStart` admits that round as a fresh planner turn (see its
          // `source.kind === 'goal'` branch), which reopens the card.
          if (driverOwnsContinuation) return

          // Emit the completion card carrying the final summary and the turn's
          // total activity counts. Without a plan the planner answered directly,
          // so the card is flagged `direct` and its summary is the reply itself
          // — the client shows it as the final card instead of folding a
          // one-shot answer into the Planner card.
          const summary = formatSummary(state.lastStepText)
          // The accepted round's review conclusion, kept beside the plan it
          // judged. Direct answers (no plan) have no round to conclude. The
          // file gets the FULL reply text, not the card's truncated summary.
          if (state.plan !== null && summary !== undefined) this.persistReviewStore(session, state.reviewRound, state.lastStepText)
          this.transition(session, 'planner', 'done', {
            ...(state.plan === null ? { direct: true as const } : {}),
            ...(summary === undefined ? {} : { summary }),
          })
          return
        }
      } catch (error: unknown) {
        this.recordFailure(session, 'turn-stopping', error)
      }
    })

    const roleDenial = (exec: { agent?: Agent, name: string, arguments?: unknown }): string | undefined => {
      const agent = exec.agent
      if (agent === undefined) return undefined
      if (depthOf(agent.session) !== 0) {
        const root = this.orchestratedRootOf(agent.session)
        if (root === undefined || this.state(root).role === null) return undefined
        if (exec.name === HANDOFF || exec.name === RUN_TASKS) {
          return `${exec.name} is only available in the top-level orchestrator session`
        }
        const denied = executorDenialReason(exec.name)
        if (denied !== undefined) return denied
        const scope = this.activeWorkerScopes.get(String(agent.session.header.id))
        if (scope !== undefined) return writeScopeDenial(exec.name, exec.arguments, scope)
        return undefined
      }
      // `??` is deliberate: `stepRole` records `null` for a step that began
      // while the loop was inactive, and falling back to the live role keeps
      // the very first activation step denied (its prompt already carries the
      // planner section). A recorded `planner` still wins after a handoff, so
      // a write in the same assistant message stays denied.
      const role = this.stepRole.get(agent.session) ?? this.state(agent.session).role
      // The executor's user-facing channel is its final report, not a tool:
      // asking the user directly would bypass the planner's dialogue boundary.
      if (role === 'executor') return executorDenialReason(exec.name)
      if (role !== 'planner') return undefined
      if (exec.name === 'working_directory') {
        const context = this.plannerCdContext(agent.session)
        const reason = plannerDenialReason(exec.name, exec.arguments, context)
        if (reason !== undefined) {
          // Remember the target so a later ask_user_question approval (seen on
          // `tools/result`) can authorize this exact path. Idempotent: the deny
          // path runs twice per call (pre-execute listener + monotonic guard).
          const cd = cdTargetOf(exec.arguments)
          if (cd !== undefined) this.pendingCdPath.set(agent.session, cd)
        }
        return reason
      }
      const extra = this.plannerExtraToolsOf(agent.session)
      const requireChecklist = this.requiredPlannerChecklist(agent, exec.name)
      const decisionEnabled = this.activeDecisionToolLabel() !== undefined
      const context: PlannerToolContext | undefined = (extra.length > 0 || requireChecklist !== undefined || decisionEnabled)
        ? {
          ...(extra.length > 0 ? { extraTools: new Set(extra) } : {}),
          ...(requireChecklist !== undefined ? { requireChecklist } : {}),
          ...(decisionEnabled ? { decisionEnabled: true } : {}),
        }
        : undefined
      return plannerDenialReason(exec.name, exec.arguments, context)
    }
    ctx.on('tools/pre-execute', async (exec, next) => {
      // Telemetry: remember which tools the planner actually called this step,
      // so compare uses real names rather than guessing from prose. Never
      // affects the denial decision or the listener's control flow.
      try {
        const session = exec.agent?.session
        if (session !== undefined && depthOf(session) === 0 && this.state(session).role === 'planner' && exec.name !== undefined) {
          const tools = this.plannerTools.get(session) ?? new PlannerToolScope()
          tools.add(exec.name)
          this.plannerTools.set(session, tools)
        }
      } catch { /* a step that is not ready yet has no planner role to record */ }
      const reason = roleDenial(exec)
      if (reason === undefined) return next()
      return { kind: 'deny', reason }
    })
    // Monotonic second layer: `tools/pre-execute` is a waterfall, so an earlier
    // listener that answers without calling next() would hide the rule.
    ctx.tools.guard(exec => roleDenial(exec))

    // CD approval: when a planner's ask_user_question carries the prescribed
    // "cd-approval" question and the user explicitly picks the affirmative
    // option, remember that exact target so the retried working_directory call
    // passes. A non-affirmative answer (skip, 拒绝) drops the pending target so
    // a later unrelated answer can never mis-approve it. Emit event,
    // best-effort and self-contained.
    ctx.on('tools/result', (exec, result) => {
      try {
        const session = exec.agent?.session
        if (session === undefined || depthOf(session) !== 0) return
        const role = this.stepRole.get(session) ?? this.state(session).role
        if (role !== 'planner' || exec.name !== 'ask_user_question') return
        const value = (result as { value?: unknown }).value
        // Ask visibility: settle the pending ASK_RECORD for this tool call so
        // the Planner card's "waiting for reply" row stops spinning. A pending
        // result (timed tool) is a cancel-like settle; a real answer batch
        // records each item's text. No callId on the tool result → skip (the
        // tool/call fold already has one; a stray result without one is rare).
        const callId = (exec as { callId?: unknown }).callId
        if (typeof callId === 'string' && callId !== '') {
          const answers: Record<string, string> = {}
          const pendingResult = typeof value === 'object' && value !== null && (value as Record<string, unknown>)['pending'] === true
          for (const item of (typeof value === 'object' && value !== null && Array.isArray((value as Record<string, unknown>)['answers'])
            ? (value as { answers: Array<{ id?: unknown, selected?: unknown, custom?: unknown }> }).answers : [])) {
            const id = item.id
            if (typeof id !== 'string') continue
            const selected = Array.isArray(item.selected) ? item.selected.filter((s): s is string => typeof s === 'string') : []
            const custom = typeof item.custom === 'string' && item.custom.trim() !== '' ? item.custom.trim() : ''
            answers[id] = custom !== '' ? custom : selected.join(', ')
          }
          this.recordAsk(session, {
            callId,
            status: pendingResult ? 'cancelled' : 'answered',
            ...(pendingResult ? {} : { answers }),
          })
        }
        const pending = this.pendingCdPath.get(session)
        if (pending === undefined) return
        if (askGrantsCd(exec.arguments, value, pending)) {
          this.cdApproved.set(session, pending)
          this.pendingCdPath.delete(session)
        } else if (askHasCdApproval(exec.arguments)) {
          // The user answered the cd-approval question but not affirmatively:
          // the decision is made — drop the pending target.
          this.pendingCdPath.delete(session)
        }
      } catch { /* telemetry-grade; never affects the tool outcome */ }
    })

    // Decision style first ask — the GOAL-SETTING moment: when the session's
    // goal tool (`create_goal`, the host's `dsh-tool-goal`) is about to run,
    // the user has just accepted the requirement and the planner has not
    // written the first plan yet, so the panel lands before any plan does.
    // Self-contained and fail-open: a recorded style short-circuits, a
    // timeout / missing UI records the unanswered degrade and the goal
    // proceeds, an external stop yields without recording anything —
    // `{ kind: 'cancel' }` is the pipeline's own aborted-before-dispatch
    // result, so the goal is NOT forced through (the host re-runs it on the
    // next round if the user wants it).
    ctx.on('tools/pre-execute', async (exec, next) => {
      try {
        const session = exec.agent?.session
        if (session !== undefined && depthOf(session) === 0 && exec.name === 'create_goal') {
          if (await this.askDecisionStyleOnce(session, exec.agent, exec.signal)) return { kind: 'cancel' }
        }
      } catch { /* the gate is best-effort and must never break the goal path */ }
      return next()
    })

    // Decision style re-ask: when the planner's own ask_user_question carries
    // the prescribed "decision-style" question (the planner prompt only tells
    // it to re-ask on an explicit user request), the answer overwrites the
    // session's selection — the same question id the first-ask panel uses.
    // Best-effort and self-contained, exactly like the cd-approval watcher.
    ctx.on('tools/result', (exec, result) => {
      try {
        const session = exec.agent?.session
        if (session === undefined || depthOf(session) !== 0) return
        const role = this.stepRole.get(session) ?? this.state(session).role
        if (role !== 'planner' || exec.name !== 'ask_user_question') return
        const value = (result as { value?: unknown }).value
        if (typeof value !== 'object' || value === null) return
        const answers = (value as Record<string, unknown>)['answers']
        if (!Array.isArray(answers)) return
        const style = styleFromAnswers(answers as AskUserQuestionAnswerItem[])
        if (style !== undefined) this.setDecisionStyle(session, style)
      } catch { /* telemetry-grade; never affects the tool outcome */ }
    })

    // Decision style late reply: the host keeps a timed-out / abandoned
    // question answerable — the user's later answer lands as a `user/message`
    // whose source is `user-question-reply` and whose text is the JSON batch
    // `{ kind: 'answer_to_pending_question', tool: 'ask_user_question',
    // callId, questions, answers }` (dsh-user-questions `answer()`). When
    // that batch carries the `decision-style` question, it updates the
    // session selection whether it answers the first-ask panel or a planner
    // re-ask. Only batches naming the question id touch the style.
    ctx.on('session/event', (session, event) => {
      try {
        if (depthOf(session) !== 0) return
        if (event.type !== 'user/message') return
        const data = event.data as { source?: { kind?: string }, content?: unknown }
        if (data?.source?.kind !== 'user-question-reply') return
        const text = (Array.isArray(data.content) ? data.content : [])
          .filter((part): part is { type: 'text', text: string } =>
            typeof part === 'object' && part !== null && (part as { type?: unknown }).type === 'text')
          .map(part => part.text)
          .join('\n')
        const batch = JSON.parse(text) as { kind?: unknown, tool?: unknown, answers?: unknown }
        if (batch?.kind !== 'answer_to_pending_question' || batch?.tool !== 'ask_user_question') return
        if (!Array.isArray(batch.answers)) return
        const style = styleFromAnswers(batch.answers as AskUserQuestionAnswerItem[])
        if (style !== undefined) this.setDecisionStyle(session, style)
      } catch { /* a malformed reply body must never break the session stream */ }
    })

    ctx.effect(() => this.plannerToolRegistry.register(defineTool({
      name: HANDOFF,
      description: HANDOFF_DESCRIPTION,
      parameters: {
        dependencyAnalysis: {
          type: 'string',
          description: 'Analyze module/file dependencies, critical path, parallel groups, and write boundaries BEFORE listing tasks.',
        },
        tasks: {
          type: 'array',
          description: 'Optional structured DAG tasks for parallel execution when the plan has independent modules/checks.',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              id: { type: 'string', required: true },
              dependsOn: { type: 'array', required: true, items: { type: 'string' } },
              writes: { type: 'array', required: true, items: { type: 'string' } },
              sharedResources: { type: 'array', items: { type: 'string' } },
              title: { type: 'string', required: true },
              instruction: { type: 'string', required: true },
              verify: { type: 'string', required: true },
              mode: { type: 'string', enum: ['subagent', 'inline'] },
            },
          },
        },
        plan: { type: 'string', required: true, description: 'The complete plan as markdown, starting with a # heading.' },
        proofMode: {
          type: 'string',
          enum: ['full', 'quick', 'none'],
          description: 'Proof tier decided by planner: "full" (injects proof-it-works skill), "quick" (fast command/test verification only, no proof-it-works), or "none" (no proof needed).',
        },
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
            ? 'Handoff accepted — the next step runs as the executor and carries out the plan.'
            : `Sent back to the executor (review round ${reviewRound}) — the next step resumes the plan.`)
            + (truncated ? ' The plan was truncated to the length limit.' : ''),
        }],
      },
      execute: async (args, exec) => {
        const agent = exec.agent
        if (agent === undefined) throw new Error(`${HANDOFF} needs an agent`)
        let state: RoleUnitState
        try {
          this.flushPendingUserRole(agent.session)
          state = this.state(agent.session)
        } catch (error: unknown) {
          throw new Error(this.recordFailure(agent.session, 'handoff', error), { cause: error })
        }
        if (state.role !== 'planner') {
          throw new Error('executor cannot hand off; finish or stop')
        }
        const values = this.values(agent.session, undefined, agent.model?.current())
        const max = limit(values.maxReviewRounds, 1, 20)
        if (state.reviewRound >= max) {
          throw new Error(`review rounds exhausted (${max}); report the outcome to the user`)
        }
        const plan = args.plan.trim()
        if (!/^#\s+\S/.test(plan)) {
          throw new Error(`${HANDOFF} requires a non-empty markdown plan starting with a # heading`)
        }
        const executor = routeOf(values.executor)
        if (executor === undefined) {
          throw new Error('no executor model configured (run /orchestrator config)')
        }
        let validatedTasks: PlanTaskSpec[] | undefined
        let parallelizable = false
        if (values.parallelEnabled && Array.isArray(args.tasks) && args.tasks.length > 0) {
          const rawTasks = args.tasks as unknown as PlanTaskSpec[]
          const validation = validatePlanTasks(rawTasks, {
            dependencyAnalysis: args.dependencyAnalysis,
            requireDependencyAnalysis: true,
          })
          if (!validation.ok) {
            throw new Error(`Invalid parallel task graph: ${validation.errors.join('; ')}`)
          }
          validatedTasks = rawTasks
          parallelizable = validation.parallelizable
        }
        const rawProofMode = args.proofMode
        if (rawProofMode !== undefined && rawProofMode !== 'full' && rawProofMode !== 'quick' && rawProofMode !== 'none') {
          throw new Error(`Invalid proofMode "${String(rawProofMode)}"; expected "full", "quick", or "none"`)
        }
        const { plan: normalizedPlan, truncated } = truncatePlanPreservingProof(
          plan,
          PLAN_MAX_CHARS,
          rawProofMode as PlanProofMode | undefined,
        )
        const notes = args.notes?.trim() || null
        // Decision style fallback: the FIRST ask rides the session's
        // goal-setting moment (`create_goal`, before the planner writes the
        // first plan). A session that never sets a goal is asked here, before
        // its first plan commits — judged by `state.plan === null` (a
        // send-back or restart carries the old plan, so it never re-asks;
        // reviewRound does not survive restarts reliably, plan does). The
        // recorded style short-circuits every later ask; an external stop
        // yields without recording anything and aborts the handoff.
        if (state.plan === null) {
          if (await this.askDecisionStyleOnce(agent.session, agent, exec.signal)) {
            throw new DOMException(`${HANDOFF} aborted before the user answered`, 'AbortError')
          }
        }
        const tracker = this.taskTrackerMode(agent)
        if (tracker === 'timeline' && !(state.timelinePlanTreeId !== null && hasRunnableTimelineWork(state.timeline))) {
          await this.seedTimelineOnHandoff(agent, state, normalizedPlan, validatedTasks, exec.signal)
          state = this.state(agent.session)
        }
        let event: RoleEvent
        try {
          this.roundTaskResults.delete(agent.session)
          event = this.transition(agent.session, 'executor', 'handoff', {
            plan: normalizedPlan,
            planTruncated: truncated,
            notes,
            selection: executor,
            ...(validatedTasks === undefined ? {} : { tasks: validatedTasks, parallelizable }),
          })
          this.adapter.setRole(agent.session, 'executor', this.routesOf(values))
          // The step that follows continues the same assistant message, so the
          // role switch needs a user-side anchor: without it a model can read the
          // handoff as the planner's own last sentence and answer as the planner.
          agent.steer(notice(executorStateNotice(
            NOTICES.handoff,
            event.plan ?? plan,
            notes,
            truncated,
            validatedTasks === undefined
              ? undefined
              : {
                enabled: values.parallelEnabled,
                maxParallelTasks: limit(values.maxParallelTasks, 1, 8),
                tasks: validatedTasks,
                parallelizable,
              },
            {
              taskTracker: tracker,
              treeId: state.timelinePlanTreeId,
              treeTitle: state.timeline?.title ?? null,
            },
          ), NOTICES.handoff))
        } catch (error: unknown) {
          throw new Error(this.recordFailure(agent.session, 'handoff', error), { cause: error })
        }
        // After the transition committed: the record mirrors what the executor
        // actually received, and a failed write never fails the handoff. The
        // pre-transition `state.lastStepText` rides along because the role
        // record just cleared it — it is the fallback verdict for a send-back
        // without notes.
        this.persistHandoffStore(agent.session, event, state.lastStepText)
        return { reviewRound: event.reviewRound, truncated }
      },
    })))
    ctx.effect(() => this.plannerToolRegistry.register(gitInspectTool), 'dsh-orchestrator: git_inspect tool')
    ctx.effect(() => this.plannerToolRegistry.register(createPlannerDecideTool({
      getRole: session => this.state(session).role,
      isEnabled: () => this.config.decisionEnabled.get() === true,
      timeoutMs: () => timeoutMsOf(this.config.decisionTimeoutMs.get()),
      decide: (state, questions, signal) => this.caller().decide(state, questions, signal),
      flushPendingUserRole: session => this.flushPendingUserRole(session),
    })), 'dsh-orchestrator: orchestrator_decide tool')

    ctx.effect(() => this.executorToolRegistry.register(defineTool({
      name: RUN_TASKS,
      description: 'Executor only. Call only when <orchestrator-state role="executor"> provides an active parallel task graph; runs ready subagent tasks concurrently under their declared write scopes.',
      parameters: {
        completedInlineIds: {
          type: 'array',
          description: 'IDs of inline tasks already completed and verified by you before calling this tool.',
          items: { type: 'string' },
        },
        failedInline: {
          type: 'array',
          description: 'Inline tasks that failed so downstream dependents can be marked blocked.',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              id: { type: 'string', required: true },
              error: { type: 'string', required: true },
            },
          },
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: true,
        },
        render: (_args, out) => {
          const summary = out as {
            counts?: Record<string, number>
            cancelled?: boolean
            replanTriggered?: boolean
            pendingInlineTasks?: Array<{ id: string }>
            results?: TaskResultSummary[]
            degraded?: boolean
            message?: string
          }
          if (summary.degraded && typeof summary.message === 'string') {
            return [{ type: 'text', text: summary.message }]
          }
          const c = summary.counts ?? {}
          const inlineIds = (summary.pendingInlineTasks ?? []).map(t => t.id)
          const lines = [
            [
              `Parallel tasks settled: completed=${c.completed ?? 0}, failed=${c.failed ?? 0}, blocked=${c.blocked ?? 0}, cancelled=${c.cancelled ?? 0}, pending=${c.pending ?? 0}.`,
              summary.cancelled ? 'Run was cancelled.' : '',
              summary.replanTriggered ? 'Re-plan trigger fired — stop and report to planner.' : '',
              inlineIds.length > 0 ? `Remaining inline tasks: ${inlineIds.join(', ')}.` : '',
            ].filter(Boolean).join(' '),
          ]
          for (const r of summary.results ?? []) {
            if (r.timeoutPhase === undefined && (r.status === 'completed' || (r.partialContent === undefined && r.subagentName === undefined))) {
              continue
            }
            const meta = [
              r.timeoutPhase === undefined ? r.status : `${r.status} (${r.timeoutPhase} timeout)`,
              r.subagentName === undefined ? '' : `resumable via send_message({ agent: "${r.subagentName}", ... })`,
              r.childSessionId === undefined ? '' : `childSessionId=${r.childSessionId}`,
            ].filter(Boolean).join(', ')
            const preview = (r.partialContent ?? r.summary ?? '').replace(/\s+/g, ' ').trim()
            const shortPreview = preview.length > 240 ? `${preview.slice(0, 239)}…` : preview
            lines.push(`- ${r.id} [${meta}]${shortPreview === '' ? '' : `: ${shortPreview}`}`)
          }
          return [{ type: 'text', text: lines.join('\n') }]
        },
      },
      execute: async (args, exec) => {
        const agent = exec.agent
        if (agent === undefined) throw new Error(`${RUN_TASKS} needs an agent`)
        const session = agent.session
        const state = this.state(session)
        if (state.role !== 'executor') {
          throw new Error(`${RUN_TASKS} is only available in the executor role`)
        }
        const values = this.values(session, undefined, agent.model?.current())
        if (!values.parallelEnabled) {
          throw new Error('parallel execution is disabled (parallelEnabled=false); carry out steps serially')
        }
        if (state.tasks.length === 0 || !state.parallelizable) {
          return {
            degraded: true,
            message: 'No parallelizable subagent tasks in the current plan; carry out the steps serially.',
            cancelled: false,
            replanTriggered: false,
            counts: { pending: 0, running: 0, completed: 0, failed: 0, blocked: 0, cancelled: 0 },
            results: [],
            pendingInlineTasks: [],
          }
        }
        const subagents = this.subagentsService()
        if (subagents === undefined) {
          return {
            degraded: true,
            message: 'Host subagents service is unavailable; carry out the plan steps serially.',
            cancelled: false,
            replanTriggered: false,
            counts: { pending: 0, running: 0, completed: 0, failed: 0, blocked: 0, cancelled: 0 },
            results: [],
            pendingInlineTasks: [],
          }
        }
        const wd = this.ctx.get('workingDirectory')
        const cwd = await wd?.ensure?.(agent, exec.signal) ?? session.header.cwd ?? process.cwd()
        const executorRoute = routeOf(values.executor)
        const existingStates = new Map<string, PhaseTaskItem>(state.taskItems.map(item => [item.id, item]))
        const existingResults = this.roundTaskResults.get(session)
        const planGoal = extractPlanGoal(state.plan ?? '')
        const rawTimeout = values.taskTimeoutMs
        const taskTimeoutMs = rawTimeout === 0 ? 0 : limit(rawTimeout, 30000, 3600000)

        const outcome = await runParallelTasks({
          subagents,
          parentAgent: agent,
          parentSession: session,
          tasks: state.tasks,
          timelineTreeId: state.timelinePlanTreeId,
          existingStates,
          existingResults,
          completedInlineIds: args.completedInlineIds,
          failedInline: args.failedInline,
          planGoal,
          cwd,
          ...(executorRoute === undefined ? {} : {
            executorOptions: {
              provider: executorRoute.provider,
              model: executorRoute.model,
              ...(executorRoute.reasoningEffort === undefined ? {} : { reasoningEffort: executorRoute.reasoningEffort }),
            },
          }),
          maxParallelTasks: limit(values.maxParallelTasks, 1, 8),
          taskTimeoutMs,
          failurePolicy: values.parallelFailurePolicy,
          signal: exec.signal,
          registerChild: (childSessionId, scope) => {
            this.childToRoot.set(childSessionId, session)
            this.adapter.registerChild(childSessionId, String(session.header.id))
            this.activeWorkerScopes.set(childSessionId, scope)
          },
          unregisterChild: (childSessionId) => {
            this.activeWorkerScopes.delete(childSessionId)
          },
          subscribeChildEvents: (childSessionId, listener) => {
            let set = this.childEventListeners.get(childSessionId)
            if (set === undefined) {
              set = new Set()
              this.childEventListeners.set(childSessionId, set)
            }
            set.add(listener)
            return () => {
              const current = this.childEventListeners.get(childSessionId)
              if (current === undefined) return
              current.delete(listener)
              if (current.size === 0) this.childEventListeners.delete(childSessionId)
            }
          },
          emitTaskRecord: (payload) => {
            this.recordTask(session, payload)
          },
          readChildSnapshot: (childSessionId) => {
            const sessions = (this.ctx.get as (key: string) => unknown)('sessions') as { get?: (id: unknown) => Session | undefined } | undefined
            return sessions?.get?.(childSessionId)?.snapshotEvents()
          },
        })

        const merged = new Map<string, TaskResultSummary>(existingResults ?? [])
        for (const r of outcome.results) merged.set(r.id, r)
        this.roundTaskResults.set(session, merged)
        this.persistResultsStore(session, state.reviewRound, [...merged.values()])
        this.syncAgentTools(agent)

        return {
          degraded: false,
          message: '',
          counts: outcome.counts,
          cancelled: outcome.cancelled,
          replanTriggered: outcome.replanTriggered,
          results: JSON.parse(JSON.stringify(outcome.results)) as never,
          pendingInlineTasks: outcome.pendingInlineTasks,
        }
      },
    })))

    // dsh 0.3.0 tool seam: planner & executor tools live in per-Agent registries
    // that the scope inherits, so an Agent sees a tool only after `set()` adds it.
    ctx.tools.include(this.plannerToolRegistry)
    ctx.tools.include(this.executorToolRegistry)
    for (const agent of ctx.agents.list()) this.syncAgentTools(agent)

    ;(ctx.on as (name: string, listener: (ns: string, revision: number) => void) => void)(
      'settings/document-updated', (ns: string) => {
        if (ns !== CONFIG_NAMESPACE) return
        for (const agent of ctx.agents.list()) this.syncAgentTools(agent)
      })

    ctx.llm.registerAdapter([ROUTE], this.adapter)

    // The bundled skills are NOT registered with the skills service: they are
    // the loop's own material, injected straight from the package at the steps
    // that need them (`injectSkills`). Registering them made every one of them
    // visible and callable in the user's `/skill` list, which is not what they
    // are for — and it let a same-named user copy shadow the loop's text.

    ctx.inject(['commands'], (commandCtx) => {
      commandCtx.commands.register({
        definitionId: '@aiwayds/dsh-orchestrator' as CommandDefinitionId,
        name: 'orchestrator',
        description: 'Planner → executor loop: on [combo] | off | status | ui | config',
        input: { hint: '[on [combo]|off|status|ui|config]' },
        handler: (invocation) => this.command(invocation.agent, invocation.rawInput.trim(), invocation.signal),
      })
    })

    // The dock's quota chip reads provider plan usage through one exact /api
    // route. `connection` is the only injected service; credentials,
    // launchEnvironment and settings are read lazily inside the service, so a
    // profile without them just answers empty windows. The route stays
    // registered while `quotaEnabled` is volatile-hot-switched, but the
    // service's gate keeps a disabled feature from reading keys or network.
    ctx.inject(['connection'], (connectionCtx) => {
      try {
        registerQuotaRpc(connectionCtx, new QuotaService(connectionCtx, fetch, () => this.config.quotaEnabled.get()))
      } catch (error: unknown) {
        ctx.logger.warn('dsh-orchestrator: quota route registration failed: %o', error)
      }
      try {
        registerDecisionStatsRpc(connectionCtx, {
          readAll: () => this.decisionLog.readAll(),
          isEnabled: () => this.config.decisionEnabled.get() === true,
        })
      } catch (error: unknown) {
        ctx.logger.warn('dsh-orchestrator: decision stats route registration failed: %o', error)
      }
      try {
        registerUpgradeRpc(connectionCtx, new UpgradeService(connectionCtx))
      } catch (error: unknown) {
        ctx.logger.warn('dsh-orchestrator: upgrade route registration failed: %o', error)
      }
      try {
        registerToolCatalogRpc(connectionCtx, {
          listTools: () => this.liveToolList(),
          usage: () => this.toolUsageSnapshot(),
          hiddenNames: new Set([...HIDDEN_TOOL_NAMES, RUN_TASKS]),
        })
      } catch (error: unknown) {
        ctx.logger.warn('dsh-orchestrator: tool catalog route registration failed: %o', error)
      }
    })
  }

  /**
   * Restore the plugin-owned model-config snapshot on boot, but only when the
   * live patch is completely unconfigured. A snapshot that cannot be located
   * or parsed is ignored; nothing ever overwrites an existing configuration.
   */
  private async restoreSnapshot(): Promise<void> {
    try {
      const result = await restoreConfigSnapshot(this.ctx, this.config)
      if (result.error !== undefined) {
        this.ctx.logger.warn('dsh-orchestrator: config snapshot restore failed: %s', result.error)
      } else if (result.path !== undefined) {
        this.ctx.logger.info('dsh-orchestrator: restored config snapshot from %s', result.path)
      }
    } finally {
      this.restoreSettled = true
    }
  }

  /** Persist model config on every settings change; identical content is not rewritten. */
  private watchConfigForSnapshot(): void {
    const path = snapshotPath(this.ctx)
    if (path === undefined) return
    const state: SaveState = { fingerprint: '' }
    const save = () => {
      // No writes before the boot restore settles; a boot-time document-updated
      // event must not clobber the snapshot we are about to restore from.
      if (!this.restoreSettled) return
      try {
        saveSnapshotIfChanged(path, this.config, state)
      } catch (error: unknown) {
        this.ctx.logger.warn('dsh-orchestrator: config snapshot save failed: %o', error)
      }
    }
    // Seed the fingerprint from what is on disk so a boot that restores from a
    // snapshot does not immediately rewrite the same bytes.
    try {
      const onDisk = readSnapshot(path)
      if (onDisk !== undefined) state.fingerprint = snapshotFingerprint(onDisk)
    } catch { /* no snapshot yet */ }
    // `settings/document-updated` is emitted by dsh-settings; its type
    // augmentation is optional here, so use a narrow structural listener.
    ;(this.ctx.on as (name: string, listener: (ns: string, revision: number) => void) => void)(
      'settings/document-updated', (ns: string) => {
        if (ns === CONFIG_NAMESPACE) save()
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
    const global = baseValues(this.config)
    const current: WizardValues = {
      planner: { ...global.planner },
      executor: { ...global.executor },
      executorStepCap: global.executorStepCap,
      toolFailThreshold: global.toolFailThreshold,
      maxReviewRounds: global.maxReviewRounds,
    }
    const catalog: LlmCatalog = {
      providers: () => llm.listProviders().map(p => p.id),
      models: async (provider) => {
        const listed = await llm.listModels(provider).catch(() => [])
        const models = await Promise.all(listed.map(async (m) => {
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
        return await panel(questions)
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
    // Every question skipped in *both* panels = nothing to write.
    if ([...first, ...second].every(a => pick(a) === '')) {
      return { kind: 'success', text: 'Orchestrator config unchanged (everything skipped).' }
    }
    const result = opsFromAnswers(current, first, second)
    if ('error' in result) return { kind: 'error', text: `Orchestrator config not written: ${result.error}` }
    const settings = this.ctx.get('settings')
    if (settings === undefined) return { kind: 'error', text: 'Settings service unavailable; config not written.' }
    try {
      await settings.mutate(name, result.ops)
    } catch (error: unknown) {
      return { kind: 'error', text: `Orchestrator config not written: ${error instanceof Error ? error.message : String(error)}` }
    }
    return { kind: 'success', text: `Orchestrator config saved:\n${result.summary.map(l => `  ${l}`).join('\n')}\nTakes effect at the next role switch (a new turn, a handoff or a review); /orchestrator on, or pick "Orchestrator" in the model picker.` }
  }

  /**
   * Current session goal as far as the loop cares about it, or `undefined`
   * when there is no goal (or the goal service / agent is unavailable).
   *
   * Both fields matter and they answer different questions:
   * - `phase` is durable. Only `'active'` is unfinished work; `paused` /
   *   `blocked` / `complete` are human or budget decisions.
   * - `activation` is process-local ("may this process continue it?"), never
   *   persisted. `dsh-goal`'s `disarm()` drops it without touching `phase`
   *   (e.g. when a lifecycle driver unloads), so an `active` goal can be
   *   `disarmed` and then **nobody** continues it automatically.
   *
   * The continuation owner follows from the pair: `active` + `armed` belongs to
   * the dsh `goal-round-driver`, which continues on `agent/status → idle` via
   * `agent.followup()`. Everything else falls back to this plugin's own
   * `turn-stopping` stop guard, which uses `agent.steer()`. See
   * docs/notes/goal-driver-handoff.md.
   *
   * `activation` is optional on the return type because a missing value is not
   * a runtime case for the shipped dependency (`GoalView.activation` is
   * required there) — it only appears in a pre-activation goal service or a
   * test stub. Callers treat it as "not armed", which is the safe reading.
   *
   * `ctx.goals.get()` requires the registry's exact live agent, so this is
   * called from a hook that already holds one, and any failure degrades to
   * "no goal" rather than breaking the turn stop.
   */
  private goalViewOf(agent: Agent): { phase: GoalPhase, activation?: GoalActivation } | undefined {
    try {
      const goals = this.ctx.get('goals')
      if (goals === undefined) return undefined
      const goal = goals.get(agent) as { phase: GoalPhase, activation?: GoalActivation } | undefined
      return goal === undefined ? undefined : { phase: goal.phase, activation: goal.activation }
    } catch (error: unknown) {
      this.ctx.logger.warn('dsh-orchestrator: reading the session goal failed: %o', error)
      return undefined
    }
  }

  /** Current role state of a session (projection fold). */
  state(session: Session): RoleUnitState {
    if (this.handle === undefined) {
      throw new Error('dsh-orchestrator is not ready; await plugin activation before running an agent')
    }
    return this.handle.stateOf(session)
  }

  /**
   * Tool call counts across every currently live session (root and subagent),
   * summed from `sessionActivity.byTool`. A session whose fold throws is
   * skipped so one broken session cannot empty the whole catalog overlay.
   */
  private usedToolCounts(): Record<string, number> {
    return this.toolUsageSnapshot().counts
  }

  /** Number of live sessions whose projection fold was read successfully. */
  private usedSessionCount(): number {
    return this.toolUsageSnapshot().sessions
  }

  /**
   * Live tool list for the catalog route.
   *
   * `ctx.tools.getAll()` without a scope reads only the global layer, while
   * Web/Desktop profiles register their host tools (web_fetch, bash, fs, …)
   * in preset subtrees that a scoped read (an Agent) sees through its scope
   * chain. Read each live agent's view and merge by name; a PTC-preset agent
   * therefore reports its lone `run_code` entry, which the route maps to
   * `ptc-degraded`. With no live agents, fall back to the unscoped view.
   * One failing scope never hides the tools other scopes report; only when
   * every scoped read fails (or there are no agents and the unscoped read
   * fails) does the failure reach the route's degradation chain.
   */
  private liveToolList(): readonly { name: string; description?: string }[] {
    const tools = this.ctx.tools as { getAll?: (scope?: object) => readonly { name: string; description?: string }[] } | undefined
    if (typeof tools?.getAll !== 'function') {
      const error = new Error('tool registry is unavailable') as Error & { code: string }
      error.name = 'ToolRegistryUnavailableError'
      error.code = 'TOOL_REGISTRY_UNAVAILABLE'
      throw error
    }
    const agents = this.ctx.agents.list()
    if (agents.length === 0) return tools.getAll()
    const byName = new Map<string, { name: string; description?: string }>()
    let succeeded = false
    let lastError: unknown
    for (const agent of agents) {
      try {
        for (const tool of tools.getAll(agent)) {
          if (!byName.has(tool.name)) byName.set(tool.name, tool)
        }
        succeeded = true
      } catch (error: unknown) {
        lastError = error
      }
    }
    if (!succeeded) throw lastError
    return [...byName.values()]
  }

  private toolUsageSnapshot(): { counts: Record<string, number>; sessions: number } {
    const counts: Record<string, number> = {}
    if (this.handle === undefined) return { counts, sessions: 0 }
    let sessions = 0
    for (const agent of this.ctx.agents.list()) {
      try {
        const state = this.handle.stateOf(agent.session)
        const byTool = state.sessionActivity.byTool
        sessions += 1
        for (const [name, count] of Object.entries(byTool)) {
          if (typeof count !== 'number' || !Number.isFinite(count)) continue
          counts[name] = (counts[name] ?? 0) + count
        }
      } catch (error: unknown) {
        // A broken projection fold fails on every refresh; warn once per
        // session instead of flooding the log on each catalog request.
        if (!this.activityWarned.has(agent.session)) {
          this.activityWarned.add(agent.session)
          this.ctx.logger.warn('dsh-orchestrator: reading session activity failed: %o', error)
        }
      }
    }
    return { counts, sessions }
  }

  /**
   * The user closed the loop in this session (an `off` role record in the
   * projection history) and has not asked to re-open it. A fresh session has an
   * empty history — its initial `reason` is also `off`, so history, not reason,
   * is the signal. A pending activation (`/orchestrator on` mid-turn or a
   * toggle check) wins over the recorded close.
   */
  private userClosed(session: Session): boolean {
    if (this.pendingActivate.has(session)) return false
    // A queued off is already a user close: the step that applies it runs an
    // ordinary model, so its user message must not be billed by the decision
    // layer before `atStepStart` gets to write the off record.
    if (this.pendingOff.has(session)) return true
    const state = this.state(session)
    const last = state.history[state.history.length - 1]
    return state.role === null && last !== undefined && last.role === null && last.reason === 'off'
  }

  /**
   * Whether the decision layer belongs to this session at all.
   *
   * The layer is part of the orchestrator loop, not a global service: an
   * ordinary conversation (the user's currently selected model is a real model,
   * not the `dsh-orchestrator` virtual route) must never be billed by jev or
   * shown a classification / goal notice. "On" means the current selection is
   * the virtual route, or an activation is queued (`/orchestrator on` or the
   * model-menu toggle). `userClosed` keeps an explicitly closed session quiet
   * even while the virtual route is still selected.
   *
   * This is deliberately a selection-based test, not `state.role !== null`:
   * the role projection can still be `planner` on the step where the user picks
   * a real model (the loop closes in `atStepStart`, which runs AFTER the
   * decision hooks), and the model menu is the user-visible switch.
   */
  private decisionLayerActive(session: Session, agent: Agent): boolean {
    if (this.userClosed(session)) return false
    return agent.model.current()?.provider === ROUTE || this.pendingActivate.has(session)
  }

  /** Append a role transition; counters reset with the event. */
  /**
   * The session's sandbox mode from the host's sandboxPolicy service (a host
   * service, not a peer dep — reached through a narrow structured lookup, no
   * new dependency). A missing or failing service (or an unknown mode) yields
   * undefined; each caller degrades on its own terms.
   */
  private sandboxModeOf(session: Session): PlannerToolContext['sandboxMode'] {
    try {
      const service = (this.ctx as unknown as {
        get(name: string): { resolve?: (req: unknown) => { mode?: unknown } } | undefined
      }).get('sandboxPolicy')
      const resolved = service?.resolve?.({ session })?.mode
      if (resolved === 'read-only' || resolved === 'workspace-write' || resolved === 'danger-full-access') {
        return resolved
      }
    } catch { /* a missing or failing service degrades to restricted */ }
    return undefined
  }

  /**
   * The planner's working_directory context: the session's sandbox mode, plus
   * any `cd` target the user already approved. Missing service = restricted.
   */
  private plannerCdContext(session: Session): PlannerToolContext {
    const mode = this.sandboxModeOf(session)
    const cdApproved = this.cdApproved.get(session)
    return { ...(mode === undefined ? {} : { sandboxMode: mode }), ...(cdApproved === undefined ? {} : { cdApproved }) }
  }

  /**
   * The session's committed working directory — the base the planner's on-disk
   * record is written under. Resolved the same way the loop's `cd` rules are:
   * the host's workingDirectory service, whose `get` reads the committed
   * projection without I/O, so a planner-approved `cd` is honoured. A missing
   * service or a session without a cwd yields undefined and the artifact is
   * simply not written — there is no workspace to anchor it to.
   */
  private plannerStoreCwd(session: Session): string | undefined {
    try {
      const wd = this.ctx.get('workingDirectory') as { get?: (session: Session) => string } | undefined
      const cwd = wd?.get?.(session)
      if (typeof cwd === 'string' && cwd !== '') return cwd
    } catch { /* a missing or failing service degrades to the session header */ }
    const cwd = session.header.cwd
    return typeof cwd === 'string' && cwd !== '' ? cwd : undefined
  }

  /**
   * Decision style (plan-execution gate).
   *
   * Resolution order, since 1.3.0:
   * 1. the session's CONFIG — `workspaces[cwd].askStyle` then the global
   *    `askStyle`, both already folded by `resolveValues`. A configured value
   *    is recorded as the session style and **no panel is shown**;
   * 2. only when neither layer is configured, the one-time multi-select panel.
   *    A real answer is written back to the GLOBAL `askStyle` (the user chose
   *    this), so every later session — and every other workspace — resolves
   *    from config and never asks again.
   *
   * Degrade classes (deliberately distinct, see `styleFromFirstAsk`) — they
   * apply to the panel path only, and never write config:
   * - EXTERNAL STOP (the host's `signal` aborted, e.g. the user pressed Stop):
   *   the panel outcome is discarded — nothing is recorded (a later moment may
   *   still ask) and the caller must YIELD (`true` return): no unanswered
   *   degrade, no forced goal, no forced handoff.
   * - TIMEOUT / no UI / thrown error (the ask never produced a real answer):
   *   record the unanswered style (`answered: false`, every category
   *   agent-decided) and let the caller continue (`false` return). The config
   *   stays empty, so a later session may ask again.
   * - The panel really returned: an explicit response — even an empty or
   *   skipped selection folds to `answered: true`.
   *
   * At most one panel per session: any recorded style (answered, configured or
   * degraded) short-circuits the ask; the planner's `decision-style` re-ask and
   * the host's late `user-question-reply` channel are the only overwrite paths
   * (both session-only — an explicit re-ask must not rewrite the saved config).
   *
   * @returns `true` when the caller must yield because the host aborted
   *   (external stop); `false` when a style is recorded and the flow continues.
   */
  private async askDecisionStyleOnce(session: Session, agent: Agent | undefined, signal: AbortSignal | undefined): Promise<boolean> {
    if (this.decisionStyle.has(session)) return false
    // Config first: a configured ask style means the user already answered
    // this — once, for good. No panel, no timeout, no write.
    const configured = styleFromAskStyle(this.askStyleOf(session))
    if (configured !== undefined) {
      this.setDecisionStyle(session, configured)
      return false
    }
    // An already-aborted step is a step that will not run: asking now would
    // park a panel nobody will ever collect.
    if (signal?.aborted) return true
    const ask = this.ctx.get('userQuestions')
    if (ask === undefined) {
      this.setDecisionStyle(session, decisionStyleUnanswered())
      return false
    }
    // The panel's own deadline, merged with the host's signal: the deadline
    // fires the unattended give-up, while `signal.aborted` still tells an
    // external stop apart from the timeout.
    const deadlineMs = this.decisionStyleAskDeadlineMs
    const deadline = signal === undefined
      ? (deadlineMs > 0 ? AbortSignal.timeout(deadlineMs) : undefined)
      : combinedSignal(signal, deadlineMs)
    // Ask visibility: the decision-style panel bypasses the `ask_user_question`
    // tool (it calls userQuestions.ask directly), so without this record the
    // Planner card would show no "waiting for reply" row while the ask is open.
    // A stable plugin-scoped callId (not a tool callId) keys the ask batch.
    const callId = `plugin:dsh-orchestrator:decision-style`
    const question = decisionStyleQuestion()
    this.recordAsk(session, {
      callId,
      status: 'pending',
      questions: [{ id: question.id, question: question.question }],
    })
    try {
      const answer = await ask.ask({
        questions: [question],
        ...(agent === undefined ? {} : { agent }),
        ...(deadline === undefined ? {} : { signal: deadline }),
      })
      // Re-check the HOST's signal even after a normal return: the user may
      // have pressed Stop while the panel was up; that is not an answer.
      if (signal?.aborted) return true
      const answers: Record<string, string> = {}
      for (const item of answer.answers ?? []) {
        const parts = [...(item.selected ?? []), ...(item.custom !== undefined && item.custom.trim() !== '' ? [item.custom.trim()] : [])]
        answers[item.id] = parts.join(', ')
      }
      this.recordAsk(session, { callId, status: 'answered', answers })
      const style = styleFromFirstAsk(answer.answers) ?? decisionStyleUnanswered()
      this.setDecisionStyle(session, style)
      // Persist the real answer to the GLOBAL layer so the next session — and
      // every other workspace — resolves from config instead of asking again.
      // Only a genuine answer is written; the degrade path below must never
      // bake "unanswered" into the config.
      if (style.answered) await this.persistAskStyle(style.categories)
      return false
    } catch (error: unknown) {
      // Distinguish the two failures: an aborted HOST signal is the user's
      // Stop — discard everything and yield; any other failure (our deadline,
      // no provider, UI error) is the no-response degrade.
      if (signal?.aborted) return true
      this.ctx.logger.warn('dsh-orchestrator: decision-style ask got no answer (%s); every category stays agent-decided', error instanceof Error ? error.message : String(error))
      // A timeout / no UI degrades to agent-decided; the question stays visible
      // as settled with no answer so the card does not spin forever.
      this.recordAsk(session, { callId, status: 'cancelled' })
      this.setDecisionStyle(session, decisionStyleUnanswered())
      return false
    }
  }

  /**
   * The store directory bound to the session's CURRENT plan, and the sessions
   * already warned once that a read-only sandbox disables the store.
   */
  private readonly plannerPlanDirs = new WeakMap<Session, string>()
  private readonly plannerStoreWarned = new WeakSet<Session>()
  /** Sessions whose activity-fold failure was already reported (one warn each). */
  private readonly activityWarned = new WeakSet<Session>()

  /**
   * A read-only sandbox cannot persist anything: skip the store write and warn
   * once per session (the loop itself is never interrupted). Every other mode
   * — and a missing sandboxPolicy service — writes as usual.
   */
  private plannerStoreBlocked(session: Session): boolean {
    if (this.sandboxModeOf(session) !== 'read-only') return false
    if (!this.plannerStoreWarned.has(session)) {
      this.plannerStoreWarned.add(session)
      this.ctx.logger.warn('dsh-orchestrator: read-only sandbox — plan/review files are not written for this session')
    }
    return true
  }

  /**
   * The store directory of the session's current plan, bound in process
   * memory. A NEW plan (its first handoff) resolves the persist root once
   * (workingDirectory service → session.header.cwd fallback) and claims the
   * next `<seq>` subdirectory; the same plan's later handoffs, re-plans and
   * reviews reuse the binding, so a mid-plan `cd` cannot split one plan's
   * files across working directories. The binding is not persisted: after a
   * restart it is gone and the next persist re-resolves, so a plan continued
   * across a restart continues in a fresh `<seq>` directory (known, accepted
   * gap — the numbering itself stays restart-safe via the readdir scan).
   */
  private plannerPlanDirOf(session: Session, newPlan: boolean): string | undefined {
    if (!newPlan) {
      const bound = this.plannerPlanDirs.get(session)
      if (bound !== undefined) return bound
    }
    const cwd = this.plannerStoreCwd(session)
    if (cwd === undefined) return undefined
    const opened = openPlannerPlanDir(cwd, String(session.header.id))
    if (!opened.ok) {
      this.ctx.logger.warn('dsh-orchestrator: planner store write failed: %s', opened.error)
      return undefined
    }
    this.plannerPlanDirs.set(session, opened.dir)
    return opened.dir
  }

  /** One best-effort artifact write; a filesystem failure is a warn, never a throw. */
  private writePlannerFile(dir: string, file: string, content: string): void {
    const result = writePlannerArtifact(dir, file, content)
    if (!result.ok) {
      this.ctx.logger.warn('dsh-orchestrator: planner store write failed: %s (%s/%s)', result.error, dir, file)
    }
  }

  /**
   * Persist a handoff's artifacts under the plan's store directory
   * (`<cwd>/.orchestrator/planner/<sanitized session id>/<seq>/`): the plan
   * exactly as handed off (`plan-<round>.md`) and, on a send-back, the review
   * conclusion that produced it (`review-<round>.md`, the round the notes
   * judged). A send-back without `notes` still writes the file — the planner's
   * last step text (captured before the transition cleared it) stands in, then
   * '(empty)'. A handoff at round 0 IS a new plan's first handoff (a role
   * reset zeroes the round only when the plan was cleared): it binds a fresh
   * `<seq>` directory; every later round of that plan reuses it, including
   * the Guard-2 automatic resume handoff. Best-effort and fail-open: the
   * handoff itself never notices.
   */
  private persistHandoffStore(session: Session, event: RoleEvent, lastStepText: string): void {
    try {
      if (this.plannerStoreBlocked(session)) return
      const dir = this.plannerPlanDirOf(session, event.reason === 'handoff' && event.reviewRound === 0)
      if (dir === undefined) return
      this.writePlannerFile(dir, planFileName(event.reviewRound), event.plan ?? '')
      if (event.tasks !== undefined && event.tasks.length > 0) {
        this.writePlannerFile(dir, tasksFileName(event.reviewRound), JSON.stringify(event.tasks, null, 2))
      }
      if (event.reviewRound > 0) {
        const verdict = event.notes ?? (lastStepText.trim() !== '' ? lastStepText : '(empty)')
        this.writePlannerFile(dir, reviewFileName(event.reviewRound - 1), verdict)
      }
    } catch (error: unknown) {
      this.ctx.logger.warn('dsh-orchestrator: planner store write failed: %o', error)
    }
  }

  /** Persist parallel task execution results as `results-<round>.json` (best-effort). */
  private persistResultsStore(session: Session, round: number, results: readonly TaskResultSummary[]): void {
    try {
      if (this.plannerStoreBlocked(session)) return
      const dir = this.plannerPlanDirOf(session, false)
      if (dir === undefined) return
      this.writePlannerFile(dir, resultsFileName(round), JSON.stringify(results, null, 2))
    } catch (error: unknown) {
      this.ctx.logger.warn('dsh-orchestrator: planner store write failed: %o', error)
    }
  }

  /**
   * Persist the planner's closing review conclusion as `review-<round>.md`.
   * `content` is the full untruncated text — the file is the record, not a
   * card, so it keeps what `formatSummary` would cut for display.
   */
  private persistReviewStore(session: Session, round: number, content: string): void {
    try {
      if (this.plannerStoreBlocked(session)) return
      const dir = this.plannerPlanDirOf(session, false)
      if (dir === undefined) return
      this.writePlannerFile(dir, reviewFileName(round), content)
    } catch (error: unknown) {
      this.ctx.logger.warn('dsh-orchestrator: planner store write failed: %o', error)
    }
  }

  private transition(session: Session, role: Role | null, reason: RoleEvent['reason'], patch: Parameters<typeof roleEvent>[3] = {}): RoleEvent {
    const event = roleEvent(this.state(session), role, reason, patch)
    appendPluginRecord(session, ROLE_RECORD, event)
    return event
  }

  /**
   * Whether the planner's tools are visible to `agent`'s next step. This is
   * the former `when` predicate of `ctx.tools.register()`, unchanged: the
   * loop is active as planner, the virtual route is selected (the toggle just
   * landed and activation follows), or `/orchestrator on` is queued — and
   * only for a top-level session (a subagent never drives the loop). The
   * executor role alone does not hide them: the virtual route stays selected
   * through the executor phase, so the route arm still admits both (as the
   * 1.4.1 `when` did) and `orchestrator_handoff` refuses in its own body.
   */
  private plannerToolVisible(agent: Agent): boolean {
    const session = agent.session
    if (depthOf(session) !== 0) return false
    return this.state(session).role === 'planner'
      || agent.model.current()?.provider === ROUTE
      || this.pendingActivate.has(session)
  }

  /**
   * Re-evaluate {@link plannerToolVisible} for one Agent and add or withdraw
   * the planner's tools accordingly (the dsh 0.3.0 per-Agent tool seam).
   * `set()` throws on a name the registry does not hold, so a registration
   * that failed to load would surface here instead of hiding silently.
   */
  private activeDecisionToolLabel(): string | undefined {
    if (this.config.decisionEnabled.get() !== true) return undefined
    const route = decisionRouteLabels(this.config.decisionBackend.get(), this.config.decisionModel.get())
    if (route.error !== undefined) return undefined
    return `${route.backendLabel}/${route.modelLabel}`
  }

  private syncPlannerTools(agent: Agent): void {
    if (!this.plannerToolVisible(agent)) {
      this.plannerToolRegistry.set(agent, [])
      return
    }
    const tools = this.activeDecisionToolLabel() !== undefined ? PLANNER_TOOL_NAMES_WITH_DECIDE : BASE_PLANNER_TOOL_NAMES
    this.plannerToolRegistry.set(agent, tools)
  }

  private subagentsService(): SubagentRuntimeLike | undefined {
    return (this.ctx.get as (key: string) => unknown)('subagents') as SubagentRuntimeLike | undefined
  }

  /**
   * Keep `orchestrator_run_tasks` stably mounted across the entire active
   * orchestrator session (whenever `parallelEnabled` is on and the host
   * provides `subagents`) so the LLM `tools[]` list stays byte-invariant
   * across Planner ↔ Executor transitions and `orchestrator_run_tasks`
   * settlement. Planner calls are still blocked by `PLANNER_ALLOWED` /
   * `roleDenial` and `execute()`'s own role/task guards.
   */
  private executorParallelToolVisible(agent: Agent): boolean {
    if (!this.plannerToolVisible(agent)) return false
    const values = this.values(agent.session, undefined, agent.model.current())
    if (!values.parallelEnabled) return false
    return this.subagentsService() !== undefined
  }

  private syncAgentTools(agent: Agent): void {
    this.syncPlannerTools(agent)
    this.executorToolRegistry.set(agent, this.executorParallelToolVisible(agent) ? [RUN_TASKS] : [])
  }

  private resolveRootByParentId(parentId: string): Session | undefined {
    const fromChild = this.childToRoot.get(parentId)
    if (fromChild !== undefined) return fromChild
    const fromAgent = this.ctx.agents.get(SessionId(parentId))?.session
    if (fromAgent !== undefined) return fromAgent
    const sessions = (this.ctx.get as (key: string) => unknown)('sessions') as { get?: (id: unknown) => Session | undefined } | undefined
    return sessions?.get?.(parentId)
  }

  private registerSubagentFromHeader(childSession: Session): void {
    const parentId = childSession.header.parentSession
    if (parentId === undefined) return
    const root = this.resolveRootByParentId(String(parentId))
    if (root !== undefined && this.state(root).role !== null) {
      const childId = String(childSession.header.id)
      this.childToRoot.set(childId, root)
      this.adapter.registerChild(childId, String(root.header.id))
    }
  }

  private orchestratedRootOf(childSession: Session): Session | undefined {
    const childId = String(childSession.header.id)
    const cached = this.childToRoot.get(childId)
    if (cached !== undefined) return cached
    const parentId = childSession.header.parentSession
    if (parentId === undefined) return undefined
    return this.resolveRootByParentId(String(parentId))
  }

  private recordTask(session: Session, payload: TaskRecordPayload): void {
    try {
      appendPluginRecord(session, TASK_RECORD, payload)
    } catch (error: unknown) {
      this.ctx.logger.warn('dsh-orchestrator: task record write failed: %o', error)
    }
  }

  private collectRoundTaskResults(session: Session, state: RoleUnitState): TaskResultSummary[] | undefined {
    const recorded = this.roundTaskResults.get(session)
    if ((recorded === undefined || recorded.size === 0) && state.taskItems.length === 0) {
      return undefined
    }
    const out: TaskResultSummary[] = []
    for (const item of state.taskItems) {
      const hit = recorded?.get(item.id)
      if (hit !== undefined) {
        out.push(hit)
      } else if (item.status !== 'pending' || state.parallelizable) {
        const spec = state.tasks.find(t => t.id === item.id)
        out.push({
          id: item.id,
          title: item.title,
          mode: item.mode,
          status: item.status,
          ...(item.durationMs === undefined ? {} : { durationMs: item.durationMs }),
          ...(item.childSessionId === undefined ? {} : { childSessionId: item.childSessionId }),
          filesChanged: [],
          verify: {
            cmd: spec?.verify ?? '',
            passed: item.verifyPassed === true,
            snippet: item.error ?? (item.status === 'completed' ? 'ok' : item.status),
          },
          summary: item.error ?? item.status,
          error: item.error ?? null,
          replanTrigger: null,
        })
      }
    }
    if (out.length === 0 && recorded !== undefined) {
      return [...recorded.values()]
    }
    return out.length > 0 ? out : undefined
  }

  /**
   * Write one ask lifecycle record. Best-effort: a failed write never fails the
   * ask itself (same posture as the planner store). `ignorable: true` keeps old
   * readers able to skip it. The projection folds it into `activeCard.asks`.
   */
  private recordAsk(session: Session, payload: AskRecordPayload): void {
    try {
      appendPluginRecord(session, ASK_RECORD, payload)
    } catch (error: unknown) {
      this.ctx.logger.warn('dsh-orchestrator: ask record write failed: %o', error)
    }
  }

  private hasOpenTurn(session: Session): boolean {
    return this.ctx.agents.turnBoundaryOf(session).openTurnStartSeq !== null
  }

  /** Flush a deferred user-turn planner transition after `user/message` commits. */
  private flushPendingUserRole(session: Session): void {
    const pending = this.pendingUserRole.get(session)
    if (pending === undefined) return
    // A new user turn is a fresh intent: the per-turn stop guards re-arm, and
    // any decision hint bound to the previous round is stale.
    this.autoResumedOnce.delete(session)
    this.resumedForQuestions.delete(session)
    this.dirtyDecisionStyle.delete(session)
    this.lastNotifiedGoalActive.delete(session)
    this.plannerTools.delete(session)
    this.pendingUserRole.delete(session)
    const state = this.state(session)
    if (state.role === 'planner' && state.activeCard !== null) {
      appendPluginRecord(session, PHASE_RECORD, {
        openSeq: state.activeCard.openSeq,
        card: state.activeCard,
      })
    }
    if (pending.combo !== undefined) this.comboOfSession.set(session, pending.combo)
    this.transition(session, pending.role, pending.reason, {
      plan: null,
      notes: null,
      selection: pending.selection,
      ...(pending.restore === undefined ? {} : { restore: pending.restore }),
    })
  }

  /** True when the current selection/config has distinct, complete planner + executor routes and is enabled. */
  private canActivate(session: Session, current: ModelSelection | undefined): boolean {
    const combo = current?.provider === ROUTE && isVirtualModel(current.model) ? current.model : DEFAULT_COMBO
    const values = this.values(session, combo)
    const planner = routeOf(values.planner)
    const executor = routeOf(values.executor)
    return values.enabled
      && planner !== undefined
      && planner.provider !== ROUTE
      && executor !== undefined
      && !sameSelection(planner, executor)
  }

  private setDecisionStyle(session: Session, style: DecisionStyle): void {
    this.decisionStyle.set(session, style)
    this.dirtyDecisionStyle.add(session)
  }

  /** Render the tail planner state notice from the committed projection state and sync tracking flags. */
  private buildPlannerNotice(
    session: Session,
    agent: Agent,
    values: ConfigValues,
    lead: string | undefined,
    reviewHint?: string,
  ): string {
    const nextState = this.state(session)
    const styleText = decisionStyleText(this.decisionStyle.get(session))
    if (styleText !== '') this.dirtyDecisionStyle.delete(session)
    const goalActive = this.goalViewOf(agent)?.phase === 'active'
    this.lastNotifiedGoalActive.set(session, goalActive)
    const extra = this.extraToolsSnapshot(session)
    this.lastNotifiedExtraTools.set(session, extra.fp)
    const dt = this.decisionToolSnapshot(session)
    this.lastNotifiedDecisionTool.set(session, dt.label)
    return plannerStateNotice({
      plan: nextState.plan,
      reviewRound: nextState.reviewRound,
      maxReviewRounds: limit(values.maxReviewRounds, 1, 20),
      interrupted: false,
      planTruncated: nextState.planTruncated === true,
      goalActive,
      parallelEnabled: values.parallelEnabled,
      maxParallelTasks: limit(values.maxParallelTasks, 1, 8),
      taskTracker: this.taskTrackerMode(agent),
      timelineTreeId: nextState.timelinePlanTreeId,
      timelineTreeTitle: nextState.timeline?.title ?? null,
      ...(nextState.lastTaskResults.length > 0 ? { taskResults: nextState.lastTaskResults } : {}),
      ...(reviewHint === undefined ? {} : { reviewHint }),
      ...(dt.label !== '' ? { decisionToolLabel: dt.label } : {}),
      ...(dt.cleared ? { decisionToolCleared: true } : {}),
      ...(styleText === '' ? {} : { decisionStyleText: styleText }),
      extraTools: extra.tools,
      extraToolsCleared: extra.cleared,
    }, lead)
  }

  /** All step-boundary rules (004 v2 decision table), in order. */
  private atStepStart(agent: Agent, messages: readonly UserMessage[], decision: PreStepDecision): PreStepDecision {
    const session = agent.session
    this.flushPendingUserRole(session)
    const state = this.state(session)
    const current = agent.model.current()
    // `/off` wins over a queued combo switch: otherwise switchCombo re-selects
    // the virtual model here and the resulting selection event re-activates the
    // loop after off(), overriding the user's real model.
    const pendingCombo = this.pendingCombo.get(session)
    this.pendingCombo.delete(session)
    // The step runs with the prompt assembled before this hook: record the role
    // it runs as for the in-step policy checks.
    this.stepRole.set(session, state.role)

    if (this.pendingOff.has(session)) {
      this.pendingOff.delete(session)
      this.pendingAbortResume.delete(session)
      if (state.role !== null) this.off(session, agent)
      return decision
    }
    // User Stop recovery: a real user message already cleared the marker in the
    // session/event listener. Here, only a non-user-driven continuation
    // (goal round / steering / any injected driver step) consumes it. Restore
    // the frozen role/plan, re-open the card if the aborted `done` sealed it,
    // re-arm the per-turn guards, and hand the next step a resume notice.
    const aborted = this.pendingAbortResume.get(session)
    if (aborted !== undefined && !messages.some(m => m.source.kind === 'user')) {
      this.pendingAbortResume.delete(session)
      this.autoResumedOnce.delete(session)
      this.resumedForQuestions.delete(session)
      const valuesForResume = this.values(session, undefined, current)
      const selection = aborted.selection ?? routeOf(valuesForResume[aborted.role])
      const resumeExecutor = aborted.role === 'executor'
      const event = this.transition(session, aborted.role, resumeExecutor ? 'handoff' : 'review', {
        plan: aborted.plan,
        notes: aborted.notes,
        selection,
        // A Stop-resume is not a new handoff: the frozen round must survive,
        // otherwise handoff/review guards and store numbering drift (+1).
        ...(resumeExecutor ? { reviewRound: aborted.reviewRound } : {}),
        ...(aborted.planTruncated ? { planTruncated: true as const } : {}),
      })
      this.adapter.setRole(session, aborted.role, this.routesOf(valuesForResume))
      this.stepRole.set(session, aborted.role)
      const resumedState = this.state(session)
      let lead: string
      if (aborted.role === 'executor') {
        lead = executorStateNotice(
          NOTICES.resume,
          event.plan ?? aborted.plan ?? '',
          event.notes,
          aborted.planTruncated,
          resumedState.tasks.length > 0
            ? {
              enabled: valuesForResume.parallelEnabled,
              maxParallelTasks: limit(valuesForResume.maxParallelTasks, 1, 8),
              tasks: resumedState.tasks,
              parallelizable: resumedState.parallelizable,
            }
            : undefined,
          {
            taskTracker: this.taskTrackerMode(agent),
            treeId: resumedState.timelinePlanTreeId,
            treeTitle: resumedState.timeline?.title ?? null,
          },
        )
      } else {
        const extra = this.extraToolsSnapshot(session)
        this.lastNotifiedExtraTools.set(session, extra.fp)
        lead = plannerStateNotice({
          plan: event.plan,
          reviewRound: event.reviewRound,
          maxReviewRounds: limit(valuesForResume.maxReviewRounds, 1, 20),
          interrupted: false,
          planTruncated: aborted.planTruncated,
          parallelEnabled: valuesForResume.parallelEnabled,
          maxParallelTasks: limit(valuesForResume.maxParallelTasks, 1, 8),
          ...(resumedState.lastTaskResults.length > 0 ? { taskResults: resumedState.lastTaskResults } : {}),
          extraTools: extra.tools,
          extraToolsCleared: extra.cleared,
        }, NOTICES.resume)
      }
      return withNotice(decision, lead, 'Orchestrator → resume after Stop')
    }
    if (state.role === null) {
      // The virtual route is the default model on some desktops: a fresh
      // session still activates from it, but a session the user closed stays
      // closed until an explicit `/on` or a model-menu toggle sets
      // `pendingActivate`. Both check `userClosed` first so the decision layer
      // sees the same "closed" state as this gate.
      if (!this.userClosed(session) && (current?.provider === ROUTE || this.pendingActivate.has(session))) {
        const deferForUser = messages.some(message => message.source.kind === 'user')
        const next = this.activate(agent, decision, undefined, deferForUser)
        // The step started with no recorded role, so `stepRole` is null; record
        // the role the activation actually produced (or a handoff followed by a
        // write in the same assistant message would be judged as the executor).
        // `activate` can decline (unconfigured, same model): only claim the
        // planner when it really took.
        const activated = this.state(session).role === 'planner' || this.pendingUserRole.get(session)?.role === 'planner'
        if (activated) {
          this.stepRole.set(session, 'planner')
          let nextDecision = next
          const extra = this.extraToolsSnapshot(session)
          if (extra.tools.length > 0) {
            this.lastNotifiedExtraTools.set(session, extra.fp)
            nextDecision = withNotice(nextDecision, extraToolsStateNotice(extra.tools), 'Orchestrator: extra planner tools')
          }
          const dt = this.decisionToolSnapshot(session)
          if (dt.label !== '') {
            this.lastNotifiedDecisionTool.set(session, dt.label)
            nextDecision = withNotice(nextDecision, decisionToolStateNotice(dt.label), 'Orchestrator: decision tool available')
          }
          return nextDecision
        }
        return next
      }
      return decision
    }
    // `/on` while already active: nothing to activate, drop the flag so it
    // cannot resurrect the loop later (agy review #4.1).
    if (this.pendingActivate.has(session)) this.pendingActivate.delete(session)
    // The loop keeps the virtual route selected, so any other selection is the
    // user picking a model (or clicking the toggle off) — except a pre-v0.2.0
    // log (`restore === null`) that wrote the real route into `model/selection`
    // before the virtual route stayed selected.
    if (current?.provider !== ROUTE) {
      if (state.restore === null && state.selection !== null && sameSelection(current, state.selection)) {
        this.ensureVirtual(agent)
      } else {
        // A real model wins over the queued combo switch: `switchCombo` would
        // re-select the virtual route and resurrect the loop.
        this.off(session, agent)
        return withNotice(decision, NOTICES.modelChanged)
      }
    } else if (pendingCombo !== undefined) {
      this.switchCombo(session, agent, pendingCombo)
    } else if (this.hasLegacyVirtualEffort(current)) {
      this.ensureVirtual(agent)
    }
    // Resolve after `switchCombo`: the role routes below must come from the
    // combination now in effect, not the one the step started with.
    const values = this.values(session, undefined, agent.model.current())
    // Fast path — a direct `/<user-only-skill>` gesture. The user explicitly
    // invoked a user-only skill to be RUN, not planned: skip the slow planner
    // first pass and hand an auto-generated minimal plan straight to the
    // executor. Only a first pass (plan === null) qualifies; review / send-back
    // rounds still go through the planner. Detection mirrors the host's
    // dsh-tool-skill `invokedSkillNames` (tool-skill src/index.ts:429-450):
    // the slash gesture must be in a `source.kind==='user'` message AND the
    // matching skill-invocation block must already be in `decision.messages`
    // (the host injects it; our own `injectSkills` skips slash gestures).
    // Built-in planner skills are excluded: those are the loop's own audit
    // material, never a user's direct-run gesture.
    if (state.role === 'planner' && state.plan === null && decision.kind === 'enter') {
      const gestures = slashSkillNames(messages)
      const injected = injectedSkillNamesIn(decision.messages)
      const direct = gestures.find(name => injected.has(name) && !BUILTIN_SKILLS.some(b => b.name === name))
      if (direct !== undefined) {
        const executor = routeOf(values.executor)
        if (executor === undefined) {
          this.off(session, agent)
          return withNotice(decision, NOTICES.notConfigured)
        }
        const plan = skillRunPlan(direct)
        const event = this.transition(session, 'executor', 'handoff', { plan, notes: null, selection: executor })
        this.adapter.setRole(session, 'executor', this.routesOf(values))
        this.stepRole.set(session, 'executor')
        this.ensureVirtual(agent)
        // The executor's own step won't re-claim the original user message, so
        // the host won't re-inject the skill body there. Embed the already
        // injected `<skill_content>` block into the steer notice verbatim.
        const bodies = decision.messages
          .filter(m => (m.source as { kind?: unknown, name?: unknown } | undefined)?.kind === 'skill-invocation'
            && (m.source as { name?: unknown }).name === direct)
          .map(m => (m.content ?? []).filter(b => b.type === 'text').map(b => b.text).join('\n'))
          .filter(text => text !== '')
        const lead = executorStateNotice(NOTICES.handoff, event.plan ?? plan, null, false)
        const noticeText = bodies.length === 0 ? lead : `${lead}\n\n${bodies.join('\n\n')}`
        this.persistHandoffStore(session, event, lastUserMessage(messages)?.text ?? '')
        return withNotice(decision, noticeText, 'Orchestrator → EXECUTOR (direct skill)')
      }
    }
    // A `goal` message is an automatic continuation the host's
    // `goal-round-driver` queued with `agent.followup()`, not a user reply — but
    // for this loop it starts a round the same way a user turn does. Deferring
    // the role record anchors the Planner card below the user/goal message, and
    // we enforce `stepRole = 'planner'` + tail `<orchestrator-state>` immediately
    // on THIS step so the planner model sees the fresh first-pass state at once.
    if (messages.some(message => message.source.kind === 'user' || message.source.kind === 'goal')) {
      const planner = routeOf(values.planner)
      // Without a planner route the loop cannot continue: leave it inactive
      // rather than parking the session in a read-only role forever.
      if (planner === undefined) {
        this.off(session, agent)
        return decision
      }
      // Defer appending the role record until `user/message` lands so the
      // Planner card appears after the user's message in the transcript.
      this.pendingUserRole.set(session, {
        role: 'planner',
        reason: 'user',
        prev: state.role,
        selection: planner,
      })
      this.stepRole.set(session, 'planner')
      this.adapter.setRole(session, 'planner', this.routesOf(values))
      this.ensureVirtual(agent)
      const goalActive = this.goalViewOf(agent)?.phase === 'active'
      const isGoalTurn = messages.some(message => message.source.kind === 'goal')
      const extra = this.extraToolsSnapshot(session)
      const dt = this.decisionToolSnapshot(session)
      const needsNotice = state.role === 'executor'
        || state.plan !== null
        || isGoalTurn
        || this.dirtyDecisionStyle.has(session)
        || goalActive
        || extra.changed
        || dt.changed
      if (!needsNotice) return decision
      const styleText = decisionStyleText(this.decisionStyle.get(session))
      if (styleText !== '') this.dirtyDecisionStyle.delete(session)
      this.lastNotifiedGoalActive.set(session, goalActive)
      this.lastNotifiedExtraTools.set(session, extra.fp)
      this.lastNotifiedDecisionTool.set(session, dt.label)
      return withNotice(decision, plannerStateNotice({
        plan: null,
        reviewRound: 0,
        maxReviewRounds: limit(values.maxReviewRounds, 1, 20),
        interrupted: state.role === 'executor',
        planTruncated: false,
        goalActive,
        parallelEnabled: values.parallelEnabled,
        maxParallelTasks: limit(values.maxParallelTasks, 1, 8),
        ...(dt.label !== '' ? { decisionToolLabel: dt.label } : {}),
        ...(dt.cleared ? { decisionToolCleared: true } : {}),
        ...(styleText === '' ? {} : { decisionStyleText: styleText }),
        extraTools: extra.tools,
        extraToolsCleared: extra.cleared,
      }), 'Orchestrator → PLANNER')
    }
    if (state.role === 'executor') {
      const planner = routeOf(values.planner)
      if (planner === undefined) return decision
      // Hand back to the planner synchronously in THIS step: `withNotice` injects
      // the review notice + `<orchestrator-state>` directly into `decision.messages`
      // and `stepRole` flips to `'planner'` immediately, avoiding the two-step
      // lag (planner running with executor prompt, then double cache miss).
      const failures = limit(values.toolFailThreshold, 1, 20)
      if (state.consecutiveFailures >= failures) {
        const lead = NOTICES.failures(state.consecutiveFailures)
        const lastTaskResults = this.collectRoundTaskResults(session, state)
        this.transition(session, 'planner', 'tool-failures', {
          selection: planner,
          ...(lastTaskResults === undefined ? {} : { lastTaskResults }),
        })
        this.adapter.setRole(session, 'planner', this.routesOf(values))
        this.stepRole.set(session, 'planner')
        return withNotice(decision, this.buildPlannerNotice(session, agent, values, lead), lead)
      }
      const cap = limit(values.executorStepCap, 0, 500)
      if (cap > 0 && state.executorSteps >= cap) {
        const lead = NOTICES.progress(state.executorSteps)
        const lastTaskResults = this.collectRoundTaskResults(session, state)
        this.transition(session, 'planner', 'progress', {
          selection: planner,
          ...(lastTaskResults === undefined ? {} : { lastTaskResults }),
        })
        this.adapter.setRole(session, 'planner', this.routesOf(values))
        this.stepRole.set(session, 'planner')
        return withNotice(decision, this.buildPlannerNotice(session, agent, values, lead), lead)
      }
    }
    if (state.role === 'planner') {
      let nextDecision = decision
      if (this.dirtyDecisionStyle.has(session)) {
        this.dirtyDecisionStyle.delete(session)
        const styleText = decisionStyleText(this.decisionStyle.get(session))
        if (styleText !== '') {
          nextDecision = withNotice(nextDecision, decisionStyleStateNotice(styleText), 'Orchestrator: decision style updated')
        }
      }
      const goalActive = this.goalViewOf(agent)?.phase === 'active'
      const prevGoalActive = this.lastNotifiedGoalActive.get(session)
      if ((prevGoalActive !== undefined && prevGoalActive !== goalActive) || (prevGoalActive === undefined && goalActive)) {
        this.lastNotifiedGoalActive.set(session, goalActive)
        nextDecision = withNotice(nextDecision, goalStatusStateNotice(goalActive), 'Orchestrator: goal status updated')
      }
      const extra = this.extraToolsSnapshot(session)
      if (extra.changed) {
        this.lastNotifiedExtraTools.set(session, extra.fp)
        nextDecision = withNotice(nextDecision, extraToolsStateNotice(extra.tools), 'Orchestrator: extra planner tools updated')
      }
      const dt = this.decisionToolSnapshot(session)
      if (dt.changed) {
        this.lastNotifiedDecisionTool.set(session, dt.label)
        nextDecision = withNotice(
          nextDecision,
          decisionToolStateNotice(dt.label || undefined),
          dt.label !== '' ? 'Orchestrator: decision tool available' : 'Orchestrator: decision tool unavailable',
        )
      }
      return nextDecision
    }
    return decision
  }

  /**
   * Proxy-inject user-only (`disable-model-invocation: true`) skills for the
   * planner when mentioned in user/steering prose or listed in `plannerSkills`,
   * plus the proof gate skill when the plan demands proof (planner review and
   * every executor step).
   */
  private async injectSkills(
    agent: Agent,
    messages: readonly UserMessage[],
    decision: PreStepDecision,
    signal: AbortSignal,
  ): Promise<PreStepDecision> {
    if (decision.kind !== 'enter' || signal.aborted) return decision
    const session = agent.session
    const role = this.pendingUserRole.get(session)?.role ?? this.state(session).role
    if (role !== 'planner' && role !== 'executor') return decision
    const hasUser = messages.some(m => m.source.kind === 'user')
    const hasUserOrSteering = hasUser || messages.some(m => (m.source.kind as string) === 'steering')
    if (!hasUserOrSteering) return decision
    // The skills service is optional: the loop's OWN skills come from the
    // package, so a profile without a skills service still gets them. Only the
    // user-skill paths below need it, and they degrade to "no user skills".
    const skills = this.ctx.get('skills')

    try {
      const wd = this.ctx.get('workingDirectory')
      // `ensure` is optional by contract here: a host (or a test stub) may
      // only carry `get` — fall back to the session cwd instead of a TypeError.
      const cwd = await wd?.ensure?.(agent, signal) ?? agent.session.header.cwd
      if (signal.aborted) return decision
      const lookup = { cwd, signal, scope: agent }

      const visible = visibleSkillInvocationsIn(session)
      const alreadyInjected = injectedSkillNamesIn(decision.messages)
      const plan = this.state(session).plan
      let userOnlyNames: string[] = []
      if (role === 'planner' && skills !== undefined) {
        const listed = await skills.list(lookup)
        if (signal.aborted) return decision
        userOnlyNames = listed
          .filter(s => !s.invocation.modelInvocable && s.invocation.userInvocable)
          .map(s => s.name)
      }
      const queue = collectBuiltinSkillQueue({
        role,
        plan,
        hasUser,
        messages,
        configuredSkills: normalizeConfiguredSkills(this.config.plannerSkills.get()),
        visible,
        alreadyInjected,
        decisionMessages: decision.messages,
        userOnlyNames,
      })
      const queued = new Set(queue)
      const enqueue = (skillName: string): void => {
        if (!queued.has(skillName) && !alreadyInjected.has(skillName)) {
          queued.add(skillName)
          queue.push(skillName)
        }
      }

      if (queue.length === 0) return decision

      const visited = new Set<string>()
      const injections: UserMessage[] = []
      while (queue.length > 0 && injections.length < MAX_SKILL_INJECTIONS) {
        const skillName = queue.shift()!
        if (visited.has(skillName) || alreadyInjected.has(skillName)) continue
        visited.add(skillName)
        // Built-in names never touch the skills service: the package is the
        // only source, whatever the profile happens to have installed.
        const builtin = readBuiltin(skillName)
        const skill = builtin !== undefined
          ? { name: builtin.name, content: builtin.content, provider: name, resourceBase: builtin.resourceBase }
          : (skills === undefined ? undefined : await skills.get(skillName, lookup))
        if (signal.aborted) return decision
        if (skill === undefined) continue
        if (builtin === undefined && !isInvocable(skill)) continue
        injections.push(skillInvocationMessage(skill))
        alreadyInjected.add(skill.name)
        // Dependency chasing stays a planner feature; the executor gets exactly
        // the proof skill and nothing transitive.
        if (role === 'planner') {
          for (const dep of extractSkillDependencies(skill)) {
            // A bundled dep outside the planner set (research / prototype) is
            // not injected: the planner cannot dispatch the agents they assume.
            if (BUILTIN_SKILLS.some(entry => entry.name === dep) && !PLANNER_INJECTABLE.has(dep)) continue
            if (!visited.has(dep) && !alreadyInjected.has(dep) && !visible.has(dep)) {
              enqueue(dep)
            }
          }
        }
      }
      if (injections.length === 0) return decision
      return { ...decision, messages: [...decision.messages, ...injections] }
    } catch (error: unknown) {
      if (!signal.aborted) {
        this.ctx.logger.warn('dsh-orchestrator: skill injection failed: %o', error)
      }
      return decision
    }
  }

  /**
   * Activation from the shim (virtual route selected) or `/orchestrator on`.
   * `restore` overrides the replaced-selection snapshot: the instant path sees
   * the virtual route already committed, so the caller passes the previous
   * selection it captured before the append landed.
   */
  private activate(agent: Agent, decision: PreStepDecision, restore?: ModelSelection, deferForUser = false, model?: string): PreStepDecision {
    const session = agent.session
    this.pendingActivate.delete(session)
    const current = agent.model.current()
    const combo = model ?? (current?.provider === ROUTE && isVirtualModel(current.model) ? current.model : DEFAULT_COMBO)
    const values = this.values(session, combo)
    const planner = routeOf(values.planner)
    const executor = routeOf(values.executor)
    if (!values.enabled) return decision
    if (planner === undefined || planner.provider === ROUTE) return decision
    if (executor === undefined) return withNotice(decision, combo === DEFAULT_COMBO ? NOTICES.notConfigured : NOTICES.comboNotConfigured)
    if (sameSelection(planner, executor)) return withNotice(decision, NOTICES.sameModel)
    // The selection the loop replaces, so the model-menu toggle can hand it
    // back on uncheck. A session that already ran the virtual route (the
    // desktop default model) has no real route to restore: fall back to the
    // configured planner route, which is the only sensible real model.
    const restoreSelection = restore !== undefined && restore.provider !== ROUTE
      ? restore
      : (current === undefined || current.provider === ROUTE ? planner : current)
    this.comboOfSession.set(session, combo)
    if (deferForUser) {
      this.pendingUserRole.set(session, {
        role: 'planner',
        reason: 'activate',
        prev: null,
        selection: planner,
        restore: restoreSelection,
        combo,
      })
    } else {
      this.transition(session, 'planner', 'activate', { plan: null, notes: null, selection: planner, restore: restoreSelection })
    }
    this.adapter.setRole(session, 'planner', this.routesOf(values))
    // The loop runs on the virtual route; the adapter picks the role's model.
    this.ensureVirtual(agent, combo)
    return decision
  }

  /**
   * Switch the active combination without leaving the loop: keep the current
   * role and the original restore selection, only re-resolve routes + badge.
   * No `off`/`activate` pair is appended, so the loop's counters and the
   * model-menu toggle's restore target survive the switch.
   */
  private switchCombo(session: Session, agent: Agent, model: string): void {
    const values = this.values(session, model)
    if (!values.enabled) {
      this.recordFailure(session, 'combo-switch', new Error(`combination ${model} is disabled`))
      return
    }
    const planner = routeOf(values.planner)
    const executor = routeOf(values.executor)
    if (planner === undefined || planner.provider === ROUTE || executor === undefined) {
      this.recordFailure(session, 'combo-switch', new Error(`combination ${model} is not configured`))
      return
    }
    this.comboOfSession.set(session, model)
    // Keep the current role; only the adapter's route table changes.
    this.adapter.setRole(session, this.state(session).role, this.routesOf(values))
    this.ensureVirtual(agent, model)
  }

  /**
   * Hand the session back to the real model the loop replaced, when there is
   * one and the virtual route is still selected. Shared by `off()` and the
   * already-closed branch of `/orchestrator off` so the two paths cannot drift.
   */
  private restoreSelection(session: Session, agent: Agent, restore: RoleSelection | null): void {
    if (restore !== null && restore.provider !== ROUTE && agent.model.current()?.provider === ROUTE) {
      // The append re-enters `atSelectionChanged` as a microtask; with role
      // already null it returns without a second `off`. `lastSelection` then
      // records the real model, which is what the next toggle check hands back.
      agent.model.select(restore)
    }
  }

  /**
   * Leave the loop and hand the session back to its real model. `restore` is
   * the selection the loop replaced at activation; re-selecting it ends the
   * virtual route so the badge, the adapter and the tool gates all return to
   * the ordinary model. A legacy session without a restore snapshot (or one
   * whose restore is virtual) just writes the `off` role: the virtual route
   * stays selected and the adapter serves it through the global planner route.
   * `agent` is optional only for the `session/event` path where the host has
   * not registered the agent yet; a later `/orchestrator off` (or the toggle)
   * still hands the model back from the retained `restore` snapshot.
   */
  private off(session: Session, agent?: Agent): void {
    // Read before the WeakMap clear: an activation's restore snapshot lives on
    // the projection state, not on the per-session maps below.
    const restore = this.state(session).restore
    this.autoResumedOnce.delete(session)
    this.resumedForQuestions.delete(session)
    // A user Stop may have armed one-shot recovery. Closing the loop must
    // discard it: otherwise the next non-user step (goal round / steering /
    // schedule followup) would "resurrect" the old role+plan on a real model
    // even though the user explicitly turned the orchestrator off.
    this.pendingAbortResume.delete(session)
    this.dirtyDecisionStyle.delete(session)
    this.lastNotifiedGoalActive.delete(session)
    this.lastNotifiedExtraTools.delete(session)
    this.lastNotifiedDecisionTool.delete(session)
    this.plannerTools.delete(session)
    this.plannerTodoGateStep.delete(session)
    this.telemetryPending.delete(session)
    this.pendingOff.delete(session)
    this.pendingActivate.delete(session)
    this.pendingCombo.delete(session)
    this.pendingUserRole.delete(session)
    this.comboOfSession.delete(session)
    this.stepRole.delete(session)
    this.decisionStyle.delete(session)
    this.cdApproved.delete(session)
    this.pendingCdPath.delete(session)
    this.roundTaskResults.delete(session)
    const rootId = String(session.header.id)
    this.adapter.unregisterParent(rootId)
    for (const [childId, root] of this.childToRoot) {
      if (root === session) {
        this.childToRoot.delete(childId)
        this.activeWorkerScopes.delete(childId)
        this.childEventListeners.delete(childId)
      }
    }
    // Keep classifiedId / goalAskedId: they dedupe by message id and remain
    // valid across an off→on cycle. Clearing them would let a host replay of
    // the same message bill the decision layer twice after a re-activation.
    this.transition(session, null, 'off', { plan: null, selection: null })
    this.adapter.setRole(session, null)
    if (agent !== undefined) this.restoreSelection(session, agent, restore)
  }

  /**
   * Instant application of a `model/selection` append (the model-menu toggle
   * and the picker both commit through it): activation must not wait for the
   * user's next message, and any selection away from the virtual route (even
   * back to the planner route, which is also the toggle's restore target) must
   * end the loop.
   */
  private atSelectionChanged(
    session: Session,
    agent: Agent | undefined,
    selection: ModelSelection,
    previous: ModelSelection | undefined,
  ): void {
    const state = this.state(session)
    if (selection.provider === ROUTE) {
      this.pendingOff.delete(session)
      if (agent === undefined) return // the pre-step path still applies it
      if (this.hasLegacyVirtualEffort(selection)) {
        this.ensureVirtual(agent)
      }
      // `ensureVirtual` also appends a virtual selection, which re-enters this
      // method once the loop is already active: the guard must come first.
      if (state.role !== null && !isVirtualModel(selection.model)) return
      // Another combination of the same virtual provider: switch the routes in
      // place, keeping the loop and its restore selection (no off→activate churn).
      if (state.role !== null && selection.model !== this.comboOfSession.get(session)) {
        if (this.hasOpenTurn(session)) {
          // The running step already captured its model/prompt: apply at the
          // next accepted pre-step rather than dropping the switch.
          this.pendingCombo.set(session, selection.model)
          return
        }
        this.switchCombo(session, agent, selection.model)
        return
      }
      // Switching back to the active combo cancels a queued switch to another
      // one, so the stale target cannot be replayed at the next step.
      if (state.role !== null) this.pendingCombo.delete(session)
      if (this.state(session).role !== null) return
      if (this.hasOpenTurn(session)) {
        this.pendingActivate.add(session)
        return
      }
      this.activate(agent, { kind: 'enter', messages: [] }, previous, false, isVirtualModel(selection.model) ? selection.model : DEFAULT_COMBO)
      return
    }
    this.pendingActivate.delete(session)
    this.pendingCombo.delete(session)
    if (state.role === null) return
    // Mid-turn: queue deactivation so the next step or turn-stopping closes the loop.
    if (this.hasOpenTurn(session)) {
      this.pendingOff.add(session)
      return
    }
    this.off(session, agent)
  }

  private buildUiMeta(session: Session): OrchestratorUiMeta {
    const agent = this.ctx.agents.get(session.header.id)
    const current = agent?.model.current()
    const combo = this.comboOfSession.get(session)
      ?? (current?.provider === ROUTE && isVirtualModel(current.model) ? current.model : undefined)
    try {
      const maxReviewRounds = this.values(session, combo, current).maxReviewRounds
      return { ...(combo !== undefined ? { combo } : {}), maxReviewRounds }
    } catch {
      return combo !== undefined ? { combo } : {}
    }
  }

  private buildUiSnapshot(session: Session | undefined): OrchestratorUiSnapshot | null {
    if (session === undefined || this.handle === undefined) return null
    try {
      return {
        sessionId: String(session.header.id),
        view: this.state(session),
        meta: this.buildUiMeta(session),
      }
    } catch {
      return null
    }
  }

  private syncUiSurface(session: Session): void {
    try {
      if (this.uiSurfaceMount === undefined || this.handle === undefined) return
      this.lastUiSession = session
      const view = this.state(session)
      this.uiSurfaceMount.syncSession(String(session.header.id), view, this.buildUiMeta(session))
    } catch {
      // Fail-open: optional UI surface must never disrupt orchestration.
    }
  }

  /** `/orchestrator on|off|status|ui|config`; `config` opens the ticket-010 wizard. */
  private async command(agent: Agent, input: string, signal: AbortSignal | undefined): Promise<CommandResult> {
    const session = agent.session
    // Some clients pass the whole line back as the argument (`/orchestrator`
    // arrives as `" /orchestrator"`): strip an optional command token first.
    const [verb = ''] = input.trim().replace(/^\/?orchestrator\b/i, '').trim().split(/\s+/).filter(Boolean)
    if (verb === 'config') return this.wizard(agent, signal)
    try {
      if (verb === 'ui' || verb === 'view') {
        this.lastUiSession = session
        const state = this.state(session)
        const meta = this.buildUiMeta(session)
        const opened = this.uiSurfaceMount?.openInspector(String(session.header.id), state, meta) === true
        if (opened) return { kind: 'success', text: 'Opened Orchestrator Inspector.' }
        if (state.role === null) return { kind: 'success', text: 'Orchestrator is off.' }
        const combo = meta.combo ?? DEFAULT_COMBO
        const round = state.plan === null ? '' : `, review round ${state.reviewRound}/${meta.maxReviewRounds ?? this.values(session, undefined, agent.model.current()).maxReviewRounds}`
        const text = `Orchestrator: ${state.role} (${state.reason}${round}), ${state.executorSteps} executor steps, ${state.consecutiveFailures} consecutive failures, combo: ${combo}.`
        return { kind: 'success', text: `${text}\n${await this.decisionStatus()}` }
      }
      if (verb === 'status' || verb === '') {
        const state = this.state(session)
        if (state.role === null) return { kind: 'success', text: 'Orchestrator is off.' }
        const current = agent.model.current()
        const combo = this.comboOfSession.get(session)
          ?? (current?.provider === ROUTE && isVirtualModel(current.model) ? current.model : DEFAULT_COMBO)
        const round = state.plan === null ? '' : `, review round ${state.reviewRound}/${this.values(session, undefined, current).maxReviewRounds}`
        const text = `Orchestrator: ${state.role} (${state.reason}${round}), ${state.executorSteps} executor steps, ${state.consecutiveFailures} consecutive failures, combo: ${combo}.`
        return { kind: 'success', text: `${text}\n${await this.decisionStatus()}` }
      }
      if (verb === 'on') {
        const cleaned = input.trim().replace(/^\/?\s*orchestrator\b/i, '').trim()
        const [, arg = ''] = cleaned.split(/\s+/).filter(Boolean)
        // No argument selects the default combination (comboModelArg handles '').
        const picked = comboModelArg(this.config, arg)
        const combo = picked.model
        if (combo === undefined) {
          return { kind: 'error', text: NOTICES.unknownCombo(picked.names) }
        }
        const values = this.values(session, combo)
        if (!values.enabled) return { kind: 'error', text: 'Orchestrator is disabled (config `enabled`).' }
        const planner = routeOf(values.planner)
        const executor = routeOf(values.executor)
        if (planner === undefined || planner.provider === ROUTE) return { kind: 'error', text: combo === DEFAULT_COMBO ? 'No planner model configured (run /orchestrator config).' : `Combination ${combo} has no planner model.` }
        if (executor === undefined) return { kind: 'error', text: combo === DEFAULT_COMBO ? 'No executor model configured (run /orchestrator config).' : `Combination ${combo} has no executor model.` }
        if (sameSelection(planner, executor)) return { kind: 'error', text: 'Planner and executor are the same model; nothing to orchestrate.' }
        this.pendingOff.delete(session)
        if (this.hasOpenTurn(session)) {
          this.pendingActivate.add(session)
          // The model/selection append below drives atSelectionChanged → pendingCombo,
          // which atStepStart applies without off→activate churn.
          agent.model.select({ provider: ROUTE, model: combo })
          return { kind: 'success', text: `Activating the orchestrator (${combo}) from the next step.` }
        }
        // Same restore computation as `activate`: the current real route, or
        // the configured planner route when the virtual route already owns the
        // selection.
        const current = agent.model.current()
        const restore = current === undefined || current.provider === ROUTE ? planner : current
        if (this.state(session).role !== null) {
          // Already active: switch routes in place, keeping the role and the
          // original restore selection (no off→activate churn).
          this.switchCombo(session, agent, combo)
        } else {
          this.comboOfSession.set(session, combo)
          this.transition(session, 'planner', 'activate', { plan: null, notes: null, selection: planner, restore })
          this.adapter.setRole(session, 'planner', this.routesOf(values))
          this.ensureVirtual(agent, combo)
        }
        this.syncUiSurface(session)
        return { kind: 'success', text: `Orchestrator on (${combo}) — you are the planner. Use /orchestrator off to leave.` }
      }
      if (verb === 'off') {
        this.pendingActivate.delete(session)
        this.pendingCombo.delete(session)
        if (this.hasOpenTurn(session)) {
          this.pendingOff.add(session)
          return { kind: 'success', text: 'Deactivating the orchestrator from the next step.' }
        }
        if (this.state(session).role !== null) {
          this.off(session, agent)
        } else {
          // Already closed (or never opened) but the virtual route is still the
          // session's model: the user asked for the ordinary model, so hand it
          // back from the projection's restore snapshot when there is one.
          this.restoreSelection(session, agent, this.state(session).restore)
        }
        this.syncUiSurface(session)
        return { kind: 'success', text: 'Orchestrator is off.' }
      }
      return { kind: 'error', text: 'Usage: /orchestrator on [combo]|off|status|ui|config' }
    } catch (error: unknown) {
      return { kind: 'error', text: this.recordFailure(session, 'command', error) }
    }
  }
}

/** What a decision outcome needs to link a later compare. Kept per session, never global. */
interface TelemetryPending {
  eventId: string
  primary?: string | number
  messageId?: string
}

type CommandResult = { kind: 'success' | 'error', text: string }

function isAbort(error: unknown): boolean {
  return error instanceof Error && (error.name === 'AbortError' || error.name === 'CancellationError')
}

/** Extract the `## Goal` section body from a markdown plan, if present. */
function extractPlanGoal(plan: string): string {
  const match = /^##\s+Goal\s*\n([\s\S]*?)(?=^##\s|\Z)/m.exec(plan)
  return match ? match[1]!.trim() : ''
}

/** Trim and cap the planner's final reply for the completion card. */
export function formatSummary(raw: string): string | undefined {
  const trimmed = raw.trim()
  if (trimmed === '') return undefined
  if (trimmed.length <= SUMMARY_MAX_CHARS) return trimmed
  return `${trimmed.slice(0, SUMMARY_MAX_CHARS - 1)}…`
}
