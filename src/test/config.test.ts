import { test } from 'node:test'
import assert from 'node:assert/strict'
import Orchestrator, { Config } from '../index.js'

/**
 * cordis loads a plugin through `unwrapExports`, which prefers `module.default`.
 * The schema it applies is therefore `defaultExport.Config`, not a module-level
 * `Config`. If that static is missing, the YAML config reaches the plugin as a
 * plain object and `config.enabled.get()` throws at runtime (web live run,
 * 2026-11-29). This test pins the contract without booting cordis.
 */
test('default export carries the Config schema cordis will read', () => {
  assert.equal(Orchestrator.Config, Config)
})

test('Config(...) yields volatile leaves (boolean and string) with defaults', () => {
  const config = Config({ planner: { provider: 'p', model: 'm', effort: 'high' } })
  assert.equal(config.enabled.get(), false)
  assert.equal(config.planner.provider.get(), 'p')
  assert.equal(config.planner.model.get(), 'm')
  assert.equal(config.planner.effort.get(), 'high')
  assert.equal(config.executor.provider.get(), '')
  assert.equal(config.executorStepCap.get(), 0)
  assert.equal(config.toolFailThreshold.get(), 2)
  assert.equal(config.maxReviewRounds.get(), 10)
  assert.deepEqual(config.plannerSkills.get(), [])
})

test('quotaEnabled defaults to false and accepts an explicit true', () => {
  const defaults = Config({})
  assert.equal(defaults.quotaEnabled.get(), false)
  const on = Config({ quotaEnabled: true })
  assert.equal(on.quotaEnabled.get(), true)
})

test('showInSidebar defaults to true, validates boolean, and is volatile', () => {
  const defaults = Config({})
  assert.equal(defaults.showInSidebar.get(), true)
  const off = Config({ showInSidebar: false })
  assert.equal(off.showInSidebar.get(), false)
  const on = Config({ showInSidebar: true })
  assert.equal(on.showInSidebar.get(), true)
  assert.equal(typeof defaults.showInSidebar.get, 'function')
  assert.throws(() => Config({ showInSidebar: 'yes' as unknown as boolean }))
})

test('timelineAutoOpenSidebar defaults to false, validates boolean, and is volatile', () => {
  const defaults = Config({})
  assert.equal(defaults.timelineAutoOpenSidebar.get(), false)
  const on = Config({ timelineAutoOpenSidebar: true })
  assert.equal(on.timelineAutoOpenSidebar.get(), true)
  const off = Config({ timelineAutoOpenSidebar: false })
  assert.equal(off.timelineAutoOpenSidebar.get(), false)
  assert.equal(typeof defaults.timelineAutoOpenSidebar.get, 'function')
  assert.throws(() => Config({ timelineAutoOpenSidebar: 'yes' as unknown as boolean }))
})

test('Config(...) accepts plannerSkills and keeps skill allowed for planner', async () => {
  const config = Config({ plannerSkills: ['wayfinder', 'grill-me'] })
  assert.deepEqual(config.plannerSkills.get(), ['wayfinder', 'grill-me'])
  const { PLANNER_ALLOWED_TOOLS, plannerDenialReason } = await import('../policy.js')
  assert.ok(PLANNER_ALLOWED_TOOLS.has('skill'))
  assert.equal(plannerDenialReason('skill'), undefined)
})

test('Config(...) accepts the enabled flag and numeric overrides from YAML', () => {
  const config = Config({
    enabled: true,
    planner: { provider: 'opencode-go', model: 'hy4-flash-free', effort: 'high' },
    executor: { provider: 'zai-coding-cn', model: 'glm-5.3-flash', effort: 'high' },
    executorStepCap: 30,
    toolFailThreshold: 2,
    maxReviewRounds: 10,
  })
  assert.equal(config.enabled.get(), true)
  assert.equal(config.executor.model.get(), 'glm-5.3-flash')
  assert.equal(config.maxReviewRounds.get(), 10)
})

test('the planner policy allows reads and memory writes, denies running the work', async () => {
  const { PLANNER_ALLOWED_TOOLS, plannerDenialReason } = await import('../policy.js')
  for (const name of ['read', 'grep', 'web_search', 'topic_search', 'topic_save', 'topic_observe', 'git_inspect', 'orchestrator_handoff']) {
    assert.ok(PLANNER_ALLOWED_TOOLS.has(name), `${name} must be allowed`)
  }
  for (const name of ['read', 'grep', 'web_search', 'topic_search', 'topic_history', 'git_inspect', 'orchestrator_handoff']) {
    assert.equal(plannerDenialReason(name), undefined, `${name} must have no denial reason`)
  }
  for (const name of ['bash', 'write', 'edit', 'subagent', 'use_agent', 'workflow', 'codemode', 'mcp_call', 'cron_create', 'plugin_manager']) {
    const reason = plannerDenialReason(name)
    assert.ok(reason !== undefined, `${name} must be denied`)
    assert.match(reason as string, /does not run the work/)
  }
})

test('the planner receives the full topics-memory surface but not malformed payloads', async () => {
  const { plannerDenialReason } = await import('../policy.js')
  assert.equal(plannerDenialReason('topic_observe', { kind: 'finding', text: 'x' }), undefined)
  assert.equal(plannerDenialReason('topic_save', { title: 't', conclusion: 'c', status: 'draft' }), undefined)
  assert.match(plannerDenialReason('topic_observe', { kind: 'note', text: 'x' }) as string, /kind must be/)
  assert.match(plannerDenialReason('topic_observe', { kind: 'finding', text: 'x'.repeat(1001) }) as string, /limited to 1000/)
  assert.match(plannerDenialReason('topic_save', { title: 't', conclusion: 'c', status: 'weird' }) as string, /status must be/)
  assert.match(plannerDenialReason('working_directory', { cd: '/tmp' }) as string, /working directory/)
  assert.equal(plannerDenialReason('working_directory', {}), undefined)
})

test('working_directory cd follows the session sandbox and the user approval', async () => {
  const { plannerDenialReason } = await import('../policy.js')
  // No cd: unchanged in every mode.
  for (const mode of ['read-only', 'workspace-write', 'danger-full-access'] as const) {
    assert.equal(plannerDenialReason('working_directory', {}, { sandboxMode: mode }), undefined, `${mode} no-cd`)
    assert.equal(plannerDenialReason('working_directory', { cd: null }, { sandboxMode: mode }), undefined, `${mode} cd null`)
  }
  // danger-full-access: cd allowed without approval.
  assert.equal(plannerDenialReason('working_directory', { cd: '/tmp' }, { sandboxMode: 'danger-full-access' }), undefined)
  // Restricted modes: denied, and the message routes through ask_user_question.
  for (const mode of ['read-only', 'workspace-write'] as const) {
    const reason = plannerDenialReason('working_directory', { cd: '/tmp' }, { sandboxMode: mode })
    assert.ok(reason !== undefined, `${mode} must deny`)
    assert.match(reason as string, /ask_user_question/)
    assert.match(reason as string, /cd-approval/)
    assert.match(reason as string, new RegExp(mode))
  }
  // Missing context (historical 2-argument call) stays denied.
  const legacy = plannerDenialReason('working_directory', { cd: '/tmp' })
  assert.ok(legacy !== undefined)
  assert.match(legacy as string, /ask_user_question/)
  // An approval authorizes exactly its own target — nothing else.
  assert.equal(
    plannerDenialReason('working_directory', { cd: '/tmp' }, { sandboxMode: 'workspace-write', cdApproved: '/tmp' }),
    undefined,
    'the approved target passes',
  )
  assert.ok(
    plannerDenialReason('working_directory', { cd: '/etc' }, { sandboxMode: 'workspace-write', cdApproved: '/tmp' }) !== undefined,
    'a different target stays denied',
  )
})

test('an unknown tool defaults to denied with the allowlist rule', async () => {
  const { plannerDenialReason } = await import('../policy.js')
  const reason = plannerDenialReason('some_future_tool')
  assert.ok(reason !== undefined)
  assert.match(reason as string, /not on the planner allowlist/)
})

test('the executor may not ask the user directly; the planner still can', async () => {
  const { executorDenialReason, plannerDenialReason } = await import('../policy.js')
  for (const name of ['ask_user_question', 'create_goal', 'update_goal']) {
    const reason = executorDenialReason(name)
    assert.ok(reason !== undefined, `${name} must be denied for the executor`)
    // The denial must route the question back to the planner, not the user.
    assert.match(reason as string, /planner/i)
    assert.match(reason as string, /stop/i)
  }
  // Anything not on the executor deny list stays untouched (the executor has
  // the full toolset), and the planner's ask path is unaffected.
  assert.equal(executorDenialReason('bash'), undefined)
  assert.equal(executorDenialReason('read'), undefined)
  assert.equal(executorDenialReason('get_goal'), undefined)
  assert.equal(plannerDenialReason('ask_user_question'), undefined)
})

test('the planner owns the session goal: create / read / update allowed, never denied', async () => {
  const { PLANNER_ALLOWED_TOOLS, plannerDenialReason } = await import('../policy.js')
  for (const name of ['get_goal', 'create_goal', 'update_goal']) {
    assert.ok(PLANNER_ALLOWED_TOOLS.has(name), `${name} must be on the planner allowlist`)
    assert.equal(plannerDenialReason(name), undefined, `${name} must have no denial reason`)
  }
})

test('Config(...) defaults plannerExtraTools to [] and accepts string arrays', () => {
  const defaults = Config({})
  assert.deepEqual(defaults.plannerExtraTools.get(), [])
  const custom = Config({ plannerExtraTools: ['webfetch', 'compress'] })
  assert.deepEqual(custom.plannerExtraTools.get(), ['webfetch', 'compress'])
})

test('normalizePlannerExtraTools trims, preserves case, deduplicates, and rejects invalid or injection-like names', async () => {
  const { normalizePlannerExtraTools } = await import('../policy.js')
  assert.deepEqual(
    normalizePlannerExtraTools([
      ' webfetch ', 'WebFetch', 'webfetch', 'billion-context:compress', 'mcp__jev__check',
      'my.plugin/read', 'a', '', '<bad>', 'bad name', 'bad,name', 'bad"quote', 'bad\nline',
      'x'.repeat(129), 'x'.repeat(128), 42, null, undefined, '-starts-with-dash',
    ]),
    ['webfetch', 'WebFetch', 'billion-context:compress', 'mcp__jev__check', 'my.plugin/read', 'a', 'x'.repeat(128)],
  )
  assert.deepEqual(normalizePlannerExtraTools(undefined), [])
  assert.deepEqual(normalizePlannerExtraTools(['<script>']), [])
})

test('effectivePlannerExtraTools excludes built-in PLANNER_ALLOWED_TOOLS names', async () => {
  const { effectivePlannerExtraTools, PLANNER_ALLOWED_TOOLS } = await import('../policy.js')
  assert.ok(PLANNER_ALLOWED_TOOLS.has('read'))
  assert.ok(PLANNER_ALLOWED_TOOLS.has('working_directory'))
  assert.deepEqual(effectivePlannerExtraTools(['read', 'webfetch', 'working_directory', 'compress', 'webfetch']), ['webfetch', 'compress'])
  assert.deepEqual(effectivePlannerExtraTools(['read', 'grep']), [])
  assert.deepEqual(effectivePlannerExtraTools([]), [])
  assert.deepEqual(effectivePlannerExtraTools(undefined), [])
})

test('plannerDenialReason allows names in context.extraTools and keeps unlisted tools denied', async () => {
  const { plannerDenialReason } = await import('../policy.js')
  const context = { extraTools: new Set(['webfetch', 'compress']) }
  assert.equal(plannerDenialReason('webfetch', undefined, context), undefined)
  assert.equal(plannerDenialReason('compress', {}, context), undefined)
  const denied = plannerDenialReason('bash', undefined, context)
  assert.ok(denied !== undefined)
  assert.match(denied, /does not run the work/)
  // Case-sensitive: extra tool names match exactly.
  assert.ok(plannerDenialReason('WebFetch', undefined, context) !== undefined)
  // Historical two-argument call keeps the conservative path.
  assert.ok(plannerDenialReason('webfetch') !== undefined)
})

test('plannerDenialReason enforces built-in per-call checks even when name is also listed in extraTools', async () => {
  const { plannerDenialReason } = await import('../policy.js')
  const context = {
    extraTools: new Set(['working_directory', 'topic_observe', 'topic_save']),
    sandboxMode: 'read-only' as const,
  }
  // working_directory: cd guard still applies despite being in extraTools.
  assert.ok(plannerDenialReason('working_directory', { cd: '/tmp' }, context) !== undefined)
  assert.equal(plannerDenialReason('working_directory', {}, context), undefined)
  // topic_observe / topic_save: payload checks still apply.
  assert.ok(plannerDenialReason('topic_observe', { kind: 'note', text: 'x' }, context) !== undefined)
  assert.ok(plannerDenialReason('topic_save', { status: 'weird' }, context) !== undefined)
  assert.equal(plannerDenialReason('topic_save', { status: 'draft' }, context), undefined)
})

test('plannerDenialReason allows explicitly configured names from PLANNER_DENIED_GROUPS (pure passthrough)', async () => {
  const { PLANNER_DENIED_GROUPS, plannerDenialReason } = await import('../policy.js')
  const names = PLANNER_DENIED_GROUPS.flatMap(group => group.tools)
  const context = { extraTools: new Set(names) }
  for (const name of names) {
    assert.equal(plannerDenialReason(name, undefined, context), undefined, `${name} must pass through as configured`)
  }
})

test('plannerDenialReason enforces requireTodoChecklist only on exploration tools', async () => {
  const { PLANNER_EXPLORATION_TOOLS, plannerDenialReason } = await import('../policy.js')
  for (const name of PLANNER_EXPLORATION_TOOLS) {
    const denied = plannerDenialReason(name, {}, { requireTodoChecklist: true })
    assert.ok(denied !== undefined, `${name} must be denied when requireTodoChecklist is true`)
    assert.match(denied, /todo_write/)
  }
  assert.equal(plannerDenialReason('todo_write', {}, { requireTodoChecklist: true }), undefined)
  assert.equal(plannerDenialReason('ask_user_question', {}, { requireTodoChecklist: true }), undefined)
  assert.equal(plannerDenialReason('orchestrator_handoff', {}, { requireTodoChecklist: true }), undefined)
  assert.equal(plannerDenialReason('read', {}, {}), undefined)
  assert.equal(plannerDenialReason('read', {}, { requireTodoChecklist: false }), undefined)
})

test('Config(...) defaults parallelEnabled to true and reads parallel options', () => {
  const defaults = Config({})
  assert.equal(defaults.parallelEnabled.get(), true)
  assert.equal(defaults.maxParallelTasks.get(), 3)
  assert.equal(defaults.taskTimeoutMs.get(), 1200000)
  assert.equal(defaults.parallelFailurePolicy.get(), 'continue')

  const custom = Config({
    parallelEnabled: false,
    maxParallelTasks: 5,
    taskTimeoutMs: 60000,
    parallelFailurePolicy: 'fail-fast',
  })
  assert.equal(custom.parallelEnabled.get(), false)
  assert.equal(custom.maxParallelTasks.get(), 5)
  assert.equal(custom.taskTimeoutMs.get(), 60000)
  assert.equal(custom.parallelFailurePolicy.get(), 'fail-fast')
})
