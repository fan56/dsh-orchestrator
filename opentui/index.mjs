/**
 * Tier-B OpenTUI Slot plugin entry for `@aiwayds/dsh-orchestrator` (ADR-0015).
 *
 * Pure zero-build ESM using `@opentui/solid`'s runtime reconciler primitives
 * (`createElement`, `setProp`, `insert`) injected as host singletons by
 * `@opentui/core/runtime-plugin`. No JSX transpilation or Solid build step is
 * required; Node tests can also invoke `createOpenTuiPlugin()` with a custom
 * `runtime` stub or inspect pure view-model helpers directly.
 */

export const PLUGIN_ID = '@aiwayds/dsh-orchestrator'
export const API_VERSION = 1

/** Render a 12-char colored/plain segmented progress bar for terminal output. */
function formatAsciiSegBar(tasks, progress, width = 14) {
  const counts = { done: 0, active: 0, paused: 0, blocked: 0, pending: 0 }
  let leafTotal = 0
  for (const t of tasks) {
    if (!t || t.kind !== 'leaf' || t.status === 'retired') continue
    leafTotal += 1
    if (counts[t.status] !== undefined) counts[t.status] += 1
    else counts.pending += 1
  }
  if (leafTotal === 0) {
    const filled = Math.round(Math.max(0, Math.min(1, progress)) * width)
    return `${'█'.repeat(filled)}${'░'.repeat(Math.max(0, width - filled))}`
  }
  const segs = [
    ['done', '█'],
    ['active', '▓'],
    ['blocked', '▒'],
    ['paused', '▒'],
    ['pending', '░'],
  ]
  const lens = segs.map(([k]) => Math.round((counts[k] / leafTotal) * width))
  segs.forEach(([k], i) => {
    if (k !== 'pending' && counts[k] > 0 && lens[i] === 0) lens[i] = 1
  })
  let sum = lens.reduce((a, b) => a + b, 0)
  while (sum > width) {
    const idx = lens.reduce((best, c, i) => (c > lens[best] ? i : best), 0)
    lens[idx] -= 1
    sum -= 1
  }
  while (sum < width) {
    lens[lens.length - 1] += 1
    sum += 1
  }
  return segs.map(([, ch], i) => (lens[i] > 0 ? ch.repeat(lens[i]) : '')).join('')
}

/** Build indented ASCII tree lines for a Timeline snapshot (used in cards & Inspector). */
export function buildTimelineCardLines(timeline) {
  if (!timeline || typeof timeline !== 'object' || !Array.isArray(timeline.tasks) || timeline.tasks.length === 0) {
    return []
  }
  const counts = timeline.counts && typeof timeline.counts === 'object'
    ? timeline.counts
    : { done: 0, active: 0, pending: 0, blocked: 0, paused: 0, total: 0 }
  const pct = Math.round(Math.max(0, Math.min(1, Number(timeline.progress ?? 0))) * 100)
  const bar = formatAsciiSegBar(timeline.tasks, Number(timeline.progress ?? 0), 14)
  const extras = []
  if (counts.paused > 0) extras.push(`${counts.paused} paused`)
  if (counts.blocked > 0) extras.push(`${counts.blocked} blocked`)
  const lines = [
    `🌳 ${timeline.title ?? timeline.treeId}  ${bar} ${pct}% (${counts.done}/${counts.total})${extras.length > 0 ? ` · ${extras.join(' · ')}` : ''}`,
  ]
  const glyph = { done: '✓', active: '●', paused: '⏸', blocked: '⊘', pending: '○', retired: '−' }
  const byParent = new Map()
  for (const t of timeline.tasks) {
    if (!t || typeof t !== 'object') continue
    const p = t.parent ?? null
    if (!byParent.has(p)) byParent.set(p, [])
    byParent.get(p).push(t)
  }
  const visit = (parent, prefix) => {
    const kids = byParent.get(parent) ?? []
    kids.forEach((t, idx) => {
      const isLast = idx === kids.length - 1
      const branch = `${prefix}${isLast ? '└─ ' : '├─ '}`
      const nextPrefix = `${prefix}${isLast ? '   ' : '│  '}`
      const g = glyph[t.status] ?? '○'
      const prio = t.priority ? ` [${t.priority}]` : ''
      const tPct = `${Math.round(Math.max(0, Math.min(1, Number(t.progress ?? 0))) * 100)}%`
      const idChip = t.kind === 'leaf' ? `[${t.id}] ` : ''
      lines.push(`${branch}${g} ${idChip}${t.title}${prio} ${tPct}`)
      if (t.kind === 'leaf' && (t.status === 'active' || t.status === 'paused' || t.status === 'blocked') && t.note) {
        lines.push(`${nextPrefix}   └ ${t.note}`)
      }
      if (t.kind === 'group') visit(t.id, nextPrefix)
    })
  }
  visit(null, '')
  return lines
}

/** Build a compact single-line summary for the `session.dock` slot. */
export function buildDockSummary(state) {
  if (!state || typeof state !== 'object') {
    return { active: false, role: 'idle', text: '', badges: [] }
  }
  const role = state.role ?? null
  if (role === null) {
    return { active: false, role: 'idle', text: '', badges: [] }
  }
  const round = typeof state.reviewRound === 'number' ? state.reviewRound : 0
  const maxRound = typeof state.maxReviewRounds === 'number' ? state.maxReviewRounds : undefined
  const roundText = maxRound !== undefined ? `R${round}/${maxRound}` : `R${round}`
  const model = state.selection && state.selection.provider && state.selection.model
    ? `${state.selection.provider}/${state.selection.model}`
    : ''
  const tasks = Array.isArray(state.taskItems) ? state.taskItems : []
  const taskDone = tasks.filter(t => t && t.status === 'completed').length
  const tl = state.timeline && typeof state.timeline === 'object' && state.timeline.counts && state.timeline.counts.total > 0
    ? state.timeline
    : null
  const todos = Array.isArray(state.sessionTodos)
    ? state.sessionTodos
    : (Array.isArray(state.activeCard?.todos) ? state.activeCard.todos : [])
  const todoDone = todos.filter(t => t && t.status === 'completed').length
  let progress = ''
  if (tasks.length > 0) {
    progress = `DAG ${taskDone}/${tasks.length}`
  } else if (tl !== null) {
    const pct = Math.round(Math.max(0, Math.min(1, Number(tl.progress ?? 0))) * 100)
    const extras = []
    if (tl.counts.paused > 0) extras.push(`${tl.counts.paused} paused`)
    if (tl.counts.blocked > 0) extras.push(`${tl.counts.blocked} blocked`)
    progress = `Timeline ${pct}% (${tl.counts.done}/${tl.counts.total})${extras.length > 0 ? ` · ${extras.join(' · ')}` : ''}`
  } else if (todos.length > 0) {
    progress = `Todo ${todoDone}/${todos.length}`
  }
  const badges = [
    String(role).toUpperCase(),
    roundText,
    ...(progress ? [progress] : []),
    ...(model ? [model] : []),
  ]
  return {
    active: true,
    role: String(role),
    badges,
    text: badges.join(' · '),
  }
}

/** Build a structured summary for `session.transcript.card` entries. */
export function buildCardSummary(recordType, recordData) {
  const data = recordData && typeof recordData === 'object' ? recordData : {}
  const role = typeof data.role === 'string' ? data.role : 'orchestrator'
  const reason = typeof data.reason === 'string' ? data.reason : ''
  const selection = data.selection ?? data.model
  const model = selection && selection.provider && selection.model
    ? `${selection.provider}/${selection.model}`
    : ''
  const phaseSource = data.phase ?? data.activity
  const phase = phaseSource && typeof phaseSource === 'object' ? phaseSource : {}
  const toolCalls = typeof phase.toolCalls === 'number' ? phase.toolCalls : 0
  const toolFailures = typeof phase.toolFailures === 'number' ? phase.toolFailures : 0
  const steps = typeof data.phaseSteps === 'number' ? data.phaseSteps : 0
  const isFinal = recordType === 'orchestrator-final' || data.reason === 'done'
  const direct = data.direct ?? data.directAnswer
  const header = [
    isFinal ? `Orchestrator · ${direct === true ? 'Direct' : 'Done'}` : `Orchestrator · ${role.toUpperCase()}`,
    ...(reason && !isFinal ? [reason] : []),
    ...(model ? [model] : []),
  ].join(' · ')
  const metrics = `${steps} step${steps === 1 ? '' : 's'} · ${toolCalls} tool${toolCalls === 1 ? '' : 's'}${toolFailures > 0 ? ` · ${toolFailures} fail` : ''}`
  const timeline = data.timeline && typeof data.timeline === 'object'
    ? data.timeline
    : (data.closedCard && typeof data.closedCard === 'object' ? data.closedCard.timeline : null)
  const timelineLines = !isFinal ? buildTimelineCardLines(timeline) : []
  const summary = typeof data.summary === 'string' ? data.summary.trim() : ''
  const replies = Array.isArray(data.replies) ? data.replies : []
  // A planner's final reply is repeated by the following Final card on done.
  const visibleReplies = data.closeReason === 'done' && role === 'planner' ? replies.slice(0, -1) : replies
  const lastReply = visibleReplies.length > 0 ? visibleReplies[visibleReplies.length - 1] : undefined
  const lastReplyText = typeof lastReply === 'string'
    ? lastReply.trim()
    : (lastReply && typeof lastReply.text === 'string' ? lastReply.text.trim() : '')
  const isOpenPhase = recordType === 'orchestrator-phase' && data.closedSeq === null
  const streamPreview = isOpenPhase && !lastReplyText && typeof data.streamPreview === 'string'
    ? data.streamPreview.trim()
    : ''
  const notes = typeof data.notes === 'string' ? data.notes.trim() : ''
  const plan = typeof data.plan === 'string' ? data.plan.trim().slice(0, 600) : ''
  const body = summary || (!isFinal ? lastReplyText || streamPreview : '') || notes || plan
  return { isFinal, header, metrics, body, timelineLines }
}

/** Build the 3-tab Inspector structure for the `session.panel` slot. */
export function buildInspectorTabs(state) {
  const s = state && typeof state === 'object' ? state : {}
  const tasks = Array.isArray(s.taskItems) ? s.taskItems : []
  const timelineLines = buildTimelineCardLines(s.timeline)
  const phases = Array.isArray(s.phaseLog) ? s.phaseLog : []
  const plan = typeof s.plan === 'string' ? s.plan : ''
  return [
    {
      id: 'overview',
      title: 'Overview & Plan',
      lines: [
        `Role: ${s.role ?? 'off'}`,
        `Reason: ${s.reason ?? '—'}`,
        `Review round: ${s.reviewRound ?? 0}`,
        `Steps: ${s.executorSteps ?? 0}`,
        ...(timelineLines.length > 0 ? ['', ...timelineLines] : []),
        ...(plan ? ['', ...plan.split('\n').slice(0, 40)] : ['(no active plan)']),
      ],
    },
    {
      id: 'tasks',
      title: 'Tasks & DAG',
      lines: tasks.length > 0
        ? tasks.map(t => `[${t.status ?? 'pending'}] ${t.id ?? '?'}: ${t.title ?? ''}${t.error ? ` — ${t.error}` : ''}`)
        : (timelineLines.length > 0 ? timelineLines : ['(no parallel tasks)']),
    },
    {
      id: 'phases',
      title: 'Phases & Activity',
      lines: phases.length > 0
        ? phases.slice(-20).map(p => `${p.role ?? '?'} (${p.openReason ?? '?'} → ${p.closedReason ?? '?'}) R${p.reviewRound ?? 0}`)
        : ['(no completed phases yet)'],
    },
  ]
}

/** Render helper over `@opentui/solid` reconciler primitives. */
function makeElementHelper(ui) {
  return function el(tag, props, children) {
    const node = ui.createElement(tag)
    if (props && typeof props === 'object') {
      for (const [k, v] of Object.entries(props)) {
        if (v !== undefined) ui.setProp(node, k, v)
      }
    }
    if (children !== undefined && children !== null) {
      const list = Array.isArray(children) ? children : [children]
      for (const child of list) {
        if (child !== undefined && child !== null && child !== false) {
          ui.insert(node, child)
        }
      }
    }
    return node
  }
}

async function resolveUiPrimitives(hostCtx) {
  if (hostCtx && hostCtx.runtime && typeof hostCtx.runtime.createElement === 'function') {
    return hostCtx.runtime
  }
  const solid = await import('@opentui/solid')
  return {
    createElement: solid.createElement,
    setProp: solid.setProp,
    insert: solid.insert,
  }
}

function readStateFromRecord(record) {
  if (!record || typeof record !== 'object') return undefined
  return record.data && typeof record.data === 'object' ? record.data : undefined
}

/**
 * Factory invoked by `dsh-opentui`'s Tier-B `loadTierBPlugins`.
 * Registers `session.dock`, `session.transcript.card`, and `session.panel`.
 */
export async function createOpenTuiPlugin(hostCtx) {
  const ui = await resolveUiPrimitives(hostCtx)
  const el = makeElementHelper(ui)
  const readVal = (maybeAccessor) => (typeof maybeAccessor === 'function' ? maybeAccessor() : maybeAccessor)

  return {
    id: PLUGIN_ID,
    slots: {
      'session.dock': (_ctx, props) => {
        const state = props && props.state ? readVal(props.state) : undefined
        const summary = buildDockSummary(state)
        if (!summary.active) return null
        return el(
          'box',
          {
            flexDirection: 'row',
            height: 1,
            width: '100%',
            paddingLeft: 1,
            paddingRight: 1,
          },
          el('text', { fg: '#7aa2f7', wrapMode: 'none' }, `${summary.text}  [Alt+O]`),
        )
      },

      'session.transcript.card': (_ctx, props) => {
        const summary = buildCardSummary(props?.recordType, props?.recordData)
        return el(
          'box',
          {
            flexDirection: 'column',
            border: ['left'],
            borderColor: summary.isFinal ? '#9ece6a' : '#7aa2f7',
            paddingLeft: 1,
            paddingRight: 1,
            width: '100%',
          },
          [
            el('text', { fg: summary.isFinal ? '#9ece6a' : '#7aa2f7', wrapMode: 'none' }, `${summary.header}  (${summary.metrics})`),
            ...(summary.timelineLines && summary.timelineLines.length > 0
              ? [el(
                'box',
                {
                  flexDirection: 'column',
                  paddingLeft: 1,
                  paddingRight: 1,
                  border: ['left'],
                  borderColor: '#565f89',
                },
                summary.timelineLines.map(line => el('text', { fg: '#cfd6e6', wrapMode: 'none' }, line)),
              )]
              : []),
            ...(summary.body ? [el('text', { fg: '#c0caf5', wrapMode: 'word' }, summary.body)] : []),
          ],
        )
      },

      'session.panel': (_ctx, props) => {
        const state = readStateFromRecord(props?.state ? { data: readVal(props.state) } : undefined)
        const tabs = buildInspectorTabs(state)
        const sections = tabs.flatMap(tab => [
          el('text', { fg: '#7aa2f7', wrapMode: 'none' }, `── ${tab.title} ──`),
          ...tab.lines.map(line => el('text', { fg: '#c0caf5', wrapMode: 'word' }, line)),
        ])
        return el(
          'box',
          {
            flexDirection: 'column',
            width: '100%',
            paddingLeft: 1,
            paddingRight: 1,
          },
          [
            el('text', { fg: '#bb9af7', wrapMode: 'none' }, 'Orchestrator Inspector (Esc to close)'),
            ...sections,
          ],
        )
      },
    },
  }
}

export default {
  id: PLUGIN_ID,
  apiVersion: API_VERSION,
  createOpenTuiPlugin,
}
