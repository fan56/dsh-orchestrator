/**
 * Pure Timeline state fold for `dsh-orchestrator`.
 *
 * Mirrors `@deepseek-ai/dsh-timeline`'s record shapes and weighted-progress
 * measurement with zero runtime dependency on `@deepseek-ai/dsh-timeline`.
 * Unknown or malformed plugin records are ignored safely so projection replay
 * never fails on third-party or legacy logs.
 */
import type {
  PhaseTimelineSnapshot,
  PhaseTimelineTask,
  PhaseTodoItem,
  TimelinePriority,
  TimelineTaskStatus,
  TimelineTreeSummary,
  TimelineTreeTaskSummary,
} from './types.js'

/** Maximum number of task trees retained in the orchestrator projection. */
export const MAX_TIMELINE_TREES = 16
/** Maximum number of tasks retained per tree summary in the projection. */
export const MAX_TIMELINE_TASKS_PER_TREE = 200
const NOTE_MAX_CHARS = 240
const TITLE_MAX_CHARS = 120
const DESC_MAX_CHARS = 320

const TIMELINE_STATUSES: ReadonlySet<string> = new Set<TimelineTaskStatus>([
  'pending', 'active', 'paused', 'blocked', 'done', 'retired',
])

const TIMELINE_PRIORITIES: ReadonlySet<string> = new Set<NonNullable<TimelinePriority>>([
  'P0', 'P1', 'P2', 'P3',
])

/** Prefix of all built-in `@deepseek-ai/dsh-timeline` durable session records. */
export const TIMELINE_RECORD_PREFIX = 'plugin:timeline/'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function clampText(value: unknown, limit: number): string {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  return trimmed.length <= limit ? trimmed : `${trimmed.slice(0, Math.max(0, limit - 1))}…`
}

function parsePriority(value: unknown): TimelinePriority {
  return typeof value === 'string' && TIMELINE_PRIORITIES.has(value)
    ? value as NonNullable<TimelinePriority>
    : null
}

function parseTaskSummary(raw: unknown): TimelineTreeTaskSummary | null {
  if (!isRecord(raw)) return null
  const id = typeof raw.id === 'string' ? raw.id.trim() : ''
  const title = clampText(raw.title, TITLE_MAX_CHARS)
  if (id === '' || title === '') return null
  const parent = raw.parent === null || raw.parent === undefined
    ? null
    : (typeof raw.parent === 'string' && raw.parent.trim() !== '' ? raw.parent.trim() : null)
  const status: TimelineTaskStatus = typeof raw.status === 'string' && TIMELINE_STATUSES.has(raw.status)
    ? raw.status as TimelineTaskStatus
    : 'pending'
  let done: [number, number] = [0, 1]
  if (Array.isArray(raw.done) && raw.done.length === 2) {
    const completed = Number(raw.done[0])
    const total = Number(raw.done[1])
    if (Number.isFinite(completed) && Number.isFinite(total) && total > 0 && completed >= 0) {
      done = [Math.min(completed, total), total]
    }
  } else if (status === 'done') {
    done = [1, 1]
  }
  const rawWeight = Number(raw.timeShare ?? raw.weight ?? 1)
  const timeShare = Number.isFinite(rawWeight) && rawWeight > 0 ? rawWeight : 1
  const note = clampText(raw.note, NOTE_MAX_CHARS)
  const priority = parsePriority(raw.priority)
  return {
    id,
    parent,
    title,
    status,
    done,
    timeShare,
    priority,
    note,
  }
}

function parseTreeSummary(raw: unknown): TimelineTreeSummary | null {
  if (!isRecord(raw)) return null
  const id = typeof raw.id === 'string' ? raw.id.trim() : ''
  const title = clampText(raw.title, TITLE_MAX_CHARS)
  if (id === '' || title === '') return null
  const description = clampText(raw.description, DESC_MAX_CHARS)
  const rawTasks = Array.isArray(raw.tasks) ? raw.tasks : []
  const tasks: TimelineTreeTaskSummary[] = []
  const seen = new Set<string>()
  for (const item of rawTasks) {
    if (tasks.length >= MAX_TIMELINE_TASKS_PER_TREE) break
    const parsed = parseTaskSummary(item)
    if (parsed === null || seen.has(parsed.id)) continue
    seen.add(parsed.id)
    tasks.push(parsed)
  }
  return { id, title, description, tasks }
}

function effectivePriorities(tasks: readonly TimelineTreeTaskSummary[]): Map<string, TimelinePriority> {
  const byId = new Map<string, TimelineTreeTaskSummary>()
  for (const task of tasks) byId.set(task.id, task)
  const cache = new Map<string, TimelinePriority>()
  const visiting = new Set<string>()
  const visit = (task: TimelineTreeTaskSummary): TimelinePriority => {
    const hit = cache.get(task.id)
    if (hit !== undefined) return hit
    if (visiting.has(task.id)) return task.priority
    visiting.add(task.id)
    const parent = task.parent === null ? undefined : byId.get(task.parent)
    const prio = task.priority ?? (parent === undefined ? null : visit(parent))
    visiting.delete(task.id)
    cache.set(task.id, prio)
    return prio
  }
  for (const task of tasks) visit(task)
  return cache
}

/**
 * Measure a Timeline tree summary using the exact weighted-progress rules of
 * `@deepseek-ai/dsh-timeline/src/tasks.ts`:
 * - Retired tasks are excluded.
 * - Group status precedence: `done` (all) > `active` > `blocked` > `paused` > `pending`.
 * - Incomplete weighted progress is capped at `0.9999`.
 * - Output `tasks` are pre-order flattened for UI/TUI/Inspector rendering.
 */
export function measureTimelineTree(tree: TimelineTreeSummary): PhaseTimelineSnapshot {
  const activeTasks = tree.tasks.filter(task => task.status !== 'retired')
  const byId = new Map<string, TimelineTreeTaskSummary>()
  const children = new Map<string | null, TimelineTreeTaskSummary[]>()
  for (const task of activeTasks) {
    byId.set(task.id, task)
  }
  for (const task of activeTasks) {
    const parentKey = task.parent !== null && byId.has(task.parent) ? task.parent : null
    const list = children.get(parentKey)
    if (list === undefined) children.set(parentKey, [task])
    else list.push(task)
  }

  const priorities = effectivePriorities(activeTasks)
  const measured = new Map<string | null, { progress: number, status: TimelineTaskStatus }>()
  const counts = { done: 0, active: 0, pending: 0, blocked: 0, paused: 0, total: 0 }
  const visiting = new Set<string>()

  const measureNode = (id: string | null): { progress: number, status: TimelineTaskStatus } => {
    const rows = children.get(id)
    if (rows === undefined || rows.length === 0) {
      if (id === null) return { progress: 0, status: 'pending' }
      const leaf = byId.get(id)!
      const progress = leaf.status === 'done'
        ? 1
        : Math.max(0, Math.min(1, leaf.done[0] / leaf.done[1]))
      return { progress, status: leaf.status }
    }
    const vals: Array<{ task: TimelineTreeTaskSummary, value: { progress: number, status: TimelineTaskStatus } }> = []
    for (const task of rows) {
      if (visiting.has(task.id)) continue
      visiting.add(task.id)
      const value = measureNode(task.id)
      visiting.delete(task.id)
      measured.set(task.id, value)
      vals.push({ task, value })
    }
    if (vals.length === 0) return { progress: 0, status: 'pending' }
    const largest = Math.max(...vals.map(v => v.task.timeShare))
    const totalW = vals.reduce((sum, v) => sum + v.task.timeShare / largest, 0)
    const states = vals.map(v => v.value.status)
    const status: TimelineTaskStatus = states.every(s => s === 'done')
      ? 'done'
      : states.includes('active')
        ? 'active'
        : states.includes('blocked')
          ? 'blocked'
          : states.includes('paused')
            ? 'paused'
            : 'pending'
    const weighted = totalW > 0
      ? vals.reduce((sum, v) => sum + (v.task.timeShare / largest) * v.value.progress, 0) / totalW
      : 0
    const progress = status === 'done' ? 1 : Math.min(0.9999, Math.max(0, weighted))
    const result = { progress, status }
    measured.set(id, result)
    return result
  }

  const root = measureNode(null)
  const flattened: PhaseTimelineTask[] = []
  const visitedOrder = new Set<string>()
  const emitOrder = (parentKey: string | null) => {
    const rows = children.get(parentKey)
    if (rows === undefined) return
    for (const task of rows) {
      if (visitedOrder.has(task.id)) continue
      visitedOrder.add(task.id)
      const kids = children.get(task.id)
      const isGroup = kids !== undefined && kids.length > 0
      const m = measured.get(task.id) ?? {
        progress: task.status === 'done' ? 1 : Math.max(0, Math.min(1, task.done[0] / task.done[1])),
        status: task.status,
      }
      if (!isGroup) {
        counts.total += 1
        if (m.status === 'done') counts.done += 1
        else if (m.status === 'active') counts.active += 1
        else if (m.status === 'blocked') counts.blocked += 1
        else if (m.status === 'paused') counts.paused += 1
        else counts.pending += 1
      }
      const priority = priorities.get(task.id) ?? null
      flattened.push({
        id: task.id,
        parent: task.parent !== null && byId.has(task.parent) ? task.parent : null,
        title: task.title,
        kind: isGroup ? 'group' : 'leaf',
        status: m.status,
        progress: m.progress,
        ...(isGroup ? {} : { done: [task.done[0], task.done[1]] as [number, number] }),
        weight: task.timeShare,
        ...(priority === null ? {} : { priority }),
        ...(task.note === '' ? {} : { note: task.note }),
      })
      if (isGroup) emitOrder(task.id)
    }
  }
  emitOrder(null)

  return {
    treeId: tree.id,
    title: tree.title,
    progress: root.progress,
    status: root.status,
    counts,
    tasks: flattened,
  }
}

/**
 * One-way mirror from non-retired Timeline leaves to flat `PhaseTodoItem[]`
 * for legacy consumers. `paused` and `blocked` map to `pending` here so old
 * views never pretend paused work is completed; Guard 2 reads `timeline`
 * directly via `isPlanWorkSettled`.
 */
export function timelineToTodos(snapshot: PhaseTimelineSnapshot): PhaseTodoItem[] {
  const out: PhaseTodoItem[] = []
  for (const task of snapshot.tasks) {
    if (task.kind !== 'leaf' || task.status === 'retired') continue
    out.push({
      no: out.length + 1,
      text: task.title,
      status: task.status === 'done'
        ? 'completed'
        : task.status === 'active'
          ? 'in_progress'
          : 'pending',
    })
  }
  return out
}

export interface TimelineFoldSlice {
  timelineTrees: Record<string, TimelineTreeSummary>
  timelineActiveTreeId: string | null
  timelinePreparedImport?: { callId: string, tree: TimelineTreeSummary } | null
}

export interface TimelineFoldResult {
  next: TimelineFoldSlice
  /** True when the record changed or selected an active tree (bind `timelinePlanTreeId` if role is active). */
  touchedTreeId: string | null
  changed: boolean
}

function capTreesMap(
  trees: Record<string, TimelineTreeSummary>,
  keepId: string | null,
): Record<string, TimelineTreeSummary> {
  const keys = Object.keys(trees)
  if (keys.length <= MAX_TIMELINE_TREES) return trees
  const next: Record<string, TimelineTreeSummary> = {}
  const toDrop = keys.length - MAX_TIMELINE_TREES
  let dropped = 0
  for (const key of keys) {
    if (dropped < toDrop && key !== keepId) {
      dropped += 1
      continue
    }
    next[key] = trees[key]!
  }
  return next
}

/**
 * Pure fold for `plugin:timeline/*` session records.
 * Handles: `tree`, `select`, `import`, `import-ready`, `remove`, `priority`.
 */
export function foldTimelinePluginRecord(
  slice: TimelineFoldSlice,
  type: string,
  data: unknown,
): TimelineFoldResult {
  if (!type.startsWith(TIMELINE_RECORD_PREFIX) || !isRecord(data)) {
    return { next: slice, touchedTreeId: null, changed: false }
  }
  if (type === 'plugin:timeline/tree') {
    const tree = parseTreeSummary(data.tree)
    if (tree === null) return { next: slice, touchedTreeId: null, changed: false }
    const trees = capTreesMap({ ...slice.timelineTrees, [tree.id]: tree }, tree.id)
    return {
      next: {
        ...slice,
        timelineTrees: trees,
        timelineActiveTreeId: tree.id,
      },
      touchedTreeId: tree.id,
      changed: true,
    }
  }
  if (type === 'plugin:timeline/select') {
    const treeId = typeof data.treeId === 'string' ? data.treeId.trim() : ''
    if (treeId === '' || slice.timelineTrees[treeId] === undefined) {
      return { next: slice, touchedTreeId: null, changed: false }
    }
    return {
      next: {
        ...slice,
        timelineActiveTreeId: treeId,
      },
      touchedTreeId: treeId,
      changed: slice.timelineActiveTreeId !== treeId,
    }
  }
  if (type === 'plugin:timeline/import') {
    const tree = parseTreeSummary(data.tree)
    const callId = typeof data.callId === 'string' ? data.callId : ''
    if (tree === null) return { next: slice, touchedTreeId: null, changed: false }
    if (data.prepared === true && callId !== '') {
      return {
        next: {
          ...slice,
          timelinePreparedImport: { callId, tree },
        },
        touchedTreeId: null,
        changed: false,
      }
    }
    const existing = slice.timelineTrees[tree.id]
    const trees = existing === undefined
      ? capTreesMap({ ...slice.timelineTrees, [tree.id]: tree }, tree.id)
      : slice.timelineTrees
    return {
      next: {
        ...slice,
        timelineTrees: trees,
        timelineActiveTreeId: tree.id,
      },
      touchedTreeId: tree.id,
      changed: true,
    }
  }
  if (type === 'plugin:timeline/import-ready') {
    const callId = typeof data.callId === 'string' ? data.callId : ''
    const prepared = slice.timelinePreparedImport
    if (!prepared || callId === '' || prepared.callId !== callId) {
      return { next: slice, touchedTreeId: null, changed: false }
    }
    const tree = prepared.tree
    const existing = slice.timelineTrees[tree.id]
    const trees = existing === undefined
      ? capTreesMap({ ...slice.timelineTrees, [tree.id]: tree }, tree.id)
      : slice.timelineTrees
    return {
      next: {
        ...slice,
        timelineTrees: trees,
        timelineActiveTreeId: tree.id,
        timelinePreparedImport: null,
      },
      touchedTreeId: tree.id,
      changed: true,
    }
  }
  if (type === 'plugin:timeline/remove') {
    const treeId = typeof data.treeId === 'string' ? data.treeId.trim() : ''
    if (treeId === '' || slice.timelineTrees[treeId] === undefined) {
      return { next: slice, touchedTreeId: null, changed: false }
    }
    const trees: Record<string, TimelineTreeSummary> = {}
    for (const [k, v] of Object.entries(slice.timelineTrees)) {
      if (k !== treeId) trees[k] = v
    }
    const remainingKeys = Object.keys(trees)
    const activeTreeId = slice.timelineActiveTreeId === treeId
      ? (remainingKeys.at(-1) ?? null)
      : slice.timelineActiveTreeId
    return {
      next: {
        ...slice,
        timelineTrees: trees,
        timelineActiveTreeId: activeTreeId,
      },
      touchedTreeId: null,
      changed: true,
    }
  }
  if (type === 'plugin:timeline/priority') {
    const treeId = typeof data.treeId === 'string' ? data.treeId.trim() : ''
    const taskId = typeof data.taskId === 'string' ? data.taskId.trim() : ''
    const tree = slice.timelineTrees[treeId]
    if (tree === undefined || taskId === '') {
      return { next: slice, touchedTreeId: null, changed: false }
    }
    const priority = parsePriority(data.priority)
    let taskFound = false
    const tasks = tree.tasks.map((task) => {
      if (task.id !== taskId) return task
      taskFound = true
      return task.priority === priority ? task : { ...task, priority }
    })
    if (!taskFound) return { next: slice, touchedTreeId: null, changed: false }
    return {
      next: {
        ...slice,
        timelineTrees: {
          ...slice.timelineTrees,
          [treeId]: { ...tree, tasks },
        },
      },
      touchedTreeId: null,
      changed: true,
    }
  }
  return { next: slice, touchedTreeId: null, changed: false }
}

export function sameTimelineSnapshot(
  left: PhaseTimelineSnapshot | null | undefined,
  right: PhaseTimelineSnapshot | null | undefined,
): boolean {
  if (left === right) return true
  if (left == null || right == null) return left == null && right == null
  if (left.treeId !== right.treeId
    || left.title !== right.title
    || left.progress !== right.progress
    || left.status !== right.status
    || left.counts.done !== right.counts.done
    || left.counts.active !== right.counts.active
    || left.counts.pending !== right.counts.pending
    || left.counts.blocked !== right.counts.blocked
    || left.counts.paused !== right.counts.paused
    || left.counts.total !== right.counts.total
    || left.tasks.length !== right.tasks.length) {
    return false
  }
  for (let i = 0; i < left.tasks.length; i++) {
    const a = left.tasks[i]!, b = right.tasks[i]!
    if (a.id !== b.id
      || a.parent !== b.parent
      || a.title !== b.title
      || a.kind !== b.kind
      || a.status !== b.status
      || a.progress !== b.progress
      || a.weight !== b.weight
      || a.priority !== b.priority
      || a.note !== b.note
      || a.done?.[0] !== b.done?.[0]
      || a.done?.[1] !== b.done?.[1]) {
      return false
    }
  }
  return true
}

/**
 * Concise writing constraints distilled from `unslop` and `talk-like-human`
 * that remain strictly compatible with `@deepseek-ai/dsh-timeline`'s
 * `parseSummary` validator (single-line plain text JSON items, no newlines,
 * no backticks, <= 160 chars for Chinese/Japanese or <= 320 chars otherwise).
 */
export function formatTimelineReportStyleHint(): string {
  return [
    'Additional writing style rules (keep the exact JSON schema and length limits required above):',
    '- Lead each item with the concrete result or fact. Omit greetings, filler, praise, and generic conclusions.',
    '- Use active voice and name the actor, affected capability, and verified numbers when known.',
    '- Ban vague buzzwords and AI clichés (赋能/闭环/抓手/底座/打造/显著提升/进行/实现, crucial/delve/enhance/foster/leverage/utilize/pivotal/underscore).',
    '- Write one idea per sentence. Do not use "not just X, but Y" or "不是 X，而是 Y".',
    '- No em dashes, en dashes, hyphen dashes, or parenthetical asides. Split extra facts into a separate short sentence.',
    '- Keep one consistent name per concept. Stay plain single-line text: NO newlines, NO backticks, NO markdown, NO emojis, and stay within 160 characters for Chinese/Japanese (320 otherwise).',
  ].join('\n')
}
