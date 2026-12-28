import type { Agent, AgentOptions } from '@deepseek-ai/dsh-agent'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import type { Session, SessionEvent, SessionId } from '@deepseek-ai/dsh-session'
import type { ObjectJsonSchema } from '@deepseek-ai/dsh-tools'
import type { ParallelFailurePolicy } from './config.js'
import { pathsOverlap } from './plan-validator.js'
import { planTaskItemsOf, summarizeToolCall } from './projection.js'
import type { WriteScope } from './write-scope-guard.js'
import {
  TASK_ERROR_MAX_CHARS,
  TASK_PARTIAL_CONTENT_MAX_CHARS,
  TASK_SUMMARY_MAX_CHARS,
  TASK_TOOL_SUMMARY_MAX_CHARS,
  TASK_VERIFY_SNIPPET_MAX_CHARS,
} from './types.js'
import type {
  PhaseTaskItem,
  PlanTaskSpec,
  TaskRecordPayload,
  TaskResultSummary,
  TaskStatus,
} from './types.js'

/** Narrow structural interface for DSH `ctx.subagents` (optional host service). */
export interface SubagentResultLike {
  readonly output: readonly ContentBlock[]
  readonly structured?: unknown
  readonly diagnostic?: string
  readonly stopReason: string
}

export interface SubagentActivationLike {
  readonly childId: SessionId | string
  readonly name: string
  readonly result: Promise<SubagentResultLike>
  dispose(): Promise<void>
}

export interface SubagentActivationSpecLike {
  readonly provider: string
  readonly delivery: 'parent' | 'caller'
  readonly label: string
  readonly name?: string
  readonly prompt: ContentBlock[]
  readonly parent: Agent
  readonly signal: AbortSignal
  readonly agentOptions?: AgentOptions
  readonly outputSchema?: ObjectJsonSchema
}

/** Default grace window (5 min) after sending a smooth-stop message before force-stopping. */
export const DEFAULT_TASK_GRACE_TIMEOUT_MS = 300_000

const WRITE_TOOL_NAMES: ReadonlySet<string> = new Set([
  'edit',
  'write',
  'create_file',
  'delete_file',
  'patch',
  'multi_edit',
  'replace_file_content',
  'write_to_file',
  'apply_patch',
])

const MAX_CAPTURED_ASSISTANT_SNIPPETS = 4
const MAX_CAPTURED_SNIPPET_CHARS = 500
const MAX_CAPTURED_RECENT_TOOLS = 5
const MAX_CAPTURED_FILES = 20

export interface SubagentRuntimeLike {
  readonly maxActiveSubagents?: number
  startActivation(spec: SubagentActivationSpecLike): Promise<SubagentActivationLike>
  capacityOf(caller: Agent): { readonly running: number, readonly limit: number }
  sendMessage?(sender: Agent, targetId: SessionId | string, content: ContentBlock[], options: { signal: AbortSignal }): Promise<unknown>
}

export const WORKER_OUTPUT_SCHEMA: ObjectJsonSchema = {
  type: 'object',
  properties: {
    status: { type: 'string', enum: ['completed', 'failed', 'blocked'] },
    summary: { type: 'string' },
    filesChanged: { type: 'array', items: { type: 'string' } },
    verify: {
      type: 'object',
      properties: {
        cmd: { type: 'string' },
        passed: { type: 'boolean' },
        snippet: { type: 'string' },
      },
      required: ['cmd', 'passed', 'snippet'],
      additionalProperties: false,
    },
    error: { type: 'string' },
    replanTrigger: { type: 'string' },
  },
  required: ['status', 'summary', 'filesChanged', 'verify'],
  additionalProperties: false,
}

function capText(raw: unknown, max: number): string {
  if (typeof raw !== 'string') return ''
  const oneLine = raw.replace(/\s+/g, ' ').trim()
  if (oneLine.length <= max) return oneLine
  return `${oneLine.slice(0, Math.max(0, max - 1))}…`
}

/** Sanitize a task id into a DSH subagent name (`/^[a-z][a-z0-9-]{0,31}$/`, not `'lead'`). */
export function sanitizeSubagentName(taskId: string): string {
  let cleaned = taskId.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+/, '').replace(/-+$/, '')
  if (cleaned === '' || !/^[a-z]/.test(cleaned)) {
    cleaned = `t-${cleaned}`
  }
  if (cleaned === 'lead') cleaned = 'task-lead'
  return cleaned.slice(0, 32)
}

/** Build a self-contained prompt for an isolated `spawn` subagent worker. */
export function buildWorkerPrompt(task: PlanTaskSpec, planGoal: string, cwd: string, timelineTreeId?: string | null): string {
  const writesLine = task.writes.length === 0
    ? 'READ-ONLY (writes: [] — do NOT create, edit, or delete any files)'
    : task.writes.join(', ')
  const lines = [
    `You are executing subtask "${task.id}": ${task.title}`,
    `Working directory: ${cwd}`,
    `Allowed write scope: ${writesLine}`,
  ]
  if (timelineTreeId != null && timelineTreeId !== '') {
    lines.push(`Timeline: tree=${timelineTreeId}; tasks=${task.id}`)
  }
  if (planGoal.trim() !== '') {
    lines.push('', 'Plan goal context:', planGoal.trim())
  }
  lines.push(
    '',
    'Instruction (self-contained):',
    task.instruction,
    '',
    'Required verification before finishing:',
    task.verify,
    '',
    'Rules:',
    '- Execute mechanically per the instruction above; do not re-plan, over-think, or expand scope.',
    '- Stay strictly within your allowed write scope; modifying files outside it will be denied.',
    '- Do not spawn subagents or ask the user questions.',
    '- Run ONLY the specified verification command/check above (no unrequested heavy proof suites) and report the real result concisely.',
    '- Finish with the structured result schema (`status`, `summary`, `filesChanged`, `verify`, optional `error` / `replanTrigger`).',
  )
  return lines.join('\n')
}

export interface RunParallelTasksOptions {
  subagents: SubagentRuntimeLike
  parentAgent: Agent
  parentSession: Session
  tasks: readonly PlanTaskSpec[]
  existingStates?: ReadonlyMap<string, PhaseTaskItem>
  existingResults?: ReadonlyMap<string, TaskResultSummary>
  completedInlineIds?: readonly string[]
  failedInline?: readonly { id: string, error: string }[]
  planGoal: string
  cwd: string
  /** Bound parent Timeline tree ID echoed into worker prompts for shared plan traceability. */
  timelineTreeId?: string | null
  executorOptions?: AgentOptions
  maxParallelTasks: number
  taskTimeoutMs: number
  /** Grace period after sending a smooth-stop message before force-stopping (default 5 min). */
  taskGraceTimeoutMs?: number
  failurePolicy: ParallelFailurePolicy
  signal: AbortSignal
  staggerMs?: number
  progressThrottleMs?: number
  registerChild?: (childSessionId: string, scope: WriteScope) => void
  unregisterChild?: (childSessionId: string) => void
  subscribeChildEvents?: (childSessionId: string, handler: (event: SessionEvent) => void) => () => void
  /** Best-effort session event snapshot reader used as fallback content capture on settlement. */
  readChildSnapshot?: (childSessionId: string) => readonly SessionEvent[] | undefined
  emitTaskRecord: (payload: TaskRecordPayload) => void
}

export interface RunParallelTasksOutcome {
  results: TaskResultSummary[]
  taskItems: PhaseTaskItem[]
  pendingInlineTasks: Array<{ id: string, title: string, instruction: string, verify: string, dependsOn: string[] }>
  counts: Record<TaskStatus, number>
  replanTriggered: boolean
  cancelled: boolean
}

function outputText(output: readonly ContentBlock[]): string {
  const parts: string[] = []
  for (const block of output) {
    if (typeof block === 'object' && block !== null && (block as { type?: unknown }).type === 'text') {
      const text = (block as { text?: unknown }).text
      if (typeof text === 'string' && text.trim() !== '') parts.push(text.trim())
    }
  }
  return parts.join('\n')
}

function formatDurationLabel(ms: number): string {
  if (ms >= 60_000 && ms % 60_000 === 0) return `${ms / 60_000}m`
  if (ms >= 60_000) return `${Math.round((ms / 60_000) * 10) / 10}m`
  if (ms >= 1000 && ms % 1000 === 0) return `${ms / 1000}s`
  return `${ms}ms`
}

function buildGracefulStopMessage(task: PlanTaskSpec, timeoutMs: number, graceMs: number): string {
  return [
    `[TIMEOUT NOTICE] Soft timeout (${formatDurationLabel(timeoutMs)}) reached for subtask "${task.id}": ${task.title}.`,
    `You have up to ${formatDurationLabel(graceMs)} to wrap up cleanly before this run is force-stopped.`,
    '- Do NOT start new work or new exploratory scans.',
    '- Finish or cleanly leave off your current step immediately.',
    '- Reply with a concise summary of: completed progress, remaining work, modified files, and verification status.',
    '- Return the structured result schema (`status: "completed"` only if genuinely finished & verified; otherwise `"blocked"` or `"failed"` with clear next steps) and stop now.',
  ].join('\n')
}

function extractTouchedPath(toolName: string, rawArgs: string): string | undefined {
  if (!WRITE_TOOL_NAMES.has(toolName.toLowerCase())) return undefined
  if (rawArgs === '') return undefined
  try {
    const parsed: unknown = JSON.parse(rawArgs)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return undefined
    const rec = parsed as Record<string, unknown>
    for (const key of ['path', 'file_path', 'target_file', 'filePath', 'TargetFile']) {
      const value = rec[key]
      if (typeof value === 'string' && value.trim() !== '') return value.trim()
    }
  } catch {
    return undefined
  }
  return undefined
}

function extractAssistantTextFromContent(content: unknown): string {
  if (!Array.isArray(content)) return ''
  const parts: string[] = []
  for (const block of content) {
    if (typeof block === 'object' && block !== null && (block as { type?: unknown }).type === 'text') {
      const text = (block as { text?: unknown }).text
      if (typeof text === 'string' && text.trim() !== '') parts.push(text.trim())
    }
  }
  return parts.join('\n')
}

function pushBoundedText(target: string[], raw: string, maxItems: number, maxChars: number): void {
  const cleaned = capText(raw, maxChars)
  if (cleaned === '') return
  if (target.at(-1) === cleaned) return
  target.push(cleaned)
  if (target.length > maxItems) target.splice(0, target.length - maxItems)
}

interface CapturedProgress {
  assistantTexts: string[]
  touchedFiles: Set<string>
  recentTools: string[]
}

function captureFromEvent(event: SessionEvent, target: CapturedProgress): { toolName?: string, toolSummary?: string, reasoningBlocks: number, isToolError: boolean, callId?: string } {
  if (event.type === 'tool/call') {
    const data = event.data as { name?: string, callId?: string, arguments?: string }
    const toolName = data.name ?? 'tool'
    const rawArgs = typeof data.arguments === 'string' ? data.arguments : ''
    const toolSummary = capText(`${toolName} ${summarizeToolCall(toolName, rawArgs)}`, TASK_TOOL_SUMMARY_MAX_CHARS)
    const touched = extractTouchedPath(toolName, rawArgs)
    if (touched !== undefined && target.touchedFiles.size < MAX_CAPTURED_FILES) {
      target.touchedFiles.add(touched)
    }
    pushBoundedText(target.recentTools, toolSummary, MAX_CAPTURED_RECENT_TOOLS, TASK_TOOL_SUMMARY_MAX_CHARS)
    return {
      toolName,
      toolSummary,
      reasoningBlocks: 0,
      isToolError: false,
      ...(typeof data.callId === 'string' ? { callId: data.callId } : {}),
    }
  }
  if (event.type === 'tool/result') {
    const data = event.data as { message?: { isError?: boolean } }
    return { reasoningBlocks: 0, isToolError: data?.message?.isError === true }
  }
  if (event.type === 'assistant/message') {
    const content = (event.data as { message?: { content?: unknown } } | undefined)?.message?.content
    const text = extractAssistantTextFromContent(content)
    if (text !== '') {
      pushBoundedText(target.assistantTexts, text, MAX_CAPTURED_ASSISTANT_SNIPPETS, MAX_CAPTURED_SNIPPET_CHARS)
    }
    let blocks = 0
    if (Array.isArray(content)) {
      for (const b of content) {
        if (typeof b === 'object' && b !== null && (b as { type?: unknown }).type === 'reasoning') blocks += 1
      }
    }
    return { reasoningBlocks: blocks, isToolError: false }
  }
  return { reasoningBlocks: 0, isToolError: false }
}

function captureFromEvents(events: readonly SessionEvent[] | undefined, target: CapturedProgress): void {
  if (events === undefined || events.length === 0) return
  for (const event of events) {
    captureFromEvent(event, target)
  }
}

function buildCapturedText(primaryOutput: string, capture: CapturedProgress, toolCalls: number, latestTool: string | undefined): string {
  const parts: string[] = []
  if (primaryOutput.trim() !== '') {
    parts.push(primaryOutput.trim())
  } else if (capture.assistantTexts.length > 0) {
    parts.push(capture.assistantTexts.join(' | '))
  }
  if (parts.length === 0 && capture.recentTools.length > 0) {
    parts.push(`Recent tools (${toolCalls}): ${capture.recentTools.join(' → ')}`)
  } else if (parts.length === 0 && latestTool !== undefined && latestTool.trim() !== '') {
    parts.push(`Last tool (${toolCalls}): ${latestTool}`)
  }
  return capText(parts.join('\n'), TASK_PARTIAL_CONTENT_MAX_CHARS)
}

interface WorkerSettlementContext {
  subagentName: string
  resumable: boolean
  gracefulTimeoutSent: boolean
  forceTimedOut: boolean
  aborted: boolean
  taskTimeoutMs: number
  graceMs: number
  fallbackFiles: string[]
  capturedText: string
}

function buildResultFromWorker(
  task: PlanTaskSpec,
  state: PhaseTaskItem,
  res: SubagentResultLike,
  ctx: WorkerSettlementContext,
): { item: PhaseTaskItem, summary: TaskResultSummary } {
  const durationMs = state.startedAt !== undefined && state.finishedAt !== undefined
    ? Math.max(0, state.finishedAt - state.startedAt)
    : state.durationMs
  const identityFields = {
    ...(state.childSessionId === undefined ? {} : { childSessionId: state.childSessionId }),
    ...(ctx.subagentName === '' ? {} : { subagentName: ctx.subagentName }),
    ...(ctx.resumable ? { resumable: true } : {}),
  }

  const isForcedTimeout = ctx.forceTimedOut || (ctx.gracefulTimeoutSent && res.stopReason === 'aborted' && !ctx.aborted)
  if (isForcedTimeout || ctx.aborted || res.stopReason === 'aborted') {
    const err = isForcedTimeout
      ? `timeout after ${durationMs ?? ctx.taskTimeoutMs}ms (forced after ${ctx.graceMs}ms grace)`
      : 'cancelled'
    const status: TaskStatus = isForcedTimeout ? 'failed' : 'cancelled'
    const item: PhaseTaskItem = { ...state, status, error: err, verifyPassed: false }
    return {
      item,
      summary: {
        id: task.id,
        title: task.title,
        mode: task.mode ?? 'subagent',
        status,
        stopReason: res.stopReason,
        durationMs,
        ...identityFields,
        ...(isForcedTimeout ? { timeoutPhase: 'forced' as const } : {}),
        ...(ctx.capturedText !== '' ? { partialContent: ctx.capturedText } : {}),
        filesChanged: ctx.fallbackFiles.slice(0, MAX_CAPTURED_FILES),
        verify: { cmd: task.verify, passed: false, snippet: err },
        summary: capText(ctx.capturedText, TASK_SUMMARY_MAX_CHARS) || err,
        error: err,
        replanTrigger: null,
      },
    }
  }

  const structured = (typeof res.structured === 'object' && res.structured !== null && !Array.isArray(res.structured))
    ? res.structured as Record<string, unknown>
    : undefined

  const stopCompleted = res.stopReason === 'completed'
  const rawStatus = structured?.status
  const rawVerify = (typeof structured?.verify === 'object' && structured.verify !== null)
    ? structured.verify as Record<string, unknown>
    : undefined
  const verifyPassed = rawVerify !== undefined && typeof rawVerify.passed === 'boolean'
    ? rawVerify.passed
    : stopCompleted
  const verifyCmd = typeof rawVerify?.cmd === 'string' && rawVerify.cmd.trim() !== '' ? rawVerify.cmd.trim() : task.verify
  const verifySnippet = capText(rawVerify?.snippet, TASK_VERIFY_SNIPPET_MAX_CHARS)
  const structuredFiles = Array.isArray(structured?.filesChanged)
    ? structured.filesChanged.filter((f): f is string => typeof f === 'string' && f.trim() !== '').slice(0, MAX_CAPTURED_FILES)
    : []
  const filesChanged = structuredFiles.length > 0 ? structuredFiles : ctx.fallbackFiles.slice(0, MAX_CAPTURED_FILES)
  const replanTrigger = typeof structured?.replanTrigger === 'string' && structured.replanTrigger.trim() !== ''
    ? capText(structured.replanTrigger, TASK_ERROR_MAX_CHARS)
    : null
  const rawErr = typeof structured?.error === 'string' && structured.error.trim() !== ''
    ? capText(structured.error, TASK_ERROR_MAX_CHARS)
    : (typeof res.diagnostic === 'string' && res.diagnostic.trim() !== '' ? capText(res.diagnostic, TASK_ERROR_MAX_CHARS) : null)

  let status: TaskStatus
  if (!stopCompleted) {
    status = 'failed'
  } else if (rawStatus === 'failed' || rawStatus === 'blocked') {
    status = rawStatus
  } else if (!verifyPassed) {
    status = 'failed'
  } else {
    status = 'completed'
  }

  const fallbackText = capText(ctx.capturedText || outputText(res.output), TASK_SUMMARY_MAX_CHARS)
  const summaryText = structured !== undefined && typeof structured.summary === 'string' && structured.summary.trim() !== ''
    ? capText(structured.summary, TASK_SUMMARY_MAX_CHARS)
    : (fallbackText || (status === 'completed' ? 'completed' : `ended with stopReason=${res.stopReason}`))

  const finalError = status === 'completed'
    ? null
    : (rawErr ?? (ctx.gracefulTimeoutSent
      ? `graceful timeout wrap-up (stopReason=${res.stopReason})`
      : (!stopCompleted ? `subagent stopReason=${res.stopReason}` : 'verification failed')))

  const includePartial = ctx.capturedText !== '' && (status !== 'completed' || structured === undefined)
  const item: PhaseTaskItem = {
    ...state,
    status,
    verifyPassed: status === 'completed' && verifyPassed,
    ...(finalError === null ? {} : { error: finalError }),
  }
  const summary: TaskResultSummary = {
    id: task.id,
    title: task.title,
    mode: task.mode ?? 'subagent',
    status,
    stopReason: res.stopReason,
    durationMs,
    ...identityFields,
    ...(ctx.gracefulTimeoutSent ? { timeoutPhase: 'graceful' as const } : {}),
    ...(includePartial ? { partialContent: ctx.capturedText } : {}),
    filesChanged,
    verify: {
      cmd: verifyCmd,
      passed: status === 'completed' && verifyPassed,
      snippet: verifySnippet || (status === 'completed' ? 'ok' : (finalError ?? 'failed')),
    },
    summary: summaryText,
    error: finalError,
    replanTrigger,
    ...(structured === undefined && stopCompleted ? { structuredFallback: true } : {}),
  }
  return { item, summary }
}

function abortableDelay(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0 || signal.aborted) return Promise.resolve()
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

function safeCapacityOf(subagents: SubagentRuntimeLike, parentAgent: Agent): { running: number, limit: number } {
  try {
    return subagents.capacityOf(parentAgent)
  } catch {
    return { running: 0, limit: subagents.maxActiveSubagents ?? 8 }
  }
}

/** Deterministic Ready-Queue parallel runner for structured DAG tasks. */
export async function runParallelTasks(options: RunParallelTasksOptions): Promise<RunParallelTasksOutcome> {
  const {
    subagents,
    parentAgent,
    tasks,
    planGoal,
    cwd,
    timelineTreeId,
    executorOptions,
    maxParallelTasks,
    taskTimeoutMs,
    taskGraceTimeoutMs = DEFAULT_TASK_GRACE_TIMEOUT_MS,
    failurePolicy,
    signal,
    staggerMs = 200,
    progressThrottleMs = 2000,
    registerChild,
    unregisterChild,
    subscribeChildEvents,
    readChildSnapshot,
    emitTaskRecord,
  } = options
  const graceMs = Math.max(0, Math.trunc(taskGraceTimeoutMs))

  const taskById = new Map<string, PlanTaskSpec>()
  const dependentsByDep = new Map<string, string[]>()
  for (const t of tasks) {
    taskById.set(t.id, t)
    dependentsByDep.set(t.id, [])
  }
  for (const t of tasks) {
    for (const dep of t.dependsOn) {
      dependentsByDep.get(dep)?.push(t.id)
    }
  }

  const states = new Map<string, PhaseTaskItem>()
  const initialItems = planTaskItemsOf(tasks)
  for (const initItem of initialItems) {
    const existing = options.existingStates?.get(initItem.id)
    // A previously aborted/failed/running item when re-invoked stays resumable only if pending/completed/blocked;
    // keep completed items completed and reset running to pending if resuming.
    if (existing !== undefined) {
      states.set(initItem.id, existing.status === 'running' ? { ...existing, status: 'pending' } : { ...existing })
    } else {
      states.set(initItem.id, initItem)
    }
  }
  if (options.existingStates === undefined || options.existingStates.size === 0) {
    emitTaskRecord({ op: 'init', tasks: tasks.map(t => states.get(t.id)!) })
  }

  const results = new Map<string, TaskResultSummary>(options.existingResults ?? [])

  const cascadeBlock = (rootFailedId: string) => {
    const queue = [...(dependentsByDep.get(rootFailedId) ?? [])]
    const visited = new Set<string>()
    while (queue.length > 0) {
      const depId = queue.shift()!
      if (visited.has(depId)) continue
      visited.add(depId)
      const cur = states.get(depId)
      if (cur === undefined) continue
      if (cur.status === 'pending') {
        const blocked: PhaseTaskItem = { ...cur, status: 'blocked', blockedBy: rootFailedId }
        states.set(depId, blocked)
        emitTaskRecord({ op: 'update', task: { id: depId, status: 'blocked', blockedBy: rootFailedId } })
        const spec = taskById.get(depId)!
        results.set(depId, {
          id: depId,
          title: spec.title,
          mode: spec.mode ?? 'subagent',
          status: 'blocked',
          filesChanged: [],
          verify: { cmd: spec.verify, passed: false, snippet: `blocked by ${rootFailedId}` },
          summary: `Blocked by upstream failure in "${rootFailedId}"`,
          error: `blocked by ${rootFailedId}`,
          replanTrigger: null,
        })
      }
      for (const childDep of dependentsByDep.get(depId) ?? []) {
        queue.push(childDep)
      }
    }
  }

  // Apply completed/failed inline tasks supplied by Executor.
  for (const inlineId of options.completedInlineIds ?? []) {
    const spec = taskById.get(inlineId)
    const cur = states.get(inlineId)
    if (spec === undefined || cur === undefined || (spec.mode ?? 'subagent') !== 'inline') continue
    if (cur.status !== 'completed') {
      const now = Date.now()
      const updated: PhaseTaskItem = { ...cur, status: 'completed', finishedAt: now, verifyPassed: true }
      states.set(inlineId, updated)
      emitTaskRecord({ op: 'update', task: { id: inlineId, status: 'completed', finishedAt: now, verifyPassed: true } })
      results.set(inlineId, {
        id: inlineId,
        title: spec.title,
        mode: 'inline',
        status: 'completed',
        filesChanged: [...spec.writes],
        verify: { cmd: spec.verify, passed: true, snippet: 'completed inline by executor' },
        summary: 'Completed inline by executor',
        error: null,
        replanTrigger: null,
      })
    }
  }
  for (const failed of options.failedInline ?? []) {
    const spec = taskById.get(failed.id)
    const cur = states.get(failed.id)
    if (spec === undefined || cur === undefined) continue
    const err = capText(failed.error, TASK_ERROR_MAX_CHARS) || 'inline step failed'
    const now = Date.now()
    states.set(failed.id, { ...cur, status: 'failed', finishedAt: now, error: err, verifyPassed: false })
    emitTaskRecord({ op: 'update', task: { id: failed.id, status: 'failed', finishedAt: now, error: err, verifyPassed: false } })
    results.set(failed.id, {
      id: failed.id,
      title: spec.title,
      mode: spec.mode ?? 'subagent',
      status: 'failed',
      filesChanged: [],
      verify: { cmd: spec.verify, passed: false, snippet: err },
      summary: err,
      error: err,
      replanTrigger: null,
    })
    cascadeBlock(failed.id)
  }

  interface ActiveRun {
    task: PlanTaskSpec
    activation: SubagentActivationLike
    childSessionId: string
    subagentName: string
    startController: AbortController
    gracefulTimeoutSent: boolean
    forceTimedOut: boolean
    abortedByPolicyOrParent: boolean
    timeoutTimer?: ReturnType<typeof setTimeout>
    graceTimer?: ReturnType<typeof setTimeout>
    graceAbortController?: AbortController
    unsubscribe?: () => void
    lastProgressEmit: number
    dirtyProgress: boolean
    bashCallIds: string[]
    capture: CapturedProgress
  }

  const activeRuns = new Map<string, ActiveRun>()
  interface Settlement { taskId: string, result?: SubagentResultLike, error?: unknown }
  const settledQueue: Settlement[] = []
  let wakeWaiter: (() => void) | undefined
  const wake = () => {
    const fn = wakeWaiter
    wakeWaiter = undefined
    fn?.()
  }

  let stopDispatching = signal.aborted
  let replanTriggered = false
  let cancelled = signal.aborted
  let disposedOnAbort = false

  const onParentAbort = () => {
    stopDispatching = true
    cancelled = true
    wake()
  }
  signal.addEventListener('abort', onParentAbort, { once: true })

  const hasConflictWithRunning = (candidate: PlanTaskSpec): boolean => {
    for (const run of activeRuns.values()) {
      for (const cw of candidate.writes) {
        for (const rw of run.task.writes) {
          if (pathsOverlap(cw, rw)) return true
        }
      }
      const runRes = new Set((run.task.sharedResources ?? []).map(r => r.trim()).filter(Boolean))
      for (const res of candidate.sharedResources ?? []) {
        if (runRes.has(res.trim())) return true
      }
    }
    return false
  }

  const nextReadySubagent = (): PlanTaskSpec | undefined => {
    for (const task of tasks) {
      if ((task.mode ?? 'subagent') === 'inline') continue
      const st = states.get(task.id)!
      if (st.status !== 'pending') continue
      const depsDone = task.dependsOn.every(dep => states.get(dep)?.status === 'completed')
      if (!depsDone) continue
      if (hasConflictWithRunning(task)) continue
      return task
    }
    return undefined
  }

  const disposeAllActive = async (markPolicyOrParent: boolean): Promise<void> => {
    const runs = [...activeRuns.values()]
    for (const run of runs) {
      if (markPolicyOrParent) run.abortedByPolicyOrParent = true
      if (run.timeoutTimer !== undefined) {
        clearTimeout(run.timeoutTimer)
        run.timeoutTimer = undefined
      }
      if (run.graceTimer !== undefined) {
        clearTimeout(run.graceTimer)
        run.graceTimer = undefined
      }
      run.graceAbortController?.abort()
      run.startController.abort()
    }
    await Promise.allSettled(runs.map(r => r.activation.dispose().catch(() => {})))
  }

  try {
    const cappedMax = Math.max(1, Math.min(8, Math.trunc(maxParallelTasks)))

    while (true) {
      if (signal.aborted && !disposedOnAbort) {
        stopDispatching = true
        cancelled = true
        disposedOnAbort = true
        await disposeAllActive(true)
      }

      // Dispatch ready subagent tasks up to effectiveConcurrency.
      let burstDispatches = 0
      while (!stopDispatching && !signal.aborted) {
        const cap = safeCapacityOf(subagents, parentAgent)
        const externalRunning = Math.max(0, cap.running - activeRuns.size)
        const effectiveConcurrency = Math.min(cappedMax, Math.max(1, cap.limit - externalRunning))
        if (activeRuns.size >= effectiveConcurrency) break

        const candidate = nextReadySubagent()
        if (candidate === undefined) break

        if (burstDispatches > 0 && staggerMs > 0) {
          await abortableDelay(staggerMs, signal)
          if (stopDispatching || signal.aborted) break
        }
        burstDispatches += 1

        const startedAt = Date.now()
        const cur = states.get(candidate.id)!
        states.set(candidate.id, { ...cur, status: 'running', startedAt })
        emitTaskRecord({ op: 'update', task: { id: candidate.id, status: 'running', startedAt } })

        const startController = new AbortController()
        const onAbortStart = () => startController.abort()
        signal.addEventListener('abort', onAbortStart, { once: true })

        let activation: SubagentActivationLike
        try {
          activation = await subagents.startActivation({
            provider: 'spawn',
            delivery: 'caller',
            label: `${candidate.id}: ${candidate.title}`,
            name: sanitizeSubagentName(candidate.id),
            prompt: [{ type: 'text', text: buildWorkerPrompt(candidate, planGoal, cwd, timelineTreeId) }],
            parent: parentAgent,
            signal: startController.signal,
            ...(executorOptions === undefined ? {} : { agentOptions: executorOptions }),
          })
        } catch (err: unknown) {
          signal.removeEventListener('abort', onAbortStart)
          const code = typeof err === 'object' && err !== null ? (err as { code?: unknown }).code : undefined
          if (code === 'ACTIVATION_LIMIT_REACHED' && activeRuns.size > 0) {
            states.set(candidate.id, { ...cur, status: 'pending', startedAt: undefined })
            emitTaskRecord({ op: 'update', task: { id: candidate.id, status: 'pending' } })
            break
          }
          const finishedAt = Date.now()
          const msg = capText(err instanceof Error ? err.message : String(err), TASK_ERROR_MAX_CHARS) || 'startActivation failed'
          const failedStatus: TaskStatus = signal.aborted ? 'cancelled' : 'failed'
          states.set(candidate.id, { ...cur, status: failedStatus, startedAt, finishedAt, durationMs: finishedAt - startedAt, error: msg, verifyPassed: false })
          emitTaskRecord({
            op: 'update',
            task: { id: candidate.id, status: failedStatus, startedAt, finishedAt, durationMs: finishedAt - startedAt, error: msg, verifyPassed: false },
          })
          results.set(candidate.id, {
            id: candidate.id,
            title: candidate.title,
            mode: candidate.mode ?? 'subagent',
            status: failedStatus,
            durationMs: finishedAt - startedAt,
            filesChanged: [],
            verify: { cmd: candidate.verify, passed: false, snippet: msg },
            summary: msg,
            error: msg,
            replanTrigger: null,
          })
          if (failedStatus === 'failed') {
            cascadeBlock(candidate.id)
            if (failurePolicy === 'fail-fast') {
              stopDispatching = true
              await disposeAllActive(true)
            }
          }
          continue
        }
        signal.removeEventListener('abort', onAbortStart)

        const childSessionId = String(activation.childId)
        const afterStart = states.get(candidate.id)!
        states.set(candidate.id, { ...afterStart, childSessionId })
        emitTaskRecord({ op: 'update', task: { id: candidate.id, childSessionId } })

        registerChild?.(childSessionId, { taskId: candidate.id, cwd, writes: candidate.writes })

        const run: ActiveRun = {
          task: candidate,
          activation,
          childSessionId,
          subagentName: activation.name || sanitizeSubagentName(candidate.id),
          startController,
          gracefulTimeoutSent: false,
          forceTimedOut: false,
          abortedByPolicyOrParent: false,
          lastProgressEmit: Date.now(),
          dirtyProgress: false,
          bashCallIds: [],
          capture: {
            assistantTexts: [],
            touchedFiles: new Set<string>(),
            recentTools: [],
          },
        }

        if (subscribeChildEvents !== undefined) {
          run.unsubscribe = subscribeChildEvents(childSessionId, (event) => {
            const st = states.get(candidate.id)
            if (st === undefined || st.status !== 'running') return
            const captured = captureFromEvent(event, run.capture)
            let changed = false
            let next = st
            if (event.type === 'tool/call') {
              if (captured.toolName === 'bash' && captured.callId !== undefined) {
                run.bashCallIds.push(captured.callId)
              }
              next = { ...next, toolCalls: next.toolCalls + 1, latestTool: captured.toolSummary }
              changed = true
            } else if (event.type === 'tool/result') {
              if (captured.isToolError) {
                next = { ...next, toolFailures: next.toolFailures + 1 }
                changed = true
              }
            } else if (event.type === 'assistant/message') {
              if (captured.reasoningBlocks > 0) {
                next = { ...next, reasoningBlocks: next.reasoningBlocks + captured.reasoningBlocks }
                changed = true
              }
            }
            if (!changed) return
            states.set(candidate.id, next)
            run.dirtyProgress = true
            const now = Date.now()
            if (now - run.lastProgressEmit >= progressThrottleMs) {
              run.lastProgressEmit = now
              run.dirtyProgress = false
              emitTaskRecord({
                op: 'update',
                task: {
                  id: candidate.id,
                  latestTool: next.latestTool,
                  toolCalls: next.toolCalls,
                  toolFailures: next.toolFailures,
                  reasoningBlocks: next.reasoningBlocks,
                },
              })
            }
          })
        }

        if (taskTimeoutMs > 0) {
          run.timeoutTimer = setTimeout(() => {
            if (!activeRuns.has(candidate.id) || run.abortedByPolicyOrParent || signal.aborted) return
            run.gracefulTimeoutSent = true
            if (typeof subagents.sendMessage === 'function' && graceMs > 0) {
              const noticeLine = `timeout: graceful stop requested (${formatDurationLabel(graceMs)} grace)`
              const st = states.get(candidate.id)
              if (st !== undefined && st.status === 'running') {
                states.set(candidate.id, { ...st, latestTool: noticeLine })
              }
              emitTaskRecord({ op: 'update', task: { id: candidate.id, latestTool: noticeLine } })

              const graceCtrl = new AbortController()
              run.graceAbortController = graceCtrl
              run.graceTimer = setTimeout(() => {
                if (!activeRuns.has(candidate.id) || run.abortedByPolicyOrParent || signal.aborted) return
                run.forceTimedOut = true
                graceCtrl.abort()
                void activation.dispose().catch(() => {})
              }, graceMs)

              const sendSignal = AbortSignal.any([signal, graceCtrl.signal])
              Promise.resolve()
                .then(() => subagents.sendMessage!(
                  parentAgent,
                  activation.childId,
                  [{ type: 'text', text: buildGracefulStopMessage(candidate, taskTimeoutMs, graceMs) }],
                  { signal: sendSignal },
                ))
                .catch(() => {
                  if (!activeRuns.has(candidate.id) || signal.aborted || run.abortedByPolicyOrParent || run.forceTimedOut) return
                  if (run.graceTimer !== undefined) {
                    clearTimeout(run.graceTimer)
                    run.graceTimer = undefined
                  }
                  run.forceTimedOut = true
                  void activation.dispose().catch(() => {})
                })
            } else {
              run.forceTimedOut = true
              void activation.dispose().catch(() => {})
            }
          }, taskTimeoutMs)
        }

        activeRuns.set(candidate.id, run)

        activation.result.then(
          (result) => {
            settledQueue.push({ taskId: candidate.id, result })
            wake()
          },
          (error) => {
            settledQueue.push({ taskId: candidate.id, error })
            wake()
          },
        )
      }

      if (activeRuns.size === 0 && settledQueue.length === 0) {
        break
      }

      if (settledQueue.length === 0) {
        await new Promise<void>((resolve) => {
          wakeWaiter = resolve
          if (settledQueue.length > 0 || (signal.aborted && !disposedOnAbort)) {
            wakeWaiter = undefined
            resolve()
          }
        })
      }

      while (settledQueue.length > 0) {
        const settled = settledQueue.shift()!
        const run = activeRuns.get(settled.taskId)
        if (run === undefined) continue
        activeRuns.delete(settled.taskId)
        if (run.timeoutTimer !== undefined) {
          clearTimeout(run.timeoutTimer)
          run.timeoutTimer = undefined
        }
        if (run.graceTimer !== undefined) {
          clearTimeout(run.graceTimer)
          run.graceTimer = undefined
        }
        run.graceAbortController?.abort()
        run.unsubscribe?.()
        unregisterChild?.(run.childSessionId)

        const finishedAt = Date.now()
        const curState = states.get(settled.taskId)!
        const baseState: PhaseTaskItem = {
          ...curState,
          finishedAt,
          durationMs: curState.startedAt !== undefined ? Math.max(0, finishedAt - curState.startedAt) : undefined,
        }

        // Pull fallback progress from session snapshot if live capture or output is sparse.
        if (readChildSnapshot !== undefined) {
          try {
            captureFromEvents(readChildSnapshot(run.childSessionId), run.capture)
          } catch {
            // best-effort snapshot capture
          }
        }
        const fallbackFiles = [...run.capture.touchedFiles].slice(0, MAX_CAPTURED_FILES)
        const primaryOutput = settled.result !== undefined ? outputText(settled.result.output) : ''
        const capturedText = buildCapturedText(primaryOutput, run.capture, baseState.toolCalls, baseState.latestTool)
        const resumable = run.childSessionId !== ''

        let nextItem: PhaseTaskItem
        let summary: TaskResultSummary
        if (settled.result !== undefined) {
          const built = buildResultFromWorker(
            run.task,
            baseState,
            settled.result,
            {
              subagentName: run.subagentName,
              resumable,
              gracefulTimeoutSent: run.gracefulTimeoutSent,
              forceTimedOut: run.forceTimedOut,
              aborted: run.abortedByPolicyOrParent || signal.aborted,
              taskTimeoutMs,
              graceMs,
              fallbackFiles,
              capturedText,
            },
          )
          nextItem = built.item
          summary = built.summary
        } else {
          const isTimeout = run.forceTimedOut || run.gracefulTimeoutSent
          const msg = isTimeout
            ? `timeout after ${baseState.durationMs ?? taskTimeoutMs}ms (forced after ${graceMs}ms grace)`
            : (run.abortedByPolicyOrParent || signal.aborted)
              ? 'cancelled'
              : capText(settled.error instanceof Error ? settled.error.message : String(settled.error), TASK_ERROR_MAX_CHARS) || 'worker failed'
          const st: TaskStatus = (run.abortedByPolicyOrParent || signal.aborted) && !isTimeout ? 'cancelled' : 'failed'
          nextItem = { ...baseState, status: st, error: msg, verifyPassed: false }
          summary = {
            id: run.task.id,
            title: run.task.title,
            mode: run.task.mode ?? 'subagent',
            status: st,
            durationMs: baseState.durationMs,
            childSessionId: run.childSessionId,
            ...(run.subagentName === '' ? {} : { subagentName: run.subagentName }),
            ...(resumable ? { resumable: true } : {}),
            ...(isTimeout ? { timeoutPhase: 'forced' as const } : {}),
            ...(capturedText !== '' ? { partialContent: capturedText } : {}),
            filesChanged: fallbackFiles,
            verify: { cmd: run.task.verify, passed: false, snippet: msg },
            summary: capText(capturedText, TASK_SUMMARY_MAX_CHARS) || msg,
            error: msg,
            replanTrigger: null,
          }
        }

        states.set(settled.taskId, nextItem)
        results.set(settled.taskId, summary)
        emitTaskRecord({
          op: 'update',
          task: {
            id: settled.taskId,
            status: nextItem.status,
            finishedAt: nextItem.finishedAt,
            durationMs: nextItem.durationMs,
            latestTool: nextItem.latestTool,
            toolCalls: nextItem.toolCalls,
            toolFailures: nextItem.toolFailures,
            reasoningBlocks: nextItem.reasoningBlocks,
            error: nextItem.error,
            verifyPassed: nextItem.verifyPassed,
          },
        })

        if (summary.replanTrigger !== null) {
          replanTriggered = true
          stopDispatching = true
          if (failurePolicy === 'fail-fast') {
            await disposeAllActive(true)
          }
        }
        if (nextItem.status === 'failed' || nextItem.status === 'blocked') {
          cascadeBlock(settled.taskId)
          if (failurePolicy === 'fail-fast') {
            stopDispatching = true
            await disposeAllActive(true)
          }
        }
      }
    }
  } finally {
    signal.removeEventListener('abort', onParentAbort)
  }

  const taskItems = tasks.map(t => states.get(t.id)!)
  const orderedResults: TaskResultSummary[] = []
  for (const t of tasks) {
    const r = results.get(t.id)
    if (r !== undefined) orderedResults.push(r)
  }
  const pendingInlineTasks = tasks
    .filter(t => (t.mode ?? 'subagent') === 'inline' && states.get(t.id)?.status === 'pending')
    .map(t => ({
      id: t.id,
      title: t.title,
      instruction: t.instruction,
      verify: t.verify,
      dependsOn: [...t.dependsOn],
    }))

  const counts: Record<TaskStatus, number> = {
    pending: 0,
    running: 0,
    completed: 0,
    failed: 0,
    blocked: 0,
    cancelled: 0,
  }
  for (const item of taskItems) {
    counts[item.status] += 1
  }

  return {
    results: orderedResults,
    taskItems,
    pendingInlineTasks,
    counts,
    replanTriggered,
    cancelled,
  }
}
