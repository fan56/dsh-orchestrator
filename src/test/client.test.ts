/**
 * The browser half (client/index.js) is a plain module-loader artifact, not a
 * TS module: this test evaluates it with a fake `window` and fake React, then pins the contract the Plugins page dispatches on (slot name and
 * key), the dictionaries it registers, and the pure draft/validation/ops
 * helpers. Rendering itself is verified on the live GUI.
 */
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

interface Mod {
  inject: string[]
  apply: (ctx: unknown) => void
  __test: {
    NS: string
    ROW_KEY: string
    VIRTUAL: string
    DOCK_CSS: string
    normalize: (value: unknown) => Draft
    scopedOf: (value: unknown) => boolean
    overridesOf: (value: unknown) => Record<string, Record<string, unknown>>
    applied: (base: Draft, override: Record<string, unknown>) => Draft
    workspaceOps: (base: Draft, path: string, next: Draft, previous: Record<string, unknown>) => { op: string, path: string[], value?: unknown }[]
    leafAt: (values: unknown, path: string[]) => unknown
    LEAF_PATHS: string[][]
    GLOBAL_SCOPE: string
    routeText: (route: Route, t: Translate) => string
    sameRoute: (a: Route, b: Route) => boolean
    routeReady: (route: Route) => boolean
    validate: (draft: Draft, t: Translate) => string[]
    diffOps: (accepted: Draft, next: Draft) => { op: string, path: string[], value: unknown }[]
    effortIds: (model: unknown) => string[]
    modelOf: (groups: unknown, provider: string, model: string) => unknown
    dictionaries: Record<string, Record<string, string>>
    planSteps: (plan: unknown) => { no: number, text: string }[]
    stepChips: (plan: unknown) => { no: number, text: string }[]
    mutePhaseReplies: (container: unknown) => void
    activityOf: (raw: unknown) => { toolCalls: number, toolFailures: number, reasoningBlocks: number, byTool: Record<string, number> }
    phaseOf: (data: unknown) => { toolCalls: number, toolFailures: number, reasoningBlocks: number } | null
    toolPairs: (activity: { toolCalls: number, toolFailures: number, reasoningBlocks: number, byTool: Record<string, number> }) => [string, number][]
    mutedSummaries: (limit: number) => { kind: string, text: string }[]
    MUTED_LIMIT: number
    MUTED_CHARS: number
    statusKeyOf: (role: string, reason: string) => string
    isTranscriptMutation: (records: { addedNodes: unknown[], removedNodes: unknown[] }[]) => boolean
    modelLabel: (selection: unknown) => string
    REASON_KEYS: Record<string, string>
    clockOf: (at: unknown) => string
    ROLE_RECORD: string
    RoleSwitchRow: (props: { t: Translate, node: { data: unknown } }) => unknown
    timelineDefinition: {
      kind: string
      target: string
      match: (event: unknown) => { id: string, role: string } | null
      start: (context: unknown, match: unknown) => RoleSwitchState
      update: (context: { state: RoleSwitchState }, match: unknown) => RoleSwitchState
      buildViewNode: (context: { key: string, id: string, state: RoleSwitchState, matches: { location: unknown }[] }) => Record<string, unknown> | null
    }
  }
}

interface RoleSwitchState {
  seq: number
  time: number
  role: string
  prev: string
  reason: string
  reviewRound: number
  plan: string
  model: string
  summary: string
  phase: { toolCalls: number, toolFailures: number, reasoningBlocks: number } | null
  phaseSteps: number | null
}

interface Route { provider: string, model: string, effort: string }
interface Draft {
  enabled: boolean
  workspaceScoped?: boolean
  planner: Route
  executor: Route
  executorStepCap: number
  toolFailThreshold: number
  maxReviewRounds: number
}
type Translate = (key: string, params?: Record<string, unknown>) => string

const ROW_KEY = '@aiwayds/dsh-orchestrator#dsh-orchestrator'

/** A fake `t` that returns the key so assertions never depend on copy. */
const t: Translate = (key) => key

/** Evaluate client/index.js and return its factory module. */
function loadClient(): { mod: Mod, id: string } {
  const source = readFileSync(new URL('../../client/index.js', import.meta.url), 'utf8')
  let captured: { id: string, factory: (require: (id: string) => unknown) => Mod } | undefined
  const react = {
    // Keep the element shape so UI assertions can walk the tree: type, props
    // and the flat children list. Real rendering is verified on the live GUI.
    createElement: (type: unknown, props: Record<string, unknown> | null, ...children: unknown[]) => ({
      type, props: props ?? {}, children,
    }),
    useEffect: () => {},
    useState: (initial: unknown) => [typeof initial === 'function' ? (initial as () => unknown)() : initial, () => {}],
  }
  const fakeWindow = {
    __ModuleLoader__: {
      load: (entry: { id: string, factory: (require: (id: string) => unknown) => Mod }) => { captured = entry },
    },
  }
  // Same realm on purpose: `node:vm` gives cross-realm arrays and objects,
  // which `deepStrictEqual` refuses even when their contents match.
  new Function('window', source)(fakeWindow)
  assert.ok(captured, 'client module must register itself with the module loader')
  const mod = captured.factory((id: string) => {
    if (id === 'react') return react
    throw new Error(`unexpected require(${id})`)
  })
  return { mod, id: captured.id }
}

/** A context whose every effect runs immediately and whose registrations are recorded. */
function fakeContext(services: { configForms?: { get: (entryId: string) => unknown }, uiConversation?: boolean } = {}) {
  const registrations: { options: Record<string, unknown>, Component: unknown }[] = []
  const injects: string[] = []
  const locales: string[] = []
  const events: string[] = []
  const registeredDefinitions: unknown[] = []
  const ctx = {
    locale: {
      bind: (ns: string) => {
        assert.equal(ns, 'dshOrchestrator')
        return t
      },
      register: (ns: string) => {
        locales.push(ns)
        return () => {}
      },
    },
    remote: {
      $on: (event: string) => {
        events.push(event)
        return () => {}
      },
      session: { modelCatalog: async () => ({ ok: true, value: { groups: [], failures: [] } }) },
    },
    on: (event: string) => {
      events.push(event)
      return () => {}
    },
    slots: {
      inject: (name: string, callback: () => unknown) => {
        injects.push(name)
        const outcome = callback() as Iterable<unknown> | undefined
        // A generator injection yields its disposer after registering; run it
        // to completion, exactly like the real slot service.
        if (outcome !== undefined && typeof outcome[Symbol.iterator] === 'function') {
          for (const _step of outcome) { /* drain the registration */ }
        }
        return () => {}
      },
      register: (options: Record<string, unknown>, Component: unknown) => {
        registrations.push({ options, Component })
        return () => {}
      },
    },
    uiConversation: services.uiConversation === false ? undefined : {
      events: {
        register: (definition: unknown) => { registeredDefinitions.push(definition); return () => {} },
      },
    },
    get: (name: string) => (name === 'configForms' ? services.configForms : undefined),
    effect: (fn: () => unknown) => {
      const disposer = fn()
      return typeof disposer === 'function' ? disposer : () => {}
    },
  }
  return { ctx, registrations, injects, locales, events, registeredDefinitions }
}

const route = (provider: string, model: string, effort = ''): Route => ({ provider, model, effort })
const draft = (over: Partial<Draft> = {}): Draft => ({
  enabled: true,
  planner: route('p', 'strong'),
  executor: route('p', 'cheap', 'low'),
  executorStepCap: 30,
  toolFailThreshold: 2,
  maxReviewRounds: 2,
  ...over,
})

const { mod, id } = loadClient()
const { __test } = mod

describe('client bundle contract', () => {
  it('loads under the package name so the loader attaches it to the bundle row', () => {
    assert.equal(id, '@aiwayds/dsh-orchestrator')
    assert.deepEqual(mod.inject, ['slots', 'locale', 'remote', 'remote.session', 'uiConversation'])
  })

  it('registers the row configuration page under the key the Plugins page dispatches', () => {
    const { ctx, registrations, locales } = fakeContext()
    mod.apply(ctx)
    assert.deepEqual(locales, ['dshOrchestrator'])
    assert.equal(registrations.length, 5)
    assert.equal(registrations[0]?.options.name, 'plugins.row.config')
    assert.equal(registrations[0]?.options.key, ROW_KEY)
    assert.equal(registrations[0]?.options.key, `${'@aiwayds/dsh-orchestrator'}#${'dsh-orchestrator'}`)
    assert.equal(registrations[0]?.options.locale, 'dshOrchestrator')
    assert.equal(typeof registrations[0]?.Component, 'function')
  })

  it('refreshes the model catalog on the Host events that can change routes', () => {
    const { ctx, events } = fakeContext()
    mod.apply(ctx)
    assert.deepEqual(events.sort(), ['connection/reset', 'llm/adapters-updated', 'settings/document-updated'])
  })

  it('ships the same key set in every locale', () => {
    const en = Object.keys(__test.dictionaries.en ?? {}).sort()
    const zh = Object.keys(__test.dictionaries.zh ?? {}).sort()
    assert.deepEqual(zh, en)
    for (const key of ['intro', 'plannerTitle', 'executorTitle', 'provider', 'model', 'effort', 'save', 'saved', 'refused', 'errRoutes', 'errSelf', 'errSame', 'errRange', 'stepCapShort', 'failShort', 'roundsShort']) {
      assert.ok(key in (__test.dictionaries.en ?? {}), `missing en key ${key}`)
      assert.ok(key in (__test.dictionaries.zh ?? {}), `missing zh key ${key}`)
    }
  })

  it('keeps the row key in sync with the bundle patch row id', () => {
    const patch = readFileSync(new URL('../../cordis.patch.yml', import.meta.url), 'utf8')
    assert.match(patch, /id: dsh-orchestrator/)
    assert.equal(__test.ROW_KEY, `@aiwayds/dsh-orchestrator#dsh-orchestrator`)
  })
})

describe('draft normalization', () => {
  it('fills schema defaults for missing wire keys', () => {
    assert.deepEqual(__test.normalize(undefined), {
      enabled: false,
      workspaceScoped: true,
      planner: route('', ''),
      executor: route('', ''),
      executorStepCap: 30,
      toolFailThreshold: 2,
      maxReviewRounds: 2,
    })
  })

  it('reads a stored route and ignores wrong types', () => {
    const value = __test.normalize({
      enabled: true,
      planner: { provider: 'a', model: 'b', effort: 'high' },
      executor: { provider: 1, model: null },
      executorStepCap: 42,
    })
    assert.equal(value.enabled, true)
    assert.deepEqual(value.planner, route('a', 'b', 'high'))
    assert.deepEqual(value.executor, route('', ''))
    assert.equal(value.executorStepCap, 42)
  })
})

describe('diffOps', () => {
  it('sends nothing when the draft equals the accepted values', () => {
    assert.deepEqual(__test.diffOps(draft(), draft()), [])
  })

  it('sends only the leaves that differ, with nested paths', () => {
    const next = draft({ executor: route('p', 'cheap', 'high'), maxReviewRounds: 3 })
    assert.deepEqual(__test.diffOps(draft(), next), [
      { op: 'set', path: ['executor', 'effort'], value: 'high' },
      { op: 'set', path: ['maxReviewRounds'], value: 3 },
    ])
  })

  it('fences the whole route when the provider changes', () => {
    const next = draft({ planner: route('q', 'strong') })
    assert.deepEqual(__test.diffOps(draft(), next), [
      { op: 'set', path: ['planner', 'provider'], value: 'q' },
    ])
  })
})

describe('validation', () => {
  it('accepts a complete, distinct pair', () => {
    assert.deepEqual(__test.validate(draft(), t), [])
  })

  it('allows saving thresholds while the plugin stays disabled and unconfigured', () => {
    const value = draft({ enabled: false, planner: route('', ''), executor: route('', ''), executorStepCap: 50 })
    assert.deepEqual(__test.validate(value, t), [])
  })

  it('requires both routes when enabled', () => {
    const errors = __test.validate(draft({ executor: route('', '') }), t)
    assert.equal(errors.length, 1)
    assert.match(errors[0] ?? '', /errRoutes/)
  })

  it('requires both routes when a route was touched but the plugin is off', () => {
    const errors = __test.validate(draft({ enabled: false, executor: route('p', '') }), t)
    assert.match(errors[0] ?? '', /errRoutes/)
  })

  it('refuses the plugin own virtual route', () => {
    const errors = __test.validate(draft({ planner: route('dsh-orchestrator', 'orchestrator') }), t)
    assert.match(errors[0] ?? '', /errSelf/)
  })

  it('refuses a collapsed pair', () => {
    const errors = __test.validate(draft({ executor: route('p', 'strong') }), t)
    assert.match(errors[0] ?? '', /errSame/)
  })

  it('bounds every number to the loop clamps', () => {
    assert.match(__test.validate(draft({ executorStepCap: 4 }), t)[0] ?? '', /errRange/)
    assert.match(__test.validate(draft({ executorStepCap: 501 }), t)[0] ?? '', /errRange/)
    assert.match(__test.validate(draft({ toolFailThreshold: 0 }), t)[0] ?? '', /errRange/)
    assert.match(__test.validate(draft({ toolFailThreshold: 21 }), t)[0] ?? '', /errRange/)
    assert.match(__test.validate(draft({ maxReviewRounds: 11 }), t)[0] ?? '', /errRange/)
    assert.match(__test.validate(draft({ maxReviewRounds: '' as unknown as number }), t)[0] ?? '', /errRange/)
  })
})

describe('catalog helpers', () => {
  const groups = [{
    id: 'p',
    name: 'P',
    models: [{ id: 'm', name: 'M', reasoning: { efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }] } }],
  }]

  it('renders a route or the placeholder', () => {
    assert.equal(__test.routeText(route('a', 'b'), t), 'a/b')
    assert.equal(__test.routeText(route('a', 'b', 'high'), t), 'a/b (high)')
    assert.equal(__test.routeText(route('', 'b'), t), 'notConfigured')
  })

  it('extracts effort ids, tolerating adapters without metadata', () => {
    assert.deepEqual(__test.effortIds({ reasoning: { efforts: [{ id: 'low' }, { id: 'high' }] } }), ['low', 'high'])
    assert.deepEqual(__test.effortIds({ reasoning: { efforts: ['low', ''] } }), ['low'])
    assert.deepEqual(__test.effortIds({}), [])
  })

  it('finds the exact model in the catalog', () => {
    assert.equal((__test.modelOf(groups, 'p', 'm') as { id: string }).id, 'm')
    assert.equal(__test.modelOf(groups, 'p', 'missing'), undefined)
    assert.equal(__test.modelOf(undefined, 'p', 'm'), undefined)
  })

  it('treats a route as ready only with provider, model and no self-reference', () => {
    assert.equal(__test.routeReady(route('p', 'm')), true)
    assert.equal(__test.routeReady(route('', 'm')), false)
    assert.equal(__test.routeReady(route('p', '')), false)
    assert.equal(__test.routeReady(route('dsh-orchestrator', 'orchestrator')), false)
  })

  it('collapses only on provider, model and effort together', () => {
    assert.equal(__test.sameRoute(route('p', 'm'), route('p', 'm')), true)
    assert.equal(__test.sameRoute(route('p', 'm'), route('p', 'm', 'low')), false)
  })
})

describe('sidebar panel', () => {
  const registered = (services?: { configForms?: { get: (entryId: string) => unknown } }) => {
    const { ctx, registrations, injects } = fakeContext(services)
    mod.apply(ctx)
    return {
      injects,
      panel: registrations.find(entry => entry.options.name === 'main'),
      entry: registrations.find(entry => entry.options.name === 'sidebar.panellist'),
      dock: registrations.find(entry => entry.options.name === 'conversation.input.dock'),
      injected: () => ((registrations.find(entry => entry.options.name === 'main')?.options.inject as () => Record<string, unknown>)()),
    }
  }

  it('adds the conversation dock with a stable id, so one conversation renders one strip', () => {
    const dock = registered().dock
    assert.equal(dock?.options.id, 'orchestrator')
    // 0 todo, 10 goal, 20 queue: the orchestrator strip sits between goal and queue.
    assert.equal(dock?.options.order, 15)
    assert.equal(dock?.options.locale, __test.NS)
  })

  it('adds one sidebar entry that opens the main panel of the same id', () => {
    const { injects, panel, entry, injected } = registered()
    assert.deepEqual(injects.sort(), ['conversation.chat.node', 'conversation.input.dock', 'main', 'plugins.row.config', 'sidebar.panellist'])
    assert.equal(panel?.options.key, 'orchestrator')
    assert.equal(entry?.options.id, 'orchestrator')
    assert.equal(typeof entry?.Component, 'function')
    const label = entry?.options.label as () => string
    assert.equal(label(), 'panelLabel')
    assert.equal(injected().orchestratorForm, undefined)
  })

  it('hands the panel the same configForms entry the row page edits', () => {
    const form = {
      getSnapshot: () => ({ status: 'ready', value: {}, revision: 1, writable: true }),
      subscribe: () => () => {},
      mutate: async () => true,
    }
    let asked: string | undefined
    const { injected } = registered({ configForms: { get: (entryId: string) => { asked = entryId; return form } } })
    const face = injected().orchestratorForm as { getSnapshot: () => unknown, mutate: () => Promise<boolean> }
    assert.equal(asked, 'dsh-orchestrator')
    assert.deepEqual(face.getSnapshot(), { status: 'ready', value: {}, revision: 1, writable: true })
    assert.equal(typeof face.mutate, 'function')
  })
})

describe('transcript role timeline', () => {
  const roleEvent = (over: Record<string, unknown> = {}) => ({
    type: __test.ROLE_RECORD,
    seq: 42,
    time: 1_700_000_000_000,
    data: {
      role: 'executor', prev: 'planner', reason: 'handoff', reviewRound: 1,
      plan: null, notes: null, selection: { model: 'cheap', reasoningEffort: 'low' },
    },
    ...over,
  })

  it('registers one node definition for role records, exposed to chat', () => {
    const own = fakeContext()
    mod.apply(own.ctx)
    assert.equal(own.registeredDefinitions.length, 1)
    assert.equal(__test.timelineDefinition.kind, 'orchestrator-role')
    assert.equal(__test.timelineDefinition.target, 'chat')
    assert.equal(typeof __test.timelineDefinition.match, 'function')
  })

  it('matches only real role changes (plus same-role done) on the plugin record type', () => {
    const def = __test.timelineDefinition
    assert.deepEqual(def.match(roleEvent()), { id: '42', role: 'start' })
    assert.equal(def.match(roleEvent({ data: { role: 'executor', prev: 'executor', reason: 'progress' } })), null)
    assert.equal(def.match(roleEvent({ data: { role: 'planner', prev: 'planner', reason: 'user' } })), null)
    assert.deepEqual(def.match(roleEvent({ seq: 88, data: { role: 'planner', prev: 'planner', reason: 'done', summary: 'ok' } })), { id: '88', role: 'start' })
    assert.equal(def.match(roleEvent({ type: 'user/message' })), null)
    assert.equal(def.match(roleEvent({ data: null })), null)
    assert.deepEqual(def.match(roleEvent({ seq: 7, data: { role: null, prev: 'executor', reason: 'off', reviewRound: 0, selection: null } })), { id: '7', role: 'start' })
  })

  it('folds the record into a chat node carrying model and round', () => {
    const def = __test.timelineDefinition
    const match = { id: '42', role: 'start', event: roleEvent(), location: { kind: 'session' } }
    const state = def.start({}, match)
    assert.deepEqual(state, {
      seq: 42, time: 1_700_000_000_000, role: 'executor', prev: 'planner',
      reason: 'handoff', reviewRound: 1, plan: '', model: 'cheap · low', summary: '',
      // A pre-v4 record carries no phase snapshot: the card renders no metrics.
      phase: null, phaseSteps: null,
    })
    assert.deepEqual(def.update({ state }, match), state)
    const withPlan = def.start({}, { ...match, event: roleEvent({ data: { role: 'executor', prev: 'planner', reason: 'handoff', reviewRound: 0, plan: '# P\n\n## Steps\n1. do it', notes: null, selection: null } }) })
    assert.equal(withPlan.plan, '# P\n\n## Steps\n1. do it')
    const location = { kind: 'turn', turn: 1 }
    const node = def.buildViewNode({ key: 'k', id: '42', state, matches: [{ location }] })!
    assert.equal(node.kind, 'orchestrator-role')
    assert.equal(node.target, 'chat')
    assert.equal(node.anchorSeq, 42)
    assert.deepEqual(node.location, location)
    assert.equal(node.data, state)
  })

  it('folds the phase snapshot and step count of a v4 record into the node state', () => {
    const def = __test.timelineDefinition
    const event = roleEvent({
      data: {
        role: 'planner', prev: 'executor', reason: 'progress', reviewRound: 1,
        plan: null, notes: null,
        selection: { model: 'cheap', reasoningEffort: 'low' },
        phase: { toolCalls: 9, toolFailures: 2, reasoningBlocks: 4 },
        phaseSteps: 6,
      },
    })
    const state = def.start({}, { id: '43', role: 'start', event, location: { kind: 'session' } })
    assert.deepEqual(state.phase, { toolCalls: 9, toolFailures: 2, reasoningBlocks: 4 })
    assert.equal(state.phaseSteps, 6)
  })

  it('tolerates malformed phase payloads as zeroed or absent snapshots', () => {
    // Every field malformed → all zero (still a renderable phase, just 0s).
    assert.deepEqual(__test.phaseOf({ phase: { toolCalls: -2, toolFailures: 'x', reasoningBlocks: 1.5 } }), { toolCalls: 0, toolFailures: 0, reasoningBlocks: 0 })
    // Absent / wrong-typed / null data → no snapshot at all: no metrics row.
    assert.equal(__test.phaseOf({ phase: 'garbage' }), null)
    assert.equal(__test.phaseOf({}), null)
    assert.equal(__test.phaseOf(null), null)
    const partial = __test.phaseOf({ phase: { toolCalls: 3, toolFailures: 1, reasoningBlocks: 0 } })
    assert.deepEqual(partial, { toolCalls: 3, toolFailures: 1, reasoningBlocks: 0 })
  })
})

/** Walk a captured element tree: all texts, and elements with a className. */
interface FakeElement { type: unknown, props: Record<string, unknown>, children: unknown[] }
const textsOf = (node: unknown): string[] => {
  if (node === null || node === undefined || node === false || node === true) return []
  if (typeof node === 'string' || typeof node === 'number') return [String(node)]
  const element = node as FakeElement
  if (!Array.isArray(element.children)) return []
  return element.children.flatMap(textsOf)
}
const classNamesOf = (node: unknown): string[] => {
  const element = node as FakeElement
  if (!element || !Array.isArray(element.children)) return []
  const own = typeof element.props?.className === 'string' ? [element.props.className as string] : []
  return [...own, ...element.children.flatMap(classNamesOf)]
}
const propsOf = (node: unknown, className: string): Record<string, unknown>[] => {
  const element = node as FakeElement
  if (!element || !Array.isArray(element.children)) return []
  const own = element.props?.className === className ? [element.props as Record<string, unknown>] : []
  return [...own, ...element.children.flatMap(child => propsOf(child, className))]
}

describe('the counts live on the phase cards, not on the status bar', () => {
  /** Render the dock bar against a projection view, as its texts and class names. */
  const renderDock = (view: unknown): { texts: string[], classes: string[] } => {
    const { ctx, registrations } = fakeContext()
    mod.apply(ctx)
    const dock = registrations.find(entry => entry.options.name === 'conversation.input.dock')
    const element = (dock?.Component as (props: unknown) => unknown)({
      t,
      useProjection: (name: string) => {
        assert.equal(name, 'orchestrator')
        return view
      },
    })
    return { texts: textsOf(element), classes: classNamesOf(element) }
  }

  const barView = {
    role: 'planner', reason: 'review', plan: '# p', reviewRound: 1,
    executorSteps: 24, consecutiveFailures: 0, switches: 21,
    selection: { model: 'deepseek-v4.1-flash', reasoningEffort: 'high' },
    activity: { toolCalls: 33, toolFailures: 1, reasoningBlocks: 0, byTool: { bash: 30 } },
  }

  it('the status bar keeps the loop state and carries no per-phase count lines', () => {
    const { texts, classes } = renderDock(barView)
    const bar = texts.join(' ')
    // Back to the original line: review round, steps, model, switches…
    for (const key of ['reviewRound', 'steps', 'switches', 'dockTitle']) {
      assert.ok(bar.includes(String(key)), `bar keeps ${key}`)
    }
    // …and none of the phase counters the cards own now.
    for (const banned of ['commands', 'failures', 'thinkBlocks']) {
      assert.equal(texts.includes(banned), false, `bar must not render ${banned}`)
    }
    for (const word of ['命令', '思考块']) {
      assert.equal(bar.includes(word), false, `bar must not render ${word}`)
    }
    // The failures wording appears ONLY inside the closed panel (never mounted here).
    assert.equal(classes.includes('dsh-orc-panel'), false)
  })

  /** A v4 record: the executor phase it closes did 7 steps, 30 commands, 1 failure. */
  const executorClose = {
    seq: 5, time: 1_700_000_000_000, role: 'planner', prev: 'executor',
    reason: 'progress', reviewRound: 1, plan: '', model: 'glm · high',
    phase: { toolCalls: 30, toolFailures: 1, reasoningBlocks: 4 },
    phaseSteps: 7,
  }
  /** A v4 record closing a planner phase: commands but no steps by policy. */
  const plannerClose = {
    seq: 6, time: 1_700_000_000_000, role: 'executor', prev: 'planner',
    reason: 'handoff', reviewRound: 1, plan: '', model: 'glm · high',
    phase: { toolCalls: 2, toolFailures: 0, reasoningBlocks: 1 },
    phaseSteps: 0,
  }
  /** A pre-v4 record: no snapshot at all. */
  const legacyClose = {
    seq: 7, time: 1_700_000_000_000, role: 'executor', prev: 'planner',
    reason: 'handoff', reviewRound: 0, plan: '', model: '',
    phase: null, phaseSteps: null,
  }

  const renderCard = (data: unknown, translate: Translate = t): { texts: string[], warn: number, classes: string[] } => {
    const element = __test.RoleSwitchRow({ t: translate, node: { data } })
    const metricProps = propsOf(element, 'dsh-orc-nodeMetric')
    return { texts: textsOf(element), warn: metricProps.filter(props => props['data-warn'] === '1').length, classes: classNamesOf(element) }
  }

  /** A `t` that keeps the interpolated numbers: `cardSteps{"steps":"7"}`. */
  const tWithParams: Translate = (key, params) => key + JSON.stringify(params ?? {})

  it('the phase card renders inline metrics in detail and aligns with scheme 4 (no chips, no step pills, valid tokens)', () => {
    const { texts, warn, classes } = renderCard(executorClose, tWithParams)
    for (const key of ['cardSteps', 'cardCommands', 'cardFailures', 'cardThinkBlocks']) {
      assert.ok(texts.some(text => text.startsWith(key)), `card renders ${key}`)
    }
    // The numbers come from the record's frozen snapshot, not the live state.
    assert.ok(texts.some(text => text.includes('"7"')), 'the 7 frozen steps render')
    assert.ok(texts.some(text => text.includes('"30"')), 'the 30 frozen commands render')
    assert.equal(warn, 1, 'the one failure turns its metric red')
    // Scheme 4 alignment: plain-text role names, inline metrics, no step chips row
    assert.ok(classes.includes('dsh-orc-nodeWho'))
    assert.equal(classes.includes('dsh-orc-chip'), false)
    assert.equal(classes.includes('dsh-orc-nodeMetrics'), false)
    assert.equal(classes.includes('dsh-orc-steps'), false)
    // CSS fixes: real host tokens + border-box icon + bare row max-width 92%
    assert.equal(__test.DOCK_CSS.includes('--dsw-alias-state-info-primary'), false)
    assert.equal(__test.DOCK_CSS.includes('--dsw-alias-state-warning-primary'), false)
    assert.match(__test.DOCK_CSS, /--dsw-alias-state-business-primary/)
    assert.match(__test.DOCK_CSS, /--dsw-alias-state-warn-primary/)
    assert.match(__test.DOCK_CSS, /\.dsh-orc-nodeIcon\{[^}]*box-sizing:border-box/)
    assert.match(__test.DOCK_CSS, /\.dsh-orc-node\{[^}]*max-width:92%/)
  })

  it('the completion card renders doneTitle, turn totals including steps, and the planner summary', () => {
    const doneNode = {
      seq: 10, time: 1_700_000_000_000, role: 'planner', prev: 'planner',
      reason: 'done', reviewRound: 1, plan: '# P', model: 'glm · high',
      summary: 'Implemented completion card and ran 130 tests.',
      phase: { toolCalls: 12, toolFailures: 0, reasoningBlocks: 3 },
      phaseSteps: 5,
    }
    const { texts, warn, classes } = renderCard(doneNode, tWithParams)
    assert.ok(classes.includes('dsh-orc-nodeSummary'))
    assert.ok(texts.some(text => text.startsWith('doneTitle')))
    assert.ok(texts.some(text => text.includes('"5"')), 'done card shows turn total steps')
    assert.ok(texts.some(text => text.includes('"12"')), 'done card shows turn total commands')
    assert.ok(texts.includes('Implemented completion card and ran 130 tests.'))
    assert.equal(warn, 0)

    const emptySummary = renderCard({ ...doneNode, summary: '' })
    assert.ok(emptySummary.texts.includes('doneFallbackSummary'))
  })

  it('a planner phase card has no step metric, and a zero-failure card has no warn', () => {
    const { texts, warn } = renderCard(plannerClose)
    assert.equal(texts.includes('cardSteps'), false, 'a planner phase has no steps by policy')
    for (const key of ['cardCommands', 'cardFailures', 'cardThinkBlocks']) {
      assert.ok(texts.includes(key), `card renders ${key}`)
    }
    assert.equal(warn, 0)
  })

  it('a pre-v4 record renders no metric row at all (legacy replay)', () => {
    const { texts } = renderCard(legacyClose)
    for (const key of ['cardSteps', 'cardCommands', 'cardFailures', 'cardThinkBlocks']) {
      assert.equal(texts.includes(key), false, `legacy card must not render ${key}`)
    }
  })

  it('start() folds phase and phaseSteps so the card numbers exist on replay', () => {
    const def = __test.timelineDefinition
    const event = {
      type: __test.ROLE_RECORD, seq: 9, time: 1_700_000_000_000, ignorable: true,
      data: {
        role: 'planner', prev: 'executor', reason: 'progress', reviewRound: 1,
        plan: null, notes: null, selection: { model: 'm' },
        phase: { toolCalls: 30, toolFailures: 1, reasoningBlocks: 4, byTool: { bash: 30 } },
        phaseSteps: 7,
      },
    }
    const state = def.start({}, { id: '9', role: 'start', event, location: { kind: 'session' } })
    const card = __test.RoleSwitchRow({ t, node: { data: state } })
    const texts = textsOf(card)
    assert.ok(texts.includes('cardSteps'))
    assert.ok(texts.includes('cardCommands'))
    assert.ok(texts.includes('cardFailures'))
    assert.ok(texts.includes('cardThinkBlocks'))
  })
})

describe('step chips', () => {
  it('returns numbered titles from the Steps section, ignoring indented sub-items', () => {
    const plan = '# Plan\n\n## Context\nstuff\n\n## Steps\n1. first step\n   - sub note\n2) second step\n3. third\n\n## Notes\n1. not a step\n'
    assert.deepEqual(__test.stepChips(plan), [
      { no: 1, text: 'first step' },
      { no: 2, text: 'second step' },
      { no: 3, text: 'third' },
    ])
  })

  it('returns [] when there is no Steps section', () => {
    assert.deepEqual(__test.stepChips('# Plan\n\n1. orphan\n2. orphan'), [])
    assert.deepEqual(__test.stepChips(null), [])
  })
})

/** Minimal DOM node: only what `mutePhaseReplies` touches. */
class FakeNode {
  attrs: Map<string, string> = new Map()
  children: FakeNode[] = []
  nextElementSibling: FakeNode | null = null
  parent: FakeNode | null = null
  constructor(readonly kind: string, attrs: Record<string, string> = {}, readonly className = '') {
    for (const [k, v] of Object.entries(attrs)) this.attrs.set(k, v)
  }
  setAttribute(k: string, v: string) { this.attrs.set(k, v) }
  removeAttribute(k: string) { this.attrs.delete(k) }
  getAttribute(k: string) { return this.attrs.get(k) ?? null }
  matches(sel: string) {
    if (sel === '.flowItem') return this.className.split(' ').includes('flowItem')
    if (sel === '.dsh-orc-node') return this.className.split(' ').includes('dsh-orc-node')
    if (sel === '[data-chat-flow-kind]') return this.attrs.has('data-chat-flow-kind')
    if (sel === '[data-chat-node-key]') return this.attrs.has('data-chat-node-key')
    if (sel === '[data-orchestrator-muted]') return this.attrs.has('data-orchestrator-muted')
    const compound = /^\.dsh-orc-node\[data-kind="(.+)"\]$/.exec(sel)
    if (compound) return this.className.split(' ').includes('dsh-orc-node') && this.attrs.get('data-kind') === compound[1]
    return false
  }
  closest(sel: string): FakeNode | null {
    let cursor: FakeNode | null = this
    while (cursor) { if (cursor.matches(sel)) return cursor; cursor = cursor.parent }
    return null
  }
  querySelectorAll(sel: string): FakeNode[] {
    const out: FakeNode[] = []
    const walk = (node: FakeNode) => {
      for (const child of node.children) {
        if (child.matches(sel)) out.push(child)
        walk(child)
      }
    }
    walk(this)
    return out
  }
}

/** Build a flat sequence of siblings under one root. */
function siblings(nodes: FakeNode[]): FakeNode {
  const root = new FakeNode('root')
  root.children = nodes
  nodes.forEach((node, index) => {
    node.parent = root
    node.nextElementSibling = nodes[index + 1] ?? null
  })
  return root
}

describe('mute phase replies', () => {
  const node = (attrs: Record<string, string>, className: string) => new FakeNode('div', attrs, className)
  const wrap = (inner: FakeNode | null, attrs: Record<string, string>) => {
    const w = node(attrs, 'flowItem')
    if (inner) { inner.parent = w; w.children = [inner] }
    return w
  }
  const response = () => wrap(node({}, 'assistant-body'), { 'data-chat-flow-kind': 'assistant-step', 'data-chat-group-part': 'response' })
  const reasoning = () => wrap(node({}, 'assistant-body'), { 'data-chat-flow-kind': 'assistant-step', 'data-chat-group-part': 'reasoning' })
  const tool = () => wrap(null, { 'data-chat-flow-kind': 'tool-call' })
  const role = (kind: string) => wrap(node({ 'data-kind': kind }, 'dsh-orc-node'), { 'data-chat-flow-kind': 'orchestrator-role' })
  const user = () => wrap(null, { 'data-chat-flow-kind': 'user' })
  const muted = (n: FakeNode) => n.getAttribute('data-orchestrator-muted') === ''

  it('mutes every reply of an open phase, so only the dock and role rows read', () => {
    const activate = role('activate')
    const r1 = response()
    const r2 = response()
    const root = siblings([activate, r1, r2])
    __test.mutePhaseReplies(root)
    assert.equal(muted(r1), true)
    assert.equal(muted(r2), true)
  })

  /**
   * Round log (status-card task). The three criteria below were INVERTED here
   * because the user's requirement changed from "hide the intermediate chatter"
   * to "after I type, show me only the status card". Old criteria, verbatim:
   *   :538 "keeps the last reply of a closed phase and mutes the ones before it"
   *   :562 "never touches reasoning, tool calls or the role rows themselves"
   *   :575 "a user row closes the running phase and un-mutes its last reply"
   *   :630 "marks a reply appended to the running phase on the next recompute"
   * Each asserted that a phase's FINAL reply (or every reasoning/tool row)
   * stayed visible. Under the new rule nothing inside a phase stays visible.
   */
  it('mutes every reply of a closed phase too, not just the ones before it', () => {
    // planner phase: activate → handoff
    const activate = role('activate')
    const p1 = response()
    const p2 = response()
    const handoff = role('handoff')
    const root = siblings([activate, p1, p2, handoff])
    __test.mutePhaseReplies(root)
    assert.equal(muted(p1), true, 'the planner\'s intermediate reply is hidden')
    assert.equal(muted(p2), true, 'the planner\'s final reply is hidden too: the card carries it')
    assert.equal(handoff.getAttribute('data-orchestrator-muted'), null, 'the role row is the boundary, never muted')

    // executor phase: handoff → review, same rule for the executor's report
    const e1 = response()
    const e2 = response()
    const review = role('review')
    const chain = [activate, p1, p2, handoff, e1, e2, review]
    root.children = chain
    chain.forEach((n) => { n.parent = root })
    __test.mutePhaseReplies(root)
    assert.equal(muted(e1), true)
    assert.equal(muted(e2), true, 'the executor\'s final report is hidden: the card is the only thing left')
  })

  it('mutes reasoning and tool calls, and leaves the role rows alone', () => {
    const handoff = role('handoff')
    const reason1 = reasoning()
    const t1 = tool()
    const r1 = response()
    const root = siblings([handoff, reason1, t1, r1])
    __test.mutePhaseReplies(root)
    assert.equal(muted(reason1), true, 'thinking blocks are part of what the card replaces')
    assert.equal(muted(t1), true, 'the command rows are counted on the card, not shown inline')
    assert.equal(handoff.getAttribute('data-orchestrator-muted'), null, 'the role row stays visible')
    assert.equal(muted(r1), true)
  })

  it('a user row closes the running phase without revealing anything', () => {
    const activate = role('activate')
    const r1 = response()
    const root = siblings([activate, r1])
    __test.mutePhaseReplies(root)
    assert.equal(muted(r1), true, 'the open phase hides its only reply')

    const r2 = response()
    const streaming = [activate, r1, r2]
    root.children = streaming
    streaming.forEach((n) => { n.parent = root })
    __test.mutePhaseReplies(root)
    assert.equal(muted(r2), true, 'still open: nothing is revealed mid-run')

    const closing = user()
    const r3 = response()
    const r4 = response()
    const after = role('handoff')
    const chain = [activate, r1, r2, closing, r3, r4, after]
    root.children = chain
    chain.forEach((n) => { n.parent = root })
    __test.mutePhaseReplies(root)
    assert.equal(muted(r1), true)
    assert.equal(muted(r2), true, 'the closing user row does not un-mute the previous phase')
    assert.equal(muted(r3), true, 'the new planner phase starts muted again')
    assert.equal(muted(r4), true, '…and stays muted once the handoff closes it')
    assert.equal(closing.getAttribute('data-orchestrator-muted'), null, 'the user row itself is never muted')
  })

  it('mutes nothing in a conversation with no orchestrator role rows', () => {
    const u = user()
    const r1 = response()
    const r2 = response()
    const root = siblings([u, r1, r2])
    __test.mutePhaseReplies(root)
    assert.equal(r1.getAttribute('data-orchestrator-muted'), null)
    assert.equal(r2.getAttribute('data-orchestrator-muted'), null)
  })

  it('detects an added transcript row by data attribute alone (no hashed class)', () => {
    // Real renderer: `.flowItem` is a hashed CSS-module class (0 matches).
    // The old predicate looked only for `.flowItem`/`.dsh-orc-node` and never
    // fired for appended assistant rows, so streaming replies stayed visible.
    const added = node({ 'data-chat-flow-kind': 'assistant-step', 'data-chat-group-part': 'response' }, 'css-module-hash-123')
    assert.equal(added.matches('.flowItem'), false)
    assert.equal(added.matches('.dsh-orc-node'), false)
    assert.equal(__test.isTranscriptMutation([{ addedNodes: [added], removedNodes: [] }]), true)
    const removed = node({ 'data-chat-node-key': '17:orchestrator-role42' }, '')
    assert.equal(__test.isTranscriptMutation([{ addedNodes: [], removedNodes: [removed] }]), true)
  })

  it('ignores a text-only mutation with no row', () => {
    assert.equal(__test.isTranscriptMutation([{ addedNodes: [node({}, 'stream-chunk')], removedNodes: [] }]), false)
    assert.equal(__test.isTranscriptMutation([{ addedNodes: [], removedNodes: [] }]), false)
  })

  it('marks a reply appended to the running phase on the next recompute', () => {
    const handoff = role('handoff')
    const review = role('review')
    const outside = response()
    const root = siblings([handoff, review, outside])
    __test.mutePhaseReplies(root)
    // `outside` is the only reply of the still-open review phase: muted.
    assert.equal(muted(outside), true)

    const late = response()
    const chain = [handoff, late, review, outside]
    root.children = chain
    chain.forEach((n) => { n.parent = root })
    __test.mutePhaseReplies(root)
    // Inverted criterion (:630): the row appended before the closing role row
    // is still the executor's report, and the card replaces it as well.
    assert.equal(muted(late), true, 'appended right before the closing row, it is muted like every phase output')
    assert.equal(muted(outside), true)
  })

  it('never marks context, turn-process or turn-tail rows', () => {
    // These kinds really occur (see 09-flow-kind-census.json): they are empty
    // or pure metadata, so muting them would hide the turn's own chrome.
    const handoff = role('handoff')
    const context = wrap(null, { 'data-chat-flow-kind': 'context' })
    const process = wrap(null, { 'data-chat-flow-kind': 'turn-process' })
    const tail = wrap(null, { 'data-chat-flow-kind': 'turn-tail' })
    const t1 = tool()
    const root = siblings([handoff, context, process, tail, t1])
    __test.mutePhaseReplies(root)
    assert.equal(context.getAttribute('data-orchestrator-muted'), null)
    assert.equal(process.getAttribute('data-orchestrator-muted'), null)
    assert.equal(tail.getAttribute('data-orchestrator-muted'), null)
    assert.equal(muted(t1), true, 'the tool row beside them is still collapsed')
  })

  it('survives an absent or hostile container instead of throwing', () => {
    for (const bad of [null, undefined, {}, { querySelectorAll: () => [] }, { querySelectorAll: () => null }]) {
      assert.doesNotThrow(() => __test.mutePhaseReplies(bad), String(bad))
    }
  })

  it('the mute rule matches every marked element kind itself', () => {
    // The mark is set on the row element itself, which carries either
    // data-chat-group-part (response / reasoning) or only data-chat-flow-kind
    // (tool-call, which has no group part at all). A response-only selector
    // left the command rows on screen, which is exactly what the user saw.
    const match = /^([^{}\n]*data-orchestrator-muted[^{}\n]*)\{([^}]*)\}/m.exec(__test.DOCK_CSS)
    assert.ok(match, 'the dock stylesheet must carry a mute rule')
    const selectors = (match?.[1] ?? '').split(',').map((s) => s.trim())
    for (const selector of [
      '[data-orchestrator-muted][data-chat-group-part="response"]',
      '[data-orchestrator-muted][data-chat-group-part="reasoning"]',
      '[data-orchestrator-muted][data-chat-flow-kind="tool-call"]',
    ]) {
      assert.ok(selectors.includes(selector), `the rule must match the marked element itself: ${selector}`)
    }
    assert.match(match?.[2] ?? '', /display\s*:\s*none\s*!important/)
  })

  it('lists the collapsed rows as short summaries, capped', () => {
    // No live transcript in the unit test: an absent document yields [].
    assert.deepEqual(__test.mutedSummaries(5), [])
    // A hostile container must not throw either.
    assert.doesNotThrow(() => __test.mutedSummaries(5))
    assert.equal(__test.MUTED_LIMIT, 50)
    assert.ok(__test.MUTED_CHARS > 0)
  })
})

describe('activity counters on the card', () => {
  it('reads the counters and tolerates an older payload without them', () => {
    const full = __test.activityOf({
      activity: { toolCalls: 3, toolFailures: 1, reasoningBlocks: 2, byTool: { bash: 2, git_inspect: 1 } },
    })
    assert.deepEqual(full, { toolCalls: 3, toolFailures: 1, reasoningBlocks: 2, byTool: { bash: 2, git_inspect: 1 } })
    // A v2 checkpoint carries no activity at all: the card must still render.
    assert.deepEqual(__test.activityOf({ role: 'planner' }), { toolCalls: 0, toolFailures: 0, reasoningBlocks: 0, byTool: {} })
    assert.deepEqual(__test.activityOf(null), { toolCalls: 0, toolFailures: 0, reasoningBlocks: 0, byTool: {} })
    // Malformed numbers and tool names are ignored rather than rendered.
    const bad = __test.activityOf({ activity: { toolCalls: -2, toolFailures: 'x', reasoningBlocks: 1.5, byTool: { bash: 0, edit: 2, bad: -1 } } })
    assert.deepEqual(bad, { toolCalls: 0, toolFailures: 0, reasoningBlocks: 0, byTool: { edit: 2 } })
  })

  it('sorts the by-tool pills busiest first, then alphabetically', () => {
    const pairs = __test.toolPairs({ toolCalls: 5, toolFailures: 0, reasoningBlocks: 0, byTool: { edit: 1, bash: 3, read: 1 } })
    assert.deepEqual(pairs, [['bash', 3], ['edit', 1], ['read', 1]])
  })

  it('carries the count phrases in both dictionaries', () => {
    for (const locale of ['zh', 'en']) {
      for (const key of ['commands', 'thinkBlocks', 'failures', 'activityTitle', 'activityTotal', 'activityByTool', 'activityEmpty', 'activityMutedTitle', 'activityMutedEmpty', 'consecutive']) {
        assert.ok(__test.dictionaries[locale]?.[key], `${locale}.${key}`)
      }
    }
    assert.match(__test.dictionaries.zh.activityTotal, /\{commands\}/)
    assert.match(__test.dictionaries.zh.activityTotal, /\{failures\}/)
    assert.match(__test.dictionaries.zh.activityTotal, /\{blocks\}/)
    // The label is "thinking blocks", not "thought N times": one message can
    // carry several reasoning blocks, so a per-thought count would mislead.
    assert.match(__test.dictionaries.zh.thinkBlocks, /思考块/)
  })

  it('maps role + reason to the phrase the dock shows', () => {
    assert.equal(__test.statusKeyOf('executor', 'handoff'), 'statusExecuting')
    assert.equal(__test.statusKeyOf('executor', 'progress'), 'statusExecuting')
    assert.equal(__test.statusKeyOf('planner', 'user'), 'statusPlanning')
    assert.equal(__test.statusKeyOf('planner', 'activate'), 'statusPlanning')
    assert.equal(__test.statusKeyOf('planner', 'review'), 'statusReviewing')
    assert.equal(__test.statusKeyOf('planner', 'done'), 'statusDone')
  })

  it('carries every status phrase in both dictionaries', () => {
    for (const locale of ['zh', 'en']) {
      for (const key of ['statusPlanning', 'statusReviewing', 'statusExecuting', 'statusDone', 'doneTitle', 'doneFallbackSummary', 'reasonDone']) {
        assert.ok(__test.dictionaries[locale]?.[key], `${locale}.${key}`)
      }
    }
  })
})

describe('summary view', () => {
  const page = (state: unknown): string => {
    const { ctx, registrations } = fakeContext()
    mod.apply(ctx)
    const Component = registrations[0]?.Component as (props: unknown) => unknown
    return Component({
      t,
      view: 'summary',
      form: { state: { status: 'ready', value: state, revision: 1, writable: true } },
    }) as string
  }

  it('shows the configured route pair', () => {
    assert.equal(
      page({ enabled: true, planner: route('p', 'strong'), executor: route('q', 'cheap', 'low') }),
      'p/strong → q/cheap (low)',
    )
  })

  it('says the plugin is unconfigured while it is disabled', () => {
    assert.equal(page({ enabled: false }), 'summaryUnconfigured')
  })
})

describe('per-workspace layer', () => {
  it('treats a missing workspaceScoped as on, and an explicit false as off', () => {
    assert.equal(__test.scopedOf(undefined), true)
    assert.equal(__test.scopedOf({}), true)
    assert.equal(__test.scopedOf({ workspaceScoped: true }), true)
    assert.equal(__test.scopedOf({ workspaceScoped: false }), false)
  })

  it('reads the override map and ignores malformed values', () => {
    assert.deepEqual(__test.overridesOf(undefined), {})
    assert.deepEqual(__test.overridesOf({ workspaces: [] }), {})
    assert.deepEqual(__test.overridesOf({ workspaces: { '/w': { executorStepCap: 5 } } }), { '/w': { executorStepCap: 5 } })
  })

  it('folds a partial override over the global draft', () => {
    const base = draft()
    const value = __test.applied(base, {
      planner: { model: 'strong-a' },
      executor: { provider: 'q', effort: 'high' },
      executorStepCap: 5,
    })
    assert.deepEqual(value.planner, route('p', 'strong-a'))
    assert.deepEqual(value.executor, route('q', 'cheap', 'high'))
    assert.equal(value.executorStepCap, 5)
    assert.equal(value.toolFailThreshold, base.toolFailThreshold)
    assert.equal(value.enabled, true)
  })

  it('stores only the leaves that differ from the global values', () => {
    const base = draft()
    const ops = __test.workspaceOps(base, '/w', draft({ executorStepCap: 5, planner: route('p', 'strong-a') }), {})
    assert.deepEqual(ops, [
      { op: 'set', path: ['workspaces', '/w', 'planner', 'model'], value: 'strong-a' },
      { op: 'set', path: ['workspaces', '/w', 'executorStepCap'], value: 5 },
    ])
  })

  it('sends nothing when the workspace draft equals its stored override', () => {
    const base = draft()
    const previous = { executorStepCap: 5 }
    assert.deepEqual(__test.workspaceOps(base, '/w', draft({ executorStepCap: 5 }), previous), [])
  })

  it('unsets a leaf brought back to the global value', () => {
    const base = draft()
    const ops = __test.workspaceOps(base, '/w', draft(), { executorStepCap: 5 })
    assert.deepEqual(ops, [
      { op: 'unset', path: ['workspaces', '/w', 'executorStepCap'] },
      { op: 'unset', path: ['workspaces', '/w'] },
    ])
  })

  it('keeps the global scope writing to the top level', () => {
    const base = draft()
    const ops = __test.diffOps(base, draft({ executorStepCap: 5 }))
    assert.deepEqual(ops, [{ op: 'set', path: ['executorStepCap'], value: 5 }])
  })
})

describe('orchestrator dock helpers', () => {
  it('reads only the numbered steps from the plan Steps section, keeping their numbers', () => {
    const plan = '# T\n## Goal\ntext\n## Steps\n1. do a — verify: x\n2. do b\n   - a sub-bullet of step 2\n\n- aside\n## Acceptance criteria\n- ok'
    assert.deepEqual(__test.planSteps(plan), [
      { no: 1, text: 'do a — verify: x' },
      { no: 2, text: 'do b' },
    ])
    assert.deepEqual(__test.planSteps(null), [])
    assert.deepEqual(__test.planSteps('no steps here'), [])
  })

  it('keeps the plan numbering when it does not start at 1 and ignores fenced blocks', () => {
    const plan = '## Steps\n3. third\n```sh\n9. not a step\n```\n4) fourth'
    assert.deepEqual(__test.planSteps(plan), [
      { no: 3, text: 'third' },
      { no: 4, text: 'fourth' },
    ])
  })

  it('ignores ~~~ fences and treats an indented number as a sub-item', () => {
    const plan = '## Steps\n1. one\n  2. a sub-item, not a step\n~~~\n7. fenced\n~~~\n2. two'
    assert.deepEqual(__test.planSteps(plan), [
      { no: 1, text: 'one' },
      { no: 2, text: 'two' },
    ])
  })

  it('labels the route model with its effort and nothing else', () => {
    assert.equal(__test.modelLabel({ provider: 'p', model: 'm' }), 'm')
    assert.equal(__test.modelLabel({ provider: 'p', model: 'm', reasoningEffort: 'high' }), 'm · high')
    assert.equal(__test.modelLabel(null), '')
    assert.equal(__test.modelLabel({ provider: 'p' }), '')
  })

  it('clocks a transition and maps every reason to a dictionary key', () => {
    assert.match(__test.clockOf(Date.now()), /^\d{2}:\d{2}:\d{2}$/)
    assert.equal(__test.clockOf(undefined), '')
    for (const reason of ['activate', 'off', 'handoff', 'review', 'progress', 'tool-failures', 'user', 'model-changed', 'done']) {
      assert.ok(__test.REASON_KEYS[reason], reason)
    }
  })
})
