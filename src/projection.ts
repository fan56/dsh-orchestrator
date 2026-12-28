/**
 * Pure fold of the `orchestrator` projection. No runtime dsh imports so the
 * unit tests (`src/test/`) run against the compiled output with `node --test`.
 */
import { z } from 'zod'
import type { ZodType } from 'zod'
import type { SessionEvent, SessionHeader, SessionLogOffset } from '@deepseek-ai/dsh-session'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'
import { pluginRecordOf } from '@deepseek-ai/dsh-session-store'
import { ASK_RECORD, PHASE_LOG_CAP, PHASE_RECORD, PHASE_REPLIES_CAP, REPLY_MAX_CHARS, ROLE_RECORD, TASK_RECORD, THOUGHT_MAX_CHARS, TOOL_CONTENT_MAX_CHARS } from './types.js'
import type {
  AskRecordPayload, OrchestratorView, PhaseAskBatch, PhaseAskItem, PhaseCardSnapshot, PhaseLogEntry, PhaseReply, PhaseSealEvent,
  PhaseTaskItem, PhaseTodoItem, PhaseToolCall, PlanTaskSpec, Role, RoleActivity, RoleEvent, RoleSelection, RoleUnitState,
  TaskRecordPayload, TaskResultSummary,
} from './types.js'
import {
  foldTimelinePluginRecord,
  measureTimelineTree,
  sameTimelineSnapshot,
  TIMELINE_RECORD_PREFIX,
  timelineToTodos,
} from './timeline-fold.js'

const ROLE_REASONS = ['activate', 'off', 'handoff', 'review', 'progress', 'tool-failures', 'user', 'model-changed', 'done'] as const

const selectionSchema = z.object({
  provider: z.string(),
  model: z.string(),
  reasoningEffort: z.string().optional(),
})

/** One activity counter set; every field starts at zero. */
const activitySchema = z.object({
  toolCalls: z.number().int().nonnegative(),
  toolFailures: z.number().int().nonnegative(),
  reasoningBlocks: z.number().int().nonnegative(),
  byTool: z.record(z.string(), z.number().int().nonnegative()),
})

const phaseToolCallSchema = z.object({
  callId: z.string(),
  name: z.string(),
  content: z.string(),
  status: z.enum(['running', 'done', 'error']),
})

const phaseAskItemSchema = z.object({
  id: z.string(),
  question: z.string(),
  answer: z.string().nullable(),
  status: z.enum(['pending', 'answered', 'cancelled', 'error']),
})

const phaseAskBatchSchema = z.object({
  callId: z.string(),
  items: z.array(phaseAskItemSchema),
})

const phaseTodoItemSchema = z.object({
  no: z.number().int().positive(),
  text: z.string(),
  status: z.enum(['pending', 'in_progress', 'completed']),
})

const timelineTaskStatusSchema = z.enum(['pending', 'active', 'paused', 'blocked', 'done', 'retired'])
const timelinePrioritySchema = z.enum(['P0', 'P1', 'P2', 'P3']).nullable()

const phaseTimelineTaskSchema = z.object({
  id: z.string(),
  parent: z.string().nullable(),
  title: z.string(),
  kind: z.enum(['group', 'leaf']),
  status: timelineTaskStatusSchema,
  progress: z.number().min(0).max(1),
  done: z.tuple([z.number().nonnegative(), z.number().positive()]).optional(),
  weight: z.number().positive(),
  priority: timelinePrioritySchema.optional(),
  note: z.string().optional(),
})

const phaseTimelineSnapshotSchema = z.object({
  treeId: z.string(),
  title: z.string(),
  progress: z.number().min(0).max(1),
  status: timelineTaskStatusSchema,
  counts: z.object({
    done: z.number().int().nonnegative(),
    active: z.number().int().nonnegative(),
    pending: z.number().int().nonnegative(),
    blocked: z.number().int().nonnegative(),
    paused: z.number().int().nonnegative(),
    total: z.number().int().nonnegative(),
  }),
  tasks: z.array(phaseTimelineTaskSchema),
})

const timelineTreeTaskSummarySchema = z.object({
  id: z.string(),
  parent: z.string().nullable(),
  title: z.string(),
  status: timelineTaskStatusSchema,
  done: z.tuple([z.number().nonnegative(), z.number().positive()]),
  timeShare: z.number().positive(),
  priority: timelinePrioritySchema,
  note: z.string(),
})

const timelineTreeSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  tasks: z.array(timelineTreeTaskSummarySchema),
})

const phaseReplySchema = z.object({
  seq: z.number(),
  text: z.string(),
  time: z.number().optional(),
  round: z.number().int().positive().optional(),
})

const taskStatusSchema = z.enum(['pending', 'running', 'completed', 'failed', 'blocked', 'cancelled'])

const planTaskSpecSchema = z.object({
  id: z.string(),
  dependsOn: z.array(z.string()),
  writes: z.array(z.string()),
  sharedResources: z.array(z.string()).optional(),
  title: z.string(),
  instruction: z.string(),
  verify: z.string(),
  mode: z.enum(['subagent', 'inline']).optional(),
})

const phaseTaskItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  dependsOn: z.array(z.string()),
  mode: z.enum(['subagent', 'inline']),
  status: taskStatusSchema,
  childSessionId: z.string().optional(),
  startedAt: z.number().optional(),
  finishedAt: z.number().optional(),
  durationMs: z.number().optional(),
  latestTool: z.string().optional(),
  toolCalls: z.number().int().nonnegative(),
  toolFailures: z.number().int().nonnegative(),
  reasoningBlocks: z.number().int().nonnegative(),
  blockedBy: z.string().optional(),
  error: z.string().optional(),
  verifyPassed: z.boolean().optional(),
})

const taskResultSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  mode: z.enum(['subagent', 'inline']),
  status: taskStatusSchema,
  stopReason: z.string().optional(),
  durationMs: z.number().optional(),
  childSessionId: z.string().optional(),
  filesChanged: z.array(z.string()),
  verify: z.object({
    cmd: z.string(),
    passed: z.boolean(),
    snippet: z.string(),
  }),
  summary: z.string(),
  error: z.string().nullable(),
  replanTrigger: z.string().nullable(),
  structuredFallback: z.boolean().optional(),
})

export const taskRecordSchema = z.union([
  z.object({
    op: z.literal('init'),
    tasks: z.array(phaseTaskItemSchema),
  }),
  z.object({
    op: z.literal('update'),
    task: phaseTaskItemSchema.partial().extend({ id: z.string() }),
  }),
])

export const phaseCardSchema = z.object({
  openSeq: z.number(),
  role: z.enum(['planner', 'executor']),
  startedAt: z.number(),
  latestTool: phaseToolCallSchema.nullable(),
  asks: z.array(phaseAskBatchSchema),
  todos: z.array(phaseTodoItemSchema),
  replies: z.array(phaseReplySchema),
  thoughts: z.array(phaseReplySchema).optional(),
  tasks: z.array(phaseTaskItemSchema).optional(),
  timeline: phaseTimelineSnapshotSchema.optional(),
})

const phaseLogEntrySchema = z.object({
  openSeq: z.number(),
  role: z.enum(['planner', 'executor']),
  openReason: z.enum(ROLE_REASONS),
  closedReason: z.enum([...ROLE_REASONS, 'direct'] as const),
  reviewRound: z.number().int().nonnegative(),
  startedAt: z.number(),
  closedAt: z.number(),
  model: selectionSchema.nullable().optional(),
  phase: activitySchema.optional(),
  phaseSteps: z.number().int().nonnegative().optional(),
  replies: z.array(phaseReplySchema),
  thoughts: z.array(phaseReplySchema).optional(),
  summary: z.string().optional(),
})

export const phaseSealEventSchema = z.object({
  openSeq: z.number(),
  card: phaseCardSchema,
})

/** Wire schema of an `plugin:dsh-orchestrator/ask` payload (owner-validated on restore). */
export const askRecordSchema = z.object({
  callId: z.string(),
  status: z.enum(['pending', 'answered', 'cancelled', 'error']),
  questions: z.array(z.object({ id: z.string(), question: z.string() })).optional(),
  answers: z.record(z.string(), z.string()).optional(),
})

/** An empty activity set (a fresh user turn). */
export function emptyActivity(): RoleActivity {
  return { toolCalls: 0, toolFailures: 0, reasoningBlocks: 0, byTool: {} }
}

/** The raw object schema; the exported views cast it to a narrower type. */
const roleUnitStateObject = z.object({
  role: z.enum(['planner', 'executor']).nullable(),
  reason: z.enum(ROLE_REASONS),
  plan: z.string().nullable(),
  planTruncated: z.boolean().optional(),
  notes: z.string().nullable(),
  reviewRound: z.number().int().nonnegative(),
  prev: z.enum(['planner', 'executor']).nullable(),
  selection: selectionSchema.nullable(),
  restore: selectionSchema.nullable(),
  consecutiveFailures: z.number().int().nonnegative(),
  executorSteps: z.number().int().nonnegative(),
  turnSteps: z.number().int().nonnegative(),
  bashCallIds: z.array(z.string()),
  lastStepText: z.string(),
  lastStepAsked: z.boolean(),
  switches: z.number().int().nonnegative(),
  activity: activitySchema,
  phase: activitySchema,
  activeCard: phaseCardSchema.nullable(),
  sessionActivity: activitySchema,
  sessionSteps: z.number().int().nonnegative(),
  sessionTodos: z.array(phaseTodoItemSchema),
  timelineTrees: z.record(z.string(), timelineTreeSummarySchema).default({}),
  timelineActiveTreeId: z.string().nullable().default(null),
  timelinePlanTreeId: z.string().nullable().default(null),
  timelinePreparedImport: z.object({
    callId: z.string(),
    tree: timelineTreeSummarySchema,
  }).nullable().optional(),
  timeline: phaseTimelineSnapshotSchema.nullable().default(null),
  running: z.boolean(),
  tasks: z.array(planTaskSpecSchema),
  parallelizable: z.boolean(),
  taskItems: z.array(phaseTaskItemSchema),
  lastTaskResults: z.array(taskResultSummarySchema),
  phaseLog: z.array(phaseLogEntrySchema),
  history: z.array(z.object({
    role: z.enum(['planner', 'executor']).nullable(),
    reason: z.enum(ROLE_REASONS),
    at: z.number(),
  })),
})

/** Wire schema of the projection state (checkpoint validation). */
export const roleUnitStateSchema = roleUnitStateObject as unknown as ZodType<RoleUnitState>

/** Errors that are the user's or the harness's decision, not an executor failure. */
const NON_FAILURE_ERRORS: ReadonlySet<string> = new Set([
  'UserQuestionError',
  'ApprovalError',
  'FS_SANDBOX_DENIED',
  'ASK_CANCELLED',
  'ABORTED',
  'ABORTED_BEFORE_DISPATCH',
  'TOOL_OUTCOME_UNKNOWN',
  'TOOL_NOT_STARTED',
  'CANCELLED',
  'AbortError',
])

/** Both bash exit-code texts the tools emit for a non-zero exit. */
const EXIT_TEXT = /\[(?:exit code|Command finished with exit code):?\s*(-?\d+)\]/g

/** True when the model selects `left` and `right` as the same route + effort. */
export function sameSelection(left: RoleSelection | null | undefined, right: RoleSelection | null | undefined): boolean {
  if (left === undefined || right === undefined) return left === right
  if (left === null || right === null) return left === right
  return left.provider === right.provider
    && left.model === right.model
    && (left.reasoningEffort ?? '') === (right.reasoningEffort ?? '')
}

/** Text of a tool result, for exit-code matching. */
function resultText(content: unknown): string {
  if (!Array.isArray(content)) return ''
  let text = ''
  for (const block of content) {
    if (typeof block === 'object' && block !== null && (block as { type?: unknown }).type === 'text') {
      text += `${(block as { text?: unknown }).text ?? ''}\n`
    }
  }
  return text
}

/**
 * Whether a `tool/result` event counts as an executor failure: `isError`
 * outside the non-failure set, or a bash result whose text carries a non-zero
 * exit code. Pruner replacement ops are ignored (only `append` counts).
 */
export function isExecutorFailure(event: SessionEvent & { type: 'tool/result' }, bashCallIds: readonly string[]): boolean {
  if (event.surfaceOp !== 'append') return false
  const { message, error } = event.data
  if (message.isError === true) {
    if (error !== undefined && (NON_FAILURE_ERRORS.has(error.name) || NON_FAILURE_ERRORS.has(error.code))) return false
    return true
  }
  if (!bashCallIds.includes(message.source.callId)) return false
  // Only the LAST marker counts: bash appends `[exit code: N]` as a trailer, and
  // a command whose output merely quotes such a marker must not count as failed.
  const matches = [...resultText(message.content).matchAll(EXIT_TEXT)]
  const last = matches.at(-1)
  return last !== undefined && Number(last[1]) !== 0
}

/**
 * Whether an event is a fresh outcome rather than a pruner/compaction
 * replacement. `tool/call` and `tool/result` carry the surface op as a
 * string; `assistant/message` does too, but a call event appends to the log
 * without an explicit op, so an absent op counts as an append.
 */
export function isAppendOp(event: SessionEvent): boolean {
  const op: unknown = event.surfaceOp
  if (op === undefined || op === null) return true
  if (op === 'append') return true
  return typeof op === 'string' && op === 'append'
}

/** `type === 'reasoning'` blocks inside an `assistant/message` payload. */
export function reasoningBlocksOf(event: SessionEvent & { type: 'assistant/message' }): number {
  const content: unknown = (event.data as { message?: { content?: unknown } } | undefined)?.message?.content
  if (!Array.isArray(content)) return 0
  let count = 0
  for (const block of content) {
    if (typeof block === 'object' && block !== null && (block as { type?: unknown }).type === 'reasoning') count += 1
  }
  return count
}

/** `type === 'text'` blocks inside an `assistant/message` payload, joined and trimmed. */
export function assistantTextOf(event: SessionEvent & { type: 'assistant/message' }): string {
  const content: unknown = (event.data as { message?: { content?: unknown } } | undefined)?.message?.content
  if (!Array.isArray(content)) return ''
  const parts: string[] = []
  for (const block of content) {
    if (typeof block === 'object' && block !== null && (block as { type?: unknown }).type === 'text') {
      const text = (block as { text?: unknown }).text
      if (typeof text === 'string' && text.trim() !== '') parts.push(text.trim())
    }
  }
  return parts.join('\n\n')
}

/** `type === 'reasoning'` blocks inside an `assistant/message` payload, joined and trimmed. */
export function assistantReasoningOf(event: SessionEvent & { type: 'assistant/message' }): string {
  const content: unknown = (event.data as { message?: { content?: unknown } } | undefined)?.message?.content
  if (!Array.isArray(content)) return ''
  const parts: string[] = []
  for (const block of content) {
    if (typeof block === 'object' && block !== null && (block as { type?: unknown }).type === 'reasoning') {
      const text = (block as { text?: unknown }).text
      if (typeof text === 'string' && text.trim() !== '') parts.push(text.trim())
    }
  }
  return parts.join('\n\n')
}

/** Collapse newlines/spaces and cap to a clean single-line summary. */
function capSingleLine(raw: unknown, limit = TOOL_CONTENT_MAX_CHARS): string {
  if (typeof raw !== 'string') return ''
  const oneLine = raw.replace(/\s+/g, ' ').trim()
  if (oneLine.length <= limit) return oneLine
  return `${oneLine.slice(0, limit - 1)}…`
}

/** Cap a reply to `limit`, leaving a visible truncation marker. */
function capReplyText(raw: string, limit = REPLY_MAX_CHARS): string {
  const trimmed = raw.trim()
  if (trimmed.length <= limit) return trimmed
  return `${trimmed.slice(0, limit - 1)}…`
}

/**
 * Fit the replies list after an append. The newest entry is stored as-is —
 * the answer the user is currently reading must not be silently truncated.
 * Any entry that is demoted (a newer reply arrived) is capped to
 * `REPLY_MAX_CHARS` at that moment, and the entry count stays within
 * `PHASE_REPLIES_CAP`.
 */
function fitReplies(replies: PhaseReply[]): PhaseReply[] {
  return replies
    .map((reply, index) => (index === replies.length - 1
      ? reply
      : (reply.text.length > REPLY_MAX_CHARS ? { ...reply, text: capReplyText(reply.text) } : reply)))
    .slice(-PHASE_REPLIES_CAP)
}

function parseJsonObject(raw: unknown): Record<string, unknown> | undefined {
  if (typeof raw !== 'string') return undefined
  try {
    const parsed: unknown = JSON.parse(raw)
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : undefined
  } catch {
    return undefined
  }
}

/** Parse numbered `## Steps` items out of a plan markdown document. */
export function planTodosOf(plan: string | null): PhaseTodoItem[] {
  if (typeof plan !== 'string' || plan === '') return []
  const out: PhaseTodoItem[] = []
  let inSteps = false
  let fenced = false
  for (const line of plan.split('\n')) {
    if (/^\s*(?:```|~~~)/.test(line)) { fenced = !fenced; continue }
    if (fenced) continue
    if (/^#{2,3}\s+(?:steps\b|.*步骤)/i.test(line)) { inSteps = true; continue }
    if (inSteps && /^#{2,3}\s/.test(line)) { inSteps = false; continue }
    if (!inSteps) continue
    const match = /^(\d+)[.)]\s+(.+)$/.exec(line)
    // Renumber in document order rather than trusting the plan's own numbers:
    // planners do write `0.` or gapped lists, and `no` must stay positive and
    // unique for the todo schema (and for the client's list keys).
    if (match) out.push({ no: out.length + 1, text: match[2].trim(), status: 'pending' })
  }
  return out
}

/** Produce a compact single-line summary of one tool call's arguments. */
export function summarizeToolCall(name: string, argsRaw: string): string {
  const obj = parseJsonObject(argsRaw)
  if (obj === undefined) return capSingleLine(argsRaw)
  const str = (key: string): string | undefined => {
    const v = obj[key]
    return typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined
  }
  if (name === 'ask_user_question' && Array.isArray(obj.questions)) {
    const first = obj.questions[0] as { question?: unknown } | undefined
    const q = typeof first?.question === 'string' ? first.question : ''
    return capSingleLine(`${obj.questions.length} ${obj.questions.length === 1 ? 'question' : 'questions'}${q === '' ? '' : `: ${q}`}`)
  }
  if (name === 'todo_write' && Array.isArray(obj.todos)) {
    const active = obj.todos.find((t): t is { content?: unknown, status?: unknown } =>
      typeof t === 'object' && t !== null && (t as { status?: unknown }).status === 'in_progress')
    const label = typeof active?.content === 'string' ? active.content : ''
    return capSingleLine(`${obj.todos.length} todos${label === '' ? '' : ` · ${label}`}`)
  }
  if (name === 'timeline_tree') {
    const action = str('action') ?? 'tree'
    const label = str('title') ?? str('id') ?? ''
    return capSingleLine(`${action}${label === '' ? '' : ` · ${label}`}`)
  }
  if (name === 'timeline_tasks' && Array.isArray(obj.tasks)) {
    const first = obj.tasks[0] as { id?: unknown, status?: unknown, title?: unknown } | undefined
    const label = typeof first?.title === 'string' && first.title.trim() !== ''
      ? first.title.trim()
      : (typeof first?.id === 'string' ? first.id : '')
    const st = typeof first?.status === 'string' ? `=${first.status}` : ''
    return capSingleLine(`${obj.tasks.length} task${obj.tasks.length === 1 ? '' : 's'}${label === '' ? '' : ` · ${label}${st}`}`)
  }
  if (name === 'timeline_pull') {
    const tree = str('tree')
    return capSingleLine(tree === undefined ? 'check remaining work' : `pull · ${tree}`)
  }
  if (name === 'timeline_read') {
    const target = str('task') ?? str('annotation') ?? str('report') ?? str('status') ?? str('tree')
    return capSingleLine(target === undefined ? 'read plan' : `read · ${target}`)
  }
  if (name === 'timeline_reply') {
    const id = str('id') ?? ''
    const text = str('text') ?? ''
    return capSingleLine(id === '' ? text : `${id}: ${text}`)
  }
  if (name === 'orchestrator_handoff') {
    const plan = str('plan') ?? ''
    const heading = plan.split('\n').find(line => /^#\s+\S/.test(line)) ?? plan
    const notes = str('notes')
    return capSingleLine(notes === undefined ? heading : `${heading} (${notes})`)
  }
  for (const key of ['command', 'CommandLine', 'file_path', 'Path', 'path', 'pattern', 'query', 'url', 'subcommands', 'name']) {
    const value = str(key)
    if (value !== undefined) return capSingleLine(value)
  }
  if (Array.isArray(obj.argv) && obj.argv.every(x => typeof x === 'string')) {
    return capSingleLine(obj.argv.join(' '))
  }
  for (const value of Object.values(obj)) {
    if (typeof value === 'string' && value.trim() !== '') return capSingleLine(value)
  }
  return capSingleLine(argsRaw)
}

function parseTodoItems(raw: unknown): PhaseTodoItem[] | null {
  if (!Array.isArray(raw)) return null
  const out: PhaseTodoItem[] = []
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) return null
    const content = (item as { content?: unknown }).content
    const status = (item as { status?: unknown }).status
    if (typeof content !== 'string') return null
    if (status !== 'pending' && status !== 'in_progress' && status !== 'completed') return null
    out.push({ no: out.length + 1, text: content, status })
  }
  return out
}

function parseAskQuestions(argsRaw: string): PhaseAskItem[] | null {
  const obj = parseJsonObject(argsRaw)
  if (obj === undefined || !Array.isArray(obj.questions) || obj.questions.length === 0) return null
  const items: PhaseAskItem[] = []
  for (const q of obj.questions) {
    if (typeof q !== 'object' || q === null) continue
    const id = (q as { id?: unknown }).id
    const question = (q as { question?: unknown }).question
    if (typeof id !== 'string' || typeof question !== 'string') continue
    items.push({ id, question, answer: null, status: 'pending' })
  }
  return items.length > 0 ? items : null
}

function answerMapOf(raw: unknown): Map<string, string> | null {
  if (!Array.isArray(raw)) return null
  const map = new Map<string, string>()
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null) continue
    const id = (entry as { id?: unknown }).id
    const selected = (entry as { selected?: unknown }).selected
    const custom = (entry as { custom?: unknown }).custom
    if (typeof id !== 'string') continue
    const customText = typeof custom === 'string' && custom.trim() !== '' ? custom.trim() : ''
    const selectedList = Array.isArray(selected) ? selected.filter((s): s is string => typeof s === 'string' && s.trim() !== '') : []
    const text = customText !== '' ? customText : selectedList.join(', ')
    map.set(id, text)
  }
  return map
}

function applyAnswersToBatch(batch: PhaseAskBatch, answers: Map<string, string>): PhaseAskBatch {
  return {
    ...batch,
    items: batch.items.map((item) => {
      const val = answers.get(item.id)
      if (val === undefined) return item
      return {
        ...item,
        answer: val === '' ? null : val,
        status: val === '' ? 'cancelled' : 'answered',
      }
    }),
  }
}

function activateFirstPendingTodo(todos: PhaseTodoItem[]): PhaseTodoItem[] {
  if (todos.length === 0 || !todos.every(t => t.status === 'pending')) return todos
  return todos.map((item, idx) => (idx === 0 ? { ...item, status: 'in_progress' } : item))
}

function sameTodos(left: readonly PhaseTodoItem[], right: readonly PhaseTodoItem[]): boolean {
  if (left.length !== right.length) return false
  for (let i = 0; i < left.length; i++) {
    const a = left[i], b = right[i]
    if (!a || !b || a.no !== b.no || a.text !== b.text || a.status !== b.status) return false
  }
  return true
}

/** Build initial PhaseTaskItem rows from PlanTaskSpec definitions. */
export function planTaskItemsOf(tasks: readonly PlanTaskSpec[]): PhaseTaskItem[] {
  return tasks.map(t => ({
    id: t.id,
    title: t.title,
    dependsOn: [...t.dependsOn],
    mode: t.mode ?? 'subagent',
    status: 'pending',
    toolCalls: 0,
    toolFailures: 0,
    reasoningBlocks: 0,
  }))
}

/** Project PhaseTaskItem rows onto standard PhaseTodoItem rows for host Todo / Guard 2 parity. */
export function taskItemsToTodos(items: readonly PhaseTaskItem[]): PhaseTodoItem[] {
  return items.map((item, idx) => ({
    no: idx + 1,
    text: `${item.id}: ${item.title}`,
    status: item.status === 'completed'
      ? 'completed'
      : item.status === 'running'
        ? 'in_progress'
        : 'pending',
  }))
}

/** Settle any still-running tasks to cancelled when a turn/phase terminates early. */
export function settleRunningTasks(items: readonly PhaseTaskItem[]): PhaseTaskItem[] {
  let changed = false
  const next = items.map((item) => {
    if (item.status !== 'running') return item
    changed = true
    return { ...item, status: 'cancelled' as const, error: item.error ?? 'interrupted' }
  })
  return changed ? next : (items as PhaseTaskItem[])
}

function sameTaskItems(left: readonly PhaseTaskItem[] | undefined, right: readonly PhaseTaskItem[] | undefined): boolean {
  const l = left ?? []
  const r = right ?? []
  if (l.length !== r.length) return false
  for (let i = 0; i < l.length; i++) {
    const a = l[i]!, b = r[i]!
    if (a.id !== b.id
      || a.title !== b.title
      || a.mode !== b.mode
      || a.status !== b.status
      || a.childSessionId !== b.childSessionId
      || a.startedAt !== b.startedAt
      || a.finishedAt !== b.finishedAt
      || a.durationMs !== b.durationMs
      || a.latestTool !== b.latestTool
      || a.toolCalls !== b.toolCalls
      || a.toolFailures !== b.toolFailures
      || a.reasoningBlocks !== b.reasoningBlocks
      || a.blockedBy !== b.blockedBy
      || a.error !== b.error
      || a.verifyPassed !== b.verifyPassed
      || a.dependsOn.length !== b.dependsOn.length
      || a.dependsOn.some((d, idx) => d !== b.dependsOn[idx])) {
      return false
    }
  }
  return true
}

function samePlanTasks(left: readonly PlanTaskSpec[], right: readonly PlanTaskSpec[]): boolean {
  if (left.length !== right.length) return false
  for (let i = 0; i < left.length; i++) {
    const a = left[i]!, b = right[i]!
    if (a.id !== b.id || a.title !== b.title || a.mode !== b.mode || a.verify !== b.verify || a.instruction !== b.instruction) return false
    if (a.dependsOn.length !== b.dependsOn.length || a.dependsOn.some((d, idx) => d !== b.dependsOn[idx])) return false
    if (a.writes.length !== b.writes.length || a.writes.some((w, idx) => w !== b.writes[idx])) return false
  }
  return true
}

function sameTaskResults(left: readonly TaskResultSummary[], right: readonly TaskResultSummary[]): boolean {
  if (left.length !== right.length) return false
  for (let i = 0; i < left.length; i++) {
    const a = left[i]!, b = right[i]!
    if (a.id !== b.id || a.status !== b.status || a.stopReason !== b.stopReason || a.summary !== b.summary || a.error !== b.error || a.verify.passed !== b.verify.passed) {
      return false
    }
  }
  return true
}

function appendPhaseLog(log: PhaseLogEntry[], entry: PhaseLogEntry): PhaseLogEntry[] {
  const withoutDup = log.some(existing => existing.openSeq === entry.openSeq)
    ? log.map(existing => (existing.openSeq === entry.openSeq ? entry : existing))
    : [...log, entry]
  return withoutDup.slice(-PHASE_LOG_CAP)
}

function samePhaseLog(left: PhaseLogEntry[], right: PhaseLogEntry[]): boolean {
  if (left === right) return true
  if (left.length !== right.length) return false
  for (let i = 0; i < left.length; i++) {
    const a = left[i], b = right[i]
    if (!a || !b) return false
    if (a.openSeq !== b.openSeq
      || a.role !== b.role
      || a.openReason !== b.openReason
      || a.closedReason !== b.closedReason
      || a.reviewRound !== b.reviewRound
      || a.startedAt !== b.startedAt
      || a.closedAt !== b.closedAt
      || a.phaseSteps !== b.phaseSteps
      || a.summary !== b.summary
      || !sameSelection(a.model ?? null, b.model ?? null)
      || a.replies.length !== b.replies.length) return false
    if ((a.phase === undefined) !== (b.phase === undefined)) return false
    if (a.phase !== undefined && b.phase !== undefined && !sameActivity(a.phase, b.phase)) return false
    const aThoughts = a.thoughts ?? []
    const bThoughts = b.thoughts ?? []
    if (aThoughts.length !== bThoughts.length) return false
    for (let j = 0; j < aThoughts.length; j++) {
      const ta = aThoughts[j], tb = bThoughts[j]
      if (!ta || !tb || ta.seq !== tb.seq || ta.text !== tb.text || ta.time !== tb.time || ta.round !== tb.round) return false
    }
    for (let j = 0; j < a.replies.length; j++) {
      const ra = a.replies[j], rb = b.replies[j]
      if (!ra || !rb || ra.seq !== rb.seq || ra.text !== rb.text || ra.time !== rb.time || ra.round !== rb.round) return false
    }
  }
  return true
}

function sameCard(left: PhaseCardSnapshot | null, right: PhaseCardSnapshot | null): boolean {
  if (left === right) return true
  if (left === null || right === null) return false
  if (left.openSeq !== right.openSeq || left.role !== right.role || left.startedAt !== right.startedAt) return false
  if ((left.latestTool === null) !== (right.latestTool === null)) return false
  if (left.latestTool !== null && right.latestTool !== null) {
    if (left.latestTool.callId !== right.latestTool.callId
      || left.latestTool.name !== right.latestTool.name
      || left.latestTool.content !== right.latestTool.content
      || left.latestTool.status !== right.latestTool.status) return false
  }
  if (!sameTodos(left.todos, right.todos)
    || !sameTaskItems(left.tasks, right.tasks)
    || !sameTimelineSnapshot(left.timeline, right.timeline)
    || left.asks.length !== right.asks.length
    || left.replies.length !== right.replies.length) return false
  for (let i = 0; i < left.asks.length; i++) {
    const a = left.asks[i], b = right.asks[i]
    if (!a || !b || a.callId !== b.callId || a.items.length !== b.items.length) return false
    for (let j = 0; j < a.items.length; j++) {
      const ia = a.items[j], ib = b.items[j]
      if (!ia || !ib || ia.id !== ib.id || ia.status !== ib.status || ia.answer !== ib.answer) return false
    }
  }
  const leftThoughts = left.thoughts ?? []
  const rightThoughts = right.thoughts ?? []
  if (leftThoughts.length !== rightThoughts.length) return false
  for (let i = 0; i < leftThoughts.length; i++) {
    const a = leftThoughts[i], b = rightThoughts[i]
    if (!a || !b || a.seq !== b.seq || a.text !== b.text || a.time !== b.time || a.round !== b.round) return false
  }
  for (let i = 0; i < left.replies.length; i++) {
    const a = left.replies[i], b = right.replies[i]
    if (!a || !b || a.seq !== b.seq || a.text !== b.text || a.time !== b.time || a.round !== b.round) return false
  }
  return true
}

/** Next activity after one tool call: total and per-name. */
export function addToolCall(activity: RoleActivity, name: string): RoleActivity {
  const key = name === '' ? 'unknown' : name
  return {
    ...activity,
    toolCalls: activity.toolCalls + 1,
    byTool: { ...activity.byTool, [key]: (activity.byTool[key] ?? 0) + 1 },
  }
}

/** Next `reviewRound` for a handoff from `state`: +1 once a plan already exists. */
export function nextReviewRound(state: RoleUnitState): number {
  return state.plan !== null ? state.reviewRound + 1 : 0
}

/**
 * Wire schema of the client view: the state without the host-only
 * `bashCallIds`. Registered as the definition's `wire.viewSchema`, so a payload
 * that drifts from the dock's contract fails on the host rather than rendering
 * an empty bar.
 */
export const orchestratorViewSchema = roleUnitStateObject.omit({
  bashCallIds: true,
  lastStepText: true,
  lastStepAsked: true,
  timelinePreparedImport: true,
}) as unknown as ZodType<OrchestratorView>

/**
 * Memoized `state → view`. The registry compares consecutive views with
 * `Object.is`, so an object-valued view must reuse its reference while the
 * content the client can see is unchanged. A new state object is not a new
 * view: `tool/call` only appends to the host-only `bashCallIds`, and
 * `step/start` resets it, so reusing by content keeps the dock from receiving
 * the plan again on every executor tool call.
 */
const viewCache = new WeakMap<RoleUnitState, OrchestratorView>()
/** Last view handed out, for the content comparison (equal views may differ in identity). */
let lastView: OrchestratorView | undefined

/** Same per-tool call counts, key order included. */
function sameByTool(left: Record<string, number>, right: Record<string, number>): boolean {
  const keys = Object.keys(left)
  if (keys.length !== Object.keys(right).length) return false
  return keys.every(key => right[key] === left[key])
}

function sameActivity(left: RoleActivity, right: RoleActivity): boolean {
  return left.toolCalls === right.toolCalls
    && left.toolFailures === right.toolFailures
    && left.reasoningBlocks === right.reasoningBlocks
    && sameByTool(left.byTool, right.byTool)
}

function sameView(left: OrchestratorView, right: OrchestratorView): boolean {
  return left.role === right.role
    && left.reason === right.reason
    && left.plan === right.plan
    && left.planTruncated === right.planTruncated
    && left.notes === right.notes
    && left.reviewRound === right.reviewRound
    && left.prev === right.prev
    && left.consecutiveFailures === right.consecutiveFailures
    && left.executorSteps === right.executorSteps
    && left.turnSteps === right.turnSteps
    && left.sessionSteps === right.sessionSteps
    && left.running === right.running
    && left.switches === right.switches
    && sameActivity(left.activity, right.activity)
    && sameActivity(left.sessionActivity, right.sessionActivity)
    // `phase` is the live card's own counter source, so it is part of what the
    // client can see: without this line an event that changed ONLY `phase`
    // would hand back the previous view object, and the host's `Object.is`
    // push would drop it — a live card stuck on the old numbers. Today every
    // phase delta also moves `activity`, which masked the omission; a phase-only
    // delta is now safe by construction rather than by coincidence.
    && sameActivity(left.phase, right.phase)
    && sameTodos(left.sessionTodos, right.sessionTodos)
    && left.timelineActiveTreeId === right.timelineActiveTreeId
    && left.timelinePlanTreeId === right.timelinePlanTreeId
    && sameTimelineSnapshot(left.timeline, right.timeline)
    && left.parallelizable === right.parallelizable
    && samePlanTasks(left.tasks, right.tasks)
    && sameTaskItems(left.taskItems, right.taskItems)
    && sameTaskResults(left.lastTaskResults, right.lastTaskResults)
    && sameSelection(left.selection, right.selection)
    && sameSelection(left.restore, right.restore)
    && sameCard(left.activeCard, right.activeCard)
    && samePhaseLog(left.phaseLog, right.phaseLog)
    && left.history.length === right.history.length
    && left.history.every((entry, index) => {
      const other = right.history[index]
      return other !== undefined && entry.role === other.role && entry.reason === other.reason && entry.at === other.at
    })
}

export function orchestratorView(state: RoleUnitState): OrchestratorView {
  const cached = viewCache.get(state)
  if (cached !== undefined) return cached
  const { bashCallIds: _hostOnly, lastStepText: _stepText, lastStepAsked: _asked, timelinePreparedImport: _prep, ...view } = state
  const reused = lastView !== undefined && sameView(lastView, view) ? lastView : view
  viewCache.set(state, reused)
  lastView = reused
  return reused
}

export const roleProjectionDefinition = {
  key: 'orchestrator',
  // 7 → 8: `restore` joined the state; v7 checkpoints fail the new schema and
  // are discarded, so cold reads replay the log instead (a fresh activation
  // rewrites `restore` on the next `activate` record).
  // 8 → 9: `planTodosOf` renumbers `## Steps` sequentially instead of trusting
  // the plan's own numbering, which could start at `0.` and fold a `no: 0`
  // todo that `phaseTodoItemSchema` (positive) rejects — that single invalid
  // row failed the WHOLE session projection on the next cold read. v8 rows may
  // already carry such state and cannot be repaired in place, so they are
  // discarded and the log is replayed.
  // 9 → 10: `lastStepAsked` joined the state (0.5.2 stop guards). A v9 row
  // lacks the field, fails the new schema, and is discarded; the replay
  // recomputes it from the step's `ask_user_question` calls.
  // 10 → 11: the `plugin:dsh-orchestrator/ask` record joins the fold. The
  // state shape is unchanged, but an ask opened between a role record and a
  // checkpoint now lands in `activeCard.asks`; bumping forces a replay of v10
  // rows so a restored card does not silently show no pending question.
  // 11 → 12: structured DAG tasks (`tasks`, `parallelizable`, `taskItems`,
  // `lastTaskResults`) and `plugin:dsh-orchestrator/task` join the fold.
  // 12 → 13: `phaseLog` joins the state for the client 3-tab Inspector.
  // 13 → 14: optional per-round `thoughts` on `PhaseCardSnapshot` and `PhaseLogEntry` for reasoning-only rounds.
  // 14 → 15: planner `todo/write` now folds into `activeCard.todos` while `sessionTodos` stays strictly isolated to executor.
  // 15 → 16: optional `time` and `round` metadata on `PhaseReply` entries (`replies` & `thoughts`) for per-round timeline rendering.
  // 16 → 17: Timeline task trees (`timelineTrees`, `timelineActiveTreeId`, `timelinePlanTreeId`, `timeline`) and `plugin:timeline/*` folding.
  stateVersion: 17,
  stateSchema: roleUnitStateSchema,
  /**
   * Publish the fold to the client. Without `wire` the unit is host-only: the
   * conversation dock's `useProjection('orchestrator')` then resolves to
   * undefined and the dock renders nothing at all.
   */
  wire: {
    viewSchema: orchestratorViewSchema,
    view: orchestratorView,
    summary: false,
  },
  init: (_header: SessionHeader, _inheritedEventCount: SessionLogOffset): RoleUnitState => ({
    role: null,
    reason: 'off',
    plan: null,
    notes: null,
    reviewRound: 0,
    prev: null,
    selection: null,
    restore: null,
    consecutiveFailures: 0,
    executorSteps: 0,
    turnSteps: 0,
    bashCallIds: [],
    lastStepText: '',
    lastStepAsked: false,
    switches: 0,
    history: [],
    activity: emptyActivity(),
    phase: emptyActivity(),
    activeCard: null,
    sessionActivity: emptyActivity(),
    sessionSteps: 0,
    sessionTodos: [],
    timelineTrees: {},
    timelineActiveTreeId: null,
    timelinePlanTreeId: null,
    timelinePreparedImport: null,
    timeline: null,
    running: false,
    tasks: [],
    parallelizable: false,
    taskItems: [],
    lastTaskResults: [],
    phaseLog: [],
  }),
  apply: (state: RoleUnitState, event: SessionEvent): RoleUnitState => {
    // Plugin records are not `SessionEventMap` members, so the type below is
    // compared as a plain string; the payload shape is asserted by
    // `roleUnitStateSchema` on restore and by `roleEvent` on write.
    const record = roleDataOf(event)
    if (record !== undefined) {
      // Whole-value replace: build the state from the record alone, so an
      // absent optional field (`planTruncated`) is cleared instead of leaking
      // from the previous plan, and the log counters restart at zero.
      // Counters and the timeline describe the current activation: a fresh
      // activation starts them over, and a transition from or to `null` (off,
      // activate) is not a role switch.
      const activating = record.role !== null && (record.reason === 'activate' || record.prev === null)
      const switched = record.prev !== null && record.role !== null && record.prev !== record.role
      const switches = activating ? 0 : state.switches + (switched ? 1 : 0)
      const history = [...(activating ? [] : state.history), { role: record.role, reason: record.reason, at: event.time }].slice(-20)
      // A record that opens a fresh user turn restarts the activity counters;
      // handoffs and progress returns continue the same turn.
      const resetActivity = record.reason === 'user' || record.reason === 'activate' || record.reason === 'off'
      const tasks = record.plan === null
        ? []
        : (record.tasks ?? (record.plan === state.plan ? state.tasks : []))
      const parallelizable = record.plan === null
        ? false
        : (record.parallelizable ?? (record.plan === state.plan ? state.parallelizable : false))
      const lastTaskResults = record.plan === null
        ? []
        : (record.lastTaskResults ?? (record.plan === state.plan ? state.lastTaskResults : []))
      const taskItems: PhaseTaskItem[] = record.plan === null
        ? []
        : record.role === 'executor'
          ? (record.tasks !== undefined && record.tasks.length > 0
            ? planTaskItemsOf(record.tasks)
            : (record.plan !== state.plan ? [] : settleRunningTasks(state.taskItems)))
          : settleRunningTasks(state.taskItems)
      const timelinePlanTreeId = resetActivity ? null : state.timelinePlanTreeId
      const timelineTree = timelinePlanTreeId === null ? undefined : state.timelineTrees[timelinePlanTreeId]
      const timeline = timelineTree === undefined ? null : measureTimelineTree(timelineTree)
      const sessionTodos = record.plan === null
        ? []
        : taskItems.length > 0
          ? taskItemsToTodos(taskItems)
          : timeline !== null && timeline.counts.total > 0
            ? timelineToTodos(timeline)
            : (record.role === 'executor' && (state.sessionTodos.length === 0 || record.plan !== state.plan))
              ? planTodosOf(record.plan)
              : state.sessionTodos
      const running = record.reason === 'done' || record.reason === 'off' ? false : state.running
      const closingCard = record.closedCard ?? state.activeCard
      const shouldLogClosing = closingCard !== null && (
        closingCard.replies.length > 0
        || (closingCard.thoughts?.length ?? 0) > 0
        || closingCard.latestTool !== null
        || closingCard.asks.length > 0
        || closingCard.todos.length > 0
        || (closingCard.tasks?.length ?? 0) > 0
        || closingCard.timeline !== undefined
        || record.reason === 'handoff'
        || record.reason === 'done'
        || record.reason === 'review'
        || record.reason === 'progress'
        || record.reason === 'tool-failures'
      )
      const trimmedSummary = record.reason === 'done' && typeof record.summary === 'string' && record.summary.trim() !== ''
        ? record.summary.trim()
        : undefined
      const phaseLog = shouldLogClosing && closingCard !== null
        ? appendPhaseLog(state.phaseLog, {
          openSeq: closingCard.openSeq,
          role: closingCard.role,
          openReason: state.reason,
          closedReason: record.reason,
          reviewRound: state.reviewRound,
          startedAt: closingCard.startedAt,
          closedAt: event.time,
          model: state.selection,
          phase: record.phase ?? state.phase,
          phaseSteps: record.phaseSteps ?? state.executorSteps,
          replies: fitReplies(closingCard.replies),
          ...(closingCard.thoughts !== undefined && closingCard.thoughts.length > 0 ? { thoughts: closingCard.thoughts } : {}),
          ...(trimmedSummary === undefined ? {} : { summary: trimmedSummary }),
        })
        : state.phaseLog
      const activeCard: PhaseCardSnapshot | null = record.role === null || record.reason === 'done'
        ? null
        : {
          openSeq: Number(event.seq),
          role: record.role,
          startedAt: event.time,
          latestTool: null,
          asks: [],
          todos: record.role === 'executor'
            ? (taskItems.length > 0
              ? taskItemsToTodos(taskItems)
              : (timeline !== null && timeline.counts.total > 0 ? timelineToTodos(timeline) : planTodosOf(record.plan)))
            : [],
          replies: [],
          ...(record.role === 'executor' && taskItems.length > 0 ? { tasks: taskItems } : {}),
          ...(timeline !== null ? { timeline } : {}),
        }
      return {
        role: record.role,
        reason: record.reason,
        plan: record.plan,
        ...(record.planTruncated === undefined ? {} : { planTruncated: record.planTruncated }),
        notes: record.notes,
        reviewRound: record.reviewRound,
        prev: record.prev,
        selection: record.selection,
        // Optional on the wire (older logs predate it): an absent field folds
        // to `null` so the toggle's uncheck falls back to the planner route.
        restore: record.restore ?? null,
        consecutiveFailures: 0,
        executorSteps: 0,
        turnSteps: resetActivity ? 0 : state.turnSteps,
        bashCallIds: [],
        lastStepText: '',
        lastStepAsked: false,
        switches,
        history,
        activity: resetActivity ? emptyActivity() : state.activity,
        // A phase closes here: the card's snapshot was frozen into the record
        // by `roleEvent` (it reads `state.phase` before this fold runs), and
        // the running phase counters restart for the next role.
        phase: emptyActivity(),
        activeCard,
        sessionActivity: state.sessionActivity,
        sessionSteps: state.sessionSteps,
        sessionTodos,
        timelineTrees: state.timelineTrees,
        timelineActiveTreeId: state.timelineActiveTreeId,
        timelinePlanTreeId,
        timelinePreparedImport: state.timelinePreparedImport ?? null,
        timeline,
        running,
        tasks,
        parallelizable,
        taskItems,
        lastTaskResults,
        phaseLog,
      }
    }
    const seal = phaseDataOf(event)
    if (seal !== undefined) {
      const nextLog = appendPhaseLog(state.phaseLog, {
        openSeq: seal.openSeq,
        role: seal.card.role,
        openReason: state.reason,
        closedReason: 'direct',
        reviewRound: state.reviewRound,
        startedAt: seal.card.startedAt,
        closedAt: event.time,
        model: state.selection,
        phase: state.phase,
        phaseSteps: state.executorSteps,
        replies: fitReplies(seal.card.replies),
        ...(seal.card.thoughts !== undefined && seal.card.thoughts.length > 0 ? { thoughts: seal.card.thoughts } : {}),
      })
      if (state.activeCard !== null && state.activeCard.openSeq === seal.openSeq) {
        return { ...state, activeCard: null, phaseLog: nextLog }
      }
      return { ...state, phaseLog: nextLog }
    }
    const ask = askDataOf(event)
    if (ask !== undefined) {
      if (state.activeCard === null) return state
      let asks = state.activeCard.asks
      const idx = asks.findIndex(b => b.callId === ask.callId)
      if (ask.status === 'pending') {
        const questions = ask.questions ?? []
        if (questions.length === 0) return state
        const items = questions.map(q => ({ id: q.id, question: q.question, answer: null, status: 'pending' as const }))
        if (idx === -1) {
          asks = [...asks, { callId: ask.callId, items }]
        } else {
          // Re-open with the same callId: keep already answered items, add new ones.
          const existing = asks[idx]!
          const merged = [...existing.items]
          for (const item of items) if (!merged.some(m => m.id === item.id)) merged.push(item)
          asks = asks.map((b, i) => (i === idx ? { ...b, items: merged } : b))
        }
      } else if (idx !== -1) {
        const batch = asks[idx]!
        const items = batch.items.map(item => {
          if (ask.status === 'answered') {
            const answer = ask.answers?.[item.id]
            if (answer === undefined) return item
            return { ...item, answer, status: 'answered' as const }
          }
          return { ...item, status: ask.status as 'cancelled' | 'error' }
        })
        asks = asks.map((b, i) => (i === idx ? { ...b, items } : b))
      }
      return { ...state, activeCard: { ...state.activeCard, asks } }
    }
    const taskRecord = taskDataOf(event)
    if (taskRecord !== undefined) {
      if (state.role === null) return state
      if (taskRecord.op === 'init') {
        const taskItems = taskRecord.tasks
        const todos = taskItems.length > 0 ? taskItemsToTodos(taskItems) : state.sessionTodos
        const activeCard = state.activeCard !== null
          ? { ...state.activeCard, ...(taskItems.length > 0 ? { tasks: taskItems } : {}), todos }
          : null
        return { ...state, taskItems, sessionTodos: todos, activeCard }
      }
      const patch = taskRecord.task
      const sourceItems = state.taskItems.length > 0 ? state.taskItems : (state.activeCard?.tasks ?? [])
      const idx = sourceItems.findIndex(item => item.id === patch.id)
      if (idx === -1) return state
      const prev = sourceItems[idx]!
      const updated: PhaseTaskItem = { ...prev, ...patch }
      const dCalls = Math.max(0, updated.toolCalls - prev.toolCalls)
      const dFails = Math.max(0, updated.toolFailures - prev.toolFailures)
      const dReason = Math.max(0, updated.reasoningBlocks - prev.reasoningBlocks)
      const taskItems = sourceItems.map((item, i) => (i === idx ? updated : item))
      const todos = taskItemsToTodos(taskItems)
      const bumpActivity = (act: RoleActivity): RoleActivity => (dCalls === 0 && dFails === 0 && dReason === 0)
        ? act
        : {
          toolCalls: act.toolCalls + dCalls,
          toolFailures: act.toolFailures + dFails,
          reasoningBlocks: act.reasoningBlocks + dReason,
          byTool: act.byTool,
        }
      const activeCard = state.activeCard !== null
        ? { ...state.activeCard, tasks: taskItems, todos }
        : null
      return {
        ...state,
        taskItems,
        sessionTodos: todos,
        activeCard,
        activity: bumpActivity(state.activity),
        phase: bumpActivity(state.phase),
        sessionActivity: bumpActivity(state.sessionActivity),
      }
    }
    if ((event.type as string) === 'todo/write') {
      if (state.role === null) return state
      const nextTodos = parseTodoItems((event.data as { todos?: unknown } | undefined)?.todos)
      if (nextTodos === null) return state
      const activeCard = state.activeCard !== null
        ? { ...state.activeCard, todos: nextTodos }
        : null
      const sessionTodos = state.role === 'executor' ? nextTodos : state.sessionTodos
      return { ...state, sessionTodos, activeCard }
    }
    const timelineRec = pluginRecordOf(event)
    if (timelineRec !== undefined && timelineRec.type.startsWith(TIMELINE_RECORD_PREFIX)) {
      const folded = foldTimelinePluginRecord({
        timelineTrees: state.timelineTrees,
        timelineActiveTreeId: state.timelineActiveTreeId,
        timelinePreparedImport: state.timelinePreparedImport ?? null,
      }, timelineRec.type, timelineRec.data)
      if (!folded.changed && folded.touchedTreeId === null && folded.next.timelinePreparedImport === (state.timelinePreparedImport ?? null)) {
        return state
      }
      const nextPlanTreeId = state.role !== null && folded.touchedTreeId !== null
        ? folded.touchedTreeId
        : (state.timelinePlanTreeId !== null && folded.next.timelineTrees[state.timelinePlanTreeId] === undefined
          ? null
          : state.timelinePlanTreeId)
      const activeTree = nextPlanTreeId === null ? undefined : folded.next.timelineTrees[nextPlanTreeId]
      const nextTimeline = activeTree === undefined ? null : measureTimelineTree(activeTree)
      const activeCard = state.activeCard !== null
        ? (() => {
          if (nextTimeline !== null) {
            return { ...state.activeCard, timeline: nextTimeline }
          }
          if (state.activeCard.timeline !== undefined) {
            const { timeline: _drop, ...rest } = state.activeCard
            return rest
          }
          return state.activeCard
        })()
        : null
      const sessionTodos = state.taskItems.length === 0 && nextTimeline !== null && nextTimeline.counts.total > 0
        ? timelineToTodos(nextTimeline)
        : state.sessionTodos
      return {
        ...state,
        timelineTrees: folded.next.timelineTrees,
        timelineActiveTreeId: folded.next.timelineActiveTreeId,
        timelinePlanTreeId: nextPlanTreeId,
        timelinePreparedImport: folded.next.timelinePreparedImport ?? null,
        timeline: nextTimeline,
        sessionTodos,
        activeCard,
      }
    }
    switch (event.type) {
      case 'turn/start': {
        return state.running ? state : { ...state, running: true }
      }
      case 'turn/end': {
        const settledItems = settleRunningTasks(state.taskItems)
        const settledCardTasks = state.activeCard?.tasks !== undefined
          ? settleRunningTasks(state.activeCard.tasks)
          : undefined
        const tasksChanged = settledItems !== state.taskItems
          || (settledCardTasks !== undefined && settledCardTasks !== state.activeCard?.tasks)
        if (!state.running && !tasksChanged) return state
        const activeCard = state.activeCard !== null && settledCardTasks !== undefined && settledCardTasks !== state.activeCard.tasks
          ? { ...state.activeCard, tasks: settledCardTasks, todos: taskItemsToTodos(settledCardTasks) }
          : state.activeCard
        return {
          ...state,
          running: false,
          taskItems: settledItems,
          sessionTodos: tasksChanged && settledItems.length > 0 ? taskItemsToTodos(settledItems) : state.sessionTodos,
          activeCard,
        }
      }
      case 'step/start': {
        if (state.role === null) return state
        const sessionSteps = state.sessionSteps + 1
        // Never synthetically mutate Timeline statuses on step/start.
        const shouldAutoActivate = state.timelinePlanTreeId === null
        if (state.role !== 'executor') {
          const activeCard = shouldAutoActivate && state.activeCard !== null
            ? (() => {
              const nextTodos = activateFirstPendingTodo(state.activeCard.todos)
              return nextTodos === state.activeCard.todos ? state.activeCard : { ...state.activeCard, todos: nextTodos }
            })()
            : state.activeCard
          return { ...state, sessionSteps, lastStepText: '', lastStepAsked: false, activeCard }
        }
        const sessionTodos = shouldAutoActivate ? activateFirstPendingTodo(state.sessionTodos) : state.sessionTodos
        const activeCard = shouldAutoActivate && state.activeCard !== null
          ? (() => {
            const nextTodos = activateFirstPendingTodo(state.activeCard.todos)
            return nextTodos === state.activeCard.todos ? state.activeCard : { ...state.activeCard, todos: nextTodos }
          })()
          : state.activeCard
        return {
          ...state,
          executorSteps: state.executorSteps + 1,
          turnSteps: state.turnSteps + 1,
          sessionSteps,
          sessionTodos,
          bashCallIds: [],
          lastStepText: '',
          lastStepAsked: false,
          activeCard,
        }
      }
      case 'tool/call': {
        // The activity counter is role- and tool-agnostic: the planner's
        // handoff and git calls are work the user asked for too. The
        // `bashCallIds` bookkeeping below stays executor-only and unchanged.
        const append = isAppendOp(event)
        let activeCard = state.activeCard
        let sessionTodos = state.sessionTodos
        if (append && event.data.name === 'ask_user_question' && state.role === 'planner') {
          state = { ...state, lastStepAsked: true }
        }
        if (append) {
          const parsedTodoList = event.data.name === 'todo_write'
            ? (() => {
              const parsed = parseJsonObject(event.data.arguments)
              return parsed === undefined ? null : parseTodoItems(parsed.todos)
            })()
            : null
          if (parsedTodoList !== null && state.role === 'executor') {
            sessionTodos = parsedTodoList
          }
          if (activeCard !== null) {
            const callId = String(event.data.callId)
            const latestTool: PhaseToolCall = {
              callId,
              name: event.data.name,
              content: summarizeToolCall(event.data.name, event.data.arguments),
              status: 'running',
            }
            let asks = activeCard.asks
            if (event.data.name === 'ask_user_question' && !asks.some(batch => batch.callId === callId)) {
              const items = parseAskQuestions(event.data.arguments)
              if (items !== null) asks = [...asks, { callId, items }]
            }
            const todos = parsedTodoList !== null ? parsedTodoList : activeCard.todos
            activeCard = { ...activeCard, latestTool, asks, todos }
          }
        }
        const counted = append
          ? {
            ...state,
            activity: addToolCall(state.activity, event.data.name),
            sessionActivity: addToolCall(state.sessionActivity, event.data.name),
            // The phase counter follows the same rule, but resets at every
            // role record, so it measures the CURRENT role only.
            phase: addToolCall(state.phase, event.data.name),
            sessionTodos,
            activeCard,
          }
          : state
        if (state.role !== 'executor' || event.data.name !== 'bash') return counted
        return { ...counted, bashCallIds: [...state.bashCallIds, event.data.callId] }
      }
      case 'tool/result': {
        const append = isAppendOp(event)
        const failed = isExecutorFailure(event, state.bashCallIds)
        const isErr = failed || event.data.message.isError === true
        let activeCard = state.activeCard
        if (append && activeCard !== null) {
          const callId = String(event.data.message.source.callId)
          let changed = false
          let latestTool = activeCard.latestTool
          if (latestTool !== null && latestTool.callId === callId) {
            latestTool = { ...latestTool, status: isErr ? 'error' : 'done' }
            changed = true
          }
          let asks = activeCard.asks
          const batchIdx = asks.findIndex(b => b.callId === callId)
          if (batchIdx !== -1) {
            const batch = asks[batchIdx]!
            const errCode = event.data.error?.code
            let nextBatch: PhaseAskBatch | undefined
            if (errCode === 'ASK_CANCELLED') {
              nextBatch = { ...batch, items: batch.items.map(it => ({ ...it, status: 'cancelled' })) }
            } else if (event.data.message.isError === true) {
              nextBatch = { ...batch, items: batch.items.map(it => ({ ...it, status: 'error' })) }
            } else {
              const parsed = parseJsonObject(resultText(event.data.message.content))
              if (parsed !== undefined && parsed.pending !== true) {
                const map = answerMapOf(parsed.answers)
                if (map !== null) nextBatch = applyAnswersToBatch(batch, map)
              }
            }
            if (nextBatch !== undefined) {
              asks = asks.map((b, i) => (i === batchIdx ? nextBatch : b))
              changed = true
            }
          }
          if (changed) activeCard = { ...activeCard, latestTool, asks }
        }
        // A pruner/compaction replacement is not a fresh outcome: ignore it
        // entirely instead of resetting the counter (agy review #6.1).
        if (event.surfaceOp !== 'append' || state.role !== 'executor') {
          // The activity counter still follows the append rule on its own,
          // for any role; only `consecutiveFailures` stays executor-only.
          if (!append) return state
          if (!failed && activeCard === state.activeCard) return state
          return {
            ...state,
            activeCard,
            ...(failed ? {
              activity: { ...state.activity, toolFailures: state.activity.toolFailures + 1 },
              sessionActivity: { ...state.sessionActivity, toolFailures: state.sessionActivity.toolFailures + 1 },
              phase: { ...state.phase, toolFailures: state.phase.toolFailures + 1 },
            } : {}),
          }
        }
        const next = failed
          ? { ...state, consecutiveFailures: state.consecutiveFailures + 1, activeCard }
          : (state.consecutiveFailures === 0 && activeCard === state.activeCard
            ? state
            : { ...state, consecutiveFailures: 0, activeCard })
        if (!failed) return next
        return {
          ...next,
          activity: { ...next.activity, toolFailures: next.activity.toolFailures + 1 },
          sessionActivity: { ...next.sessionActivity, toolFailures: next.sessionActivity.toolFailures + 1 },
          phase: { ...next.phase, toolFailures: next.phase.toolFailures + 1 },
        }
      }
      case 'user/message': {
        if (!isAppendOp(event) || state.activeCard === null || state.activeCard.asks.length === 0) return state
        const data = event.data as { source?: { kind?: unknown, callId?: unknown }, content?: unknown } | undefined
        if (data?.source?.kind !== 'user-question-reply' || typeof data.source.callId !== 'string') return state
        const callId = data.source.callId
        const batchIdx = state.activeCard.asks.findIndex(b => b.callId === callId)
        if (batchIdx === -1) return state
        const text = resultText(data.content)
        const parsed = parseJsonObject(text)
        const map = parsed === undefined ? null : answerMapOf(parsed.answers)
        if (map === null) return state
        const nextBatch = applyAnswersToBatch(state.activeCard.asks[batchIdx]!, map)
        const asks = state.activeCard.asks.map((b, i) => (i === batchIdx ? nextBatch : b))
        return { ...state, activeCard: { ...state.activeCard, asks } }
      }
      case 'assistant/message': {
        // Reasoning has no event of its own: the blocks ride inside the
        // message content, so the count folds here (09b evidence).
        if (!isAppendOp(event)) return state
        const blocks = reasoningBlocksOf(event)
        const text = assistantTextOf(event)
        let activeCard = state.activeCard
        const replyMeta: Pick<PhaseReply, 'time' | 'round'> = {
          ...(typeof event.time === 'number' && Number.isFinite(event.time) && event.time > 0 ? { time: event.time } : {}),
          ...(state.sessionSteps > 0 ? { round: state.sessionSteps } : {}),
        }
        if (text !== '' && activeCard !== null) {
          const seq = Number(event.seq)
          if (!activeCard.replies.some(r => r.seq === seq)) {
            activeCard = {
              ...activeCard,
              replies: fitReplies([...activeCard.replies, { seq, text, ...replyMeta }]),
            }
          }
        } else if (text === '' && activeCard !== null) {
          const reasoning = assistantReasoningOf(event)
          if (reasoning !== '') {
            const seq = Number(event.seq)
            const prevThoughts = activeCard.thoughts ?? []
            if (!prevThoughts.some(t => t.seq === seq)) {
              activeCard = {
                ...activeCard,
                thoughts: [...prevThoughts, { seq, text: capReplyText(reasoning, THOUGHT_MAX_CHARS), ...replyMeta }].slice(-PHASE_REPLIES_CAP),
              }
            }
          }
        }
        const plannerText = state.role === 'planner' ? text : ''
        if (blocks === 0 && plannerText === '' && activeCard === state.activeCard) return state
        return {
          ...state,
          activeCard,
          ...(plannerText === '' ? {} : { lastStepText: plannerText }),
          ...(blocks === 0 ? {} : {
            activity: { ...state.activity, reasoningBlocks: state.activity.reasoningBlocks + blocks },
            sessionActivity: { ...state.sessionActivity, reasoningBlocks: state.sessionActivity.reasoningBlocks + blocks },
            phase: { ...state.phase, reasoningBlocks: state.phase.reasoningBlocks + blocks },
          }),
        }
      }
      default:
        return state
    }
  },
} satisfies ProjectionDefinition<'orchestrator', RoleUnitState>

/** Wire schema of one role record payload (an owner-validated plugin record). */
export const roleEventSchema = z.object({
  role: z.enum(['planner', 'executor']).nullable(),
  reason: z.enum(ROLE_REASONS),
  plan: z.string().nullable(),
  planTruncated: z.boolean().optional(),
  notes: z.string().nullable(),
  reviewRound: z.number().int().nonnegative(),
  prev: z.enum(['planner', 'executor']).nullable(),
  selection: selectionSchema.nullable(),
  // Optional: records written before v8 carry no restore snapshot, and the
  // fold must accept them unchanged (the toggle then falls back to the
  // planner route on uncheck).
  restore: selectionSchema.nullable().optional(),
  // Optional: records written before v4 carry no phase snapshot, and the fold
  // must accept them unchanged (the client card simply renders no metrics).
  phase: activitySchema.optional(),
  phaseSteps: z.number().int().nonnegative().optional(),
  summary: z.string().optional(),
  direct: z.literal(true).optional(),
  closedCard: phaseCardSchema.optional(),
  tasks: z.array(planTaskSpecSchema).optional(),
  parallelizable: z.boolean().optional(),
  lastTaskResults: z.array(taskResultSummarySchema).optional(),
})

/**
 * The role payload of a `plugin:dsh-orchestrator/role` record, or undefined.
 * Plugin records are skipped by readers that do not know the type, so a
 * restored record may carry any JSON: validate before use and ignore the bad
 * ones instead of folding garbage into the projection.
 */
export function roleDataOf(event: SessionEvent): RoleEvent | undefined {
  if ((event.type as string) !== ROLE_RECORD) return undefined
  if (event.ignorable !== true) return undefined
  const parsed = roleEventSchema.safeParse(event.data)
  return parsed.success ? parsed.data as RoleEvent : undefined
}

/** The seal payload of a `plugin:dsh-orchestrator/phase` record, or undefined. */
export function phaseDataOf(event: SessionEvent): PhaseSealEvent | undefined {
  if ((event.type as string) !== PHASE_RECORD) return undefined
  if (event.ignorable !== true) return undefined
  const parsed = phaseSealEventSchema.safeParse(event.data)
  return parsed.success ? parsed.data as PhaseSealEvent : undefined
}

/** The payload of a `plugin:dsh-orchestrator/ask` record, or undefined. */
export function askDataOf(event: SessionEvent): AskRecordPayload | undefined {
  if ((event.type as string) !== ASK_RECORD) return undefined
  if (event.ignorable !== true) return undefined
  const parsed = askRecordSchema.safeParse(event.data)
  return parsed.success ? parsed.data as AskRecordPayload : undefined
}

/** The payload of a `plugin:dsh-orchestrator/task` record, or undefined. */
export function taskDataOf(event: SessionEvent): TaskRecordPayload | undefined {
  if ((event.type as string) !== TASK_RECORD) return undefined
  if (event.ignorable !== true) return undefined
  const parsed = taskRecordSchema.safeParse(event.data)
  return parsed.success ? parsed.data as TaskRecordPayload : undefined
}

/** Build the event for a role transition. */
export function roleEvent(
  state: RoleUnitState,
  role: Role | null,
  reason: RoleEvent['reason'],
  patch: Partial<Pick<RoleEvent, 'plan' | 'planTruncated' | 'notes' | 'selection' | 'restore' | 'summary' | 'direct' | 'reviewRound' | 'tasks' | 'parallelizable' | 'lastTaskResults'>> = {},
): RoleEvent {
  const plan = patch.plan === undefined ? state.plan : patch.plan
  const planTruncated = patch.planTruncated ?? (plan === state.plan ? state.planTruncated : undefined)
  const reset = reason === 'user' || reason === 'activate' || reason === 'off' || reason === 'model-changed'
  const phaseSnapshot = state.role === null
    ? {}
    : reason === 'done'
      ? { phase: { ...state.activity }, phaseSteps: state.turnSteps }
      : { phase: { ...state.phase }, phaseSteps: state.executorSteps }
  let closedCard = state.activeCard === null
    ? undefined
    : reason === 'handoff' && state.activeCard.latestTool?.name === 'orchestrator_handoff' && state.activeCard.latestTool.status === 'running'
      ? { ...state.activeCard, latestTool: { ...state.activeCard.latestTool, status: 'done' as const } }
      : state.activeCard
  if (closedCard !== undefined && closedCard.tasks !== undefined) {
    const settled = settleRunningTasks(closedCard.tasks)
    if (settled !== closedCard.tasks) {
      closedCard = { ...closedCard, tasks: settled, todos: taskItemsToTodos(settled) }
    }
  }
  return {
    role,
    reason,
    plan,
    ...(planTruncated === undefined ? {} : { planTruncated }),
    notes: patch.notes === undefined ? (plan === state.plan ? state.notes : null) : patch.notes,
    // A resume after user Stop keeps the frozen round: it is not a new
    // planner→executor handoff, so incrementing would burn a review round and
    // shift the planner store's review-N.md numbering.
    reviewRound: patch.reviewRound ?? (reset ? 0 : reason === 'handoff' ? nextReviewRound(state) : state.reviewRound),
    prev: state.role,
    selection: patch.selection === undefined ? state.selection : patch.selection,
    restore: patch.restore === undefined ? state.restore : patch.restore,
    ...(patch.summary === undefined ? {} : { summary: patch.summary }),
    ...(patch.direct === undefined ? {} : { direct: patch.direct }),
    ...(patch.tasks === undefined ? {} : { tasks: patch.tasks }),
    ...(patch.parallelizable === undefined ? {} : { parallelizable: patch.parallelizable }),
    ...(patch.lastTaskResults === undefined ? {} : { lastTaskResults: patch.lastTaskResults }),
    ...(closedCard === undefined ? {} : { closedCard }),
    // Freeze the closing phase's counters (or the whole turn's totals for
    // `done`) into the card BEFORE the fold resets `state.phase`. Opening
    // records (`state.role === null`) carry no snapshot.
    ...phaseSnapshot,
  }
}
