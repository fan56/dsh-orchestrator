import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  DOCK_ID,
  ORCHESTRATOR_PLUGIN_ID,
  PANEL_ID,
  STATUS_ID,
  buildOrchestratorDockSpec,
  buildOrchestratorInspectorBlocks,
  buildOrchestratorStatusSpec,
  buildReplayProjection,
  mountOrchestratorUiSurface,
  resolveUiSurface,
  type UiDockSpec,
  type UiPanelRegistration,
  type UiPluginRecord,
  type UiReplayProjectionResult,
  type UiStatusSpec,
  type UiSurfaceLike,
} from '../ui-surface.js'
import type { OrchestratorView } from '../types.js'
import { PHASE_RECORD, ROLE_RECORD } from '../types.js'

function makeView(overrides: Partial<OrchestratorView> = {}): OrchestratorView {
  return {
    role: 'planner',
    reason: 'activate',
    plan: null,
    notes: null,
    reviewRound: 0,
    prev: null,
    selection: { provider: 'deepseek', model: 'deepseek-reasoner' },
    restore: null,
    consecutiveFailures: 0,
    executorSteps: 0,
    turnSteps: 0,
    switches: 1,
    history: [],
    activity: { toolCalls: 0, toolFailures: 0, reasoningBlocks: 0, byTool: {} },
    phase: { toolCalls: 0, toolFailures: 0, reasoningBlocks: 0, byTool: {} },
    activeCard: null,
    sessionActivity: { toolCalls: 0, toolFailures: 0, reasoningBlocks: 0, byTool: {} },
    sessionSteps: 0,
    sessionTodos: [],
    timelineTrees: {},
    timelineActiveTreeId: null,
    timelinePlanTreeId: null,
    timeline: null,
    running: false,
    tasks: [],
    parallelizable: false,
    taskItems: [],
    lastTaskResults: [],
    phaseLog: [],
    ...overrides,
  }
}

function makeFakeSurface() {
  const statuses = new Map<string, UiStatusSpec>()
  const docks = new Map<string, UiDockSpec>()
  const panels = new Map<string, UiPanelRegistration>()
  const opened: Array<{ panelId: string; params?: Record<string, unknown> }> = []
  const scopedPlugins: string[] = []
  let replayHandler: ((sessionId: string, records: readonly UiPluginRecord[]) => UiReplayProjectionResult) | undefined

  const makeApi = (pluginId: string): UiSurfaceLike => ({
    forPlugin(id: string) {
      scopedPlugins.push(id)
      return makeApi(id)
    },
    registerStatus(def) {
      const key = `${pluginId}:${def.id}`
      statuses.set(key, def)
      return { dispose: () => { statuses.delete(key) } }
    },
    upsertDock(def) {
      docks.set(`${pluginId}:${def.id}`, def)
    },
    removeDock(id) {
      docks.delete(`${pluginId}:${id}`)
    },
    registerPanel(def) {
      const key = `${pluginId}:${def.id}`
      panels.set(key, def)
      return { dispose: () => { panels.delete(key) } }
    },
    openPanel(panelId, params) {
      opened.push({ panelId, params })
    },
    updatePanel(panelId, patch) {
      const key = `${pluginId}:${panelId}`
      const prev = panels.get(key)
      if (!prev) return
      panels.set(key, {
        ...prev,
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.blocks !== undefined ? { blocks: patch.blocks } : {}),
        ...(patch.actions !== undefined ? { actions: patch.actions } : {}),
      })
    },
    onSessionReplay(_prefixes, project) {
      replayHandler = project
      return { dispose: () => { replayHandler = undefined } }
    },
  })

  return {
    service: makeApi('default'),
    statuses,
    docks,
    panels,
    opened,
    scopedPlugins,
    getReplayHandler: () => replayHandler,
  }
}

describe('orchestrator ui-surface (Tier A)', () => {
  it('resolveUiSurface returns undefined when absent or incomplete and isolates via forPlugin', () => {
    assert.equal(resolveUiSurface(null), undefined)
    assert.equal(resolveUiSurface({}), undefined)
    assert.equal(resolveUiSurface({ get: () => ({ registerStatus: () => {} }) }), undefined)

    const fake = makeFakeSurface()
    const scoped = resolveUiSurface({ get: (name: string) => (name === 'uiSurface' ? fake.service : undefined) })
    assert.ok(scoped)
    assert.deepEqual(fake.scopedPlugins, [ORCHESTRATOR_PLUGIN_ID])
  })

  it('buildOrchestratorDockSpec and StatusSpec return null when off and rich blocks when active', () => {
    assert.equal(buildOrchestratorDockSpec(makeView({ role: null }), { sessionId: 's-1' }), null)
    assert.equal(buildOrchestratorStatusSpec(makeView({ role: null })), null)

    const view = makeView({
      role: 'executor',
      running: true,
      reviewRound: 2,
      phase: { toolCalls: 5, toolFailures: 1, reasoningBlocks: 2, byTool: { read_file: 3, bash: 2 } },
      taskItems: [
        { id: 't1', title: 'A', dependsOn: [], mode: 'subagent', status: 'completed', toolCalls: 2, toolFailures: 0, reasoningBlocks: 1 },
        { id: 't2', title: 'B', dependsOn: ['t1'], mode: 'subagent', status: 'running', toolCalls: 1, toolFailures: 0, reasoningBlocks: 0 },
        { id: 't3', title: 'C', dependsOn: ['t1'], mode: 'inline', status: 'failed', toolCalls: 2, toolFailures: 1, reasoningBlocks: 1 },
      ],
    })
    const dock = buildOrchestratorDockSpec(view, { sessionId: 's-1', maxReviewRounds: 4 })
    assert.ok(dock)
    assert.equal(dock.id, DOCK_ID)
    assert.deepEqual(dock.scope, { sessionId: 's-1' })
    assert.equal(dock.maxLines, 3)
    assert.equal(dock.blocks[0]?.type, 'badges')
    assert.equal(dock.blocks[1]?.type, 'progress')
    assert.deepEqual(dock.actions?.[0], { id: 'inspect', label: 'Inspect (Alt+O)', tone: 'primary' })

    const status = buildOrchestratorStatusSpec(view)
    assert.ok(status)
    assert.equal(status.id, STATUS_ID)
    assert.equal(status.text, '▸ Executor · 1/3')
  })

  it('buildOrchestratorInspectorBlocks returns empty state when idle and 3 tabs when populated', () => {
    const empty = buildOrchestratorInspectorBlocks(null)
    assert.equal(empty.length, 1)
    assert.equal(empty[0]?.type, 'text')

    const blocks = buildOrchestratorInspectorBlocks(
      makeView({
        plan: '# Plan\n- Step 1',
        notes: 'Check edge case',
        parallelizable: true,
        sessionTodos: [{ no: 1, text: 'Inspect files', status: 'completed' }],
        taskItems: [
          { id: 't1', title: 'Refactor', dependsOn: [], mode: 'subagent', status: 'completed', toolCalls: 3, toolFailures: 0, reasoningBlocks: 1, verifyPassed: true },
        ],
        lastTaskResults: [
          {
            id: 't1',
            title: 'Refactor',
            mode: 'subagent',
            status: 'completed',
            filesChanged: ['src/a.ts'],
            verify: { cmd: 'pnpm test', passed: true, snippet: 'ok' },
            summary: 'All green',
            error: null,
            replanTrigger: null,
          },
        ],
        sessionActivity: { toolCalls: 4, toolFailures: 0, reasoningBlocks: 2, byTool: { read_file: 3, bash: 1 } },
        phaseLog: [
          {
            openSeq: 1,
            role: 'planner',
            openReason: 'activate',
            closedReason: 'handoff',
            reviewRound: 0,
            startedAt: 1000,
            closedAt: 2000,
            phaseSteps: 2,
            replies: [{ seq: 3, text: 'Plan ready' }],
          },
        ],
      }),
      { combo: 'orchestrator', maxReviewRounds: 3 },
    )
    assert.equal(blocks.length, 1)
    assert.equal(blocks[0]?.type, 'tabs')
    if (blocks[0]?.type === 'tabs') {
      assert.deepEqual(
        blocks[0].tabs.map((t) => t.id),
        ['overview', 'tasks', 'phases'],
      )
    }
  })

  it('mountOrchestratorUiSurface supports lazy resolution, dock inspect, refresh, replay, and dispose', async () => {
    const fake = makeFakeSurface()
    let serviceReady = false
    let latestView = makeView({ role: 'planner', plan: '# Live Plan' })
    const ctx = {
      get: (name: string) => (name === 'uiSurface' && serviceReady ? fake.service : undefined),
    }

    const mount = mountOrchestratorUiSurface(ctx, {
      getLatestView: () => ({ sessionId: 's-1', view: latestView, meta: { combo: 'orchestrator' } }),
    })
    assert.equal(mount.active, false)
    assert.equal(mount.openInspector('s-1'), false)

    // Service comes online later — mount attaches lazily.
    serviceReady = true
    mount.syncSession('s-1', latestView, { combo: 'orchestrator' })
    assert.equal(mount.active, true)
    assert.ok(fake.docks.has(`${ORCHESTRATOR_PLUGIN_ID}:${DOCK_ID}`))
    assert.ok(fake.statuses.has(`${ORCHESTRATOR_PLUGIN_ID}:${STATUS_ID}`))
    assert.ok(fake.panels.has(`${ORCHESTRATOR_PLUGIN_ID}:${PANEL_ID}`))

    const dock = fake.docks.get(`${ORCHESTRATOR_PLUGIN_ID}:${DOCK_ID}`)!
    await dock.onAction?.('inspect', undefined, 's-1')
    assert.equal(fake.opened.length, 1)
    assert.equal(fake.opened[0]?.panelId, PANEL_ID)

    latestView = makeView({ role: 'executor', reviewRound: 1, plan: '# Updated' })
    const panel = fake.panels.get(`${ORCHESTRATOR_PLUGIN_ID}:${PANEL_ID}`)!
    await panel.onAction?.('refresh', undefined, 's-1')
    const updatedPanel = fake.panels.get(`${ORCHESTRATOR_PLUGIN_ID}:${PANEL_ID}`)!
    assert.equal(updatedPanel.blocks?.[0]?.type, 'tabs')

    // Replay handler produces summary card + active dock.
    const replay = fake.getReplayHandler()?.('s-1', [
      { type: ROLE_RECORD, data: { role: 'planner', reviewRound: 1 } },
      { type: ROLE_RECORD, data: { role: 'planner', reason: 'done', summary: 'Finished cleanly' } },
      { type: PHASE_RECORD, data: { card: { replies: [{ text: 'Final note' }] } } },
    ])
    assert.equal(replay?.cards?.[0]?.id, 'final-summary')
    assert.equal(replay?.dock?.id, DOCK_ID)

    // Turning off removes dock and status.
    mount.syncSession('s-1', makeView({ role: null }))
    assert.equal(fake.docks.size, 0)
    assert.equal(fake.statuses.size, 0)

    mount.dispose()
    assert.equal(fake.panels.size, 0)
    assert.equal(fake.getReplayHandler(), undefined)

    // Pure replay helper also works directly.
    const direct = buildReplayProjection([], 's-1')
    assert.deepEqual(direct, {})
  })
})
