/**
 * Optional Tier-A declarative UI integration for `ctx.uiSurface` (ADR-0015).
 *
 * Zero runtime dependencies: uses structural typing only so headless, web,
 * Feishu, and `dsh-tui-pi` hosts remain completely unaffected. When
 * `ctx.uiSurface` is absent, `mountOrchestratorUiSurface()` degrades cleanly
 * to a safe no-op handle (and `/orchestrator ui` returns status text).
 *
 * @module @aiwayds/dsh-orchestrator/ui-surface
 */

import type { OrchestratorView, PhaseLogEntry, PhaseTimelineSnapshot, RoleActivity } from './types.js'
import { PHASE_RECORD, ROLE_RECORD } from './types.js'

export const ORCHESTRATOR_PLUGIN_ID = '@aiwayds/dsh-orchestrator'
export const DOCK_ID = 'status'
export const STATUS_ID = 'role'
export const PANEL_ID = 'inspector'

const PLAN_MARKDOWN_MAX_CHARS = 16_000
const SUMMARY_MAX_CELL_CHARS = 80
const MAX_PHASE_LOG_ROWS = 12
const MAX_TOP_TOOLS = 8

export type UiTone = 'base' | 'muted' | 'accent' | 'success' | 'warning' | 'danger' | 'code'
export type UiScope = 'global' | { sessionId: string }

export interface UiDisposable {
  dispose(): void
}

export interface UiActionSpec {
  readonly id: string
  readonly label: string
  readonly tone?: 'primary' | 'ghost' | 'danger'
  readonly shortcut?: string
}

export type UiBlockSpec =
  | { readonly type: 'text'; readonly text: string; readonly tone?: UiTone; readonly bold?: boolean; readonly wrap?: boolean }
  | { readonly type: 'badges'; readonly items: readonly { readonly label: string; readonly tone?: UiTone }[] }
  | { readonly type: 'kv'; readonly rows: readonly { readonly key: string; readonly value: string; readonly tone?: UiTone }[] }
  | { readonly type: 'progress'; readonly label?: string; readonly done: number; readonly total: number; readonly detail?: string }
  | { readonly type: 'markdown'; readonly content: string }
  | { readonly type: 'table'; readonly columns: readonly string[]; readonly rows: readonly (readonly string[])[] }
  | { readonly type: 'tabs'; readonly activeId?: string; readonly tabs: readonly { readonly id: string; readonly title: string; readonly body: readonly UiBlockSpec[] }[] }
  | { readonly type: 'divider' }

export interface UiStatusSpec {
  readonly id: string
  readonly text: string
  readonly tone?: UiTone
  readonly priority?: number
  readonly align?: 'left' | 'right'
}

export interface UiDockSpec {
  readonly id: string
  readonly title?: string
  readonly priority?: number
  readonly maxLines?: number
  readonly scope?: UiScope
  readonly blocks: readonly UiBlockSpec[]
  readonly actions?: readonly UiActionSpec[]
  onAction?(actionId: string, payload?: unknown, sessionId?: string): unknown | Promise<unknown>
}

export interface UiPanelRegistration {
  readonly id: string
  readonly title: string
  readonly size?: 'medium' | 'large' | 'xlarge' | 'full'
  readonly blocks?: readonly UiBlockSpec[]
  readonly actions?: readonly UiActionSpec[]
  onAction?(actionId: string, payload?: unknown, sessionId?: string): unknown | Promise<unknown>
}

export interface UiTranscriptCardSpec {
  readonly id: string
  readonly title: string
  readonly tone?: 'accent' | 'warning' | 'danger'
  readonly collapsible?: boolean
  readonly collapsed?: boolean
  readonly blocks: readonly UiBlockSpec[]
  readonly actions?: readonly UiActionSpec[]
}

export interface UiPluginRecord {
  readonly type: string
  readonly data: unknown
  readonly time?: number
}

export interface UiReplayProjectionResult {
  readonly cards?: readonly UiTranscriptCardSpec[]
  readonly dock?: UiDockSpec | null
}

export interface UiSurfaceLike {
  forPlugin?(pluginId: string): UiSurfaceLike
  registerStatus(def: UiStatusSpec): UiDisposable
  upsertDock(def: UiDockSpec): void
  removeDock(id: string, scope?: UiScope): void
  registerPanel(def: UiPanelRegistration): UiDisposable
  openPanel(panelId: string, params?: Record<string, unknown>): void
  updatePanel(panelId: string, patch: { title?: string; blocks?: readonly UiBlockSpec[]; actions?: readonly UiActionSpec[] }): void
  onSessionReplay?(
    recordPrefixes: readonly string[],
    project: (sessionId: string, records: readonly UiPluginRecord[]) => UiReplayProjectionResult,
  ): UiDisposable
  toast?(message: string, tone?: UiTone): void
}

export interface OrchestratorUiMeta {
  readonly combo?: string
  readonly maxReviewRounds?: number
}

export interface OrchestratorUiSnapshot {
  readonly sessionId: string
  readonly view: OrchestratorView
  readonly meta?: OrchestratorUiMeta
}

export interface MountedOrchestratorUiSurface {
  readonly active: boolean
  syncSession(sessionId: string, view: OrchestratorView, meta?: OrchestratorUiMeta): void
  openInspector(sessionId?: string, view?: OrchestratorView, meta?: OrchestratorUiMeta): boolean
  dispose(): void
}

/** Probe for an optional `ctx.uiSurface` service without declaring a hard inject. */
export function resolveUiSurface(ctx: unknown): UiSurfaceLike | undefined {
  if (ctx === null || typeof ctx !== 'object') return undefined
  const host = ctx as { get?(name: string): unknown; uiSurface?: unknown }
  let candidate: unknown
  try {
    candidate = host.get?.('uiSurface')
  } catch {
    candidate = undefined
  }
  if (candidate === undefined) {
    try {
      candidate = host.uiSurface
    } catch {
      candidate = undefined
    }
  }
  if (candidate === null || typeof candidate !== 'object') return undefined
  const svc = candidate as Partial<UiSurfaceLike>
  if (
    typeof svc.upsertDock !== 'function'
    || typeof svc.removeDock !== 'function'
    || typeof svc.registerStatus !== 'function'
    || typeof svc.registerPanel !== 'function'
    || typeof svc.openPanel !== 'function'
    || typeof svc.updatePanel !== 'function'
  ) {
    return undefined
  }
  if (typeof svc.forPlugin === 'function') {
    const scoped = svc.forPlugin(ORCHESTRATOR_PLUGIN_ID)
    if (scoped && typeof scoped === 'object') return scoped
  }
  return svc as UiSurfaceLike
}

function modelLabel(selection: { provider: string; model: string; reasoningEffort?: string } | null | undefined): string {
  if (!selection) return '—'
  const base = `${selection.provider}/${selection.model}`
  return selection.reasoningEffort ? `${base} (${selection.reasoningEffort})` : base
}

function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text
  return `${text.slice(0, Math.max(0, maxChars - 1))}…`
}

function topToolsSummary(activity: RoleActivity): string {
  const entries = Object.entries(activity.byTool)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, MAX_TOP_TOOLS)
  if (entries.length === 0) return '—'
  return entries.map(([name, count]) => `${name}×${count}`).join(', ')
}

function taskCounts(view: OrchestratorView): { done: number; running: number; failed: number; total: number } {
  let done = 0
  let running = 0
  let failed = 0
  for (const item of view.taskItems) {
    if (item.status === 'completed') done += 1
    else if (item.status === 'running') running += 1
    else if (item.status === 'failed' || item.status === 'blocked') failed += 1
  }
  return { done, running, failed, total: view.taskItems.length }
}

function timelineProgressDetail(tl: PhaseTimelineSnapshot): string {
  const parts: string[] = [`${Math.round(tl.progress * 100)}%`]
  if (tl.counts.paused > 0) parts.push(`${tl.counts.paused} paused`)
  if (tl.counts.blocked > 0) parts.push(`${tl.counts.blocked} blocked`)
  return parts.join(' · ')
}

function timelineTreeRows(tl: PhaseTimelineSnapshot): string[][] {
  const byParent = new Map<string | null, typeof tl.tasks>()
  for (const task of tl.tasks) {
    const list = byParent.get(task.parent)
    if (list === undefined) byParent.set(task.parent, [task])
    else list.push(task)
  }
  const rows: string[][] = []
  const visit = (parent: string | null, prefix: string) => {
    const items = byParent.get(parent) ?? []
    items.forEach((task, idx) => {
      const isLast = idx === items.length - 1
      const branch = parent === null ? '' : `${prefix}${isLast ? '└─ ' : '├─ '}`
      const nextPrefix = parent === null ? '' : `${prefix}${isLast ? '   ' : '│  '}`
      const pct = `${Math.round(task.progress * 100)}%`
      const prio = task.priority ?? '—'
      rows.push([`${branch}${task.id}`, task.status, pct, prio, task.title])
      if (task.kind === 'group') visit(task.id, nextPrefix)
    })
  }
  visit(null, '')
  return rows
}

function todoCounts(view: OrchestratorView): { done: number; total: number } {
  let done = 0
  for (const todo of view.sessionTodos) {
    if (todo.status === 'completed') done += 1
  }
  return { done, total: view.sessionTodos.length }
}

function formatPhaseRow(entry: PhaseLogEntry): readonly string[] {
  const tools = entry.phase ? String(entry.phase.toolCalls) : '0'
  const steps = entry.phaseSteps !== undefined ? String(entry.phaseSteps) : '0'
  const rawSummary = entry.summary ?? entry.replies[entry.replies.length - 1]?.text ?? ''
  const summary = truncateText(rawSummary.replace(/\s+/g, ' ').trim() || '—', SUMMARY_MAX_CELL_CHARS)
  return [
    entry.role === 'planner' ? 'Planner' : 'Executor',
    entry.reviewRound > 0 ? `R${entry.reviewRound}` : '—',
    entry.closedReason,
    steps,
    tools,
    summary,
  ]
}

/** Build the compact session-scoped dock above the composer. Returns `null` when idle. */
export function buildOrchestratorDockSpec(
  view: OrchestratorView,
  meta: { sessionId: string; combo?: string; maxReviewRounds?: number },
): UiDockSpec | null {
  if (view.role === null) return null

  const roleBadge = view.role === 'planner'
    ? { label: '◆ Planner', tone: 'accent' as const }
    : { label: '▸ Executor', tone: 'success' as const }

  const badges: { label: string; tone: UiTone }[] = [
    roleBadge,
    view.running
      ? { label: 'running', tone: 'warning' }
      : { label: 'idle', tone: 'muted' },
  ]
  if (view.reviewRound > 0) {
    const roundLabel = meta.maxReviewRounds !== undefined
      ? `R${view.reviewRound}/${meta.maxReviewRounds}`
      : `R${view.reviewRound}`
    badges.push({ label: roundLabel, tone: 'accent' })
  }
  if (view.selection) {
    badges.push({ label: `${view.selection.provider}/${view.selection.model}`, tone: 'base' })
  }
  if (view.phase.toolFailures > 0) {
    badges.push({ label: `${view.phase.toolCalls} tools · ${view.phase.toolFailures} fail`, tone: 'danger' })
  } else if (view.phase.toolCalls > 0) {
    badges.push({ label: `${view.phase.toolCalls} tools`, tone: 'muted' })
  }

  const blocks: UiBlockSpec[] = [{ type: 'badges', items: badges }]
  const tasks = taskCounts(view)
  if (tasks.total > 0) {
    const detailParts: string[] = []
    if (tasks.running > 0) detailParts.push(`${tasks.running} running`)
    if (tasks.failed > 0) detailParts.push(`${tasks.failed} failed`)
    blocks.push({
      type: 'progress',
      label: 'DAG Tasks',
      done: tasks.done,
      total: tasks.total,
      ...(detailParts.length > 0 ? { detail: detailParts.join(' · ') } : {}),
    })
  } else if (view.timeline !== null && view.timeline !== undefined && view.timeline.counts.total > 0) {
    blocks.push({
      type: 'progress',
      label: 'Timeline',
      done: view.timeline.counts.done,
      total: view.timeline.counts.total,
      detail: timelineProgressDetail(view.timeline),
    })
  } else {
    const todos = todoCounts(view)
    if (todos.total > 0) {
      blocks.push({
        type: 'progress',
        label: 'Todos',
        done: todos.done,
        total: todos.total,
      })
    }
  }

  return {
    id: DOCK_ID,
    priority: 10,
    maxLines: 3,
    scope: { sessionId: meta.sessionId },
    blocks,
    actions: [{ id: 'inspect', label: 'Inspect (Alt+O)', tone: 'primary' }],
  }
}

/** Build the compact status-line pill. Returns `null` when idle. */
export function buildOrchestratorStatusSpec(view: OrchestratorView): UiStatusSpec | null {
  if (view.role === null) return null
  const roleLabel = view.role === 'planner' ? '◆ Planner' : '▸ Executor'
  const tasks = taskCounts(view)
  const suffix = tasks.total > 0
    ? ` · ${tasks.done}/${tasks.total}`
    : view.timeline !== null && view.timeline !== undefined && view.timeline.counts.total > 0
      ? ` · ${Math.round(view.timeline.progress * 100)}%`
      : view.reviewRound > 0
        ? ` · R${view.reviewRound}`
        : ''
  return {
    id: STATUS_ID,
    text: `${roleLabel}${suffix}`,
    tone: view.role === 'planner' ? 'accent' : 'success',
    priority: 20,
    align: 'right',
  }
}

/** Build the 3-tab Inspector modal blocks (Overview & Plan / Tasks & DAG / Phases & Activity). */
export function buildOrchestratorInspectorBlocks(
  view: OrchestratorView | null,
  meta: OrchestratorUiMeta = {},
): UiBlockSpec[] {
  if (
    view === null
    || (view.role === null && view.plan === null && view.phaseLog.length === 0 && view.taskItems.length === 0)
  ) {
    return [{ type: 'text', text: 'Orchestrator is idle. Run /orchestrator on to start.', tone: 'muted' }]
  }

  const roleText = view.role === 'planner' ? 'Planner' : view.role === 'executor' ? 'Executor' : 'Off'
  const roundText = meta.maxReviewRounds !== undefined
    ? `${view.reviewRound}/${meta.maxReviewRounds}`
    : String(view.reviewRound)

  const overviewBadges: { label: string; tone: UiTone }[] = [
    {
      label: roleText,
      tone: view.role === 'planner' ? 'accent' : view.role === 'executor' ? 'success' : 'muted',
    },
    { label: view.running ? 'running' : 'idle', tone: view.running ? 'warning' : 'muted' },
  ]
  if (view.reviewRound > 0) overviewBadges.push({ label: `R${view.reviewRound}`, tone: 'accent' })
  if (view.parallelizable) overviewBadges.push({ label: 'parallel DAG', tone: 'success' })

  const overviewBody: UiBlockSpec[] = [
    { type: 'badges', items: overviewBadges },
    {
      type: 'kv',
      rows: [
        { key: 'Combo', value: meta.combo ?? '—' },
        { key: 'Model', value: modelLabel(view.selection) },
        { key: 'Review Round', value: roundText },
        { key: 'Executor Steps', value: String(view.executorSteps) },
        { key: 'Session Tools', value: String(view.sessionActivity.toolCalls) },
        {
          key: 'Tool Failures',
          value: String(view.sessionActivity.toolFailures),
          tone: view.sessionActivity.toolFailures > 0 ? 'danger' : 'muted',
        },
        { key: 'Reasoning Blocks', value: String(view.sessionActivity.reasoningBlocks) },
      ],
    },
  ]

  if (view.timeline !== null && view.timeline !== undefined && view.timeline.tasks.length > 0) {
    overviewBody.push({ type: 'divider' })
    overviewBody.push({
      type: 'progress',
      label: `Timeline · ${view.timeline.title}`,
      done: view.timeline.counts.done,
      total: view.timeline.counts.total,
      detail: timelineProgressDetail(view.timeline),
    })
    overviewBody.push({
      type: 'table',
      columns: ['ID', 'Status', '%', 'Priority', 'Title'],
      rows: timelineTreeRows(view.timeline),
    })
  } else if (view.sessionTodos.length > 0) {
    overviewBody.push({ type: 'divider' })
    overviewBody.push({
      type: 'table',
      columns: ['#', 'Status', 'Todo'],
      rows: view.sessionTodos.map((item) => [String(item.no), item.status, item.text]),
    })
  }

  if (view.plan) {
    overviewBody.push({ type: 'divider' })
    overviewBody.push({ type: 'markdown', content: truncateText(view.plan, PLAN_MARKDOWN_MAX_CHARS) })
  }

  if (view.notes) {
    overviewBody.push({ type: 'divider' })
    overviewBody.push({ type: 'text', text: 'Review Notes', bold: true, tone: 'accent' })
    overviewBody.push({ type: 'markdown', content: truncateText(view.notes, PLAN_MARKDOWN_MAX_CHARS) })
  }

  // Tab 2: Tasks & DAG
  const tasks = taskCounts(view)
  const tasksBody: UiBlockSpec[] = []
  if (tasks.total > 0) {
    const detailParts: string[] = []
    if (tasks.running > 0) detailParts.push(`${tasks.running} running`)
    if (tasks.failed > 0) detailParts.push(`${tasks.failed} failed`)
    tasksBody.push({
      type: 'progress',
      label: 'DAG Tasks',
      done: tasks.done,
      total: tasks.total,
      ...(detailParts.length > 0 ? { detail: detailParts.join(' · ') } : {}),
    })
    tasksBody.push({
      type: 'table',
      columns: ['ID', 'Title', 'Mode', 'Status', 'Tools', 'Verify'],
      rows: view.taskItems.map((item) => [
        item.id,
        truncateText(item.title, 48),
        item.mode,
        item.status,
        item.toolFailures > 0 ? `${item.toolCalls} (${item.toolFailures} fail)` : String(item.toolCalls),
        item.verifyPassed === true ? 'pass' : item.verifyPassed === false ? 'fail' : '—',
      ]),
    })
  } else {
    tasksBody.push({ type: 'text', text: 'No structured DAG tasks in the current plan.', tone: 'muted' })
  }

  if (view.lastTaskResults.length > 0) {
    tasksBody.push({ type: 'divider' })
    tasksBody.push({ type: 'text', text: 'Latest Task Results', bold: true, tone: 'accent' })
    tasksBody.push({
      type: 'table',
      columns: ['ID', 'Status', 'Verify', 'Files', 'Summary'],
      rows: view.lastTaskResults.map((res) => [
        res.id,
        res.status,
        res.verify.passed ? 'pass' : 'fail',
        String(res.filesChanged.length),
        truncateText(res.summary.replace(/\s+/g, ' ').trim() || '—', SUMMARY_MAX_CELL_CHARS),
      ]),
    })
  }

  // Tab 3: Phases & Activity
  const phasesBody: UiBlockSpec[] = [
    {
      type: 'kv',
      rows: [
        { key: 'Current Phase Tools', value: `${view.phase.toolCalls} (${view.phase.toolFailures} fail)` },
        { key: 'Turn Tools', value: `${view.activity.toolCalls} (${view.activity.toolFailures} fail)` },
        { key: 'Session Tools', value: `${view.sessionActivity.toolCalls} (${view.sessionActivity.toolFailures} fail)` },
        { key: 'Session Steps', value: String(view.sessionSteps) },
        { key: 'Role Switches', value: String(view.switches) },
        { key: 'Top Tools', value: topToolsSummary(view.sessionActivity) },
      ],
    },
  ]

  if (view.phaseLog.length > 0) {
    phasesBody.push({ type: 'divider' })
    phasesBody.push({
      type: 'table',
      columns: ['Role', 'Round', 'Reason', 'Steps', 'Tools', 'Summary'],
      rows: view.phaseLog.slice(-MAX_PHASE_LOG_ROWS).map(formatPhaseRow),
    })
  } else {
    phasesBody.push({ type: 'text', text: 'No completed phases recorded yet.', tone: 'muted' })
  }

  return [
    {
      type: 'tabs',
      activeId: 'overview',
      tabs: [
        { id: 'overview', title: 'Overview & Plan', body: overviewBody },
        { id: 'tasks', title: 'Tasks & DAG', body: tasksBody },
        { id: 'phases', title: 'Phases & Activity', body: phasesBody },
      ],
    },
  ]
}

/** Lightweight replay projection for `onSessionReplay(['plugin:dsh-orchestrator/'], ...)`. */
export function buildReplayProjection(
  records: readonly UiPluginRecord[],
  sessionId: string,
): UiReplayProjectionResult {
  let latestRole: Record<string, unknown> | undefined
  let latestDone: Record<string, unknown> | undefined
  let lastPhaseSummary: string | undefined

  for (const rec of records) {
    if (rec.data === null || typeof rec.data !== 'object') continue
    const data = rec.data as Record<string, unknown>
    if (rec.type === ROLE_RECORD) {
      latestRole = data
      if (data.reason === 'done' && typeof data.summary === 'string' && data.summary.trim() !== '') {
        latestDone = data
      }
    } else if (rec.type === PHASE_RECORD) {
      const card = data.card as { replies?: { text?: unknown }[] } | undefined
      const tail = card?.replies?.[card.replies.length - 1]?.text
      if (typeof tail === 'string' && tail.trim() !== '') lastPhaseSummary = tail
    }
  }

  const cards: UiTranscriptCardSpec[] = []
  if (latestDone) {
    cards.push({
      id: 'final-summary',
      title: 'Orchestrator Summary',
      tone: 'accent',
      collapsible: true,
      blocks: [
        { type: 'markdown', content: truncateText(String(latestDone.summary), PLAN_MARKDOWN_MAX_CHARS) },
      ],
    })
  }

  let dock: UiDockSpec | null = null
  if (latestRole && (latestRole.role === 'planner' || latestRole.role === 'executor')) {
    const roleBadge = latestRole.role === 'planner'
      ? { label: '◆ Planner', tone: 'accent' as const }
      : { label: '▸ Executor', tone: 'success' as const }
    const badges: { label: string; tone: UiTone }[] = [roleBadge]
    if (typeof latestRole.reviewRound === 'number' && latestRole.reviewRound > 0) {
      badges.push({ label: `R${latestRole.reviewRound}`, tone: 'accent' })
    }
    const blocks: UiBlockSpec[] = [{ type: 'badges', items: badges }]
    if (lastPhaseSummary) {
      blocks.push({ type: 'text', text: truncateText(lastPhaseSummary.replace(/\s+/g, ' ').trim(), 120), tone: 'muted' })
    }
    dock = {
      id: DOCK_ID,
      priority: 10,
      maxLines: 3,
      scope: { sessionId },
      blocks,
      actions: [{ id: 'inspect', label: 'Inspect (Alt+O)', tone: 'primary' }],
    }
  }

  return {
    ...(cards.length > 0 ? { cards } : {}),
    ...(dock !== null ? { dock } : {}),
  }
}

export interface MountOrchestratorUiSurfaceHooks {
  getLatestView: () => OrchestratorUiSnapshot | null
  onAction?: (actionId: string, sessionId?: string) => void | Promise<void>
}

/**
 * Mount optional Tier-A `ctx.uiSurface` integration for `@aiwayds/dsh-orchestrator`.
 * Resolves `ctx.uiSurface` lazily so Cordis plugin startup order cannot drop it.
 */
export function mountOrchestratorUiSurface(
  ctx: unknown,
  hooks: MountOrchestratorUiSurfaceHooks,
): MountedOrchestratorUiSurface {
  let surface: UiSurfaceLike | undefined
  let panelDisposable: UiDisposable | undefined
  let statusDisposable: UiDisposable | undefined
  let replayDisposable: UiDisposable | undefined
  let disposed = false
  let lastSessionId: string | undefined

  function refreshPanel(snapshot?: OrchestratorUiSnapshot | null): void {
    if (!surface) return
    const current = snapshot !== undefined ? snapshot : hooks.getLatestView()
    surface.updatePanel(PANEL_ID, {
      title: 'Orchestrator Inspector',
      blocks: buildOrchestratorInspectorBlocks(current?.view ?? null, current?.meta),
    })
  }

  function ensureSurface(): UiSurfaceLike | undefined {
    if (disposed) return undefined
    if (surface) return surface
    const resolved = resolveUiSurface(ctx)
    if (!resolved) return undefined
    surface = resolved

    const initial = hooks.getLatestView()
    panelDisposable = surface.registerPanel({
      id: PANEL_ID,
      title: 'Orchestrator Inspector',
      size: 'xlarge',
      blocks: buildOrchestratorInspectorBlocks(initial?.view ?? null, initial?.meta),
      actions: [{ id: 'refresh', label: 'Refresh', tone: 'ghost' }],
      onAction: async (actionId, _payload, sessionId) => {
        if (actionId === 'refresh') {
          refreshPanel()
          return { refreshed: true }
        }
        await hooks.onAction?.(actionId, sessionId)
        return { ok: true }
      },
    })

    if (typeof surface.onSessionReplay === 'function') {
      replayDisposable = surface.onSessionReplay(
        ['plugin:dsh-orchestrator/'],
        (sessionId, records) => buildReplayProjection(records, sessionId),
      )
    }
    return surface
  }

  ensureSurface()

  return {
    get active(): boolean {
      return ensureSurface() !== undefined
    },

    syncSession(sessionId: string, view: OrchestratorView, meta?: OrchestratorUiMeta): void {
      const svc = ensureSurface()
      if (!svc) return
      lastSessionId = sessionId

      const dock = buildOrchestratorDockSpec(view, { sessionId, ...meta })
      if (dock === null) {
        svc.removeDock(DOCK_ID, { sessionId })
      } else {
        svc.upsertDock({
          ...dock,
          onAction: async (actionId, _payload, targetSessionId) => {
            if (actionId === 'inspect') {
              refreshPanel({ sessionId: targetSessionId ?? sessionId, view, meta })
              svc.openPanel(PANEL_ID, { sessionId: targetSessionId ?? sessionId })
              return { opened: PANEL_ID }
            }
            await hooks.onAction?.(actionId, targetSessionId ?? sessionId)
            return { ok: true }
          },
        })
      }

      const status = buildOrchestratorStatusSpec(view)
      if (status === null) {
        statusDisposable?.dispose()
        statusDisposable = undefined
      } else {
        statusDisposable = svc.registerStatus(status)
      }

      refreshPanel({ sessionId, view, meta })
    },

    openInspector(sessionId?: string, view?: OrchestratorView, meta?: OrchestratorUiMeta): boolean {
      const svc = ensureSurface()
      if (!svc) return false
      if (view !== undefined) {
        refreshPanel({ sessionId: sessionId ?? lastSessionId ?? '', view, meta })
      } else {
        refreshPanel()
      }
      svc.openPanel(PANEL_ID, {
        ...(sessionId ?? lastSessionId ? { sessionId: sessionId ?? lastSessionId } : {}),
      })
      return true
    },

    dispose(): void {
      if (disposed) return
      disposed = true
      statusDisposable?.dispose()
      statusDisposable = undefined
      panelDisposable?.dispose()
      panelDisposable = undefined
      replayDisposable?.dispose()
      replayDisposable = undefined
      if (surface && lastSessionId) {
        surface.removeDock(DOCK_ID, { sessionId: lastSessionId })
      }
      surface = undefined
    },
  }
}
