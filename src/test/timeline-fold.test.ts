import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  foldTimelinePluginRecord,
  formatTimelineReportStyleHint,
  measureTimelineTree,
  timelineToTodos,
} from '../timeline-fold.js'
import { hasRunnableTimelineWork, isPlanWorkSettled } from '../guards.js'
import { executorDenialReason, plannerDenialReason, PLANNER_ALLOWED_TOOLS, EXECUTOR_DENIED } from '../policy.js'
import { roleProjectionDefinition, summarizeToolCall } from '../projection.js'
import { buildOrchestratorDockSpec, buildOrchestratorInspectorBlocks } from '../ui-surface.js'
import type { TimelineTreeSummary } from '../types.js'
import { buildWorkerPrompt } from '../parallel-runner.js'
import { plannerStateNotice, executorStateNotice } from '../prompts.js'

const sampleTree: TimelineTreeSummary = {
  id: 'tree-1',
  title: 'Timeline support',
  description: 'Replace todo with timeline',
  tasks: [
    { id: 'grp-core', parent: null, title: 'Core', status: 'pending', done: [0, 1], timeShare: 3, priority: null, note: '' },
    { id: 'policy', parent: 'grp-core', title: 'Policy', status: 'done', done: [1, 1], timeShare: 1, priority: null, note: 'Allowed' },
    { id: 'guards', parent: 'grp-core', title: 'Guards', status: 'paused', done: [0, 1], timeShare: 2, priority: 'P0', note: 'Paused by user' },
    { id: 'retired-leaf', parent: 'grp-core', title: 'Old', status: 'retired', done: [0, 1], timeShare: 5, priority: null, note: '' },
    { id: 'docs', parent: null, title: 'Docs', status: 'done', done: [1, 1], timeShare: 1, priority: 'P2', note: 'Updated' },
  ],
}

describe('timeline-fold', () => {
  it('measures weighted progress, excludes retired leaves, and derives group status', () => {
    const snap = measureTimelineTree(sampleTree)
    assert.equal(snap.treeId, 'tree-1')
    assert.equal(snap.counts.total, 3)
    assert.equal(snap.counts.done, 2)
    assert.equal(snap.counts.paused, 1)
    assert.equal(snap.counts.active, 0)
    assert.equal(snap.counts.pending, 0)
    assert.equal(snap.status, 'paused')
    // grp-core has weight 3 and 1/3 done => contributes 3*(1/3)=1; docs has weight 1 and done => 1; total = 2/4 = 0.5
    assert.equal(Math.round(snap.progress * 100), 50)
    assert.equal(snap.tasks.some(t => t.id === 'retired-leaf'), false)
    const grp = snap.tasks.find(t => t.id === 'grp-core')
    assert.equal(grp?.kind, 'group')
    assert.equal(grp?.status, 'paused')
    const todos = timelineToTodos(snap)
    assert.equal(todos.length, 3)
    assert.equal(todos.filter(t => t.status === 'completed').length, 2)
    assert.equal(todos.find(t => t.text === 'Guards')?.status, 'pending')
  })

  it('folds tree, select, prepared import, import-ready, priority, and remove records', () => {
    let slice = { timelineTrees: {}, timelineActiveTreeId: null as string | null, timelinePreparedImport: null as { callId: string, tree: typeof sampleTree } | null }
    let res = foldTimelinePluginRecord(slice, 'plugin:timeline/tree', { tree: sampleTree })
    assert.equal(res.changed, true)
    assert.equal(res.touchedTreeId, 'tree-1')
    slice = res.next as typeof slice
    assert.equal(slice.timelineActiveTreeId, 'tree-1')

    res = foldTimelinePluginRecord(slice, 'plugin:timeline/priority', { treeId: 'tree-1', taskId: 'docs', priority: 'P0' })
    assert.equal(res.changed, true)
    slice = res.next as typeof slice
    assert.equal((slice.timelineTrees as Record<string, typeof sampleTree>)['tree-1']?.tasks.find(t => t.id === 'docs')?.priority, 'P0')

    const imported = { ...sampleTree, id: 'tree-2', title: 'Imported' }
    res = foldTimelinePluginRecord(slice, 'plugin:timeline/import', { callId: 'c-1', tree: imported, prepared: true })
    assert.equal(res.touchedTreeId, null)
    slice = res.next as typeof slice
    assert.equal(slice.timelineActiveTreeId, 'tree-1')

    res = foldTimelinePluginRecord(slice, 'plugin:timeline/import-ready', { callId: 'c-1' })
    assert.equal(res.changed, true)
    assert.equal(res.touchedTreeId, 'tree-2')
    slice = res.next as typeof slice
    assert.equal(slice.timelineActiveTreeId, 'tree-2')

    res = foldTimelinePluginRecord(slice, 'plugin:timeline/select', { treeId: 'tree-1' })
    assert.equal(res.touchedTreeId, 'tree-1')
    slice = res.next as typeof slice

    res = foldTimelinePluginRecord(slice, 'plugin:timeline/remove', { treeId: 'tree-1' })
    assert.equal(res.changed, true)
    slice = res.next as typeof slice
    assert.equal(slice.timelineActiveTreeId, 'tree-2')
  })

  it('produces unslop + talk-like-human report style guidance without backticks', () => {
    const hint = formatTimelineReportStyleHint()
    assert.ok(hint.includes('NO backticks'))
    assert.ok(hint.includes('160 characters'))
    assert.ok(hint.includes('赋能'))
  })
})

describe('timeline guards & policy', () => {
  it('ignores paused and blocked leaves in Guard 2 settlement check', () => {
    const snap = measureTimelineTree(sampleTree)
    assert.equal(hasRunnableTimelineWork(snap), false)
    assert.equal(isPlanWorkSettled({ timeline: snap, timelinePlanTreeId: 'tree-1', sessionTodos: [] }), true)

    const withPending = measureTimelineTree({
      ...sampleTree,
      tasks: [...sampleTree.tasks, { id: 'left', parent: null, title: 'Left', status: 'pending', done: [0, 1], timeShare: 1, priority: null, note: '' }],
    })
    assert.equal(hasRunnableTimelineWork(withPending), true)
    assert.equal(isPlanWorkSettled({ timeline: withPending, timelinePlanTreeId: 'tree-1', sessionTodos: [{ no: 1, text: 'Old', status: 'completed' }] }), false)
  })

  it('allows all 5 timeline tools for planner and denies only timeline_reply for executor', () => {
    for (const name of ['timeline_tree', 'timeline_tasks', 'timeline_pull', 'timeline_read', 'timeline_reply']) {
      assert.ok(PLANNER_ALLOWED_TOOLS.has(name), `planner should allow ${name}`)
    }
    assert.ok(EXECUTOR_DENIED.includes('timeline_reply'))
    assert.equal(EXECUTOR_DENIED.includes('timeline_tree'), false)
    assert.equal(EXECUTOR_DENIED.includes('timeline_tasks'), false)
    const deniedMsg = executorDenialReason('timeline_reply')
    assert.ok(deniedMsg && deniedMsg.includes('timeline_tasks'))
    const gateMsg = plannerDenialReason('read', {}, { requireChecklist: 'timeline' })
    assert.ok(gateMsg && gateMsg.includes('timeline_tree'))
  })
})

describe('timeline projection, prompts, and UI surfaces', () => {
  it('folds plugin:timeline/tree into projection state and does not fake-activate on step/start', () => {
    let state = roleProjectionDefinition.init({ id: 's-1', createdAt: 1, cwd: '/tmp' } as never, 0 as never)
    state = roleProjectionDefinition.apply(state, {
      seq: 1,
      time: 100,
      type: 'plugin:dsh-orchestrator/role',
      ignorable: true,
      data: { role: 'planner', reason: 'activate', plan: null, notes: null, reviewRound: 0, prev: null, selection: null },
    } as never)
    state = roleProjectionDefinition.apply(state, {
      seq: 2,
      time: 101,
      type: 'plugin:timeline/tree',
      ignorable: true,
      data: { tree: { ...sampleTree, tasks: [{ id: 'p1', parent: null, title: 'Step A', status: 'pending', done: [0, 1], timeShare: 1, priority: null, note: '' }] } },
    } as never)
    assert.equal(state.timelinePlanTreeId, 'tree-1')
    assert.equal(state.timeline?.tasks[0]?.status, 'pending')
    assert.equal(state.activeCard?.timeline?.treeId, 'tree-1')
    state = roleProjectionDefinition.apply(state, { seq: 3, time: 102, type: 'step/start' } as never)
    assert.equal(state.timeline?.tasks[0]?.status, 'pending')
    assert.equal(state.sessionTodos[0]?.status, 'pending')
  })

  it('summarizes timeline tool calls and emits Timeline hints in prompts & worker prompts', () => {
    assert.equal(summarizeToolCall('timeline_tree', JSON.stringify({ action: 'start', title: 'My tree' })), 'start · My tree')
    assert.equal(summarizeToolCall('timeline_tasks', JSON.stringify({ tasks: [{ id: 'a', status: 'done' }] })), '1 task · a=done')
    assert.ok(buildWorkerPrompt({ id: 'a', dependsOn: [], writes: [], title: 'A', instruction: 'do', verify: 'ok' }, 'goal', '/repo', 'tree-1').includes('Timeline: tree=tree-1; tasks=a'))
    assert.ok(plannerStateNotice({ plan: null, reviewRound: 0, maxReviewRounds: 5, interrupted: false, planTruncated: false, taskTracker: 'timeline', timelineTreeId: 'tree-1' }).includes('Task tracker: Timeline (tree: tree-1)'))
    assert.ok(executorStateNotice('go', '# P\n## Steps\n1. [a] do', null, false, undefined, { taskTracker: 'timeline', treeId: 'tree-1' }).includes('NEVER call `timeline_reply`'))
  })

  it('renders Timeline in ui-surface and OpenTUI Tier-B dock/card/inspector', async () => {
    const { buildCardSummary, buildDockSummary, buildInspectorTabs } = await import('../../opentui/index.mjs' as string) as {
      buildDockSummary: (s: unknown) => { text: string }
      buildCardSummary: (t: string, d: unknown) => { timelineLines: string[] }
      buildInspectorTabs: (s: unknown) => Array<{ id: string, lines: string[] }>
    }
    const snap = measureTimelineTree(sampleTree)
    const view = {
      ...roleProjectionDefinition.init({ id: 's-1', createdAt: 1, cwd: '/tmp' } as never, 0 as never),
      role: 'executor' as const,
      reason: 'handoff' as const,
      timeline: snap,
      timelinePlanTreeId: 'tree-1',
    }
    const dock = buildOrchestratorDockSpec(view, { sessionId: 's-1' })
    assert.ok(dock && dock.blocks.some(b => b.type === 'progress' && b.label === 'Timeline' && b.detail?.includes('1 paused')))
    const blocks = buildOrchestratorInspectorBlocks(view)
    assert.equal(blocks[0]?.type, 'tabs')

    const tierBDock = buildDockSummary(view)
    assert.ok(tierBDock.text.includes('Timeline 50% (2/3) · 1 paused'))
    const tierBCard = buildCardSummary('orchestrator-phase', { role: 'executor', reason: 'handoff', timeline: snap })
    assert.ok(tierBCard.timelineLines.length > 0)
    assert.ok(tierBCard.timelineLines[0]?.includes('Timeline support'))
    assert.ok(tierBCard.timelineLines.some(line => line.includes('[guards]') && line.includes('[P0]')))
    const tabs = buildInspectorTabs(view)
    assert.ok(tabs[0]?.lines.some(line => line.includes('Timeline support')))
  })
})
