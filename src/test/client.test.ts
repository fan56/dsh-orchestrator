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
    muteExecutorReplies: (container: unknown) => void
    modelLabel: (selection: unknown) => string
    REASON_KEYS: Record<string, string>
    clockOf: (at: unknown) => string
    ROLE_RECORD: string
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
    createElement: () => ({}),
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

  it('matches only real role changes on the plugin record type', () => {
    const def = __test.timelineDefinition
    assert.deepEqual(def.match(roleEvent()), { id: '42', role: 'start' })
    assert.equal(def.match(roleEvent({ data: { role: 'executor', prev: 'executor', reason: 'progress' } })), null)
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
      reason: 'handoff', reviewRound: 1, plan: '', model: 'cheap · low',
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

/** Minimal DOM node: only what `muteExecutorReplies` touches. */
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

describe('mute executor replies', () => {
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

  it('mutes only assistant responses between a handoff and the next role row, idempotently', () => {
    const handoff = role('handoff')
    const r1 = response()
    const reason1 = reasoning()
    const t1 = tool()
    const review = role('review')
    const r2 = response()
    const root = siblings([handoff, r1, reason1, t1, review, r2])

    __test.muteExecutorReplies(root)
    assert.equal(r1.getAttribute('data-orchestrator-muted'), '')
    assert.equal(reason1.getAttribute('data-orchestrator-muted'), null)
    assert.equal(t1.getAttribute('data-orchestrator-muted'), null)
    assert.equal(review.getAttribute('data-orchestrator-muted'), null)
    assert.equal(r2.getAttribute('data-orchestrator-muted'), null)

    // Add a second response inside the range and re-run: recompute is clean.
    const r3 = response()
    const chain = [handoff, r1, reason1, t1, r3, review, r2]
    chain.forEach((n, i) => { n.nextElementSibling = chain[i + 1] ?? null })
    root.children = chain
    __test.muteExecutorReplies(root)
    assert.equal(r1.getAttribute('data-orchestrator-muted'), '')
    assert.equal(r3.getAttribute('data-orchestrator-muted'), '')
    assert.equal(reason1.getAttribute('data-orchestrator-muted'), null)
    assert.equal(t1.getAttribute('data-orchestrator-muted'), null)
    assert.equal(r2.getAttribute('data-orchestrator-muted'), null)
  })

  it('does nothing without a handoff row', () => {
    const r = response()
    const root = siblings([role('review'), r])
    __test.muteExecutorReplies(root)
    assert.equal(r.getAttribute('data-orchestrator-muted'), null)
  })

  it('the mute rule matches the marked element itself', () => {
    // The mark is set on the response wrapper itself (it already carries
    // data-chat-group-part="response"); a descendant-only selector never hits.
    const match = /^([^{}\n]*data-orchestrator-muted[^{}\n]*)\{([^}]*)\}/m.exec(__test.DOCK_CSS)
    assert.ok(match, 'the dock stylesheet must carry a mute rule')
    const selectors = (match?.[1] ?? '').split(',').map((s) => s.trim())
    assert.ok(
      selectors.includes('[data-orchestrator-muted][data-chat-group-part="response"]'),
      'the rule must match the marked element itself (no space between the two attribute selectors)',
    )
    assert.match(match?.[2] ?? '', /display\s*:\s*none/)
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
    for (const reason of ['activate', 'off', 'handoff', 'review', 'progress', 'tool-failures', 'user', 'model-changed']) {
      assert.ok(__test.REASON_KEYS[reason], reason)
    }
  })
})
