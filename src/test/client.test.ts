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
    modelLabel: (selection: unknown) => string
    REASON_KEYS: Record<string, string>
    clockOf: (at: unknown) => string
  }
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
function fakeContext(services: { configForms?: { get: (entryId: string) => unknown } } = {}) {
  const registrations: { options: Record<string, unknown>, Component: unknown }[] = []
  const injects: string[] = []
  const locales: string[] = []
  const events: string[] = []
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
    get: (name: string) => (name === 'configForms' ? services.configForms : undefined),
    effect: (fn: () => unknown) => {
      const disposer = fn()
      return typeof disposer === 'function' ? disposer : () => {}
    },
  }
  return { ctx, registrations, injects, locales, events }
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
    assert.deepEqual(mod.inject, ['slots', 'locale', 'remote', 'remote.session'])
  })

  it('registers the row configuration page under the key the Plugins page dispatches', () => {
    const { ctx, registrations, locales } = fakeContext()
    mod.apply(ctx)
    assert.deepEqual(locales, ['dshOrchestrator'])
    assert.equal(registrations.length, 4)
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
    assert.deepEqual(injects.sort(), ['conversation.input.dock', 'main', 'plugins.row.config', 'sidebar.panellist'])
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
