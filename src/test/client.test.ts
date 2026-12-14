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
    combosOf?: (value: unknown) => Record<string, { planner: Route, executor: Route }>
    comboOptionsOf?: (values: unknown, catalog: unknown) => { name: string, model: string }[]
    COMBO_NAME_RE?: RegExp
    FormBody?: (props: { t: Translate, state: unknown, mutate?: (ops: unknown[], revision?: unknown) => Promise<boolean> }) => unknown
    RoleSection?: (props: Record<string, unknown>) => unknown
    scopedOf: (value: unknown) => boolean
    overridesOf: (value: unknown) => Record<string, Record<string, unknown>>
    applied: (base: Draft, override: Record<string, unknown>) => Draft
    workspaceOps: (base: Draft, path: string, next: Draft, previous: Record<string, unknown>) => { op: string, path: string[], value?: unknown }[]
    leafAt: (values: unknown, path: string[]) => unknown
    LEAF_PATHS: string[][]
    GLOBAL_SCOPE: string
    ASK_STYLE_FIXED: string[]
    askStyleParts: (raw: string) => { mode: string, fixed: string[], custom: string }
    encodeAskStyle: (mode: string, fixed: string[], custom: string) => string
    routeText: (route: Route, t: Translate) => string
    sameRoute: (a: Route, b: Route) => boolean
    routeReady: (route: Route) => boolean
    validate: (draft: Draft, t: Translate) => string[]
    routeTouched: (route: Route) => boolean
    errorsToFields: (errors: string[], t: Translate) => Record<string, string>
    diffOps: (accepted: Draft, next: Draft) => { op: string, path: string[], value: unknown }[]
    effortIds: (model: unknown) => string[]
    modelOf: (groups: unknown, provider: string, model: string) => unknown
    displayNameOf: (groups: unknown, provider: string, model: string) => string
    modelLabelOf: (groups: unknown, provider: string, label: string) => { label: string, title: string }
    selectionProviderOf: (data: unknown) => string
    dictionaries: Record<string, Record<string, string>>
    planSteps: (plan: unknown) => { no: number, text: string }[]
    stepChips: (plan: unknown) => { no: number, text: string }[]
    flowKindOf: (row: unknown) => string | null
    reasoningTextOf: (row: unknown) => string
    liveThinkTextOf: (cardEl: unknown) => string
    THINK_SPAN_BOUNDARY_KINDS: Set<string>
    mutePhaseReplies: (container: unknown) => void
    activityOf: (raw: unknown) => { toolCalls: number, toolFailures: number, reasoningBlocks: number, byTool: Record<string, number> }
    sessionActivityOf: (raw: unknown) => { toolCalls: number, toolFailures: number, reasoningBlocks: number, byTool: Record<string, number> }
    sessionTodosOf: (raw: unknown) => { no: number, text: string, status: string }[]
    selectionPartsOf: (selection: unknown) => { model: string, effort: string }
    dockTaskBadgeOf: (raw: unknown, todos: unknown[], isRunning: boolean, t: Translate) => { kind: string, state: string, text: string }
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
    PHASE_RECORD: string
    stripMarkdownLine: (text: unknown) => string
    cardOf: (raw: unknown) => unknown
    OrchestratorPhaseCard: (props: { t: Translate, node: { data: unknown }, useProjection?: (name: string) => unknown, forkAt?: (seq: number) => void }) => unknown
    FinalReplyCard: (props: { t: Translate, node: { data: unknown }, forkAt?: (seq: number) => void }) => unknown
    CardMarkdown: (props: { t: Translate, text: unknown, variant?: string }) => unknown
    cardCopyText: (data: unknown) => string
    copyToClipboard: (text: string) => Promise<boolean>
    CardActions: (props: { t: Translate, data: unknown, closed: boolean, branchSeq?: number, forkAt?: (seq: number) => void }) => unknown
    OrchestratorToggle: (props: Record<string, unknown>) => unknown
    TOGGLE_CSS: string
    toggleTargetOf: (orc: unknown, plannerRoute: unknown) => { provider: string, model: string, reasoningEffort?: string } | undefined
    plannerTimelineDefinition: PhaseTimelineDefinition
    executorTimelineDefinition: PhaseTimelineDefinition
    finalTimelineDefinition: {
      kind: string
      target: string
      match: (event: unknown) => { id: string, role: string } | null
      start: (context: unknown, match: unknown) => Record<string, unknown>
      update: (context: { state: Record<string, unknown> }, match: unknown) => Record<string, unknown>
      buildViewNode: (context: { key: string, id: string, state: Record<string, unknown>, matches: { location: unknown }[] }) => Record<string, unknown> | null
    }
    offTimelineDefinition: {
      kind: string
      target: string
      match: (event: unknown) => { id: string, role: string } | null
      start: (context: unknown, match: unknown) => Record<string, unknown>
      update: (context: { state: Record<string, unknown> }, match: unknown) => Record<string, unknown>
      buildViewNode: (context: { key: string, id: string, state: Record<string, unknown>, matches: { location: unknown }[] }) => Record<string, unknown> | null
    }
    OffBoundaryCard: () => unknown
    createQuotaStore: (call: (route: string) => Promise<unknown>, now?: () => number) => {
      snapshot(route: string): unknown
      subscribe(listener: () => void): () => void
      refresh(route: string): Promise<void>
      invalidateAll(): void
      tick(): void
    }
    formatQuota: (windows: unknown) => string
    quotaLevelOf: (windows: unknown) => 'ok' | 'warn' | 'err'
    quotaResetIn: (windows: unknown, now?: number) => string
    QuotaChip: (props: Record<string, unknown>) => unknown
    dockGaugeIcon: (pct: number, size?: number) => unknown
    OrchestratorDock: (props: Record<string, unknown>) => unknown
    QUOTA_API_PATH: string
    catalogStoreOf?: () => { refresh: () => Promise<void>, snapshot: () => unknown }
    DECISION_BACKENDS: readonly string[]
    DECISION_KEYS: readonly string[]
    isNewerVersion?: (candidate: string, installed: string) => boolean
    upgradeChipOf?: (reply: unknown, t?: Translate) => { state: string, text: string, button: boolean, latest?: string } | null
    UPGRADE_RPC_METHOD?: string
  }
}

interface PhaseTimelineDefinition {
  kind: string
  target: string
  match: (event: unknown) => { id: string, role: string } | null
  start: (context: unknown, match: unknown) => Record<string, unknown>
  update: (context: { state?: Record<string, unknown> }, match: unknown) => Record<string, unknown> | undefined
  buildViewNode: (context: { key: string, id: string, state?: Record<string, unknown>, matches: { location: unknown }[] }) => Record<string, unknown> | null
}

interface Route { provider: string, model: string, effort: string }
interface Draft {
  enabled: boolean
  workspaceScoped?: boolean
  planner: Route
  executor: Route
  combos?: Record<string, { planner: Route, executor: Route }>
  executorStepCap: number
  toolFailThreshold: number
  maxReviewRounds: number
  quotaEnabled?: boolean
  decisionEnabled?: boolean
  decisionClassify?: boolean
  decisionReview?: boolean
  decisionGoal?: boolean
  decisionBackend?: 'native' | 'go'
  decisionModel?: string
  decisionTimeoutMs?: number
  decisionReviewMode?: 'hint' | 'gate'
  decisionReviewThreshold?: number
  decisionLogRetentionDays?: number
  askStyle?: string
}
type Translate = (key: string, params?: Record<string, unknown>) => string

const ROW_KEY = '@aiwayds/dsh-orchestrator#dsh-orchestrator'

/** A fake `t` that returns the key so assertions never depend on copy. */
const t: Translate = (key) => key

let currentFakeState: unknown[] = []
let fakeStateCursor = 0
let currentFakeEffects: { deps: unknown[] | undefined, cleanup?: () => void }[] = []
let fakeEffectCursor = 0

/** Reset fake React state/effect/ref slots before rendering a stateful component across re-renders. */
function resetFakeState() {
  currentFakeState = []
  fakeStateCursor = 0
  currentFakeEffects = []
  fakeEffectCursor = 0
  currentFakeRefs = []
  fakeRefCursor = 0
}

/** Re-render one component starting at hook slot 0, preserving updated state across clicks. */
function renderWithState<T>(render: () => T): T {
  fakeStateCursor = 0
  fakeEffectCursor = 0
  fakeRefCursor = 0
  return render()
}

/** Ref slots of the fake React, reset per module load like state slots. */
let currentFakeRefs: Array<{ current: unknown }> = []
let fakeRefCursor = 0

/** Evaluate client/index.js and return its factory module. */
function loadClient(opts: { MarkdownText?: unknown } = {}): { mod: Mod, id: string } {
  const source = readFileSync(new URL('../../client/index.js', import.meta.url), 'utf8')
  let captured: { id: string, factory: (require: (id: string) => unknown) => Mod } | undefined
  const react = {
    // Keep the element shape so UI assertions can walk the tree: type, props
    // and the flat children list. Real rendering is verified on the live GUI.
    createElement: (type: unknown, props: Record<string, unknown> | null, ...children: unknown[]) => ({
      type, props: props ?? {}, children,
    }),
    useEffect: (fn: () => (() => void) | void, deps?: unknown[]) => {
      const idx = fakeEffectCursor
      fakeEffectCursor += 1
      const prev = currentFakeEffects[idx]
      const changed = prev === undefined
        || deps === undefined
        || prev.deps === undefined
        || deps.length !== prev.deps.length
        || deps.some((dep, i) => !Object.is(dep, prev.deps![i]))
      if (changed) {
        prev?.cleanup?.()
        const cleanup = fn()
        currentFakeEffects[idx] = { deps, cleanup: typeof cleanup === 'function' ? cleanup : undefined }
      }
    },
    useMemo: (fn: () => unknown) => fn(),
    useRef: (initial: unknown) => {
      const idx = fakeRefCursor
      fakeRefCursor += 1
      if (!(idx in currentFakeRefs)) currentFakeRefs[idx] = { current: initial }
      return currentFakeRefs[idx]
    },
    useState: (initial: unknown) => {
      const idx = fakeStateCursor
      fakeStateCursor += 1
      if (!(idx in currentFakeState)) {
        currentFakeState[idx] = typeof initial === 'function' ? (initial as () => unknown)() : initial
      }
      const setState = (next: unknown) => {
        currentFakeState[idx] = typeof next === 'function'
          ? (next as (prev: unknown) => unknown)(currentFakeState[idx])
          : next
      }
      return [currentFakeState[idx], setState]
    },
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
    if (id === '@deepseek-ai/dsh-client-ui-primitives') {
      // The bundle reads MarkdownText and Switch off this module; the tests run
      // against the no-primitives fallback path unless MarkdownText is given.
      return opts.MarkdownText !== undefined ? { MarkdownText: opts.MarkdownText } : {}
    }
    throw new Error(`unexpected require(${id})`)
  })
  return { mod, id: captured.id }
}

/** A context whose every effect runs immediately and whose registrations are recorded. */
function fakeContext(services: { configForms?: { get: (entryId: string) => unknown }, uiConversation?: boolean, catalogGroups?: unknown[], catalogGroupsRef?: { current: unknown[] }, catalogDefault?: unknown, catalogSource?: 'models' | 'session' | 'none', quotaResult?: unknown, upgradeResult?: { ok: boolean, value?: unknown }, upgradeRunResult?: { ok: boolean, value?: unknown } } = {}) {
  const registrations: { options: Record<string, unknown>, Component: unknown }[] = []
  const injects: string[] = []
  const locales: string[] = []
  const events: string[] = []
  const registeredDefinitions: unknown[] = []
  const selectModelCalls: Record<string, unknown>[] = []
  const quotaCalls: Array<{ route: string; force?: boolean }> = []
  const statsCalls: Array<{ method: string }> = []
  const upgradeCalls: Array<{ action: string; target?: string }> = []
  const ctx = {
    connection: {
      rpc: {
        call: async (channel: string, path: string, payload: Record<string, unknown>) => {
          // The real `connection.rpc.call('/api', <method>)` splits the method
          // on '/' and rejects a leading empty segment; assert the exact
          // contract here so a regression fails loudly in tests, not in GUI.
          assert.equal(channel, '/api', 'rpc channel must be /api')
          if (path === 'dsh-orchestrator/decision-stats') {
            statsCalls.push({ method: path })
            return { ok: true, value: { sites: {}, window: { events: 0 } } }
          }
          if (path === 'dsh-orchestrator/upgrade') {
            upgradeCalls.push({ action: String(payload?.action), target: typeof payload?.target === 'string' ? payload.target : undefined })
            if (payload?.action === 'run') return services.upgradeRunResult ?? { ok: true, value: { version: '0.7.3' } }
            return services.upgradeResult ?? { ok: true, value: { current: '0.7.2', latest: '0.7.2', updateAvailable: false } }
          }
          assert.equal(path, 'dsh-orchestrator/quota', 'quota rpc method must be channel-relative')
          quotaCalls.push({ route: typeof payload?.route === 'string' ? payload.route : '', force: payload?.force === true })
          return (services.quotaResult ?? { ok: true, value: { windows: [] } })
        },
      },
    },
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
    remote: (() => {
      const catalogSource = services.catalogSource ?? 'models'
      const readCatalog = async () => ({
        ok: true,
        value: {
          groups: services.catalogGroupsRef?.current ?? services.catalogGroups ?? [],
          ...(services.catalogDefault === undefined ? {} : { default: services.catalogDefault }),
          failures: [],
        },
      })
      return {
        $on: (event: string) => {
          events.push(event)
          return () => {}
        },
        ...(catalogSource === 'models' ? { models: { catalog: readCatalog } } : {}),
        session: {
          ...(catalogSource === 'session' ? { modelCatalog: readCatalog } : {}),
          selectModel: async (req: Record<string, unknown>) => { selectModelCalls.push(req); return { ok: true } },
        },
      }
    })(),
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
    get: (name: string) => (name === 'configForms' ? services.configForms : name === 'connection' ? ctx.connection : undefined),
    effect: (fn: () => unknown) => {
      const disposer = fn()
      return typeof disposer === 'function' ? disposer : () => {}
    },
  }
  return { ctx, registrations, injects, locales, events, registeredDefinitions, selectModelCalls, quotaCalls, upgradeCalls }
}

const route = (provider: string, model: string, effort = ''): Route => ({ provider, model, effort })
const draft = (over: Partial<Draft> = {}): Draft => ({
  enabled: true,
  planner: route('p', 'strong'),
  executor: route('p', 'cheap', 'low'),
  combos: {},
  executorStepCap: 0,
  toolFailThreshold: 2,
  maxReviewRounds: 10,
  quotaEnabled: true,
  decisionEnabled: false,
  decisionClassify: false,
  decisionReview: false,
  decisionGoal: false,
  decisionBackend: 'native',
  decisionModel: '',
  decisionTimeoutMs: 3000,
  decisionReviewMode: 'hint',
  decisionReviewThreshold: 0.7,
  decisionLogRetentionDays: 7,
  askStyle: '',
  ...over,
})

const { mod, id } = loadClient()
const { __test } = mod

describe('client bundle contract', () => {
  it('loads under the package name so the loader attaches it to the bundle row', () => {
    assert.equal(id, '@aiwayds/dsh-orchestrator')
    // connection is read via ctx.get, not injected, so surfaces without it still load the bundle.
    assert.deepEqual(mod.inject, ['slots', 'locale', 'remote', 'remote.models', 'remote.session', 'uiConversation'])
  })

  it('registers the row configuration page, sidebar, dock, and all transcript card renderers', () => {
    const { ctx, registrations, locales } = fakeContext()
    mod.apply(ctx)
    assert.deepEqual(locales, ['dshOrchestrator'])
    assert.equal(registrations.length, 9)
    assert.equal(registrations[0]?.options.name, 'plugins.row.config')
    assert.equal(registrations[0]?.options.key, ROW_KEY)
    assert.equal(registrations[0]?.options.key, `${'@aiwayds/dsh-orchestrator'}#${'dsh-orchestrator'}`)
    assert.equal(registrations[0]?.options.locale, 'dshOrchestrator')
    assert.equal(typeof registrations[0]?.Component, 'function')
    const chatKeys = registrations
      .filter(entry => entry.options.name === 'conversation.chat.node')
      .map(entry => entry.options.key)
    assert.deepEqual(chatKeys, ['orchestrator-planner', 'orchestrator-executor', 'orchestrator-final', 'orchestrator-off'])
  })

  it('refreshes the model catalog on the Host events that can change routes', () => {
    const { ctx, events } = fakeContext()
    mod.apply(ctx)
    assert.deepEqual(events.sort(), [
      'connection/reset',
      'credentials/record-updated',
      'credentials/reference-updated',
      'llm/adapters-updated',
      'llm/models-updated',
      'settings/document-updated',
    ])
  })

  it('ships the same key set in every locale', () => {
    const en = Object.keys(__test.dictionaries.en ?? {}).sort()
    const zh = Object.keys(__test.dictionaries.zh ?? {}).sort()
    assert.deepEqual(zh, en)
    for (const key of ['intro', 'plannerTitle', 'executorTitle', 'provider', 'model', 'effort', 'autosaveInvalid', 'retry', 'refused', 'errRoutes', 'errSelf', 'errSame', 'errRange', 'stepCapShort', 'failShort', 'roundsShort']) {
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
      combos: {},
      executorStepCap: 0,
      toolFailThreshold: 2,
      maxReviewRounds: 10,
      quotaEnabled: false,
      decisionEnabled: false,
      decisionClassify: false,
      decisionReview: false,
      decisionGoal: false,
      decisionBackend: 'native',
      decisionModel: '',
      decisionTimeoutMs: 3000,
      decisionReviewMode: 'hint',
      decisionReviewThreshold: 0.7,
      decisionLogRetentionDays: 7,
      askStyle: '',
    })
  })

  it('parses and encodes askStyle: unset, none, fixed picks and custom categories', () => {
    assert.deepEqual(__test.askStyleParts(''), { mode: 'unset', fixed: [], custom: '' })
    assert.deepEqual(__test.askStyleParts('none'), { mode: 'none', fixed: [], custom: '' })
    assert.deepEqual(__test.askStyleParts('技术问题、安全问题、发布节奏'), {
      mode: 'custom', fixed: ['技术问题', '安全问题'], custom: '发布节奏',
    })
    assert.equal(__test.encodeAskStyle('unset', ['技术问题'], ''), '')
    assert.equal(__test.encodeAskStyle('inherit', [], ''), '')
    assert.equal(__test.encodeAskStyle('none', ['技术问题'], 'x'), 'none')
    assert.equal(__test.encodeAskStyle('custom', ['技术问题', '安全问题'], '发布节奏, 数据迁移'),
      '技术问题、安全问题、发布节奏、数据迁移')
    // Empty custom selection must NEVER silently become '' (that would ask again).
    assert.equal(__test.encodeAskStyle('custom', [], ''), 'none')
    assert.deepEqual(__test.ASK_STYLE_FIXED, ['技术问题', '安全问题', '需求变化'])
  })

  it('normalizes the decision keys, falling back on anything unusable', () => {
    const defaults = __test.normalize({})
    assert.equal(defaults.decisionBackend, 'native')
    assert.equal(defaults.decisionReviewMode, 'hint')
    assert.equal(defaults.decisionReviewThreshold, 0.7)
    assert.equal(defaults.decisionTimeoutMs, 3000)
    assert.equal(defaults.decisionLogRetentionDays, 7)
    // A reserved backend is not selectable on the wire either.
    assert.equal(__test.normalize({ decisionBackend: 'zen' }).decisionBackend, 'native')
    assert.equal(__test.normalize({ decisionReviewMode: 'other' }).decisionReviewMode, 'hint')
    assert.equal(__test.normalize({ decisionReviewThreshold: 5 }).decisionReviewThreshold, 0.7)
    assert.equal(__test.normalize({ decisionLogRetentionDays: 99 }).decisionLogRetentionDays, 99)
    assert.equal(__test.normalize({ decisionModel: 42 }).decisionModel, '')
    const set = __test.normalize({
      decisionEnabled: true,
      decisionClassify: true,
      decisionBackend: 'go',
      decisionModel: 'gemini-decision-1',
      decisionTimeoutMs: 5000,
      decisionReviewMode: 'gate',
      decisionReviewThreshold: 0.9,
    })
    assert.equal(set.decisionEnabled, true)
    assert.equal(set.decisionBackend, 'go')
    assert.equal(set.decisionModel, 'gemini-decision-1')
    assert.equal(set.decisionTimeoutMs, 5000)
    assert.equal(set.decisionReviewMode, 'gate')
    assert.equal(set.decisionReviewThreshold, 0.9)
  })

  it('defaults quotaEnabled to false and keeps an explicit true', () => {
    assert.equal(__test.normalize({}).quotaEnabled, false)
    assert.equal(__test.normalize({ quotaEnabled: true }).quotaEnabled, true)
    assert.equal(__test.normalize({ quotaEnabled: false }).quotaEnabled, false)
    assert.equal(__test.normalize({ quotaEnabled: 'x' }).quotaEnabled, false)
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

  it('normalizes named combinations and ignores malformed ones', () => {
    const value = __test.normalize({
      combos: {
        glm: { planner: { provider: 'p', model: 'strong', effort: 'high' }, executor: { provider: 'p', model: 'cheap' } },
        broken: 'not an object',
      },
    })
    assert.deepEqual(value.combos, {
      glm: { planner: route('p', 'strong', 'high'), executor: route('p', 'cheap') },
    })
    assert.deepEqual(__test.combosOf?.({ combos: [] }), {})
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

  it('sets and unsets named combinations', () => {
    const added = draft({ combos: { glm: { planner: route('p', 'strong'), executor: route('p', 'cheap') } } })
    assert.deepEqual(__test.diffOps(draft(), added), [
      { op: 'set', path: ['combos', 'glm', 'planner', 'provider'], value: 'p' },
      { op: 'set', path: ['combos', 'glm', 'planner', 'model'], value: 'strong' },
      { op: 'set', path: ['combos', 'glm', 'executor', 'provider'], value: 'p' },
      { op: 'set', path: ['combos', 'glm', 'executor', 'model'], value: 'cheap' },
    ])
    assert.deepEqual(__test.diffOps(added, draft()), [
      { op: 'unset', path: ['combos', 'glm'] },
    ])
  })

  it('writes every decision key to its own path', () => {
    const base = draft()
    assert.deepEqual(__test.diffOps(base, draft({ decisionEnabled: true })), [
      { op: 'set', path: ['decisionEnabled'], value: true },
    ])
    assert.deepEqual(__test.diffOps(base, draft({ decisionClassify: true })), [
      { op: 'set', path: ['decisionClassify'], value: true },
    ])
    assert.deepEqual(__test.diffOps(base, draft({ decisionReview: true })), [
      { op: 'set', path: ['decisionReview'], value: true },
    ])
    assert.deepEqual(__test.diffOps(base, draft({ decisionGoal: true })), [
      { op: 'set', path: ['decisionGoal'], value: true },
    ])
    assert.deepEqual(__test.diffOps(base, draft({ decisionBackend: 'go' })), [
      { op: 'set', path: ['decisionBackend'], value: 'go' },
    ])
    assert.deepEqual(__test.diffOps(base, draft({ decisionModel: 'jev-1.14' })), [
      { op: 'set', path: ['decisionModel'], value: 'jev-1.14' },
    ])
    assert.deepEqual(__test.diffOps(base, draft({ decisionTimeoutMs: 5000 })), [
      { op: 'set', path: ['decisionTimeoutMs'], value: 5000 },
    ])
    assert.deepEqual(__test.diffOps(base, draft({ decisionReviewMode: 'gate' })), [
      { op: 'set', path: ['decisionReviewMode'], value: 'gate' },
    ])
    assert.deepEqual(__test.diffOps(base, draft({ decisionReviewThreshold: 0.85 })), [
      { op: 'set', path: ['decisionReviewThreshold'], value: 0.85 },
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

  it('validates named combinations with an error prefix', () => {
    const combo = (over: Partial<{ planner: Route, executor: Route }> = {}) => ({
      combos: {
        glm: { planner: route('p', 'strong'), executor: route('p', 'cheap'), ...over },
      },
    })
    assert.deepEqual(__test.validate(draft(combo()), t), [])
    assert.match(__test.validate(draft(combo({ executor: route('', '') })), t)[0] ?? '', /^combos\.glm: .*errRoutes/)
    assert.match(__test.validate(draft(combo({ executor: route(__test.VIRTUAL, 'orchestrator') })), t)[0] ?? '', /^combos\.glm: .*errSelf/)
    assert.match(__test.validate(draft(combo({ executor: route('p', 'strong') })), t)[0] ?? '', /^combos\.glm: .*errSame/)
    assert.match(__test.validate(draft({ combos: { Bad_Name: { planner: route('', ''), executor: route('', '') } } }), t)[0] ?? '', /combos\.Bad_Name: .*errComboName/)
  })

  it('saves a just-created combo whose routes are both still empty', () => {
    const empty = { planner: route('', ''), executor: route('', '') }
    assert.deepEqual(__test.validate(draft({ combos: { glm: empty } }), t), [])
    assert.deepEqual(__test.validate(draft({ combos: { glm: { ...empty, executor: route('p', '') } } }), t), ['combos.glm: planner: errRoutes', 'combos.glm: executor: errRoutes'])
  })

  it('maps route errors to the role field, including combo routes', () => {
    const fields = __test.errorsToFields(['executor: errRoutes', 'combos.glm: planner: errRoutes', 'combos.glm: errSame', 'Failure threshold: errRange'], t)
    assert.deepEqual(fields, {
      executor: 'errRoutes',
      'combos.glm.planner': 'errRoutes',
      'combos.glm.executor': 'errSame',
    })
    assert.match(__test.validate(draft({ combos: { orchestrator: { planner: route('', ''), executor: route('', '') } } }), t)[0] ?? '', /combos\.orchestrator: .*errComboName/)
  })

  it('bounds every number to the loop clamps', () => {
    assert.deepEqual(__test.validate(draft({ executorStepCap: 0 }), t), [])
    assert.match(__test.validate(draft({ executorStepCap: -1 }), t)[0] ?? '', /errRange/)
    assert.match(__test.validate(draft({ executorStepCap: 501 }), t)[0] ?? '', /errRange/)
    assert.match(__test.validate(draft({ toolFailThreshold: 0 }), t)[0] ?? '', /errRange/)
    assert.match(__test.validate(draft({ toolFailThreshold: 21 }), t)[0] ?? '', /errRange/)
    assert.match(__test.validate(draft({ maxReviewRounds: 21 }), t)[0] ?? '', /errRange/)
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

  it('resolves a display name, falling back to the raw id (A1 / A5)', () => {
    assert.equal(__test.displayNameOf(groups, 'p', 'm'), 'M')
    assert.equal(__test.displayNameOf(groups, 'p', 'missing'), 'missing')
    assert.equal(__test.displayNameOf(groups, 'other', 'm'), 'm')
    // Empty/missing name, absent provider/model, and non-array groups all fall back.
    assert.equal(__test.displayNameOf([{ id: 'p', models: [{ id: 'm', name: '' }] }], 'p', 'm'), 'm')
    assert.equal(__test.displayNameOf([{ id: 'p', models: [{ id: 'm' }] }], 'p', 'm'), 'm')
    assert.equal(__test.displayNameOf(undefined, 'p', 'm'), 'm')
    assert.equal(__test.displayNameOf('not-an-array', 'p', 'm'), 'm')
    assert.equal(__test.displayNameOf(groups, '', 'm'), 'm')
  })

  it('maps a frozen id · effort label to display name + provider/id title', () => {
    assert.deepEqual(__test.modelLabelOf(groups, 'p', 'm'), { label: 'M', title: 'p/m' })
    assert.deepEqual(__test.modelLabelOf(groups, 'p', 'm · high'), { label: 'M · high', title: 'p/m' })
    assert.deepEqual(__test.modelLabelOf(groups, '', 'm'), { label: 'm', title: 'm' }, 'no provider means no catalog lookup; id stays raw')
    assert.deepEqual(__test.modelLabelOf(groups, 'p', 'unknown · low'), { label: 'unknown · low', title: 'p/unknown' })
    assert.deepEqual(__test.modelLabelOf(groups, 'p', ''), { label: '', title: '' })
  })

  it('reads the provider from a role selection, tolerating older logs', () => {
    assert.equal(__test.selectionProviderOf({ selection: { provider: 'p', model: 'm' } }), 'p')
    assert.equal(__test.selectionProviderOf({ selection: { model: 'm' } }), '')
    assert.equal(__test.selectionProviderOf(null), '')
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

  it('lists only ready combinations with the default first', () => {
    assert.deepEqual(__test.comboOptionsOf?.({}, null), [])
    const values = draft({
      combos: {
        glm: { planner: route('p', 'strong'), executor: route('p', 'cheap') },
        partial: { planner: route('p', 'strong'), executor: route('', '') },
      },
    })
    assert.deepEqual(__test.comboOptionsOf?.(values, null), [
      { name: 'orchestrator', model: 'orchestrator' },
      { name: 'glm', model: 'orchestrator-glm' },
    ])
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
    assert.deepEqual([...new Set(injects)].sort(), ['conversation.chat.node', 'conversation.input.dock', 'conversation.input.model.options', 'main', 'plugins.row.config', 'sidebar.panellist'])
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

describe('model-menu toggle', () => {
  const groups = [{
    id: 'p',
    name: 'P',
    models: [{ id: 'm', name: 'M', reasoning: { efforts: [{ id: 'low', name: 'Low' }] } }],
  }]

  /** Render the toggle row against one projection state + optional session. */
  const renderToggle = async (
    projections: { modelSelection?: unknown, orchestrator?: unknown },
    opts: {
      session?: Record<string, unknown>
      sessionId?: string
      sessionsById?: Record<string, { origin?: string }>
      selectModelResult?: unknown
      reportFailure?: (msg: string) => void
      configForms?: { get: (entryId: string) => unknown }
      catalogGroups?: unknown[]
      catalogDefault?: unknown
    } = {},
  ) => {
    resetFakeState()
    const { ctx, registrations, selectModelCalls } = fakeContext({
      configForms: opts.configForms,
      catalogGroups: opts.catalogGroups,
      catalogDefault: opts.catalogDefault,
    })
    if (opts.selectModelResult !== undefined) {
      (ctx.remote.session as { selectModel: (req: Record<string, unknown>) => Promise<unknown> }).selectModel = async (req) => {
        selectModelCalls.push(req)
        return opts.selectModelResult
      }
    }
    mod.apply(ctx)
    // `catalogStore.refresh()` resolves a tick after `apply`: let it land so the
    // component's initial `useState` snapshot sees the catalog the onChange path
    // will read.
    await new Promise(resolve => setImmediate(resolve))
    const entry = registrations.find(item => item.options.name === 'conversation.input.model.options')
    const props = {
      t,
      ...(opts.sessionId === undefined ? {} : { sessionId: opts.sessionId }),
      ...(opts.session === undefined ? {} : { useSession: (selector: (s: Record<string, unknown>) => unknown) => selector(opts.session!) }),
      ...(opts.sessionsById === undefined ? {} : { useSessions: (selector: (s: { byId: Record<string, { origin?: string }> }) => unknown) => selector({ byId: opts.sessionsById! }) }),
      useProjection: (name: string) => (name === 'modelSelection' ? projections.modelSelection : projections.orchestrator),
      ...(opts.reportFailure === undefined ? {} : { reportFailure: opts.reportFailure }),
    }
    const render = () => renderWithState(() => (entry?.Component as (props: Record<string, unknown>) => unknown)(props))
    return { element: render(), reRender: render, selectModelCalls }
  }

  it('registers the conversation.input.model.options slot with the orchestrator id', () => {
    const { ctx, registrations, injects } = fakeContext()
    mod.apply(ctx)
    const entry = registrations.find(item => item.options.name === 'conversation.input.model.options')
    assert.equal(entry?.options.id, 'orchestrator')
    assert.equal(entry?.options.order, 20)
    assert.equal(entry?.options.locale, __test.NS)
    assert.ok(injects.includes('conversation.input.model.options'))
  })

  it('derives checked from the model selection, catalog default, or active orchestrator role', async () => {
    const on = await renderToggle({ modelSelection: { next: { provider: __test.VIRTUAL, model: 'orchestrator' } }, orchestrator: { role: 'planner' } })
    assert.equal(propsOf(on.element, 'dsh-orc-toggleRow')[0]?.['data-checked'], '1')
    const defaultVirtual = await renderToggle(
      { modelSelection: { next: null }, orchestrator: null },
      { catalogDefault: { provider: __test.VIRTUAL, model: 'orchestrator' } },
    )
    assert.equal(propsOf(defaultVirtual.element, 'dsh-orc-toggleRow')[0]?.['data-checked'], '1')
    const activeRole = await renderToggle({ modelSelection: { next: { provider: 'p', model: 'm' } }, orchestrator: { role: 'planner' } })
    assert.equal(propsOf(activeRole.element, 'dsh-orc-toggleRow')[0]?.['data-checked'], '1')
    const off = await renderToggle({ modelSelection: { next: { provider: 'p', model: 'm' } }, orchestrator: null })
    assert.equal(propsOf(off.element, 'dsh-orc-toggleRow')[0]?.['data-checked'], '0')
    const absent = await renderToggle({}, {})
    assert.equal(propsOf(absent.element, 'dsh-orc-toggleRow')[0]?.['data-checked'], '0')
  })

  it('unchecking a fresh session whose catalog default is virtual restores the planner route', async () => {
    const form = { getSnapshot: () => ({ status: 'ready', value: { planner: { provider: 'p', model: 'm', effort: '' } }, revision: 1, writable: true }) }
    const { element, selectModelCalls } = await renderToggle(
      { modelSelection: { next: null }, orchestrator: null },
      {
        session: { id: 's-default', running: false },
        configForms: { get: () => form },
        catalogGroups: groups,
        catalogDefault: { provider: __test.VIRTUAL, model: 'orchestrator' },
      },
    )
    assert.equal(propsOf(element, 'dsh-orc-toggleRow')[0]?.['data-checked'], '1')
    const button = propsOf(element, 'dsh-orc-toggleSwitch')[0]
    ;(button?.onClick as () => void)()
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(selectModelCalls, [{ sessionId: 's-default', provider: 'p', model: 'm' }])
  })

  it('checking calls selectModel with the virtual route and the session id', async () => {
    const { element, selectModelCalls } = await renderToggle(
      { modelSelection: { next: { provider: 'p', model: 'm' } }, orchestrator: null },
      { session: { id: 's1', running: false } },
    )
    const button = propsOf(element, 'dsh-orc-toggleSwitch')[0]
    assert.equal(button?.type, 'button', 'tests run without host primitives, so the fallback button renders')
    ;(button?.onClick as () => void)()
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(selectModelCalls, [{ sessionId: 's1', provider: __test.VIRTUAL, model: 'orchestrator' }])
  })

  it('unchecking restores the selection the loop replaced when the catalog still has it', async () => {
    const form = { getSnapshot: () => ({ status: 'ready', value: {}, revision: 1, writable: true }) }
    const { element, selectModelCalls } = await renderToggle(
      { modelSelection: { next: { provider: __test.VIRTUAL, model: 'orchestrator' } }, orchestrator: { role: 'planner', restore: { provider: 'p', model: 'm' } } },
      { session: { id: 's2', running: false }, configForms: { get: () => form }, catalogGroups: groups },
    )
    const button = propsOf(element, 'dsh-orc-toggleSwitch')[0]
    ;(button?.onClick as () => void)()
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(selectModelCalls, [{ sessionId: 's2', provider: 'p', model: 'm' }])
  })

  it('unchecking without an available restore target reports restoreMissing and changes nothing', async () => {
    const failures: string[] = []
    const { element, selectModelCalls } = await renderToggle(
      { modelSelection: { next: { provider: __test.VIRTUAL, model: 'orchestrator' } }, orchestrator: { role: 'planner', restore: { provider: 'gone', model: 'nope' } } },
      { session: { id: 's3', running: false }, reportFailure: msg => failures.push(msg) },
    )
    const button = propsOf(element, 'dsh-orc-toggleSwitch')[0]
    ;(button?.onClick as () => void)()
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(selectModelCalls, [])
    assert.equal(failures.length, 1)
    assert.ok(failures[0]?.includes('toggle.restoreMissing'))
  })

  it('checking resolves sessionId from SessionSnapshot.sessionId or props.sessionId and surfaces RPC { ok: false } errors', async () => {
    const snap = await renderToggle(
      { modelSelection: { next: { provider: 'p', model: 'm' } }, orchestrator: null },
      { session: { sessionId: 'real-s1', running: false, subagent: null } },
    )
    const btn1 = propsOf(snap.element, 'dsh-orc-toggleSwitch')[0]
    ;(btn1?.onClick as () => void)()
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(snap.selectModelCalls, [{ sessionId: 'real-s1', provider: __test.VIRTUAL, model: 'orchestrator' }])

    const propOnly = await renderToggle(
      { modelSelection: { next: { provider: 'p', model: 'm' } }, orchestrator: null },
      { sessionId: 'prop-s2', session: { running: false, subagent: null } },
    )
    const btn2 = propsOf(propOnly.element, 'dsh-orc-toggleSwitch')[0]
    ;(btn2?.onClick as () => void)()
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(propOnly.selectModelCalls, [{ sessionId: 'prop-s2', provider: __test.VIRTUAL, model: 'orchestrator' }])

    const failures: string[] = []
    const rpcFail = await renderToggle(
      { modelSelection: { next: { provider: 'p', model: 'm' } }, orchestrator: null },
      {
        sessionId: 'fail-s3',
        session: { sessionId: 'fail-s3', subagent: null },
        selectModelResult: { ok: false, error: { code: 'session/model-unavailable', message: 'not ready' } },
        reportFailure: msg => failures.push(msg),
      },
    )
    const btn3 = propsOf(rpcFail.element, 'dsh-orc-toggleSwitch')[0]
    ;(btn3?.onClick as () => void)()
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(failures.length, 1)
    assert.ok(failures[0]?.includes('toggle.failed'))
  })

  it('renders nothing for subagent sessions', async () => {
    const sub = await renderToggle({}, { session: { id: 's4', origin: 'subagent', delegationDepth: 0 } })
    assert.equal(sub.element, null)
    const deep = await renderToggle({}, { session: { id: 's5', delegationDepth: 1 } })
    assert.equal(deep.element, null)
    const addressedSub = await renderToggle({}, { session: { sessionId: 's5b', subagent: { address: { mode: 'interactive' } } } })
    assert.equal(addressedSub.element, null)
    const listedSub = await renderToggle({}, { sessionId: 's5c', session: { sessionId: 's5c', subagent: null }, sessionsById: { s5c: { origin: 'subagent' } } })
    assert.equal(listedSub.element, null)
    const top = await renderToggle({}, { session: { id: 's6', origin: 'user', delegationDepth: 0, subagent: null } })
    assert.notEqual(top.element, null)
  })

  it('toggleTargetOf prefers a complete restore and falls back to the planner route', () => {
    const planner = { provider: 'p', model: 'm' }
    assert.deepEqual(__test.toggleTargetOf({ restore: { provider: 'a', model: 'b' } }, planner), { provider: 'a', model: 'b' })
    assert.deepEqual(__test.toggleTargetOf({ restore: null }, planner), planner)
    assert.deepEqual(
      __test.toggleTargetOf({ restore: { provider: 'a', model: 'b', reasoningEffort: 'low' } }, planner),
      { provider: 'a', model: 'b', reasoningEffort: 'low' },
    )
    // An incomplete restore (empty model) or virtual restore falls back too
    assert.deepEqual(__test.toggleTargetOf({ restore: { provider: 'a', model: '' } }, planner), planner)
    assert.deepEqual(__test.toggleTargetOf({ restore: { provider: __test.VIRTUAL, model: 'orchestrator' } }, planner), planner)
  })

  it('both locales carry the four toggle keys', () => {
    for (const key of ['toggle.label', 'toggle.description', 'toggle.failed', 'toggle.restoreMissing']) {
      assert.ok(key in (__test.dictionaries.en ?? {}), `missing en key ${key}`)
      assert.ok(key in (__test.dictionaries.zh ?? {}), `missing zh key ${key}`)
    }
  })

  it('enables the selected combination and switches combinations while active', async () => {
    const config = {
      getSnapshot: () => ({
        status: 'ready',
        value: {
          planner: { provider: 'p', model: 'strong', effort: '' },
          executor: { provider: 'p', model: 'cheap', effort: '' },
          combos: { glm: { planner: { provider: 'p', model: 'g-strong', effort: '' }, executor: { provider: 'p', model: 'g-cheap', effort: '' } } },
        },
        revision: 1,
        writable: true,
      }),
    }
    const off = await renderToggle(
      { modelSelection: { next: { provider: 'p', model: 'm' } }, orchestrator: null },
      { session: { id: 'combo-s1', running: false }, configForms: { get: () => config }, catalogGroups: groups },
    )
    const comboSelect = propsOf(off.element, 'dsh-orc-toggleCombo')[0]
    assert.ok(comboSelect)
    assert.deepEqual(__test.comboOptionsOf?.(config.getSnapshot().value, null), [
      { name: 'orchestrator', model: 'orchestrator' },
      { name: 'glm', model: 'orchestrator-glm' },
    ])
    ;(comboSelect?.onChange as (event: { target: { value: string } }) => void)({ target: { value: 'orchestrator-glm' } })
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(off.selectModelCalls, [{ sessionId: 'combo-s1', provider: __test.VIRTUAL, model: 'orchestrator-glm' }])

    const on = await renderToggle(
      { modelSelection: { next: { provider: __test.VIRTUAL, model: 'orchestrator' } }, orchestrator: { role: 'planner' } },
      { session: { id: 'combo-s2', running: false }, configForms: { get: () => config }, catalogGroups: groups },
    )
    const activeSelect = propsOf(on.element, 'dsh-orc-toggleCombo')[0]
    ;(activeSelect?.onChange as (event: { target: { value: string } }) => void)({ target: { value: 'orchestrator-glm' } })
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(on.selectModelCalls, [{ sessionId: 'combo-s2', provider: __test.VIRTUAL, model: 'orchestrator-glm' }])

    // A rejected RPC rolls the select back to the combo actually in effect.
    const failures: string[] = []
    const rejected = await renderToggle(
      { modelSelection: { next: { provider: __test.VIRTUAL, model: 'orchestrator' } }, orchestrator: { role: 'planner' } },
      {
        session: { id: 'combo-s3', running: false },
        configForms: { get: () => config },
        catalogGroups: groups,
        selectModelResult: { ok: false, error: { code: 'rpc rejected', message: 'rpc rejected' } },
        reportFailure: (msg: string) => failures.push(msg),
      },
    )
    ;(propsOf(rejected.element, 'dsh-orc-toggleCombo')[0]?.onChange as (event: { target: { value: string } }) => void)({ target: { value: 'orchestrator-glm' } })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(propsOf(rejected.reRender(), 'dsh-orc-toggleCombo')[0]?.value, 'orchestrator')
    assert.equal(failures.length, 1)
    assert.ok(failures[0]?.includes('toggle.failed'))
  })
})

describe('named combination editing in the config page and model-menu select', () => {
  const formState = (value: Record<string, unknown>) => ({
    status: 'ready',
    writable: true,
    revision: 1,
    value: {
      enabled: true,
      workspaceScoped: false,
      planner: route('p', 'strong'),
      executor: route('p', 'cheap', 'low'),
      ...value,
    },
  })
  /** Render the settings page body and keep the same fake hook slots across re-renders. */
  const renderPage = (value: Record<string, unknown>, translate: Translate = t) => {
    resetFakeState()
    // FormBody is exported for tests: the row-page Component only wraps it in
    // h(FormBody, …), which a fake createElement never expands into RoleSections.
    const render = () => renderWithState(() => __test.FormBody?.({ t: translate, state: formState(value), mutate: async () => true }))
    const byType = (node: unknown, type: unknown): unknown[] => {
      if (node === null || node === undefined || typeof node !== 'object') return []
      if (Array.isArray(node)) return node.flatMap(child => byType(child, type))
      const el = node as FakeElement
      return [
        ...(el.type === type ? [el] : []),
        ...(Array.isArray(el.children) ? el.children.flatMap(child => byType(child, type)) : []),
      ]
    }
    const byProp = (node: unknown, key: string): Record<string, unknown>[] => {
      if (node === null || node === undefined || typeof node !== 'object') return []
      if (Array.isArray(node)) return node.flatMap(child => byProp(child, key))
      const el = node as FakeElement
      return [
        ...(key in (el.props ?? {}) ? [el.props as Record<string, unknown>] : []),
        ...(Array.isArray(el.children) ? el.children.flatMap(child => byProp(child, key)) : []),
      ]
    }
    return { render, byType, byProp }
  }
  const comboValue = { glm: { planner: route('g', 'g-strong', 'max'), executor: route('g', 'g-cheap', 'low') } }

  it('editing a named tab passes that combo to both role sections and writes combos.<name> on route edits', () => {
    const { render, byType, byProp } = renderPage({ combos: comboValue })
    const initial = render()
    const roleSections = byType(initial, __test.RoleSection) as { props: Record<string, unknown> }[]
    assert.equal(roleSections.length, 2)
    assert.deepEqual((roleSections[0].props.values as Record<string, unknown>).planner, route('p', 'strong'))
    // Click the named combo tab, then re-render with the same hook slots.
    const tab = byProp(initial, 'data-combo').find(p => p['data-combo'] === 'glm')
    assert.ok(tab)
    ;(tab['onClick'] as () => void)()
    const switched = render()
    const switchedRoles = byType(switched, __test.RoleSection) as { props: Record<string, unknown> }[]
    assert.deepEqual((switchedRoles[0].props.values as Record<string, unknown>).planner, comboValue.glm.planner)
    assert.deepEqual((switchedRoles[1].props.values as Record<string, unknown>).executor, comboValue.glm.executor)
    // Editing a route on the named tab goes to combos.glm, not the top level.
    const plannerSection = switchedRoles[0]
    ;(plannerSection.props.onRoute as (role: string, field: string, value: string) => void)('planner', 'model', 'g-new')
    const edited = render()
    const editedRoles = byType(edited, __test.RoleSection) as { props: Record<string, unknown> }[]
    assert.equal(((editedRoles[0].props.values as Record<string, unknown>).planner as Route).model, 'g-new')
  })

  it('switching to a workspace scope resets the combo tab to the default', () => {
    const { render, byType, byProp } = renderPage({
      workspaceScoped: true,
      combos: comboValue,
      workspaces: { '/w': { executor: { model: 'w-cheap' } } },
    })
    const initial = render()
    const tab = byProp(initial, 'data-combo').find(p => p['data-combo'] === 'glm')
    assert.ok(tab)
    ;(tab['onClick'] as () => void)()
    const comboRoles = byType(render(), __test.RoleSection) as { props: Record<string, unknown> }[]
    assert.deepEqual((comboRoles[0].props.values as Record<string, unknown>).planner, comboValue.glm.planner)
    const scopeBtn = byProp(initial, 'data-scope-path').find(p => p['data-scope-path'] === '/w')
    assert.ok(scopeBtn)
    ;(scopeBtn['onClick'] as () => void)()
    const scoped = render()
    const roles = byType(scoped, __test.RoleSection) as { props: Record<string, unknown> }[]
    // Back on the default tab: planner route is the global one, not the combo's.
    assert.deepEqual((roles[0].props.values as Record<string, unknown>).planner, route('p', 'strong'))
    assert.equal(byProp(scoped, 'data-combo').length, 0)
  })

  it('shows a red scope warning with a path and a one-click way back to global while a workspace scope is on', () => {
    const tWithParams: Translate = (key, params) => key + JSON.stringify(params ?? {})
    const { render, byType, byProp } = renderPage({
      workspaceScoped: true,
      workspaces: { '/w': { executor: { model: 'w-cheap' } } },
    }, tWithParams)
    // Global scope: no banner, quota switch enabled.
    const global = render()
    assert.equal(byProp(global, 'data-role').find(p => p['data-role'] === 'scope-warning'), undefined)
    const quotaGlobal = byProp(global, 'data-field').find(p => p['data-field'] === 'quotaEnabled')
    assert.ok(!quotaGlobal?.disabled, 'global scope leaves the quota switch enabled')
    // Enter the workspace scope: banner renders at the top with the path and a back button.
    const scopeBtn = byProp(global, 'data-scope-path').find(p => p['data-scope-path'] === '/w')
    assert.ok(scopeBtn)
    ;(scopeBtn['onClick'] as () => void)()
    const scoped = render()
    // byProp returns props records (no children), so grab the banner element itself for text checks.
    const banner = (byType(scoped, 'p') as FakeElement[]).find(el => el.props['data-role'] === 'scope-warning')
    assert.ok(banner)
    assert.ok(textsOf(banner).some(text => text.includes('/w')), 'the banner names the workspace path')
    const back = byProp(banner, 'data-action').find(p => p['data-action'] === 'scope-back-global')
    assert.ok(back)
    // The banner exists on both page tabs: it renders before the tab bar.
    assert.ok(byProp(scoped, 'data-tab-bar').length > 0)
    // Clicking back returns to the global scope: banner gone, quota enabled again.
    ;(back['onClick'] as () => void)()
    const backToGlobal = render()
    assert.equal(byProp(backToGlobal, 'data-role').find(p => p['data-role'] === 'scope-warning'), undefined)
    const quotaBack = byProp(backToGlobal, 'data-field').find(p => p['data-field'] === 'quotaEnabled')
    assert.ok(!quotaBack?.disabled, 'clicking back re-enables the quota switch')
  })

  it('shows no scope warning banner when workspace scoping is off', () => {
    const { render, byProp } = renderPage({ workspaceScoped: false })
    const page = render()
    assert.equal(byProp(page, 'data-role').find(p => p['data-role'] === 'scope-warning'), undefined)
  })

  // The version chip rides the same FormBody as the scope banner: pure helpers
  // first, then the mount effect through mod.apply, which is why these tests
  // live inside the harness-bearing describe.
  describe('settings page version chip', () => {
    const tVersion: Translate = (key, params) => (params === undefined ? key : `${key}${JSON.stringify(params)}`)
    /** Drain the microtask chain: effect fires the rpc, its .then settles the state. */
    const flush = async () => {
      for (let i = 0; i < 5; i += 1) await new Promise(resolve => setImmediate(resolve))
    }

    it('registers the six chip strings in both locales', () => {
      for (const key of ['versionLatest', 'versionUpdate', 'upgrade', 'upgrading', 'versionUpgraded', 'upgradeFailed']) {
        assert.ok(__test.dictionaries.zh?.[key], `missing zh key ${key}`)
        assert.ok(__test.dictionaries.en?.[key], `missing en key ${key}`)
      }
    })

    it('compares versions by numeric triple with prerelease below the release', () => {
      const isNewer = __test.isNewerVersion!
      assert.equal(isNewer('0.7.3', '0.7.2'), true)
      assert.equal(isNewer('0.7.2', '0.7.2'), false)
      assert.equal(isNewer('0.10.0', '0.9.9'), true, 'numeric, not lexicographic')
      assert.equal(isNewer('0.8.0-rc.1', '0.8.0'), false, 'prerelease < release')
      assert.equal(isNewer('0.8.0', '0.8.0-rc.1'), true)
      assert.equal(isNewer('bogus', '0.7.2'), false, 'malformed never newer')
    })

    it('upgradeChipOf renders the up-to-date chip without a button', () => {
      const chip = __test.upgradeChipOf!({ current: '0.7.2', latest: '0.7.2', updateAvailable: false }, (key) => key)
      assert.deepEqual(chip, { state: 'current', text: 'v0.7.2 · versionLatest', button: false })
    })

    it('upgradeChipOf renders the update chip with a button and the latest version', () => {
      const chip = __test.upgradeChipOf!({ current: '0.7.2', latest: '0.7.3', updateAvailable: true }, (key) => key)
      assert.equal(chip?.state, 'update')
      assert.equal(chip?.button, true)
      assert.equal(chip?.latest, '0.7.3')
      assert.match(chip?.text ?? '', /v0\.7\.2 → v0\.7\.3/)
    })

    it('upgradeChipOf hides on a missing or malformed reply', () => {
      assert.equal(__test.upgradeChipOf!(null), null)
      assert.equal(__test.upgradeChipOf!('nope'), null)
      assert.equal(__test.upgradeChipOf!({ current: '0.7.2', updateAvailable: true }, (key) => key), null, 'missing latest hides the chip')
      assert.equal(__test.upgradeChipOf!({ latest: '0.7.3', updateAvailable: true }, (key) => key), null, 'missing current hides the chip')
    })

    it('renders the current chip after a successful mount check, with no upgrade button', async () => {
      const { ctx, upgradeCalls } = fakeContext()
      mod.apply(ctx)
      const { render, byProp } = renderPage({})
      const first = render()
      assert.equal(upgradeCalls.length, 1, 'mount fires exactly one check')
      assert.deepEqual(upgradeCalls[0], { action: 'check', target: undefined })
      assert.equal(byProp(first, 'data-role').find(p => p['data-role'] === 'version-chip'), undefined, 'the chip stays hidden while the check is in flight')
      await flush()
      const page = render()
      const chip = byProp(page, 'data-chip-state').find(p => p['data-chip-state'] === 'current')
      assert.ok(chip, 'the chip renders as current after the check answers')
      assert.equal(upgradeCalls.length, 1, 'settling the check does not fire another one')
      assert.equal(byProp(page, 'data-action').find(p => p['data-action'] === 'upgrade-run'), undefined, 'no upgrade button when current')
    })

    it('renders the update chip with an upgrade button when npmjs has a newer release', async () => {
      const { ctx, upgradeCalls } = fakeContext({ upgradeResult: { ok: true, value: { current: '0.7.2', latest: '0.7.3', updateAvailable: true } } })
      mod.apply(ctx)
      const { render, byProp, byType } = renderPage({})
      render()
      await flush()
      const page = render()
      assert.ok(byProp(page, 'data-chip-state').find(p => p['data-chip-state'] === 'update'), 'the chip renders as update')
      const chip = (byType(page, 'span') as FakeElement[]).find(el => el.props['data-role'] === 'version-chip')
      assert.ok(chip)
      const button = byProp(chip, 'data-action').find(p => p['data-action'] === 'upgrade-run')
      assert.ok(button, 'the upgrade button renders')
      ;(button['onClick'] as () => void)()
      await flush()
      assert.deepEqual(upgradeCalls[1], { action: 'run', target: '0.7.3' }, 'clicking upgrade runs toward the latest version')
    })

    it('shows the upgraded message after a successful run toward the latest version', async () => {
      const { ctx, upgradeCalls } = fakeContext({
        upgradeResult: { ok: true, value: { current: '0.7.2', latest: '0.7.3', updateAvailable: true } },
        upgradeRunResult: { ok: true, value: { version: '0.7.3' } },
      })
      mod.apply(ctx)
      const { render, byProp, byType } = renderPage({}, tVersion)
      render()
      await flush()
      const page = render()
      const button = byProp(page, 'data-action').find(p => p['data-action'] === 'upgrade-run')
      assert.ok(button)
      ;(button['onClick'] as () => void)()
      await flush()
      assert.deepEqual(upgradeCalls[1], { action: 'run', target: '0.7.3' })
      const done = render()
      const upgraded = (byType(done, 'span') as FakeElement[]).find(el => el.props['data-role'] === 'version-chip')
      assert.ok(upgraded, 'the chip swaps to the result span')
      const text = textsOf(upgraded).join(' ')
      assert.ok(text.includes('versionUpgraded'), 'the upgraded message renders')
      assert.ok(text.includes('0.7.3'), 'the message names the installed version')
    })

    it('shows a failed chip with retry when the run errors', async () => {
      const { ctx } = fakeContext({
        upgradeResult: { ok: true, value: { current: '0.7.2', latest: '0.7.3', updateAvailable: true } },
        upgradeRunResult: { ok: false },
      })
      mod.apply(ctx)
      const { render, byProp } = renderPage({})
      render()
      await flush()
      const page = render()
      const button = byProp(page, 'data-action').find(p => p['data-action'] === 'upgrade-run')
      assert.ok(button)
      ;(button['onClick'] as () => void)()
      await flush()
      const failed = render()
      const chip = byProp(failed, 'data-role').find(p => p['data-role'] === 'version-chip')
      assert.ok(chip, 'the failed state still shows a chip')
      assert.ok(byProp(failed, 'data-action').find(p => p['data-action'] === 'upgrade-retry'), 'the retry button renders')
    })

    it('hides the chip entirely when the check fails (old host without the route)', async () => {
      const { ctx } = fakeContext({ upgradeResult: { ok: false, value: undefined } })
      mod.apply(ctx)
      const { render, byProp } = renderPage({})
      render()
      await flush()
      const page = render()
      assert.equal(byProp(page, 'data-role').find(p => p['data-role'] === 'version-chip'), undefined, 'a failed check stays silent')
    })
  })

  it('selecting a combo while OFF enables it, and an external selection change follows the select value', async () => {
    const config = {
      getSnapshot: () => ({
        status: 'ready', writable: true, revision: 1,
        value: {
          planner: { provider: 'p', model: 'strong', effort: '' },
          executor: { provider: 'p', model: 'cheap', effort: '' },
          combos: comboValue,
        },
      }),
    }
    const groups = [{ id: 'p', name: 'p', models: [{ id: 'strong', name: 'strong' }, { id: 'cheap', name: 'cheap' }, { id: 'g-strong', name: 'g-strong' }, { id: 'g-cheap', name: 'g-cheap' }] }]
    resetFakeState()
    const { ctx, registrations, selectModelCalls } = fakeContext({ configForms: { get: () => config }, catalogGroups: groups })
    mod.apply(ctx)
    await new Promise(resolve => setImmediate(resolve))
    const entry = registrations.find(item => item.options.name === 'conversation.input.model.options')
    const projections = { modelSelection: { next: { provider: 'p', model: 'strong' } }, orchestrator: null }
    const props = {
      t, sessionId: 's-ext',
      useProjection: (name: string) => (name === 'modelSelection' ? projections.modelSelection : projections.orchestrator),
    }
    const render = () => renderWithState(() => (entry?.Component as (p: unknown) => unknown)(props))
    const first = render()
    const comboSelect = propsOf(first, 'dsh-orc-toggleCombo')[0]
    assert.ok(comboSelect)
    assert.equal(comboSelect.value, 'orchestrator')
    ;(comboSelect.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'orchestrator-glm' } })
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(selectModelCalls, [{ sessionId: 's-ext', provider: __test.VIRTUAL, model: 'orchestrator-glm' }])
    // External selection changes to the named combo: the select follows on re-render
    // (fake useEffect applies the deps change to comboChoice).
    projections.modelSelection = { next: { provider: __test.VIRTUAL, model: 'orchestrator-glm' } }
    const next = render()
    const nextSelect = propsOf(next, 'dsh-orc-toggleCombo')[0]
    assert.equal(nextSelect.value, 'orchestrator-glm')
  })

  it('addCombo constructor is not a prototype collision and comboOptionsOf excludes same-route combos', () => {
    const { render, byProp } = renderPage({ combos: {} })
    const initial = render()
    const input = byProp(initial, 'data-field').find(p => p['data-field'] === 'comboNew')
    assert.ok(input)
    ;(input['onChange'] as (e: { target: { value: string } }) => void)({ target: { value: 'constructor' } })
    const added = render()
    const addBtn = byProp(added, 'data-action').find(p => p['data-action'] === 'comboNew')
    assert.ok(addBtn)
    ;(addBtn['onClick'] as () => void)()
    const after = render()
    assert.ok(byProp(after, 'data-combo').some(p => p['data-combo'] === 'constructor'), 'constructor should be addable as a real combo')
    const options = __test.comboOptionsOf?.({
      planner: route('p', 'strong'),
      executor: route('p', 'cheap'),
      combos: {
        same: { planner: route('p', 'm'), executor: route('p', 'm') },
        ok: { planner: route('p', 'a'), executor: route('p', 'b') },
      },
    }, null)
    // `same` is excluded (planner === executor); the ready default stays first.
    assert.deepEqual(options?.map(o => o.model), ['orchestrator', 'orchestrator-ok'])
  })

  it('the page opens on the loop tab and switching to decision swaps the body', () => {
    const { render, byProp } = renderPage({ combos: {} })
    const initial = render()
    assert.ok(byProp(initial, 'data-tab').some(p => p['data-tab'] === 'loop'))
    assert.ok(byProp(initial, 'data-tab').some(p => p['data-tab'] === 'decision'))
    assert.ok(byProp(initial, 'data-role').some(p => p['data-role'] === 'loop'), 'the loop body renders by default')
    assert.equal(byProp(initial, 'data-role').filter(p => p['data-role'] === 'decision').length, 0)

    const decisionTab = byProp(initial, 'data-tab').find(p => p['data-tab'] === 'decision')
    ;(decisionTab?.['onClick'] as () => void)()
    const switched = render()
    assert.ok(byProp(switched, 'data-role').some(p => p['data-role'] === 'decision'), 'the decision body renders')
    assert.equal(byProp(switched, 'data-role').filter(p => p['data-role'] === 'loop').length, 0, 'the loop body is gone')
  })

  it('the decision tab exposes every field, and the backend offers only native and go', () => {
    const { render, byProp } = renderPage({ combos: {} })
    const initial = render()
    ;(byProp(initial, 'data-tab').find((p: Record<string, unknown>) => p['data-tab'] === 'decision')?.['onClick'] as () => void)()
    const page = render()
    const fields = byProp(page, 'data-field').map((p: Record<string, unknown>) => p['data-field'])
    for (const key of [
      'decisionEnabled', 'decisionClassify', 'decisionReview', 'decisionGoal',
      'decisionBackend', 'decisionModel', 'decisionTimeoutMs',
      'decisionReviewMode', 'decisionReviewThreshold', 'decisionLogRetentionDays',
    ]) {
      assert.ok(fields.includes(key), `${key} is rendered`)
    }
    // The fake createElement does not preserve a node's children, so the
    // options cannot be read off the tree. Assert the select is rendered and
    // that the exported list the page maps over is exactly the two shipping
    // backends ('zen' is reserved on the host and must never be offered).
    const backend = byProp(page, 'data-field').find((p: Record<string, unknown>) => p['data-field'] === 'decisionBackend') as
      | Record<string, unknown>
      | undefined
    assert.ok(backend, 'the backend select is rendered')
    assert.equal(backend['value'], 'native', 'native is the default')
    assert.deepEqual([...__test.DECISION_BACKENDS].sort(), ['go', 'native'], 'zen is reserved and not offered')
    assert.deepEqual(
      [...__test.DECISION_KEYS].sort(),
      [
        'decisionBackend', 'decisionClassify', 'decisionEnabled', 'decisionGoal', 'decisionLogRetentionDays',
        'decisionModel', 'decisionReview', 'decisionReviewMode', 'decisionReviewThreshold', 'decisionTimeoutMs',
      ],
    )
  })
})

describe('transcript phase cards timeline', () => {
  const plannerCardSnapshot = (over: Record<string, unknown> = {}) => ({
    openSeq: 10,
    role: 'planner',
    startedAt: 1_700_000_000_000,
    latestTool: { callId: 't1', name: 'grep', content: 'src/index.ts', status: 'done' },
    asks: [{ callId: 'a1', items: [{ id: 'q1', question: 'Confirm scope?', answer: 'Current repo', status: 'answered' }] }],
    todos: [],
    replies: [{ seq: 15, text: '## Findings\n\nChecked `ask_user_question` and `todo_write` paths.' }],
    ...over,
  })
  const executorCardSnapshot = (over: Record<string, unknown> = {}) => ({
    openSeq: 42,
    role: 'executor',
    startedAt: 1_700_000_010_000,
    latestTool: { callId: 'b1', name: 'bash', content: 'pnpm test', status: 'running' },
    asks: [],
    todos: [
      { no: 1, text: 'Build module', status: 'completed' },
      { no: 2, text: 'Run test suite', status: 'in_progress' },
      { no: 3, text: 'Summarize changes', status: 'pending' },
    ],
    replies: [{ seq: 48, text: 'First step done; verifying **Markdown** output.' }],
    ...over,
  })
  const roleEvent = (over: Record<string, unknown> = {}) => ({
    type: __test.ROLE_RECORD,
    seq: 42,
    time: 1_700_000_000_000,
    data: {
      role: 'executor', prev: 'planner', reason: 'handoff', reviewRound: 1,
      plan: null, notes: null, selection: { model: 'cheap', reasoningEffort: 'low' },
      closedCard: plannerCardSnapshot(),
    },
    ...over,
  })

  it('registers four timeline definitions (planner, executor, final, off) exposed to chat', () => {
    const own = fakeContext()
    mod.apply(own.ctx)
    assert.equal(own.registeredDefinitions.length, 4)
    assert.equal(__test.plannerTimelineDefinition.kind, 'orchestrator-planner')
    assert.equal(__test.executorTimelineDefinition.kind, 'orchestrator-executor')
    assert.equal(__test.finalTimelineDefinition.kind, 'orchestrator-final')
    assert.equal(__test.offTimelineDefinition.kind, 'orchestrator-off')
    assert.equal(__test.OffBoundaryCard(), null)
    assert.equal(__test.plannerTimelineDefinition.target, 'chat')
  })

  it('offTimelineDefinition matches role: null / reason: off / reason: model-changed and emits a chat node', () => {
    const oDef = __test.offTimelineDefinition
    const offEv = roleEvent({
      seq: 8,
      time: 1700000000008,
      data: { role: null, prev: 'planner', reason: 'off', reviewRound: 0, plan: null, notes: null, selection: null },
    })
    assert.deepEqual(oDef.match(offEv), { id: '8', role: 'start' })
    const modelChangedEv = roleEvent({
      seq: 12,
      data: { role: 'planner', prev: 'planner', reason: 'model-changed', reviewRound: 0, plan: null, notes: null, selection: null },
    })
    assert.deepEqual(oDef.match(modelChangedEv), { id: '12', role: 'start' })
    assert.equal(oDef.match(roleEvent()), null)
    const state = oDef.start({}, { id: '8', role: 'start', event: offEv })
    const node = oDef.buildViewNode({ key: '8:orchestrator-off8', id: '8', state, matches: [{ location: { kind: 'session' } }] })
    assert.equal(node?.kind, 'orchestrator-off')
    assert.equal(node?.anchorSeq, 8)
    assert.equal(node?.visibility, 'visible')
  })

  it('matches start/end lifecycle cleanly across Planner, Executor, PHASE_RECORD, and Final definitions', () => {
    const pDef = __test.plannerTimelineDefinition
    const eDef = __test.executorTimelineDefinition
    const fDef = __test.finalTimelineDefinition

    // Activate -> starts planner only
    const activateEv = roleEvent({
      seq: 10,
      data: { role: 'planner', prev: null, reason: 'activate', reviewRound: 0, plan: null, notes: null, selection: { model: 'strong' } },
    })
    assert.deepEqual(pDef.match(activateEv), { id: '10', role: 'start' })
    assert.equal(eDef.match(activateEv), null)
    assert.equal(fDef.match(activateEv), null)

    // Handoff -> closes planner(10) via closedCard and starts executor(42)
    const handoffEv = roleEvent()
    assert.deepEqual(pDef.match(handoffEv), { id: '10', role: 'end' })
    assert.deepEqual(eDef.match(handoffEv), { id: '42', role: 'start' })
    assert.equal(fDef.match(handoffEv), null)

    // Review -> closes executor(42) and starts planner(60)
    const reviewEv = roleEvent({
      seq: 60,
      data: {
        role: 'planner', prev: 'executor', reason: 'review', reviewRound: 1,
        plan: '# P', notes: null, selection: { model: 'strong' },
        closedCard: executorCardSnapshot({ openSeq: 42 }),
      },
    })
    assert.deepEqual(eDef.match(reviewEv), { id: '42', role: 'end' })
    assert.deepEqual(pDef.match(reviewEv), { id: '60', role: 'start' })

    // Done -> closes review planner(60) and starts Final(75)
    const doneEv = roleEvent({
      seq: 75,
      data: {
        role: 'planner', prev: 'planner', reason: 'done', reviewRound: 1,
        plan: '# P', notes: null, selection: { model: 'strong' },
        summary: 'All checks passed.',
        closedCard: plannerCardSnapshot({ openSeq: 60 }),
      },
    })
    assert.deepEqual(pDef.match(doneEv), { id: '60', role: 'end' })
    assert.equal(eDef.match(doneEv), null)
    assert.deepEqual(fDef.match(doneEv), { id: '75', role: 'start' })

    // Direct answer seal (PHASE_RECORD) closes open planner without opening Final
    const sealEv = {
      type: __test.PHASE_RECORD,
      seq: 18,
      time: 1_700_000_005_000,
      data: { openSeq: 10, card: plannerCardSnapshot({ openSeq: 10 }) },
    }
    assert.deepEqual(pDef.match(sealEv), { id: '10', role: 'end' })
    assert.equal(eDef.match(sealEv), null)
    assert.equal(fDef.match(sealEv), null)
  })

  it('a direct done record closes the planner without its replies and opens a direct Final card', () => {
    const pDef = __test.plannerTimelineDefinition
    const fDef = __test.finalTimelineDefinition
    const openEv = roleEvent({
      seq: 10,
      data: { role: 'planner', prev: null, reason: 'user', reviewRound: 0, plan: null, notes: null, selection: { model: 'strong' } },
    })
    const opened = pDef.start({}, { id: '10', role: 'start', event: openEv, location: { kind: 'turn', turn: 1 } })

    // Planner answered directly: no plan, the reply is the `summary`
    const directEv = roleEvent({
      seq: 18,
      time: 1_700_000_005_000,
      data: {
        role: 'planner', prev: 'planner', reason: 'done', direct: true, reviewRound: 0,
        plan: null, notes: null, selection: { model: 'strong' },
        summary: 'Just run `pnpm test`.',
        phase: { toolCalls: 0, toolFailures: 0, reasoningBlocks: 1 },
        phaseSteps: 0,
        closedCard: { ...plannerCardSnapshot({ openSeq: 10, latestTool: null, asks: [] }), replies: [{ seq: 12, text: 'Just run `pnpm test`.' }] },
      },
    })
    assert.deepEqual(pDef.match(directEv), { id: '10', role: 'end' })
    assert.deepEqual(fDef.match(directEv), { id: '18', role: 'start' })

    const closed = pDef.update({ state: opened }, { id: '10', role: 'end', event: directEv, location: { kind: 'turn', turn: 1 } })!
    assert.equal(closed.closed, true)
    assert.equal(closed.closedDirect, true)
    assert.equal(closed.closedReason, 'done')
    assert.deepEqual((closed.closedCard as { replies: unknown[] }).replies, [], 'the final card owns the reply text')
    // Zero tool use: the planner row disappears and only the final card remains
    assert.equal(pDef.buildViewNode({ key: 'k', id: '10', state: closed, matches: [{ location: { kind: 'turn', turn: 1 } }] }), null)

    const finalState = fDef.start({}, { id: '18', role: 'start', event: directEv, location: { kind: 'turn', turn: 1 } })
    assert.equal(finalState.direct, true)
    assert.equal(finalState.summary, 'Just run `pnpm test`.')
    const node = fDef.buildViewNode({ key: 'kf', id: '18', state: finalState, matches: [{ location: { kind: 'turn', turn: 1 } }] })!
    assert.equal(node.kind, 'orchestrator-final')
    assert.equal(node.anchorSeq, 18)

    // With tool use before the direct answer the planner row stays, minus the replies
    const tooled = pDef.update({ state: opened }, {
      id: '10',
      role: 'end',
      event: roleEvent({ ...directEv, data: { ...directEv.data, phase: { toolCalls: 3, toolFailures: 0, reasoningBlocks: 0 } } }),
      location: { kind: 'turn', turn: 1 },
    })!
    assert.ok(pDef.buildViewNode({ key: 'k2', id: '10', state: tooled, matches: [{ location: { kind: 'turn', turn: 1 } }] }))

    // A planned done keeps its replies on the planner card (review text)
    const planned = pDef.update({ state: opened }, { id: '10', role: 'end', event: roleEvent({
      seq: 75,
      data: {
        role: 'planner', prev: 'planner', reason: 'done', reviewRound: 1, plan: '# P', notes: null, selection: { model: 'strong' },
        summary: 'All good.', closedCard: { ...plannerCardSnapshot({ openSeq: 10 }), replies: [{ seq: 12, text: 'Reviewed.' }] },
      },
    }), location: { kind: 'turn', turn: 1 } })!
    assert.equal(planned.closedDirect, false)
    assert.equal((planned.closedCard as { replies: unknown[] }).replies.length, 1)
  })

  it('FinalReplyCard renders a direct reply without review-round meta or zero metrics', () => {
    resetFakeState()
    const tWithParams: Translate = (key, params) => key + JSON.stringify(params ?? {})
    const directNode = {
      seq: 18, time: 1_700_000_005_000, role: 'final', reason: 'done', direct: true,
      reviewRound: 0, model: 'glm · high',
      summary: 'Just run `pnpm test`.',
      phase: { toolCalls: 0, toolFailures: 0, reasoningBlocks: 1 },
      phaseSteps: 0,
    }
    const el = renderWithState(() => __test.FinalReplyCard({ t: tWithParams, node: { data: directNode } }))
    const texts = textsOf(el)
    assert.ok(texts.some(text => text.startsWith('finalDirectStatus')))
    assert.ok(texts.includes(directNode.summary))
    assert.equal(texts.some(text => text.startsWith('reviewRound')), false)
    assert.equal(classNamesOf(el).includes('dsh-orc-finalMetrics'), false)
    const root = propsOf(el, 'dsh-orc-card')[0]
    assert.equal(root?.['data-kind'], 'direct')

    // Tools before the answer: metrics come back
    const tooled = renderWithState(() => __test.FinalReplyCard({ t: tWithParams, node: { data: { ...directNode, phase: { toolCalls: 3, toolFailures: 0, reasoningBlocks: 0 } } } }))
    assert.ok(classNamesOf(tooled).includes('dsh-orc-finalMetrics'))

    // Planned loop completion is unchanged
    const planned = renderWithState(() => __test.FinalReplyCard({ t: tWithParams, node: { data: { ...directNode, direct: false, reviewRound: 1 } } }))
    assert.ok(textsOf(planned).some(text => text.startsWith('finalStatus')))
    assert.ok(textsOf(planned).some(text => text.startsWith('reviewRound')))
  })

  it('folds open + close updates on phase cards and builds turn-grouped chat nodes', () => {
    const pDef = __test.plannerTimelineDefinition
    const openEv = roleEvent({
      seq: 10,
      data: { role: 'planner', prev: null, reason: 'activate', reviewRound: 0, plan: null, notes: null, selection: { model: 'strong' } },
    })
    const opened = pDef.start({}, { id: '10', role: 'start', event: openEv, location: { kind: 'session' } })
    assert.equal(opened.closed, false)
    assert.equal(opened.model, 'strong')
    assert.equal(opened.provider, '', 'older logs without selection.provider fold to empty string')

    const withProvider = roleEvent({
      seq: 11,
      data: { role: 'planner', prev: null, reason: 'user', reviewRound: 0, plan: null, notes: null, selection: { provider: 'zai-cn-coding-customer', model: 'glm-5.4' } },
    })
    const providerState = pDef.start({}, { id: '11', role: 'start', event: withProvider, location: { kind: 'session' } })
    assert.equal(providerState.provider, 'zai-cn-coding-customer', 'timeline state carries the provider id for render-time name lookup')

    const closeEv = roleEvent({
      seq: 42,
      time: 1_700_000_010_000,
      data: {
        role: 'executor', prev: 'planner', reason: 'handoff', reviewRound: 1,
        plan: '# P', notes: null, selection: { model: 'cheap', reasoningEffort: 'low' },
        phase: { toolCalls: 3, toolFailures: 0, reasoningBlocks: 2 },
        phaseSteps: 0,
        closedCard: plannerCardSnapshot({ openSeq: 10 }),
      },
    })
    // update() spreads context.state, so provider survives the close transition.
    const carried = pDef.update({ state: providerState }, { id: '11', role: 'end', event: closeEv, location: { kind: 'session' } })!
    assert.equal(carried.provider, 'zai-cn-coding-customer')

    const closed = pDef.update({ state: opened }, { id: '10', role: 'end', event: closeEv, location: { kind: 'session' } })!
    assert.equal(closed.closed, true)
    assert.equal(closed.closedReason, 'handoff')
    assert.deepEqual(closed.phase, { toolCalls: 3, toolFailures: 0, reasoningBlocks: 2 })
    assert.equal((closed.closedCard as { openSeq: number }).openSeq, 10)

    const location = { kind: 'turn', turn: 1 }
    const node = pDef.buildViewNode({ key: 'k', id: '10', state: closed, matches: [{ location }] })!
    assert.equal(node.kind, 'orchestrator-planner')
    assert.equal(node.groupTree, 'turn')
    assert.equal(node.anchorSeq, 10)
    assert.deepEqual(node.location, location)

    // Empty closed pre-prompt activate card renders nothing
    const emptyActivate = pDef.start({}, {
      id: '4',
      role: 'start',
      event: roleEvent({ seq: 4, data: { role: 'planner', prev: null, reason: 'activate', reviewRound: 0, plan: null, notes: null, selection: { model: 'strong' } } }),
      location: { kind: 'session' },
    })
    const emptyClosed = pDef.update({ state: emptyActivate }, {
      id: '4',
      role: 'end',
      event: roleEvent({
        seq: 9,
        data: {
          role: 'planner', prev: 'planner', reason: 'user', reviewRound: 0,
          plan: null, notes: null, selection: { model: 'strong' },
          phase: { toolCalls: 0, toolFailures: 0, reasoningBlocks: 0 },
          phaseSteps: 0,
          closedCard: { openSeq: 4, role: 'planner', startedAt: 1, latestTool: null, asks: [], todos: [], replies: [] },
        },
      }),
      location: { kind: 'turn', turn: 1 },
    })!
    assert.equal(pDef.buildViewNode({ key: 'k4', id: '4', state: emptyClosed, matches: [{ location: { kind: 'session' } }] }), null)

    // Older pre-step planner record (seq 9) anchors after user message and just before Step 1 assistant output (seq 21)
    const userTurnPlanner = pDef.start({}, {
      id: '9',
      role: 'start',
      event: roleEvent({ seq: 9, data: { role: 'planner', prev: 'planner', reason: 'user', reviewRound: 0, plan: null, notes: null, selection: { model: 'strong' } } }),
      location: { kind: 'turn', turn: { turn: 1, steps: [{ data: { get: (k: string) => (k === 'assistant-step' ? { finalNode: { seq: 21 } } : undefined) } }] } },
    })
    const reAnchored = pDef.buildViewNode({
      key: 'k9',
      id: '9',
      state: userTurnPlanner,
      matches: [{ location: { kind: 'turn', turn: { turn: 1, steps: [{ data: { get: (k: string) => (k === 'assistant-step' ? { finalNode: { seq: 21 } } : undefined) } }] } } }],
    })!
    assert.equal(reAnchored.anchorSeq, 20.9)
  })

  it('stripMarkdownLine flattens markdown formatting to one line while preserving snake_case names', () => {
    assert.equal(
      __test.stripMarkdownLine('### Summary\n\n- Checked `ask_user_question` and **todo_write**\n- See [guide](https://example.com)'),
      'Summary Checked ask_user_question and todo_write See guide',
    )
    assert.equal(__test.stripMarkdownLine('```ts\nconst __test = 1\n```'), 'const __test = 1')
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

/** Expand fake React elements (invoking custom components like CardMarkdown when inspecting). */
interface FakeElement { type: unknown, props: Record<string, unknown>, children: unknown[] }
const expandNode = (node: unknown): unknown => {
  if (node === null || node === undefined || typeof node !== 'object') return node
  const element = node as FakeElement
  if (typeof element.type === 'function') {
    const rendered = (element.type as (p: Record<string, unknown>) => unknown)(element.props ?? {})
    return expandNode(rendered)
  }
  return element
}
const textsOf = (node: unknown): string[] => {
  const expanded = expandNode(node)
  if (expanded === null || expanded === undefined || expanded === false || expanded === true) return []
  if (typeof expanded === 'string' || typeof expanded === 'number') return [String(expanded)]
  const element = expanded as FakeElement
  if (!Array.isArray(element.children)) return []
  return element.children.flatMap(textsOf)
}
const classNamesOf = (node: unknown): string[] => {
  const expanded = expandNode(node)
  const element = expanded as FakeElement
  if (!element || !Array.isArray(element.children)) return []
  const own = typeof element.props?.className === 'string' ? [element.props.className as string] : []
  return [...own, ...element.children.flatMap(classNamesOf)]
}
const propsOf = (node: unknown, className: string): Record<string, unknown>[] => {
  const expanded = expandNode(node)
  const element = expanded as FakeElement
  if (!element || !Array.isArray(element.children)) return []
  const own = element.props?.className === className ? [element.props as Record<string, unknown>] : []
  return [...own, ...element.children.flatMap(child => propsOf(child, className))]
}

/** The part of the quota store the tests read. */
type QuotaStoreLike = {
  refresh(route: string, opts?: { force?: boolean }): Promise<void>
  tick(): void
  invalidateAll(): void
  snapshot(route: string): { text?: string, stale?: boolean, windows?: unknown[] } | null
}

describe('the dock displays whole-session state and phase cards live in the transcript', () => {
  const tWithParamsDock: Translate = (key, params) => key + JSON.stringify(params ?? {})

  /** Render the dock bar against a projection view + session state. `rerender` reuses the same store/context. */
  const renderDock = (
    view: unknown,
    opts: { sessionRunning?: boolean, useSession?: boolean, translate?: Translate, quotaResult?: unknown, configForms?: { get: (entryId: string) => unknown } } = {},
  ): { texts: string[], classes: string[], element: unknown, quotaCalls: Array<{ route: string; force?: boolean }>, rerender: () => { texts: string[], classes: string[], element: unknown } } => {
    resetFakeState()
    const { ctx, registrations, quotaCalls } = fakeContext({ ...(opts.quotaResult === undefined ? {} : { quotaResult: opts.quotaResult }), ...(opts.configForms === undefined ? {} : { configForms: opts.configForms }) })
    mod.apply(ctx)
    const dock = registrations.find(entry => entry.options.name === 'conversation.input.dock')
    const render = () => renderWithState(() => (dock?.Component as (props: unknown) => unknown)({
      t: opts.translate ?? tWithParamsDock,
      useProjection: (name: string) => {
        assert.equal(name, 'orchestrator')
        return view
      },
      ...(opts.useSession === false ? {} : {
        useSession: (selector: (s: { running: boolean }) => unknown) => selector({ running: opts.sessionRunning ?? false }),
      }),
    }))
    const element = render()
    const rerender = () => {
      const next = render()
      return { texts: textsOf(next), classes: classNamesOf(next), element: next }
    }
    return { texts: textsOf(element), classes: classNamesOf(element), element, quotaCalls, rerender }
  }

  const barView = {
    role: 'executor', reason: 'handoff', plan: '# p', reviewRound: 0,
    executorSteps: 4, turnSteps: 4, sessionSteps: 9, running: false,
    consecutiveFailures: 0, switches: 3,
    selection: { model: 'glm-5.3-flash', reasoningEffort: 'high' },
    activity: { toolCalls: 7, toolFailures: 0, reasoningBlocks: 1, byTool: { bash: 7 } },
    sessionActivity: { toolCalls: 14, toolFailures: 1, reasoningBlocks: 3, byTool: { read: 6, bash: 8 } },
    sessionTodos: [
      { no: 1, text: 'Step one', status: 'completed' },
      { no: 2, text: 'Step two', status: 'in_progress' },
      { no: 3, text: 'Step three', status: 'pending' },
    ],
    activeCard: null,
  }

  it('the status bar renders role, animated running state, task x/x or plan status, session tools/steps, model, and think level', () => {
    const runningDock = renderDock(barView, { sessionRunning: true })
    const barProps = propsOf(runningDock.element, 'dsh-orc-bar')[0]
    assert.equal(barProps?.['data-running'], '1')
    assert.equal(barProps?.['data-role'], 'executor')
    assert.ok(runningDock.classes.includes('dsh-orc-spinner'), 'running dock renders spinning animation icon')
    const textJoined = runningDock.texts.join(' ')
    assert.ok(textJoined.includes('dockTitle'))
    assert.ok(runningDock.classes.includes('dsh-orc-title'), 'brand header renders bold Orchestrator title')
    assert.ok(runningDock.classes.includes('dsh-orc-brand'))
    assert.ok(runningDock.classes.includes('dsh-orc-modelWrap'))
    assert.match(__test.DOCK_CSS, /\.dsh-orc-title\{[^}]*font-weight:700/)
    assert.ok(propsOf(runningDock.element, 'dsh-orc-ico').length >= 6, 'every dock category renders an icon')
    assert.ok(textJoined.includes('dockRoleExecutor'))
    assert.ok(textJoined.includes('dockRunning'))
    assert.ok(textJoined.includes('dockTaskProgress{"done":"1","total":"3"}'))
    assert.ok(textJoined.includes('dockTotalTools{"count":"14"}'))
    assert.ok(textJoined.includes('dockTotalSteps{"steps":"9"}'))
    assert.ok(textJoined.includes('glm-5.3-flash'))
    assert.ok(textJoined.includes('high'))
    assert.equal(propsOf(runningDock.element, 'dsh-orc-modelWrap')[0]?.title, 'glm-5.3-flash', 'no provider -> tooltip stays the raw id')
    assert.equal(propsOf(runningDock.element, 'dsh-orc-modelTip')[0]?.role, 'tooltip')
    // The visible chip now carries ` · effort`; the tooltip keeps the bare id.
    assert.ok(textsOf(runningDock.element).filter(x => x === 'glm-5.3-flash · high').length >= 1, 'chip renders display name + effort suffix')
    assert.equal(textsOf(runningDock.element).filter(x => x === 'glm-5.3-flash').length, 1, 'raw id appears once, in the tooltip')
    assert.equal(barProps?.['aria-expanded'], undefined, 'single-line dock bar must not be expandable')
    assert.equal(runningDock.classes.includes('dsh-orc-chevron'), false)
    assert.equal(runningDock.classes.includes('dsh-orc-panel'), false)

    // Tool failure turns the tools metric red
    const toolMetric = propsOf(runningDock.element, 'dsh-orc-metric').find(p => p['data-metric'] === 'tools')
    assert.equal(toolMetric?.['data-warn'], '1')

    // Idle done + no tasks falls back to plan status (`dockPlanPlanning` when planning live, `dockDone` on done)
    const planningView = { ...barView, role: 'planner', reason: 'activate', plan: null, sessionTodos: [], selection: { model: 'glm-5.4', reasoningEffort: '' }, running: true }
    const planningDock = renderDock(planningView, { useSession: false })
    assert.equal(propsOf(planningDock.element, 'dsh-orc-bar')[0]?.['data-running'], '1')
    assert.ok(planningDock.texts.join(' ').includes('dockRolePlan'))
    assert.ok(planningDock.texts.join(' ').includes('dockPlanPlanning'))
    assert.ok(planningDock.texts.join(' ').includes('dockThinkDefault'))

    const doneNoTodos = renderDock({ ...planningView, reason: 'done', running: false }, { sessionRunning: false })
    assert.equal(propsOf(doneNoTodos.element, 'dsh-orc-bar')[0]?.['data-running'], '0')
    assert.ok(doneNoTodos.texts.join(' ').includes('dockDone'))
  })

  const tWithParams: Translate = (key, params) => key + JSON.stringify(params ?? {})

  // A PLANNED planner phase in review (plan !== ''), NOT a plan-less direct
  // answer: its replies stay click-to-expand "LLM reply" lines. Plan-less
  // planner phases render the answer expanded — see the
  // "answer card & role split" describe below.
  it('Planner phase card shows latest tool (1 line), ask_user_question Q->A, and click-to-expand Markdown replies', () => {
    resetFakeState()
    const plannerClosed = {
      seq: 10, time: 1_700_000_000_000, closeTime: 1_700_000_005_000,
      role: 'planner', prev: 'executor', reason: 'review', reviewRound: 1,
      plan: '# P', model: 'glm-5.4', closed: true, closedReason: 'done',
      closedCard: {
        openSeq: 10, role: 'planner', startedAt: 1_700_000_000_000,
        latestTool: { callId: 'c2', name: 'grep', content: 'src/projection.ts', status: 'done' },
        asks: [{ callId: 'a1', items: [{ id: 'q1', question: 'Target scope?', answer: 'Phase cards', status: 'answered' }] }],
        todos: [],
        replies: [{ seq: 15, text: '## Findings\n\nChecked `src/projection.ts`.' }],
      },
      phase: { toolCalls: 2, toolFailures: 0, reasoningBlocks: 1 },
      phaseSteps: 0,
    }
    const render = () => renderWithState(() => __test.OrchestratorPhaseCard({ t: tWithParams, node: { data: plannerClosed } }))
    const collapsed = render()
    const collapsedClasses = classNamesOf(collapsed)
    const collapsedTexts = textsOf(collapsed)

    assert.ok(collapsedClasses.includes('dsh-orc-tool'))
    assert.ok(collapsedTexts.includes('grep'))
    assert.ok(collapsedTexts.includes('Target scope?'))
    assert.ok(collapsedTexts.includes('Phase cards'))
    assert.equal(collapsedClasses.includes('dsh-orc-todoBox'), false)
    assert.equal(collapsedClasses.includes('dsh-orc-replyBody'), false, 'reply starts collapsed to 1 line')
    assert.equal(collapsedTexts.some(text => text.startsWith('cardSteps')), false, 'planner has no step metric')

    const btn = propsOf(collapsed, 'dsh-orc-replyBtn')[0]
    assert.equal(btn?.['aria-expanded'], 'false')
    ;(btn?.onClick as () => void)()

    const expanded = render()
    const expandedClasses = classNamesOf(expanded)
    assert.equal(propsOf(expanded, 'dsh-orc-replyBtn')[0]?.['aria-expanded'], 'true')
    assert.ok(expandedClasses.includes('dsh-orc-replyBody'), 'clicking 1-line reply expands full Markdown body')
    assert.ok(textsOf(expanded).includes('## Findings\n\nChecked `src/projection.ts`.'))
  })

  it('Executor phase card shows live Todo checklist, latest tool, replies, and closed failure metrics', () => {
    resetFakeState()
    const executorOpen = {
      seq: 42, time: 1_700_000_010_000, closeTime: null,
      role: 'executor', prev: 'planner', reason: 'handoff', reviewRound: 1,
      plan: '# P', model: 'cheap · low', closed: false, closedReason: '', closedCard: null,
      phase: null, phaseSteps: null,
    }
    const liveView = {
      activeCard: {
        openSeq: 42, role: 'executor', startedAt: 1_700_000_010_000,
        latestTool: { callId: 'b1', name: 'bash', content: 'pnpm test', status: 'running' },
        asks: [],
        todos: [
          { no: 1, text: 'Build module', status: 'completed' },
          { no: 2, text: 'Run test suite', status: 'in_progress' },
          { no: 3, text: 'Summarize changes', status: 'pending' },
        ],
        replies: [{ seq: 48, text: 'Build succeeded.' }],
      },
    }
    const liveEl = renderWithState(() => __test.OrchestratorPhaseCard({
      t: tWithParams,
      node: { data: executorOpen },
      useProjection: () => liveView,
    }))
    assert.ok(classNamesOf(liveEl).includes('dsh-orc-todoBox'))
    assert.equal(propsOf(liveEl, 'dsh-orc-todoItem').map(p => p['data-state']).join(','), 'done,live,pending')
    assert.ok(textsOf(liveEl).some(text => text.includes('"done":"1"') && text.includes('"total":"3"')))
    assert.ok(textsOf(liveEl).includes('bash'))
    assert.ok(textsOf(liveEl).includes('pnpm test'))

    resetFakeState()
    const executorClosed = {
      ...executorOpen,
      closed: true,
      closeTime: 1_700_000_020_000,
      closedReason: 'review',
      closedCard: liveView.activeCard,
      phase: { toolCalls: 30, toolFailures: 1, reasoningBlocks: 4 },
      phaseSteps: 7,
    }
    const closedEl = renderWithState(() => __test.OrchestratorPhaseCard({ t: tWithParams, node: { data: executorClosed } }))
    const closedTexts = textsOf(closedEl)
    for (const key of ['cardSteps', 'cardCommands', 'cardFailures', 'cardThinkBlocks']) {
      assert.ok(closedTexts.some(text => text.startsWith(key)), `executor card renders ${key}`)
    }
    assert.equal(propsOf(closedEl, 'dsh-orc-nodeMetric').filter(p => p['data-warn'] === '1').length, 1)
  })

  // Shared fixtures for the four live-activity card cases below.
  const liveOpen = {
    seq: 42, time: 1_700_000_010_000, closeTime: null,
    role: 'planner', prev: 'executor', reason: 'review', reviewRound: 1,
    plan: '# P', model: 'glm · high', closed: false, closedReason: '', closedCard: null,
    phase: null, phaseSteps: null,
  }
  const liveProjection = (toolCalls: number, reasoningBlocks: number) => ({
    activeCard: {
      openSeq: 42, role: 'planner' as const, startedAt: 1_700_000_010_000,
      latestTool: null, asks: [], todos: [], replies: [],
    },
    phase: { toolCalls, toolFailures: 0, reasoningBlocks, byTool: {} },
  })
  const numberTextsOf = (node: unknown): string[] => {
    const flat: string[] = []
    const walk = (n: unknown) => {
      if (n === null || n === undefined || typeof n !== 'object') return
      if (Array.isArray(n)) { n.forEach(walk); return }
      const el = n as { props?: { className?: unknown }, children?: unknown[] }
      if (el.props?.className === 'dsh-orc-actNum' && Array.isArray(el.children)) {
        for (const child of el.children) {
          if (typeof child === 'string' || typeof child === 'number') flat.push(String(child))
        }
        return
      }
      if (Array.isArray(el.children)) el.children.forEach(walk)
    }
    walk(node)
    return flat
  }
  const labelTextsOf = (node: unknown): string[] => {
    const flat: string[] = []
    const walk = (n: unknown) => {
      if (n === null || n === undefined || typeof n !== 'object') return
      if (Array.isArray(n)) { n.forEach(walk); return }
      const el = n as { props?: { className?: unknown }, children?: unknown[] }
      if (el.props?.className === 'dsh-orc-actLabel' && Array.isArray(el.children)) {
        for (const child of el.children) {
          if (typeof child === 'string') flat.push(child)
        }
        return
      }
      if (Array.isArray(el.children)) el.children.forEach(walk)
    }
    walk(node)
    return flat
  }

  it('live planner card shows think/tool counters whose numbers come from liveView.phase', () => {
    resetFakeState()
    const liveEl = renderWithState(() => __test.OrchestratorPhaseCard({
      t: tWithParams, node: { data: liveOpen }, useProjection: () => liveProjection(7, 3),
    }))
    assert.equal(propsOf(liveEl, 'dsh-orc-activity').length, 1, 'live card renders the activity row')
    const cells = propsOf(liveEl, 'dsh-orc-actCell')
    assert.deepEqual(cells.map(p => p['data-kind']), ['think', 'tool'])
    assert.deepEqual(cells.map(p => p['data-tone']), ['accent', 'accent'], 'planner uses accent for both cells')
    assert.deepEqual(numberTextsOf(liveEl), ['3', '7'], 'numbers are exactly reasoningBlocks then toolCalls')

    // Reverse: change only the projection's phase; both numbers must follow.
    resetFakeState()
    const changed = renderWithState(() => __test.OrchestratorPhaseCard({
      t: tWithParams, node: { data: liveOpen }, useProjection: () => liveProjection(9, 4),
    }))
    assert.deepEqual(numberTextsOf(changed), ['4', '9'], 'numbers track liveView.phase, not stale state')
  })

  it('live activity labels use plain dictionary keys, not a stripped sentence template (zh/en)', () => {
    const tReal = (locale: 'zh' | 'en'): Translate => (key, _params) => __test.dictionaries[locale]?.[key] ?? key
    for (const [locale, labels] of [['zh', ['思考块', '命令']], ['en', ['Thinking', 'Tools']]] as const) {
      resetFakeState()
      const el = renderWithState(() => __test.OrchestratorPhaseCard({
        t: tReal(locale), node: { data: liveOpen }, useProjection: () => liveProjection(7, 3),
      }))
      const labelTexts = labelTextsOf(el)
      assert.deepEqual(labelTexts, [...labels], `${locale} activity labels are clean, not concatenated`)
      assert.ok(!labelTexts.some(x => /thinkingblocks|\{count\}/.test(x)), `${locale} has no glued word or leftover placeholder`)
    }
  })

  it('live executor card tones the tool counter green while thinking stays accent', () => {
    resetFakeState()
    const execEl = renderWithState(() => __test.OrchestratorPhaseCard({
      t: tWithParams, node: { data: { ...liveOpen, role: 'executor' } }, useProjection: () => liveProjection(7, 3),
    }))
    assert.deepEqual(propsOf(execEl, 'dsh-orc-actCell').map(p => p['data-tone']), ['accent', 'ok'])
  })

  it('missing projection or missing phase renders no activity row without throwing', () => {
    resetFakeState()
    const noViewEl = renderWithState(() => __test.OrchestratorPhaseCard({ t: tWithParams, node: { data: liveOpen } }))
    assert.equal(propsOf(noViewEl, 'dsh-orc-activity').length, 0, 'no projection means no activity row')
    resetFakeState()
    const noPhaseEl = renderWithState(() => __test.OrchestratorPhaseCard({
      t: tWithParams, node: { data: liveOpen }, useProjection: () => ({ activeCard: null }),
    }))
    assert.equal(propsOf(noPhaseEl, 'dsh-orc-activity').length, 0, 'missing phase degrades quietly')
  })

  it('a live card only reads counters for its own openSeq (no cross-phase串号)', () => {
    resetFakeState()
    // The projection is shared: after a handoff `activeCard.openSeq` points at
    // the NEXT phase. This card (seq 42) must not display that phase's numbers.
    const otherPhase = () => ({
      activeCard: {
        openSeq: 99, role: 'executor' as const, startedAt: 1,
        latestTool: null, asks: [], todos: [], replies: [],
      },
      phase: { toolCalls: 50, toolFailures: 0, reasoningBlocks: 40, byTool: {} },
    })
    const el = renderWithState(() => __test.OrchestratorPhaseCard({
      t: tWithParams, node: { data: liveOpen }, useProjection: otherPhase,
    }))
    assert.deepEqual(numberTextsOf(el), [], 'a phase that belongs to a different openSeq is ignored')
    assert.equal(propsOf(el, 'dsh-orc-activity').length, 0, 'no stale activity row for another phase')
  })

  it('planner live card mirrors the last reasoning row of its own span', () => {
    // The projection carries no reasoning text, so the card reads the
    // transcript. The span is [card row, next boundary row).
    const row = (kind: string, part: string | null, text = '', card = false) => ({
      attrs: { 'data-chat-flow-kind': kind, ...(part === null ? {} : { 'data-chat-group-part': part }) },
      textContent: text,
      card,
    })
    const buildScope = (rows: ReturnType<typeof row>[]) => {
      const nodes = rows.map(r => ({
        __r: r,
        getAttribute: (name: string) => (name in r.attrs ? (r.attrs as Record<string, string>)[name] : null),
        textContent: r.textContent,
      }))
      const cardRowIndex = nodes.findIndex(n => n.__r.card)
      const scope = {
        querySelectorAll: () => nodes,
      }
      ;(nodes[cardRowIndex] as { parentNode?: unknown }).parentNode = scope
      const cardEl = { closest: () => nodes[cardRowIndex] }
      return cardEl
    }

    resetFakeState()
    // The card's own row, two reasoning rows, then a user row that ends the span.
    const cardEl = buildScope([
      row('user', null, 'hello'),
      row('orchestrator-planner', null, 'Planner card', true),
      row('assistant-step', 'reasoning', 'Thinkfirst thought'),
      row('tool-call', null, 'bash'),
      row('assistant-step', 'reasoning', 'Thinksecond thought'),
      row('assistant-step', 'response', 'the visible reply'),
      row('user', null, 'next turn'),
      row('assistant-step', 'reasoning', 'Thinkbelongs to the next span'),
    ])
    assert.equal(__test.liveThinkTextOf(cardEl), 'second thought',
      'mirrors the LAST reasoning row before the next boundary, label stripped')
  })

  it('the think mirror stops at the next card row and ignores a missing card row', () => {
    const row = (kind: string, part: string | null, text = '', card = false) => ({
      attrs: { 'data-chat-flow-kind': kind, ...(part === null ? {} : { 'data-chat-group-part': part }) },
      textContent: text,
      card,
    })
    const build = (rows: ReturnType<typeof row>[]) => {
      const nodes = rows.map(r => ({
        __r: r,
        getAttribute: (name: string) => (name in r.attrs ? (r.attrs as Record<string, string>)[name] : null),
        textContent: r.textContent,
      }))
      const cardRowIndex = nodes.findIndex(n => n.__r.card)
      const scope = { querySelectorAll: () => nodes }
      ;(nodes[cardRowIndex] as { parentNode?: unknown }).parentNode = scope
      return { closest: () => nodes[cardRowIndex] }
    }

    resetFakeState()
    const cardEl = build([
      row('orchestrator-planner', null, 'card', true),
      row('assistant-step', 'reasoning', 'Thinkmine'),
      row('orchestrator-executor', null, 'next card'),
      row('assistant-step', 'reasoning', 'Thinkthe executor\'s'),
    ])
    assert.equal(__test.liveThinkTextOf(cardEl), 'mine',
      'a following card row is a boundary: the next card\'s reasoning is not mirrored')

    resetFakeState()
    assert.equal(__test.liveThinkTextOf(null), '', 'no card element degrades to no think row')
    assert.equal(__test.liveThinkTextOf({}), '', 'an element without closest() degrades quietly')
  })

  it('reasoningTextOf strips the host Think label and collapses whitespace', () => {
    resetFakeState()
    assert.equal(__test.reasoningTextOf({ textContent: 'Think  a\n b  ' }), 'a b')
    // Real DSH rows concatenate the visually-hidden Running badge + Think
    // header into textContent; both labels must be stripped (or the header
    // element, when present, is read instead).
    assert.equal(__test.reasoningTextOf({ textContent: 'RunningThinkthe actual reasoning' }), 'the actual reasoning')
    // Real DOM: the disclosure header holds Think<text>, the Running badge is
    // a sibling — reading the header avoids the badge entirely.
    assert.equal(__test.reasoningTextOf({
      textContent: 'RunningThinkfrom header',
      querySelector: (s: string) => s.includes('disclosure-header') ? { textContent: 'Thinkfrom header' } : null,
    }), 'from header')
    assert.equal(__test.reasoningTextOf({ textContent: '' }), '')
    assert.equal(__test.reasoningTextOf(null), '')
    assert.equal(__test.reasoningTextOf({}), '')
  })

  it('planner live card renders a collapsible think row; executor and closed cards render none', () => {
    const thinkRowOf = (node: unknown) => propsOf(node, 'dsh-orc-thinkRow')
    const textOf = (node: unknown): string => {
      const found: string[] = []
      const walk = (n: unknown) => {
        if (n === null || n === undefined || typeof n !== 'object') return
        if (Array.isArray(n)) { n.forEach(walk); return }
        const el = n as { props?: { className?: unknown }, children?: unknown[] }
        if (el.props?.className === 'dsh-orc-thinkText' && Array.isArray(el.children)) {
          for (const child of el.children) {
            if (typeof child === 'string' || typeof child === 'number') found.push(String(child))
          }
          return
        }
        if (Array.isArray(el.children)) el.children.forEach(walk)
      }
      walk(node)
      return found.join('')
    }
    // Hook slot order in OrchestratorPhaseCard: openReplies(0), showAllReplies(1),
    // showReport(2), catalog(3), thinkText(4), thinkOpen(5). The mirror effect
    // only runs against a real transcript, so seed the slots to exercise the
    // rendering itself.
    const seedThink = (text: string, open: boolean) => {
      currentFakeState[4] = text
      currentFakeState[5] = open
    }

    // Planner, live, collapsed: one row, aria-expanded=false.
    resetFakeState()
    seedThink('mirrored reasoning', false)
    const liveEl = renderWithState(() => __test.OrchestratorPhaseCard({
      t: tWithParams, node: { data: liveOpen }, useProjection: () => liveProjection(7, 3),
    }))
    assert.equal(thinkRowOf(liveEl).length, 1, 'planner live card renders the think row')
    assert.equal(textOf(liveEl), 'mirrored reasoning', 'the row shows the mirrored text')
    assert.equal(thinkRowOf(liveEl)[0]!['data-open'], '0', 'collapsed by default')
    assert.equal(thinkRowOf(liveEl)[0]!['aria-expanded'], 'false')

    // Expanded after a click on the row.
    resetFakeState()
    seedThink('mirrored reasoning', true)
    const openEl = renderWithState(() => __test.OrchestratorPhaseCard({
      t: tWithParams, node: { data: liveOpen }, useProjection: () => liveProjection(7, 3),
    }))
    assert.equal(thinkRowOf(openEl)[0]!['data-open'], '1', 'expanded after a click')
    assert.equal(thinkRowOf(openEl)[0]!['aria-expanded'], 'true')

    // No mirrored text => no row at all.
    resetFakeState()
    const emptyEl = renderWithState(() => __test.OrchestratorPhaseCard({
      t: tWithParams, node: { data: liveOpen }, useProjection: () => liveProjection(7, 3),
    }))
    assert.equal(thinkRowOf(emptyEl).length, 0, 'no mirrored text means no think row')

    // Executor never shows one, even with mirrored text seeded.
    resetFakeState()
    seedThink('mirrored reasoning', false)
    const execEl = renderWithState(() => __test.OrchestratorPhaseCard({
      t: tWithParams, node: { data: { ...liveOpen, role: 'executor' } }, useProjection: () => liveProjection(7, 3),
    }))
    assert.equal(thinkRowOf(execEl).length, 0, 'executor card never renders the think mirror')

    // Closed planner never shows one.
    resetFakeState()
    seedThink('mirrored reasoning', false)
    const closedEl = renderWithState(() => __test.OrchestratorPhaseCard({
      t: tWithParams,
      node: { data: { ...liveOpen, closed: true, closeTime: 2, closedReason: 'review', closedCard: liveProjection(7, 3).activeCard, phase: { toolCalls: 7, toolFailures: 0, reasoningBlocks: 3 }, phaseSteps: 2 } },
    }))
    assert.equal(thinkRowOf(closedEl).length, 0, 'closed planner card keeps no think row')
    assert.equal(textOf(closedEl), '')
  })

  it('the think row clamps to 1 line collapsed and 12 lines expanded (stylesheet contract)', () => {
    resetFakeState()
    const css = __test.DOCK_CSS
    const collapsed = /\.dsh-orc-thinkText\{[^}]*-webkit-line-clamp:1;line-clamp:1/.test(css)
    const expanded = /\.dsh-orc-thinkRow\[data-open="1"\] \.dsh-orc-thinkText\{[^}]*-webkit-line-clamp:12;line-clamp:12/.test(css)
    assert.ok(collapsed, 'collapsed think text clamps to exactly 1 line')
    assert.ok(expanded, 'expanded think text clamps to exactly 12 lines')
    assert.ok(/max-height:216px/.test(css), '12 lines x 18px line-height is capped at 216px')
  })

  it('closed card keeps frozen metrics and drops the activity row and animation', () => {    resetFakeState()
    const closed = {
      ...liveOpen, closed: true, closeTime: 1_700_000_020_000, closedReason: 'review',
      closedCard: liveProjection(7, 3).activeCard,
      phase: { toolCalls: 7, toolFailures: 0, reasoningBlocks: 3 }, phaseSteps: 2,
    }
    const closedEl = renderWithState(() => __test.OrchestratorPhaseCard({ t: tWithParams, node: { data: closed } }))
    assert.equal(propsOf(closedEl, 'dsh-orc-activity').length, 0, 'closed card keeps the quiet metrics row')
    assert.ok(propsOf(closedEl, 'dsh-orc-nodeMetric').length > 0, 'frozen counters still render')
    assert.equal(classNamesOf(closedEl).includes('dsh-orc-actSpark'), false, 'no animation on a closed card')
  })

  it('collapses phase card LLM replies to the latest 2 by default and expands/collapses on click', () => {
    resetFakeState()
    const manyReplies = [
      { seq: 11, text: 'Reply #1' },
      { seq: 12, text: 'Reply #2' },
      { seq: 13, text: 'Reply #3' },
      { seq: 14, text: 'Reply #4' },
      { seq: 15, text: 'Reply #5' },
    ]
    const cardData = {
      seq: 10, time: 1_700_000_000_000, closeTime: 1_700_000_005_000,
      // A planned PLANNER card in review: the owner of the legacy
      // click-to-expand reply rows (the executor card reports collapsed).
      role: 'planner', prev: 'executor', reason: 'review', reviewRound: 1,
      plan: '# P', model: 'glm-5.3', closed: true, closedReason: 'review',
      closedCard: {
        openSeq: 10, role: 'planner', startedAt: 1_700_000_000_000,
        latestTool: null, asks: [], todos: [],
        replies: manyReplies,
      },
      phase: { toolCalls: 0, toolFailures: 0, reasoningBlocks: 0 },
      phaseSteps: 0,
    }
    const render = () => renderWithState(() => __test.OrchestratorPhaseCard({ t: tWithParams, node: { data: cardData } }))

    const collapsed = render()
    assert.equal(propsOf(collapsed, 'dsh-orc-replyBtn').length, 2, 'only latest 2 replies are visible initially')
    assert.equal(textsOf(collapsed).includes('Reply #3'), false)
    assert.ok(textsOf(collapsed).includes('Reply #4'))
    assert.ok(textsOf(collapsed).includes('Reply #5'))
    const toggle = propsOf(collapsed, 'dsh-orc-repliesToggle')[0]
    assert.equal(toggle?.['aria-expanded'], 'false')
    assert.ok(textsOf(collapsed).some(text => text.includes('"hidden":"3"') && text.includes('"total":"5"')))

    ;(toggle?.onClick as () => void)()
    const expanded = render()
    assert.equal(propsOf(expanded, 'dsh-orc-replyBtn').length, 5, 'clicking toggle shows all 5 replies')
    assert.equal(propsOf(expanded, 'dsh-orc-repliesToggle')[0]?.['aria-expanded'], 'true')
    assert.ok(textsOf(expanded).includes('Reply #1'))

    ;(propsOf(expanded, 'dsh-orc-repliesToggle')[0]?.onClick as () => void)()
    const reCollapsed = render()
    assert.equal(propsOf(reCollapsed, 'dsh-orc-replyBtn').length, 2, 'clicking toggle again folds back to latest 2')
  })

  it('FinalReplyCard renders Markdown via host MarkdownText when available and falls back safely in Node tests', () => {
    resetFakeState()
    const doneNode = {
      seq: 75, time: 1_700_000_030_000, role: 'final', reason: 'done',
      reviewRound: 1, model: 'glm · high',
      summary: '## Final\n\n- Ran `pnpm test` (**130/130** passed).',
      phase: { toolCalls: 12, toolFailures: 0, reasoningBlocks: 3 },
      phaseSteps: 5,
    }
    const fallbackEl = renderWithState(() => __test.FinalReplyCard({ t: tWithParams, node: { data: doneNode } }))
    assert.ok(classNamesOf(fallbackEl).includes('dsh-orc-finalBody'))
    assert.ok(textsOf(fallbackEl).some(text => text.includes('"5"')))
    assert.ok(textsOf(fallbackEl).some(text => text.includes('"12"')))
    assert.ok(textsOf(fallbackEl).includes(doneNode.summary))

    resetFakeState()
    const emptyEl = renderWithState(() => __test.FinalReplyCard({ t: tWithParams, node: { data: { ...doneNode, summary: '' } } }))
    assert.ok(textsOf(emptyEl).some(text => text.startsWith('doneFallbackSummary')))

    // With host MarkdownText provided: verify MarkdownText receives { text, streaming: false, variant: 'body', labels }
    const capturedCalls: Record<string, unknown>[] = []
    const FakeMarkdownText = (props: Record<string, unknown>) => {
      capturedCalls.push(props)
      return { type: 'div', props: { className: 'mock-dsw-md' }, children: [props.text] }
    }
    const rich = loadClient({ MarkdownText: FakeMarkdownText })
    resetFakeState()
    const richEl = renderWithState(() => rich.mod.__test.FinalReplyCard({ t: tWithParams, node: { data: doneNode } }))
    assert.ok(classNamesOf(richEl).includes('mock-dsw-md'))
    assert.equal(capturedCalls.length, 1)
    assert.equal(capturedCalls[0]?.text, doneNode.summary)
    assert.equal(capturedCalls[0]?.streaming, false)
    assert.equal(capturedCalls[0]?.variant, 'body')
    assert.ok((capturedCalls[0]?.labels as { code?: unknown, footnotes?: unknown })?.code)
  })

  // Planner 与 Executor 的对话边界（handoff §2/§4.B）：
  //  - plan === ''（无计划的直接回答）的 Planner 卡：回复以单个展开块呈现，无需点击；
  //  - Executor 卡：报告折叠为内部报告块，标签不含「LLM 回复」；
  //  - 有计划的复核态 Planner 卡保持旧的「LLM 回复」折叠行。
  describe('answer card & role split', () => {
    /** A sealed (PHASE_RECORD) plan-less planner direct answer. */
    const directAnswerCard = (replies: { seq: number, text: string }[]) => ({
      seq: 10, time: 1_700_000_000_000, closeTime: 1_700_000_005_000,
      role: 'planner', prev: 'off', reason: 'activate', reviewRound: 0,
      plan: '', model: 'glm-5.4', closed: true, closedReason: 'direct',
      closedCard: {
        openSeq: 10, role: 'planner', startedAt: 1_700_000_000_000,
        latestTool: null, asks: [], todos: [],
        replies,
      },
      phase: { toolCalls: 0, toolFailures: 0, reasoningBlocks: 1 },
      phaseSteps: 0,
    })
    const ANSWER_TEXT = '## 直接回答\n\n状态卡片只保留阶段卡，回答在卡片里完整展开。'

    it('(a) sealed planner direct answer: one expanded block, no reply button, answer label, reasonDirect status', () => {
      resetFakeState()
      const el = renderWithState(() => __test.OrchestratorPhaseCard({
        t: tWithParams,
        node: { data: directAnswerCard([{ seq: 15, text: ANSWER_TEXT }]) },
      }))
      const texts = textsOf(el)
      assert.ok(texts.some(text => text.startsWith('answerLabel')), 'labels the block as the answer (answerLabel)')
      assert.ok(texts.some(text => text.startsWith('reasonDirect')), 'status word is reasonDirect, not 已完成/reasonDone')
      assert.ok(texts.includes(ANSWER_TEXT), 'the full answer text is present without any click')
      assert.equal(propsOf(el, 'dsh-orc-replyBtn').length, 0, 'no click-to-expand reply button on an answer card')
      assert.equal(classNamesOf(el).includes('dsh-orc-replyBody'), false, 'no collapsed reply body either')
      assert.equal(classNamesOf(el).includes('dsh-orc-internalReport'), false, 'the planner answer is not an internal report')
    })

    it('(b) live plan-less planner (user/activate): answerLiveLabel, statusAnswering, expanded the same way', () => {
      resetFakeState()
      const liveAnswerCard = {
        ...directAnswerCard([{ seq: 15, text: ANSWER_TEXT }]),
        closed: false, closeTime: null, closedReason: '',
        reason: 'user', closedCard: null,
      }
      const el = renderWithState(() => __test.OrchestratorPhaseCard({
        t: tWithParams,
        node: { data: liveAnswerCard },
        useProjection: () => ({
          activeCard: {
            openSeq: 10, role: 'planner', startedAt: 1_700_000_000_000,
            latestTool: null, asks: [], todos: [],
            replies: [{ seq: 15, text: ANSWER_TEXT }],
          },
        }),
      }))
      const texts = textsOf(el)
      assert.ok(texts.some(text => text.startsWith('answerLiveLabel')), 'live label is answerLiveLabel')
      assert.ok(texts.some(text => text.startsWith('statusAnswering')), 'status word is statusAnswering while answering')
      assert.ok(texts.includes(ANSWER_TEXT), 'streaming answer is readable without a click')
      assert.equal(propsOf(el, 'dsh-orc-replyBtn').length, 0, 'no reply button while the answer streams either')
    })

    it('(c) executor card: replies live in a collapsed internal-report block, never labelled as LLM/answer', () => {
      resetFakeState()
      const el = renderWithState(() => __test.OrchestratorPhaseCard({
        t: tWithParams,
        node: {
          data: {
            seq: 42, time: 1_700_000_010_000, closeTime: 1_700_000_020_000,
            role: 'executor', prev: 'planner', reason: 'handoff', reviewRound: 1,
            plan: '# P', model: 'cheap · low', closed: true, closedReason: 'review',
            closedCard: {
              openSeq: 42, role: 'executor', startedAt: 1_700_000_010_000,
              latestTool: null, asks: [], todos: [],
              replies: [{ seq: 48, text: '报告：构建通过，测试全绿。' }],
            },
            phase: { toolCalls: 3, toolFailures: 0, reasoningBlocks: 1 },
            phaseSteps: 4,
          },
        },
      }))
      const texts = textsOf(el)
      assert.ok(texts.some(text => text.startsWith('internalReportLabel')), 'the block is labelled as an internal report')
      const reportBtn = propsOf(el, 'dsh-orc-reportBtn')[0]
      assert.ok(reportBtn, 'the internal report has its own toggle button')
      assert.equal(reportBtn?.['aria-expanded'], 'false', 'the internal report starts collapsed')
      assert.ok(classNamesOf(el).includes('dsh-orc-internalReport'), 'the internal report carries its own block class')
      assert.equal(texts.some(text => text.startsWith('replyLabel')), false, 'no "LLM 回复" label on the executor card')
      assert.equal(texts.some(text => text.startsWith('answerLabel')), false, 'no answer label on the executor card')
    })

    it('(d) review-state planner (review/progress/tool-failures or closed as such) keeps the old collapsed LLM-reply lines', () => {
      resetFakeState()
      const el = renderWithState(() => __test.OrchestratorPhaseCard({
        t: tWithParams,
        node: {
          data: {
            seq: 60, time: 1_700_000_030_000, closeTime: 1_700_000_040_000,
            role: 'planner', prev: 'executor', reason: 'review', reviewRound: 1,
            plan: '# P', model: 'glm-5.4', closed: true, closedReason: 'review',
            closedCard: {
              openSeq: 60, role: 'planner', startedAt: 1_700_000_030_000,
              latestTool: null, asks: [], todos: [],
              replies: [{ seq: 65, text: '复核完成：步骤全部通过。' }],
            },
            phase: { toolCalls: 1, toolFailures: 0, reasoningBlocks: 0 },
            phaseSteps: 0,
          },
        },
      }))
      const texts = textsOf(el)
      assert.ok(texts.some(text => text.startsWith('replyLabel')), 'review-state planner keeps the LLM-reply label')
      assert.equal(propsOf(el, 'dsh-orc-replyBtn').length, 1, 'replies stay behind the click-to-expand button')
      assert.equal(propsOf(el, 'dsh-orc-replyBtn')[0]?.['aria-expanded'], 'false', 'and start collapsed')
      assert.equal(texts.some(text => text.startsWith('answerLabel')), false, 'not labelled as an answer')
      assert.equal(texts.some(text => text.startsWith('internalReportLabel')), false, 'planner is never an internal report')
    })

    it('(e) both dictionaries carry the six answer/report keys; REASON_KEYS maps direct', () => {
      for (const locale of ['zh', 'en']) {
        for (const key of ['answerLabel', 'answerLiveLabel', 'internalReportLabel', 'internalReportExpand', 'statusAnswering', 'reasonDirect']) {
          assert.ok(__test.dictionaries[locale]?.[key], `${locale}.${key}`)
        }
      }
      assert.equal(__test.REASON_KEYS.direct, 'reasonDirect')
    })

    it('(f) FinalReplyCard keeps its own body and labels', () => {
      resetFakeState()
      const doneNode = {
        seq: 75, time: 1_700_000_050_000, role: 'final', reason: 'done',
        reviewRound: 1, model: 'glm · high',
        summary: '## 最终回复', phase: { toolCalls: 5, toolFailures: 0, reasoningBlocks: 2 }, phaseSteps: 3,
      }
      const el = renderWithState(() => __test.FinalReplyCard({ t: tWithParams, node: { data: doneNode } }))
      assert.ok(classNamesOf(el).includes('dsh-orc-finalBody'))
      assert.ok(textsOf(el).some(text => text.startsWith('badgeFinal')))
      assert.equal(textsOf(el).some(text => text.startsWith('answerLabel')), false)
    })
  })

  it('DOCK_CSS enforces valid host theme tokens, Light/Dark overrides, running animation keyframes, and single-line ellipsis on toolContent & replyPreview', () => {
    assert.equal(__test.DOCK_CSS.includes('--dsw-alias-state-info-primary'), false)
    assert.equal(__test.DOCK_CSS.includes('--dsw-alias-state-warning-primary'), false)
    assert.match(__test.DOCK_CSS, /--dsw-alias-state-business-primary/)
    assert.match(__test.DOCK_CSS, /--dsw-alias-state-warn-primary/)
    assert.match(__test.DOCK_CSS, /--dsw-alias-state-success-primary/)
    assert.match(__test.DOCK_CSS, /body\{[^}]*--orc-surface-sub:var\(--dsw-alias-bg-module-platform\)/)
    assert.match(__test.DOCK_CSS, /body\[data-ds-dark-theme\]\{[^}]*--orc-ok:var\(--dsw-alias-state-success-secondary\)/)
    assert.match(__test.DOCK_CSS, /body\[data-ds-dark-theme\]\{[^}]*--orc-warn:var\(--dsw-alias-state-warn-secondary\)/)
    assert.match(__test.DOCK_CSS, /@keyframes dsh-orc-spin/)
    assert.match(__test.DOCK_CSS, /@keyframes dsh-orc-barSweep/)
    assert.match(__test.DOCK_CSS, /@media \(prefers-reduced-motion:reduce\)\{[^}]*\.dsh-orc-spinner/)
    // Live activity row: sweep animation + role-tinted closed cards, scoped to closed cards only.
    assert.match(__test.DOCK_CSS, /@keyframes dsh-orc-actSweep/)
    assert.match(__test.DOCK_CSS, /\.dsh-orc-card\[data-closed="1"\]\[data-role="planner"\]\{[^}]*--orc-accent-soft/)
    assert.match(__test.DOCK_CSS, /\.dsh-orc-card\[data-closed="1"\]\[data-role="executor"\]\{[^}]*--orc-ok-soft/)
    assert.match(__test.DOCK_CSS, /@media \(prefers-reduced-motion:reduce\)\{[^}]*\.dsh-orc-actSpark/)
    // Requirement change (card live activity): reply previews now clamp to two
    // lines instead of one ellipsised line. Old assertion verbatim was:
    //   assert.match(__test.DOCK_CSS, /\.dsh-orc-replyPreview\{[^}]*white-space:nowrap[^}]*overflow:hidden[^}]*text-overflow:ellipsis/)
    assert.match(__test.DOCK_CSS, /\.dsh-orc-replyPreview\{[^}]*display:-webkit-box[^}]*-webkit-line-clamp:2[^}]*-webkit-box-orient:vertical[^}]*white-space:normal[^}]*overflow:hidden/)
    assert.match(__test.DOCK_CSS, /\.dsh-orc-toolContent\{[^}]*white-space:nowrap[^}]*overflow:hidden[^}]*text-overflow:ellipsis/)
    assert.match(__test.DOCK_CSS, /\.dsh-orc-right\{[^}]*flex:1 1 0%[^}]*min-width:0/)
    assert.match(__test.DOCK_CSS, /\.dsh-orc-model\{[^}]*text-overflow:ellipsis;white-space:nowrap;overflow:hidden/)
    assert.match(__test.DOCK_CSS, /\.dsh-orc-modelWrap:hover \.dsh-orc-modelTip[^}]*opacity:1/)
    // Three-window opencode text needs ~130px; the old 110px cap clipped it.
    assert.match(__test.DOCK_CSS, /\.dsh-orc-quota \.dsh-orc-quotaText\{[^}]*max-width:230px/)

    // Settings has no Save/Discard buttons: every change autosaves.
    const { ctx, registrations } = fakeContext()
    mod.apply(ctx)
    const rowPage = registrations.find(entry => entry.options.name === 'plugins.row.config')
    resetFakeState()
    const pageEl = renderWithState(() => (rowPage?.Component as (p: unknown) => unknown)({
      t, view: 'page',
      form: { state: { status: 'ready', value: { enabled: false }, revision: 1, writable: true }, mutate: async () => true },
    }))
    const actions = (function collect(node: unknown): Record<string, unknown>[] {
      const expanded = expandNode(node)
      if (!expanded || typeof expanded !== 'object') return []
      const el = expanded as FakeElement
      const own = typeof el.props?.['data-action'] === 'string' ? [el.props as Record<string, unknown>] : []
      return [...own, ...(Array.isArray(el.children) ? el.children.flatMap(collect) : [])]
    })(pageEl)
    assert.equal(actions.some(p => p['data-action'] === 'save' || p['data-action'] === 'discard'), false,
      'the settings form must not render Save/Discard buttons')
  })

  it('renders the quota chip beside the think level when the provider reports windows', async () => {
    const view = { ...barView, selection: { provider: 'opencode-go', model: 'glm-5.4', reasoningEffort: 'max' } }
    const windows = { ok: true, value: { windows: [{ key: '5h', remainingPct: 70 }, { key: 'm', remainingPct: 97 }] } }
    const dock = renderDock(view, { quotaResult: windows, configForms: quotaFormOn() })
    assert.ok(dock.quotaCalls.some(call => call.route === 'opencode-go'))
    // Chip unit level: same store semantics, driven directly because the fake
    // React keeps child components lazy (hooks in the dock render never run).
    const store = __test.createQuotaStore(async () => ({ ok: true, value: windows.value }))
    store.refresh('opencode-go')
    await new Promise(resolve => setImmediate(resolve))
    resetFakeState()
    const chip = (__test.QuotaChip as (props: unknown) => unknown)({ t: tWithParamsDock, provider: 'opencode-go', store })
    assert.ok(chip !== null, 'chip must render with windows')
    const props = (chip as FakeElement).props as Record<string, unknown>
    assert.equal(props['data-level'], 'ok')
    assert.equal(props['data-stale'], '0')
    assert.ok(textsOf(chip).some(text => text.includes('5h 70% | M 97%')))
  })

  it('colors the quota chip by the worst remaining window: err at <10, warn at 10–20, ok above', async () => {
    const renderChip = async (remainingPct: number) => {
      const store = __test.createQuotaStore(async () => ({ ok: true, value: { windows: [{ key: '5h', remainingPct }] } }))
      store.refresh('zai-coding-cn')
      await new Promise(resolve => setImmediate(resolve))
      resetFakeState()
      return (__test.QuotaChip as (props: unknown) => unknown)({ t: tWithParamsDock, provider: 'zai-coding-cn', store })
    }
    assert.equal((await renderChip(21) as FakeElement).props?.['data-level'], 'ok')
    assert.equal((await renderChip(20) as FakeElement).props?.['data-level'], 'warn')
    assert.equal((await renderChip(10) as FakeElement).props?.['data-level'], 'warn')
    assert.equal((await renderChip(9) as FakeElement).props?.['data-level'], 'err')
    assert.equal((await renderChip(0) as FakeElement).props?.['data-level'], 'err')
  })

  it('renders no quota chip without windows and none when the config disables it', async () => {
    // No windows → null.
    const store = __test.createQuotaStore(async () => ({ ok: true, value: { windows: [] } }))
    store.refresh('opencode-go')
    await new Promise(resolve => setImmediate(resolve))
    resetFakeState()
    assert.equal((__test.QuotaChip as (props: unknown) => unknown)({ t: tWithParamsDock, provider: 'opencode-go', store }), null)
    // Disabled config → the dock never mounts the chip and never calls out.
    const view = { ...barView, selection: { provider: 'opencode-go', model: 'glm-5.4', reasoningEffort: 'max' } }
    const off = renderDock(view, {
      configForms: quotaForm({ quotaEnabled: false }),
      quotaResult: { ok: true, value: { windows: [{ key: '5h', remainingPct: 70 }] } },
    })
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(propsOf(off.rerender().element, 'dsh-orc-quota'), [])
    assert.deepEqual(off.quotaCalls, [])
  })

  it('fails closed: no chip and zero rpc calls until the config form is ready and on', async () => {
    const view = { ...barView, selection: { provider: 'opencode-go', model: 'glm-5.4', reasoningEffort: 'max' } }
    const windows = { ok: true, value: { windows: [{ key: '5h', remainingPct: 70 }] } }
    // No configForms at all.
    const bare = renderDock(view, { quotaResult: windows })
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(propsOf(bare.rerender().element, 'dsh-orc-quota'), [])
    assert.deepEqual(bare.quotaCalls, [])
    // Form still loading (first paint after ⌘R).
    const loading = renderDock(view, { quotaResult: windows, configForms: quotaForm({}, 'loading') })
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(propsOf(loading.rerender().element, 'dsh-orc-quota'), [])
    assert.deepEqual(loading.quotaCalls, [])
    // Ready but the key is absent: still closed.
    const absent = renderDock(view, { quotaResult: windows, configForms: quotaForm({}) })
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(absent.quotaCalls, [])
  })

  it('zero rpc calls while disabled: refresh() and tick() stay silent', async () => {
    let calls = 0
    const store = (__test.createQuotaStore as (call: unknown, now?: () => number, isEnabled?: () => boolean) => QuotaStoreLike)(
      async () => { calls++; return { ok: true, value: { windows: [{ key: '5h', remainingPct: 70 }] } } }, Date.now, () => false)
    await store.refresh('opencode-go')
    store.tick()
    assert.equal(calls, 0, 'a disabled store must not call out')
    // The dock render path with the switch off: the chip never mounts, so
    // its first-fetch effect never fires either.
    const { ctx, registrations, quotaCalls } = fakeContext({ configForms: quotaForm({ quotaEnabled: false }), quotaResult: { ok: true, value: { windows: [{ key: '5h', remainingPct: 70 }] } } })
    mod.apply(ctx)
    const dock = registrations.find(entry => entry.options.name === 'conversation.input.dock')
    renderWithState(() => (dock?.Component as (props: unknown) => unknown)({ t: tWithParamsDock, useProjection: () => ({ ...barView, selection: { provider: 'opencode-go', model: 'm', reasoningEffort: 'max' } }) }))
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(quotaCalls.length, 0)
  })

  it('invalidateAll keeps the old snapshot visible and re-pulls it', async () => {
    let calls = 0
    let answer = { ok: true, value: { windows: [{ key: '5h', remainingPct: 70 }] } }
    const store = __test.createQuotaStore(async () => { calls++; return answer }, Date.now) as unknown as QuotaStoreLike
    await store.refresh('opencode-go')
    assert.equal(calls, 1)
    answer = { ok: true, value: { windows: [{ key: '5h', remainingPct: 30 }] } }
    store.invalidateAll()
    // Old value stays readable while the re-pull is in flight.
    assert.equal(store.snapshot('opencode-go')?.text, '5h 70%')
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(calls, 2, 'invalidateAll must re-pull despite the rate limit')
    assert.equal(store.snapshot('opencode-go')?.text, '5h 30%')
  })

  it('switching provider never shows the previous provider\'s quota', async () => {
    const replies: Record<string, unknown> = {
      'opencode-go': { ok: true, value: { windows: [{ key: '5h', remainingPct: 70 }] } },
      'zai-coding-cn': { ok: true, value: { windows: [{ key: 'w', remainingPct: 88 }] } },
      deepseek: { ok: true, value: { windows: [] } },
    }
    const store = __test.createQuotaStore(async (route: string) => replies[route]) as unknown as QuotaStoreLike
    await store.refresh('opencode-go')
    await store.refresh('zai-coding-cn')
    const render = (provider: string) => {
      resetFakeState()
      return (__test.QuotaChip as (props: unknown) => unknown)({ t: tWithParamsDock, provider, store })
    }
    assert.ok(textsOf(render('opencode-go')).some(text => text.includes('5h 70%')))
    // The dock remounts with `key`, so the fresh mount must read the new
    // provider's own snapshot: unsupported → nothing, cached zai → its value.
    assert.equal(render('deepseek'), null)
    assert.ok(textsOf(render('zai-coding-cn')).some(text => text.includes('W 88%')))
  })

  it('a hover timer orphaned by a re-render is still cleared on mouseleave', async () => {
    let calls = 0
    const store = __test.createQuotaStore(async () => { calls++; return { ok: true, value: { windows: [{ key: '5h', remainingPct: 70 }] } } }, Date.now)
    await store.refresh('opencode-go')
    resetFakeState()
    const chipOf = () => (__test.QuotaChip as (props: unknown) => unknown)({ t: tWithParamsDock, provider: 'opencode-go', store }) as FakeElement
    const first = chipOf()
    const enterProps = first.props as Record<string, unknown>
    ;(enterProps.onMouseEnter as () => void)()
    // Re-render (e.g. a store publish): a fresh closure, same ref slot.
    const second = chipOf()
    ;((second.props as Record<string, unknown>).onMouseLeave as () => void)()
    await new Promise(resolve => setTimeout(resolve, 1100))
    assert.equal(calls, 1, 'mouseleave after a re-render must cancel the pending hover refresh')
  })

  it('hover forces a refresh: its payload carries force=true; mount and tick do not', async () => {
    let now = 1000
    const calls: Array<{ route: string; force?: boolean }> = []
    const store = __test.createQuotaStore(async (route: string, opts: { force?: boolean } = {}) => {
      calls.push({ route, force: opts.force === true })
      return { ok: true, value: { windows: [{ key: '5h', remainingPct: 70 }] } }
    }, () => now) as unknown as QuotaStoreLike
    await store.refresh('opencode-go')
    assert.deepEqual(calls, [{ route: 'opencode-go', force: false }], 'mount pull is not forced')
    now += 30000
    store.tick()
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(calls.length, 1, 'tick inside the 1-minute rate limit must be swallowed')
    now += 35000
    await store.refresh('opencode-go')
    assert.deepEqual(calls[1], { route: 'opencode-go', force: false }, 'tick past the window is not forced')
    // A hover-triggered refresh carries force=true through to the RPC payload.
    now += 61000
    await store.refresh('opencode-go', { force: true })
    assert.deepEqual(calls[2], { route: 'opencode-go', force: true })
  })

  it('a role switch forces a quota refresh even when the provider is unchanged', async () => {
    const windows = { ok: true, value: { windows: [{ key: '5h', remainingPct: 70 }] } }
    resetFakeState()
    const { ctx, registrations, quotaCalls } = fakeContext({ quotaResult: windows, configForms: quotaFormOn() })
    mod.apply(ctx)
    const dock = registrations.find(entry => entry.options.name === 'conversation.input.dock')
    const Component = dock?.Component as (props: unknown) => unknown
    const render = (view: unknown) => renderWithState(() => Component({
      t: tWithParamsDock,
      useProjection: (name: string) => {
        assert.equal(name, 'orchestrator')
        return view
      },
      useSession: (selector: (s: { running: boolean }) => unknown) => selector({ running: false }),
    }))
    const selection = { provider: 'opencode-go', model: 'glm-5.4', reasoningEffort: 'max' }
    // First render (planner): the fake React keeps QuotaChip lazy, so its
    // mount effect never runs — no RPC yet. The dock's own role effect
    // records { mounted, role: 'planner' } only. No resetFakeState between
    // renders, so that ref survives.
    render({ ...barView, role: 'planner', reason: 'activate', selection })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(quotaCalls.length, 0, 'no RPC without a role switch')
    // Second render, same provider, role flips planner→executor: the switch
    // effect fires exactly one forced refresh for the route.
    render({ ...barView, role: 'executor', reason: 'handoff', selection })
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(quotaCalls, [{ route: 'opencode-go', force: true }],
      'a same-provider role switch must fire exactly one forced refresh')
    // A third render with an unchanged role fires nothing.
    render({ ...barView, role: 'executor', reason: 'progress', selection })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(quotaCalls.length, 1, 'a same-role re-render is not a switch')
  })

  it('off→on forces a quota refresh for the new role', async () => {
    const windows = { ok: true, value: { windows: [{ key: '5h', remainingPct: 70 }] } }
    resetFakeState()
    const { ctx, registrations, quotaCalls } = fakeContext({ quotaResult: windows, configForms: quotaFormOn() })
    mod.apply(ctx)
    const dock = registrations.find(entry => entry.options.name === 'conversation.input.dock')
    const Component = dock?.Component as (props: unknown) => unknown
    const render = (view: unknown) => renderWithState(() => Component({
      t: tWithParamsDock,
      useProjection: (name: string) => {
        assert.equal(name, 'orchestrator')
        return view
      },
      useSession: (selector: (s: { running: boolean }) => unknown) => selector({ running: false }),
    }))
    const selection = { provider: 'opencode-go', model: 'glm-5.4', reasoningEffort: 'max' }
    // First render already on (planner): ref captures { mounted: true, role: 'planner' }.
    render({ ...barView, role: 'planner', reason: 'activate', selection })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(quotaCalls.length, 0)
    // Fold to off (null, no fire), then back on — the transition null→planner is a switch.
    render({ ...barView, role: null, reason: 'off', selection })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(quotaCalls.length, 0, 'folding off fires nothing')
    render({ ...barView, role: 'planner', reason: 'activate', selection })
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(quotaCalls, [{ route: 'opencode-go', force: true }],
      'off→on must fire exactly one forced refresh')
  })

  it('a forced refresh inside the 1-minute rate limit is swallowed', async () => {
    let now = 1000
    const calls: Array<{ route: string; force?: boolean }> = []
    const store = __test.createQuotaStore(async (route: string, opts: { force?: boolean } = {}) => {
      calls.push({ route, force: opts.force === true })
      return { ok: true, value: { windows: [{ key: '5h', remainingPct: 70 }] } }
    }, () => now) as unknown as QuotaStoreLike
    await store.refresh('opencode-go', { force: true })
    assert.equal(calls.length, 1)
    // 30s later: still inside the window, forced or not.
    now += 30000
    await store.refresh('opencode-go', { force: true })
    store.tick()
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(calls.length, 1, 'force must not bypass the client rate limit')
    // 61s later: the window has passed, the forced refresh really runs.
    now += 31000
    await store.refresh('opencode-go', { force: true })
    assert.equal(calls.length, 2)
    assert.deepEqual(calls[1], { route: 'opencode-go', force: true })
  })

  it('invalidateAll re-pulls every cached route with force=true', async () => {
    let now = 1000
    const calls: Array<{ route: string; force?: boolean }> = []
    const store = __test.createQuotaStore(async (route: string, opts: { force?: boolean } = {}) => {
      calls.push({ route, force: opts.force === true })
      return { ok: true, value: { windows: [{ key: '5h', remainingPct: 70 }] } }
    }, () => now) as unknown as QuotaStoreLike
    await store.refresh('opencode-go')
    await store.refresh('zai-coding-cn')
    assert.equal(calls.length, 2)
    now += 30000 // inside the rate limit for both routes
    store.invalidateAll()
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(calls.slice(2), [
      { route: 'opencode-go', force: true },
      { route: 'zai-coding-cn', force: true },
    ], 'invalidateAll clears the rate limit and forces every cached route')
  })

  it('the tooltip pairs the named window with its own reset time', () => {
    const now = Date.now()
    const render = (windows: unknown[]) => {
      const store = __test.createQuotaStore(async () => ({ ok: true, value: { windows } }))
      resetFakeState()
      const chip = (__test.QuotaChip as (props: unknown) => unknown)({ t: tWithParamsDock, provider: 'opencode-go', store: { snapshot: () => ({ windows, text: '' }), subscribe: () => () => {}, refresh: async () => {}, invalidateAll: () => {}, tick: () => {} } })
      return (chip as FakeElement).props?.title as string
    }
    // 5h has no reset, month resets in 3d: the tip must not borrow it.
    const tip = render([{ key: '5h', remainingPct: 70 }, { key: 'm', remainingPct: 97, resetsAt: now + 3 * 86400000 }])
    assert.ok(!tip.includes('3d'), `tip must not borrow another window's reset: ${tip}`)
    assert.ok(tip.includes('quotaTipNoReset'))
    assert.equal(__test.quotaResetIn([{ key: 'w', resetsAt: 0 }, { key: 'm', resetsAt: now + 7200000 }], now), '2h 0m', 'an expired reset must not swallow another window')
    assert.equal(__test.quotaResetIn([{ key: 'w', resetsAt: now - 5 }, { key: 'm', resetsAt: now + 7200000 }], now), '2h 0m')
    assert.equal(__test.quotaResetIn([{ key: 'w', resetsAt: now + 30000 }], now), '<1m')
  })

  it('a throwing call marks an existing snapshot stale', async () => {
    let fail = false
    let now = 1000
    const store = __test.createQuotaStore(async () => {
      if (fail) throw new Error('502')
      return { ok: true, value: { windows: [{ key: '5h', remainingPct: 70 }] } }
    }, () => now) as unknown as QuotaStoreLike
    await store.refresh('opencode-go')
    assert.equal(store.snapshot('opencode-go')?.stale, false)
    fail = true
    now += 60000 // past the rate limit, so the refresh really runs
    await store.refresh('opencode-go')
    assert.equal(store.snapshot('opencode-go')?.stale, true)
  })

  it('a disabled→enabled hot switch re-renders the dock with the chip', async () => {
    const view = { ...barView, selection: { provider: 'opencode-go', model: 'glm-5.4', reasoningEffort: 'max' } }
    const config = quotaForm({ quotaEnabled: false })
    const windows = { ok: true, value: { windows: [{ key: '5h', remainingPct: 70 }] } }
    const dock = renderDock(view, { quotaResult: windows, configForms: config })
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(propsOf(dock.rerender().element, 'dsh-orc-quota'), [])
    // The user flips the switch in the panel; the form notifies subscribers
    // and the dock re-renders. The module store pulls (now unblocked) and the
    // chip shows the quota on the next render.
    config.set({ quotaEnabled: true })
    const moduleStore = (mod.__test as { quotaStoreOf?: () => { refresh(route: string): Promise<void>, snapshot(route: string): unknown } }).quotaStoreOf?.()
    assert.ok(moduleStore, 'apply must have created the module quota store')
    await moduleStore.refresh('opencode-go')
    const chips = propsOf(dock.rerender().element, 'dsh-orc-quota')
    assert.equal(chips.length, 1, 'the chip must appear after the switch flips on')
    assert.ok(textsOf(dock.rerender().element).some(text => text.includes('5h 70%')))
  })
})

/** A `configForms` entry whose snapshot a test can flip; `ready` + on by default. */
function quotaForm(value: Record<string, unknown> = { quotaEnabled: true }, status = 'ready'): { get: (entryId: string) => unknown, set: (next: Record<string, unknown>) => void } {
  const listeners = new Set<() => void>()
  let snapshot: Record<string, unknown> = { status, value, revision: 1, writable: true }
  const form = {
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    mutate: async () => true,
  }
  return {
    get: () => form,
    set: (next) => {
      snapshot = { ...snapshot, status: 'ready', value: next, revision: 2 }
      for (const listener of [...listeners]) listener()
    },
  }
}

function quotaFormOn(): { get: (entryId: string) => unknown, set: (next: Record<string, unknown>) => void } {
  return quotaForm()
}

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
    if (sel === '.dsh-orc-card') return this.className.split(' ').includes('dsh-orc-card')
    if (sel === '[data-chat-flow-kind]') return this.attrs.has('data-chat-flow-kind')
    if (sel === '[data-chat-node-key]') return this.attrs.has('data-chat-node-key')
    if (sel === '[data-orchestrator-muted]') return this.attrs.has('data-orchestrator-muted')
    if (sel === '[data-step-process]') return this.attrs.has('data-step-process')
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
  const role = (kind: string) => wrap(node({ 'data-role': kind }, 'dsh-orc-card'), { 'data-chat-flow-kind': kind === 'handoff' ? 'orchestrator-executor' : kind === 'done' ? 'orchestrator-final' : 'orchestrator-planner' })
  const offRow = () => wrap(null, { 'data-chat-flow-kind': 'orchestrator-off' })
  const modelChangedRow = () => wrap(null, {
    'data-chat-flow-kind': 'orchestrator-off',
    'data-reason': 'model-changed',
  })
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
   *
   * RE-INVERTED FOR DIRECT ANSWERS (2026-12-03): hiding a plan-less Planner
   * answer behind both the mute and a collapsed "LLM reply" line made the GUI
   * look silent while the model HAD answered (handoff: response-visibility).
   * The decision: host rows stay muted (option B), but the Planner card itself
   * renders the answer — expanded, labelled as the answer. Planned and
   * executor phases keep the full mute of this rule.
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

  it('a direct done keeps muting until an off/model-changed row ends the orchestrator span', () => {
    // By design the loop stays on after a direct done, so replies in the next
    // planner turn are still folded into the card. The role:null boundary row
    // written when the user switches models is what returns replies to normal.
    const activate = role('activate')
    const answer = response()
    const directDone = role('done') // direct-final-card: plan-less planner answer closes with a final card
    const off = offRow()
    const nextReply = response()
    const root = siblings([activate, answer, directDone, off, nextReply])
    __test.mutePhaseReplies(root)
    assert.equal(muted(answer), true, 'the direct answer is folded into the final card')
    assert.equal(muted(nextReply), false, 'the normal reply after the off row is visible')

    // A manual model switch writes a `role: null` / `reason: 'model-changed'`
    // record that the client renders with kind `orchestrator-off`; it ends the
    // span exactly like /off.
    const switched = modelChangedRow()
    const afterSwitch = response()
    const switchedRoot = siblings([activate, response(), directDone, switched, afterSwitch])
    __test.mutePhaseReplies(switchedRoot)
    assert.equal(muted(afterSwitch), false, 'a model-changed row also ends muting')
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

  it('mutes reasoning and response after user when a Planner card precedes user (direct-answer / Turn 1)', () => {
    const planner = role('activate')
    const u = user()
    const reason1 = reasoning()
    const resp1 = response()
    const root = siblings([planner, u, reason1, resp1])
    __test.mutePhaseReplies(root)
    assert.equal(muted(reason1), true)
    assert.equal(muted(resp1), true, 'host rows stay muted under option B; the card carries the answer')
    assert.equal(planner.getAttribute('data-orchestrator-muted'), null)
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

  it('does not mute normal turns sent before first activation or after switching orchestrator off', () => {
    // Turn 1 before activation -> visible
    const u0 = user()
    const r0 = response()
    const t0 = tool()
    // Activate -> immediately toggle off (no turn ran) -> normal Turn 2 -> visible
    const act1 = role('activate')
    const off1 = offRow()
    const u1 = user()
    const r1 = response()
    // Re-activate -> orchestrated Turn 3 -> muted
    const act2 = role('activate')
    const u2 = user()
    const reason2 = reasoning()
    const resp2 = response()
    const done2 = role('done')
    // Switch back to normal model -> normal Turn 4 -> visible
    const off2 = offRow()
    const u3 = user()
    const reason3 = reasoning()
    const t3 = tool()
    const resp3 = response()

    const root = siblings([u0, r0, t0, act1, off1, u1, r1, act2, u2, reason2, resp2, done2, off2, u3, reason3, t3, resp3])
    __test.mutePhaseReplies(root)

    assert.equal(r0.getAttribute('data-orchestrator-muted'), null, 'normal reply before first activation stays visible')
    assert.equal(t0.getAttribute('data-orchestrator-muted'), null, 'normal tool call before first activation stays visible')
    assert.equal(r1.getAttribute('data-orchestrator-muted'), null, 'normal reply after switching off stays visible')
    assert.equal(muted(reason2), true, 'orchestrated reasoning while active stays muted')
    assert.equal(muted(resp2), true, 'orchestrated reply while active stays muted')
    assert.equal(reason3.getAttribute('data-orchestrator-muted'), null, 'normal reasoning after done + off stays visible')
    assert.equal(t3.getAttribute('data-orchestrator-muted'), null, 'normal tool call after done + off stays visible')
    assert.equal(resp3.getAttribute('data-orchestrator-muted'), null, 'normal reply after done + off stays visible')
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

  it('also mutes wrapping [data-step-process] group containers inside active phases, but leaves them visible in normal turns', () => {
    const groupOf = (children: FakeNode[], turn: string) => {
      const group = node({ 'data-chat-group-key': `g-${turn}`, 'data-step-process': 'true', 'data-chat-turn': turn }, '')
      group.children = children
      children.forEach((child) => { child.parent = group })
      return group
    }
    const normalReason = reasoning()
    const normalTool = tool()
    const normalGroup = groupOf([normalReason, normalTool], '1')
    const uNormal = user()

    const handoff = role('handoff')
    const orcReason = reasoning()
    const orcTool = tool()
    const orcGroup = groupOf([orcReason, orcTool], '2')

    const off = offRow()
    const uAfter = user()
    const afterTool = tool()
    const afterGroup = groupOf([afterTool], '3')

    const root = siblings([uNormal, normalGroup, handoff, orcGroup, off, uAfter, afterGroup])
    __test.mutePhaseReplies(root)

    assert.equal(normalGroup.getAttribute('data-orchestrator-muted'), null)
    assert.equal(normalTool.getAttribute('data-orchestrator-muted'), null)
    assert.equal(muted(orcGroup), true, 'step-process summary header container inside phase is hidden')
    assert.equal(muted(orcReason), true)
    assert.equal(muted(orcTool), true)
    assert.equal(afterGroup.getAttribute('data-orchestrator-muted'), null)
    assert.equal(afterTool.getAttribute('data-orchestrator-muted'), null)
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
      '[data-orchestrator-muted][data-step-process]',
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
      for (const key of ['statusPlanning', 'statusReviewing', 'statusExecuting', 'statusDone', 'statusAnswering', 'doneTitle', 'doneFallbackSummary', 'reasonDone', 'reasonDirect']) {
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

  it('a workspace draft inherits the decision fields so autosave validates (regression)', () => {
    const base = draft()
    const value = __test.applied(base, { executor: { model: 'w-cheap' } })
    // applied() used to drop every decision* key, so validate() flagged
    // decisionTimeoutMs (LIMITS) and decisionReviewThreshold as invalid on
    // EVERY workspace-scope autosave: "some fields are invalid; not saved."
    assert.equal(value.decisionTimeoutMs, base.decisionTimeoutMs)
    assert.equal(value.decisionReviewThreshold, base.decisionReviewThreshold)
    assert.deepEqual(__test.validate(value, t), [])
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

  it("stores a workspace askStyle override and writes 'none' verbatim", () => {
    const base = draft({ askStyle: '安全问题' })
    const ops = __test.workspaceOps(base, '/w', draft({ askStyle: '技术问题、发布节奏' }), {})
    assert.deepEqual(ops, [
      { op: 'set', path: ['workspaces', '/w', 'askStyle'], value: '技术问题、发布节奏' },
    ])
    // 'none' is an explicit value, not the inherit sentinel — it is stored.
    const none = __test.workspaceOps(base, '/w', draft({ askStyle: 'none' }), {})
    assert.deepEqual(none, [
      { op: 'set', path: ['workspaces', '/w', 'askStyle'], value: 'none' },
    ])
  })

  it('an empty askStyle unsets the override and keeps sibling overrides', () => {
    const base = draft({ askStyle: '安全问题' })
    // Clearing askStyle back to '' (inherit global) must not delete the
    // sibling `enabled` override — only the askStyle leaf is unset.
    const ops = __test.workspaceOps(base, '/w', draft({ enabled: false, askStyle: '' }), { enabled: false, askStyle: '技术问题' })
    assert.deepEqual(ops, [
      { op: 'unset', path: ['workspaces', '/w', 'askStyle'] },
    ], 'no workspace-entry deletion while `enabled` is still overridden')
  })

  it('unsets an empty askStyle that was never stored without emitting a set', () => {
    const base = draft({ askStyle: '安全问题' })
    // '' equals the global default AND is the inherit sentinel: nothing to do.
    assert.deepEqual(__test.workspaceOps(base, '/w', draft({ askStyle: '' }), {}), [])
  })

  it('keeps the global scope writing to the top level', () => {
    const base = draft()
    const ops = __test.diffOps(base, draft({ executorStepCap: 5 }))
    assert.deepEqual(ops, [{ op: 'set', path: ['executorStepCap'], value: 5 }])
  })


  it('rejects an out-of-range decision timeout and an out-of-range ratio', () => {
    assert.deepEqual(__test.validate(draft({ decisionTimeoutMs: 50 }), t), [
      'decisionTimeoutShort: errRange',
    ])
    assert.deepEqual(__test.validate(draft({ decisionReviewThreshold: 1.5 }), t), [
      'decisionThresholdLabel: errThreshold',
    ])
    assert.deepEqual(__test.validate(draft({ decisionReviewThreshold: -0.1 }), t), [
      'decisionThresholdLabel: errThreshold',
    ])
    assert.deepEqual(__test.validate(draft({ decisionTimeoutMs: 3000, decisionReviewThreshold: 0.7 }), t), [])
    assert.deepEqual(__test.validate(draft({ decisionLogRetentionDays: 0 }), t), [
      'decisionRetentionShort: errRange',
    ])
    assert.deepEqual(__test.validate(draft({ decisionLogRetentionDays: 31 }), t), [
      'decisionRetentionShort: errRange',
    ])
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
    for (const reason of ['activate', 'off', 'handoff', 'review', 'progress', 'tool-failures', 'user', 'model-changed', 'done', 'direct']) {
      assert.ok(__test.REASON_KEYS[reason], reason)
    }
  })
})

describe('settings autosave', () => {
  /** `revision` is undefined: the Host's fence chain (`expectedRevision ?? pendingRevision ?? snapshot.revision`) decides it. */
  type Call = { ops: Array<{ op: string, path: string[], value?: unknown }>, revision: unknown }
  const base = { enabled: true, workspaceScoped: false, planner: route('p', 'strong'), executor: route('p', 'cheap', 'low') }
  /** Render FormBody with a recording mutate; same hook slots across renders. */
  const mount = (value: Record<string, unknown>, answer: (call: Call, n: number) => Promise<boolean> = async () => true) => {
    resetFakeState()
    const calls: Call[] = []
    const state = { status: 'ready', writable: true, revision: 7, value: { ...base, ...value } }
    const render = () => renderWithState(() => __test.FormBody?.({
      t, state,
      mutate: async (ops, revision) => { const call = { ops: ops as Call['ops'], revision }; calls.push(call); return answer(call, calls.length) },
    }))
    const byProp = (node: unknown, key: string): Record<string, unknown>[] => {
      if (node === null || node === undefined || typeof node !== 'object') return []
      if (Array.isArray(node)) return node.flatMap(child => byProp(child, key))
      const el = node as FakeElement
      return [
        ...(key in (el.props ?? {}) ? [el.props as Record<string, unknown>] : []),
        ...(Array.isArray(el.children) ? el.children.flatMap(child => byProp(child, key)) : []),
      ]
    }
    // The fake createElement never expands a component, so a role section is
    // reached through its element props rather than rendered data-field nodes.
    const rolesOf = (node: unknown): Record<string, unknown>[] => {
      if (node === null || node === undefined || typeof node !== 'object') return []
      if (Array.isArray(node)) return node.flatMap(child => rolesOf(child))
      const el = node as FakeElement
      return [
        ...(el.type === __test.RoleSection ? [el.props as Record<string, unknown>] : []),
        ...(Array.isArray(el.children) ? el.children.flatMap(child => rolesOf(child)) : []),
      ]
    }
    return { render, byProp, rolesOf, calls }
  }

  it('changing the enabled checkbox writes exactly once and leaves revision to the Host', async () => {
    const { render, byProp, calls } = mount({})
    const page = render()
    const checkbox = byProp(page, 'data-field').find(p => p['data-field'] === 'enabled')
    assert.ok(checkbox)
    ;(checkbox['onChange'] as (e: { target: { checked: boolean } }) => void)({ target: { checked: false } })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(calls.length, 1, 'one change must produce exactly one write')
    assert.deepEqual(calls[0].ops, [{ op: 'set', path: ['enabled'], value: false }])
    assert.equal(calls[0].revision, undefined, 'the Host fence chain decides the revision')
  })

  it('an out-of-range number is NOT written and is flagged beside the field', async () => {
    const { render, byProp, calls } = mount({})
    const page = render()
    const input = byProp(page, 'data-field').find(p => p['data-field'] === 'executorStepCap')
    ;(input!['onChange'] as (e: { target: { value: string } }) => void)({ target: { value: '9999' } })
    await new Promise(resolve => setTimeout(resolve, 500))
    assert.equal(calls.length, 0, 'an invalid value must never reach mutate')
    const flagged = byProp(render(), 'data-error').find(p => p['data-error'] === 'executorStepCap')
    assert.ok(flagged, 'the invalid field must show an inline error')
  })

  it('a valid number is written after the 400ms debounce (not before)', async () => {
    const { render, byProp, calls } = mount({})
    const page = render()
    const input = byProp(page, 'data-field').find(p => p['data-field'] === 'maxReviewRounds')
    ;(input!['onChange'] as (e: { target: { value: string } }) => void)({ target: { value: '8' } })
    await new Promise(resolve => setTimeout(resolve, 150))
    assert.equal(calls.length, 0, 'must not write before the debounce elapses')
    await new Promise(resolve => setTimeout(resolve, 350))
    assert.equal(calls.length, 1)
    assert.deepEqual(calls[0].ops, [{ op: 'set', path: ['maxReviewRounds'], value: 8 }])
  })

  it('a refused write shows a persistent error with Retry, and Retry re-sends the latest revision', async () => {
    let answer = false
    const { render, byProp, calls } = mount({}, async () => answer)
    const page = render()
    const checkbox = byProp(page, 'data-field').find(p => p['data-field'] === 'enabled')
    ;(checkbox!['onChange'] as (e: { target: { checked: boolean } }) => void)({ target: { checked: false } })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(calls.length, 1)
    const afterRefusal = render()
    const retry = byProp(afterRefusal, 'data-action').find(p => p['data-action'] === 'retry')
    assert.ok(retry, 'a refused write must offer Retry')
    assert.equal(calls.length, 1, 'nothing re-sent until Retry is clicked')
    answer = true
    ;(retry!['onClick'] as () => void)()
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(calls.length, 2, 'Retry re-sends the write')
    assert.deepEqual(calls[1].ops, calls[0].ops, 'Retry carries the same change')
    assert.equal(calls[1].revision, undefined, 'Retry must not re-send a stale revision')
  })

  const field = (page: unknown, name: string) => {
    const found = byPropOf(page, 'data-field').find(p => p['data-field'] === name)
    assert.ok(found, `${name} must render`)
    return found
  }
  const byPropOf = (node: unknown, key: string): Record<string, unknown>[] => {
    if (node === null || node === undefined || typeof node !== 'object') return []
    if (Array.isArray(node)) return node.flatMap(child => byPropOf(child, key))
    const el = node as FakeElement
    return [
      ...(key in (el.props ?? {}) ? [el.props as Record<string, unknown>] : []),
      ...(Array.isArray(el.children) ? el.children.flatMap(child => byPropOf(child, key)) : []),
    ]
  }

  it('askStyle: the global editor writes the encoded value and shows fixed + custom picks', async () => {
    const { render, byProp, calls } = mount({ askStyle: '' })
    const page = render()
    assert.ok(byProp(page, 'data-role').some(p => p['data-role'] === 'ask-style'), 'the askStyle section renders')
    const mode = byProp(page, 'data-field').find(p => p['data-field'] === 'askStyleMode')
    assert.ok(mode, 'mode select renders')
    // Switch to "specific categories", tick two fixed picks, then add a custom
    // category (debounced) — the wire value must be one encoded string.
    ;(mode!['onChange'] as (e: { target: { value: string } }) => void)({ target: { value: 'custom' } })
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(calls[0].ops, [{ op: 'set', path: ['askStyle'], value: 'none' }],
      'empty custom mode encodes as none, never the not-configured sentinel')
    const page2 = render()
    const pick = (name: string) => byProp(page2, 'data-field').find(p => p['data-field'] === `askStyle.${name}`)
    ;(pick('技术问题')!['onChange'] as (e: { target: { checked: boolean } }) => void)({ target: { checked: true } })
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(calls[1].ops, [{ op: 'set', path: ['askStyle'], value: '技术问题' }])
    const page3 = render()
    const custom = byProp(page3, 'data-field').find(p => p['data-field'] === 'askStyle.custom')
    ;(custom!['onChange'] as (e: { target: { value: string } }) => void)({ target: { value: '发布节奏' } })
    await new Promise(resolve => setTimeout(resolve, 500))
    assert.deepEqual(calls[2].ops, [{ op: 'set', path: ['askStyle'], value: '技术问题、发布节奏' }])
  })

  it('askStyle: a workspace scope shows inherit and writes a workspace override', async () => {
    // enable workspace scoping with a registered workspace and select its path
    const { render, byProp, calls } = mount({
      workspaceScoped: true,
      workspaces: { '/w': {} },
      askStyle: '安全问题',
    })
    const page = render()
    const scope = byProp(page, 'data-scope-path').find(p => p['data-scope-path'] === '/w')
    assert.ok(scope, 'workspace scope button renders')
    ;(scope!['onClick'] as () => void)()
    const scoped = render()
    const mode = byProp(scoped, 'data-field').find(p => p['data-field'] === 'askStyleMode')
    assert.equal(mode!['value'], 'inherit', 'an empty workspace askStyle shows Inherit global')
    ;(mode!['onChange'] as (e: { target: { value: string } }) => void)({ target: { value: 'none' } })
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(calls[0].ops, [{ op: 'set', path: ['workspaces', '/w', 'askStyle'], value: 'none' }],
      'the workspace override is written under workspaces/<path>, not globally')
  })

  it('askStyle: clearing a workspace override back to inherit unsets the leaf', async () => {
    const { render, byProp, calls } = mount({
      workspaceScoped: true,
      workspaces: { '/w': { askStyle: 'none' } },
      askStyle: '安全问题',
    })
    const page = render()
    const scope = byProp(page, 'data-scope-path').find(p => p['data-scope-path'] === '/w')
    ;(scope!['onClick'] as () => void)()
    const scoped = render()
    const mode = byProp(scoped, 'data-field').find(p => p['data-field'] === 'askStyleMode')
    assert.equal(mode!['value'], 'none')
    ;(mode!['onChange'] as (e: { target: { value: string } }) => void)({ target: { value: 'inherit' } })
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(calls[0].ops, [
      { op: 'unset', path: ['workspaces', '/w', 'askStyle'] },
      { op: 'unset', path: ['workspaces', '/w'] },
    ], 'inheriting unsets the override and the now-empty workspace entry')
  })

  it('two quick changes in the global scope both land, the second on top of the first', async () => {
    const { render, calls } = mount({})
    ;(field(render(), 'enabled')['onChange'] as (e: { target: { checked: boolean } }) => void)({ target: { checked: false } })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(calls.length, 1)
    ;(field(render(), 'quotaEnabled')['onChange'] as (e: { target: { checked: boolean } }) => void)({ target: { checked: true } })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(calls.length, 2, 'both changes reach mutate')
    const ops = calls[1].ops
    assert.ok(ops.some(op => op.path.join('.') === 'quotaEnabled' && op.value === true), 'the second write carries its own change')
    assert.equal(ops.some(op => op.path.join('.') === 'enabled'), false, 'the second write must not revert the first change')
  })

  it('a change made while a write is in flight is queued, not overlapped', async () => {
    let release!: (ok: boolean) => void
    let first = true
    const { render, calls } = mount({}, async () => {
      if (!first) return true
      first = false
      return new Promise<boolean>(resolve => { release = resolve })
    })
    ;(field(render(), 'enabled')['onChange'] as (e: { target: { checked: boolean } }) => void)({ target: { checked: false } })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(calls.length, 1, 'the first write is in flight')
    // Second change while the first has not settled: it must not issue a write.
    ;(field(render(), 'quotaEnabled')['onChange'] as (e: { target: { checked: boolean } }) => void)({ target: { checked: true } })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(calls.length, 1, 'a queued change must not overlap the in-flight write')
    release(true)
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(calls.length, 2, 'the queued change commits once the first settles')
    assert.ok(calls[1].ops.some(op => op.path.join('.') === 'quotaEnabled' && op.value === true))
    assert.equal(calls[1].ops.some(op => op.path.join('.') === 'enabled'), false, 'the queued write builds on the settled value')
  })
})

/** Text of the FIRST element with a given className, read from its children. */
function firstClassText(node: unknown, className: string): string {
  const expanded = expandNode(node) as FakeElement
  if (!expanded || !Array.isArray(expanded.children)) return ''
  if (expanded.props?.className === className) return textsOf(expanded).join('')
  for (const child of expanded.children) {
    const text = firstClassText(child, className)
    if (text !== '') return text
  }
  return ''
}

/** A module instance whose catalog store has been populated by `apply`. */
async function loadedWithCatalog(catalogGroups: unknown[]) {
  const loaded = loadClient()
  const { ctx, registrations } = fakeContext({ catalogGroups })
  loaded.mod.apply(ctx)
  // `apply` fires catalogStore.refresh() fire-and-forget: wait for the async
  // modelCatalog() promise chain to publish before rendering.
  await new Promise(resolve => setImmediate(resolve))
  await new Promise(resolve => setImmediate(resolve))
  return { ...loaded, registrations }
}

describe('catalog-driven model display names', () => {
  const tr: Translate = (key, params) => key + JSON.stringify(params ?? {})
  const nameGroups = [
    { id: 'zai-cn-coding-customer', models: [{ id: 'glm-5.4', name: 'GLM-5.4-512k' }] },
    { id: 'opencode-go-chat', models: [{ id: 'hy4-flash', name: 'Hy4 flash' }] },
  ]
  const selection = { provider: 'zai-cn-coding-customer', model: 'glm-5.4', reasoningEffort: 'max' }
  const dashView = {
    role: 'planner', reason: 'user', plan: null, reviewRound: 0,
    executorSteps: 0, turnSteps: 0, sessionSteps: 0, running: false,
    consecutiveFailures: 0, switches: 0, selection,
    activity: { toolCalls: 0, toolFailures: 0, reasoningBlocks: 0, byTool: {} },
    sessionActivity: { toolCalls: 0, toolFailures: 0, reasoningBlocks: 0, byTool: {} },
    sessionTodos: [], activeCard: null,
  }

  it('dock chip shows display name; title and tooltip show provider/model (A2)', async () => {
    const loaded = await loadedWithCatalog(nameGroups)
    resetFakeState()
    const dock = loaded.registrations.find(entry => entry.options.name === 'conversation.input.dock')
    const el = renderWithState(() => (dock?.Component as (props: unknown) => unknown)({
      t: tr,
      useProjection: () => dashView,
      useSession: (selector: (s: { running: boolean }) => unknown) => selector({ running: false }),
    }))
    assert.equal(firstClassText(el, 'dsh-orc-model'), 'GLM-5.4-512k · max')
    const wrap = propsOf(el, 'dsh-orc-modelWrap')[0]
    assert.equal(wrap?.title, 'zai-cn-coding-customer/glm-5.4')
    assert.equal(firstClassText(el, 'dsh-orc-modelTip'), 'zai-cn-coding-customer/glm-5.4')
  })

  it('phase card head shows display name; title shows provider/model (A3)', async () => {
    const loaded = await loadedWithCatalog(nameGroups)
    resetFakeState()
    const data = {
      seq: 1, time: 1_700_000_000_000, closeTime: null,
      role: 'planner', prev: null, reason: 'user', reviewRound: 0,
      plan: '', model: 'glm-5.4 · max', provider: 'zai-cn-coding-customer',
      closed: false, closedReason: '', closedCard: null, phase: null, phaseSteps: null,
    }
    const el = renderWithState(() => loaded.mod.__test.OrchestratorPhaseCard({ t: tr, node: { data } }))
    const modelSpan = propsOf(el, 'dsh-orc-cardModel')[0]
    assert.equal(firstClassText(el, 'dsh-orc-cardModel'), 'GLM-5.4-512k · max')
    assert.equal(modelSpan?.title, 'zai-cn-coding-customer/glm-5.4')
  })

  it('final reply card uses the same display name + title (added site)', async () => {
    const loaded = await loadedWithCatalog(nameGroups)
    resetFakeState()
    const data = {
      seq: 2, time: 1_700_000_000_000, role: 'final', reason: 'done', direct: true,
      reviewRound: 0, model: 'glm-5.4', provider: 'zai-cn-coding-customer',
      summary: 'done', phase: null, phaseSteps: null,
    }
    const el = renderWithState(() => loaded.mod.__test.FinalReplyCard({ t: tr, node: { data } }))
    const modelSpan = propsOf(el, 'dsh-orc-cardModel')[0]
    assert.equal(firstClassText(el, 'dsh-orc-cardModel'), 'GLM-5.4-512k')
    assert.equal(modelSpan?.title, 'zai-cn-coding-customer/glm-5.4')
  })

  it('falls back to the raw id when the catalog has no such model, never blank (A5)', async () => {
    const loaded = await loadedWithCatalog([{ id: 'other', models: [{ id: 'else', name: 'Else' }] }])
    resetFakeState()
    const dock = loaded.registrations.find(entry => entry.options.name === 'conversation.input.dock')
    const el = renderWithState(() => (dock?.Component as (props: unknown) => unknown)({
      t: tr,
      useProjection: () => dashView,
      useSession: (selector: (s: { running: boolean }) => unknown) => selector({ running: false }),
    }))
    const chip = propsOf(el, 'dsh-orc-model')[0]
    assert.equal(firstClassText(el, 'dsh-orc-model'), 'glm-5.4 · max')
    assert.notEqual(firstClassText(el, 'dsh-orc-model'), '')
    const wrap = propsOf(el, 'dsh-orc-modelWrap')[0]
    assert.equal(wrap?.title, 'zai-cn-coding-customer/glm-5.4')
    assert.equal(firstClassText(el, 'dsh-orc-modelTip'), 'zai-cn-coding-customer/glm-5.4')
  })

  it('refreshes the card text when the catalog arrives after first render', async () => {
    const loaded = loadClient()
    const groupsRef = { current: [] as unknown[] }
    const { ctx } = fakeContext({ catalogGroupsRef: groupsRef })
    loaded.mod.apply(ctx)
    await new Promise(resolve => setImmediate(resolve))
    await new Promise(resolve => setImmediate(resolve))
    const data = {
      seq: 3, time: 1_700_000_000_000, closeTime: null,
      role: 'planner', prev: null, reason: 'user', reviewRound: 0,
      plan: '', model: 'glm-5.4', provider: 'zai-cn-coding-customer',
      closed: false, closedReason: '', closedCard: null, phase: null, phaseSteps: null,
    }
    resetFakeState()
    const before = renderWithState(() => loaded.mod.__test.OrchestratorPhaseCard({ t: tr, node: { data } }))
    assert.equal(firstClassText(before, 'dsh-orc-cardModel'), 'glm-5.4', 'empty catalog -> raw id')

    // Drive the SAME store the card subscribed to: mutate what its loader
    // returns, then refresh. The subscribe callback updates the card's state;
    // a fresh render (same hook slots) must now show the display name.
    groupsRef.current = nameGroups
    const store = (loaded.mod.__test as { catalogStoreOf?: () => { refresh: () => Promise<void> } }).catalogStoreOf?.()
    assert.ok(store, 'catalog store exposed for subscription test')
    await store!.refresh()
    const after = renderWithState(() => loaded.mod.__test.OrchestratorPhaseCard({ t: tr, node: { data } }))
    assert.equal(firstClassText(after, 'dsh-orc-cardModel'), 'GLM-5.4-512k', 'late catalog -> display name without changing timeline state')
  })
})

describe('card copy & new-session branch actions (#10)', () => {
  const tKey: Translate = (key) => key

  it('cardCopyText returns only the card prose for answer / report / review / final cards', () => {
    const answer = { role: 'planner', plan: '', replies: [{ seq: 1, text: '## Answer body' }], model: 'glm', time: 123 }
    assert.equal(__test.cardCopyText(answer), '## Answer body')

    const report = {
      role: 'executor', replies: [{ seq: 2, text: 'internal **one**' }, { seq: 3, text: 'internal two' }],
      model: 'cheap', phase: { toolCalls: 5 },
    }
    assert.equal(__test.cardCopyText(report), 'internal **one**\n\ninternal two')

    const review = { role: 'planner', plan: '# P', replies: [{ seq: 4, text: 'review text' }], time: 4 }
    assert.equal(__test.cardCopyText(review), 'review text')

    const final = { role: 'final', kind: 'done', summary: '## Final reply\n\nDone.', model: 'glm', time: 5 }
    assert.equal(__test.cardCopyText(final), '## Final reply\n\nDone.')
    assert.equal(__test.cardCopyText({ role: 'final', kind: 'direct', summary: 'Direct answer.' }), 'Direct answer.')

    // No metrics / meta / operation chrome leaks into the copied string.
    const text = __test.cardCopyText({ ...final, summary: 'only this' })
    assert.equal(text.includes('glm'), false)
    assert.equal(text.includes('toolCalls'), false)
    assert.equal(text.includes('undefined'), false)
  })

  const setNavigator = (value: unknown) => {
    Object.defineProperty(globalThis, 'navigator', { value, configurable: true, writable: true })
  }
  it('copyToClipboard uses navigator.clipboard.writeText and reports success/failure', async () => {
    const saved = (globalThis as { navigator?: unknown }).navigator
    try {
      let written = ''
      setNavigator({ clipboard: { writeText: async (value: string) => { written = value } } })
      assert.equal(await __test.copyToClipboard('hello'), true)
      assert.equal(written, 'hello')
      setNavigator({ clipboard: { writeText: async () => { throw new Error('denied') } } })
      assert.equal(await __test.copyToClipboard('hello'), false)
      assert.equal(await __test.copyToClipboard(''), false)
    } finally {
      setNavigator(saved)
    }
  })

  it('CardActions: closed card renders both actions and branch calls forkAt(closeSeq)', () => {
    resetFakeState()
    const calls: number[] = []
    const el = __test.CardActions({
      t: tKey,
      data: { role: 'planner', replies: [{ seq: 2, text: 'answer' }] },
      closed: true,
      branchSeq: 42,
      forkAt: seq => { calls.push(seq) },
    })
    const copy = propsOf(el, 'dsh-orc-cardAction').find(p => p['data-action'] === 'copy')
    const branch = propsOf(el, 'dsh-orc-cardAction').find(p => p['data-action'] === 'branch')
    assert.ok(copy, 'copy action rendered on a closed card')
    assert.ok(branch, 'branch action rendered on a closed card')
    assert.equal(copy?.['aria-label'], 'cardCopy')
    assert.equal(branch?.['aria-label'], 'cardBranch')
    ;(branch?.onClick as () => void)()
    assert.deepEqual(calls, [42], 'branch passes the closing record seq')
  })

  it('CardActions: live card or missing forkAt hides branch; copy shows 已复制 on success', async () => {
    resetFakeState()
    const saved = (globalThis as { navigator?: unknown }).navigator
    setNavigator({ clipboard: { writeText: async () => {} } })
    try {
      const live = __test.CardActions({ t: tKey, data: { role: 'planner' }, closed: false, branchSeq: 9, forkAt: () => {} })
      const liveBranch = propsOf(live, 'dsh-orc-cardAction').find(p => p['data-action'] === 'branch')
      assert.ok(liveBranch, 'live card still shows the branch action')
      assert.equal(liveBranch?.disabled, true, 'live card branch is disabled')
      assert.equal(liveBranch?.['aria-disabled'], 'true')
      assert.equal(typeof liveBranch?.onClick, 'undefined', 'disabled branch has no click handler')

      resetFakeState()
      const noFork = __test.CardActions({ t: tKey, data: { role: 'planner' }, closed: true, branchSeq: 9 })
      assert.equal(propsOf(noFork, 'dsh-orc-cardAction').some(p => p['data-action'] === 'branch'), false, 'branch hidden without forkAt')

      resetFakeState()
      const el = __test.CardActions({ t: tKey, data: { role: 'planner', replies: [{ seq: 1, text: 'x' }] }, closed: true, branchSeq: 9 })
      const copy = propsOf(el, 'dsh-orc-cardAction').find(p => p['data-action'] === 'copy')!
      ;(copy.onClick as () => void)()
      // onClick kicks off an async clipboard write; let its promise settle.
      await new Promise(resolve => setTimeout(resolve, 0))
      const next = renderWithState(() => __test.CardActions({ t: tKey, data: { role: 'planner', replies: [{ seq: 1, text: 'x' }] }, closed: true, branchSeq: 9 }))
      const copyAfter = propsOf(next, 'dsh-orc-cardAction').find(p => p['data-action'] === 'copy')
      assert.equal(copyAfter?.['aria-label'], 'cardCopied', 'successful copy flashes the copied label')
    } finally {
      setNavigator(saved)
    }
  })

  it('phase timeline captures closeSeq on role-record close, PHASE_RECORD seal and direct done', () => {
    const pDef = __test.plannerTimelineDefinition
    const openEv = {
      type: __test.ROLE_RECORD, seq: 10, time: 1,
      data: { role: 'planner', prev: null, reason: 'user', reviewRound: 0, plan: null, notes: null, selection: null },
    }
    const state = pDef.start({}, { id: '10', role: 'start', event: openEv, location: { kind: 'session' } } as never) as Record<string, unknown>
    assert.equal(state.closeSeq, null)

    const closeEv = {
      type: __test.ROLE_RECORD, seq: 42, time: 2,
      data: { role: 'executor', prev: 'planner', reason: 'handoff', reviewRound: 0, plan: null, notes: null, selection: null, closedCard: { openSeq: 10, role: 'planner', replies: [] } },
    }
    const byRole = pDef.update({ state }, { id: '10', role: 'end', event: closeEv, location: { kind: 'session' } } as never) as Record<string, unknown>
    assert.equal(byRole.closeSeq, 42, 'role-record close carries its own seq')

    resetFakeState()
    const sealEv = {
      type: __test.PHASE_RECORD, seq: 18, time: 3,
      data: { openSeq: 10, card: { openSeq: 10, role: 'planner', replies: [{ seq: 12, text: 'a' }] } },
    }
    const bySeal = pDef.update({ state }, { id: '10', role: 'end', event: sealEv, location: { kind: 'session' } } as never) as Record<string, unknown>
    assert.equal(bySeal.closeSeq, 18, 'PHASE_RECORD seal carries its own seq')

    const directEv = {
      type: __test.ROLE_RECORD, seq: 25, time: 4,
      data: { role: 'planner', prev: 'planner', reason: 'done', direct: true, reviewRound: 0, plan: null, notes: null, selection: null, summary: 'x', closedCard: { openSeq: 10, role: 'planner', replies: [] } },
    }
    const byDirect = pDef.update({ state }, { id: '10', role: 'end', event: directEv, location: { kind: 'session' } } as never) as Record<string, unknown>
    assert.equal(byDirect.closeSeq, 25, 'direct done carries its own seq')
  })

  it('phase and final cards render the action row with the right branch boundary', () => {
    resetFakeState()
    const closedPhase = {
      seq: 10, time: 1, closeTime: 2, closeSeq: 42,
      role: 'planner', prev: 'executor', reason: 'review', reviewRound: 1,
      plan: '# P', closed: true, closedReason: 'review',
      closedCard: { openSeq: 10, role: 'planner', startedAt: 1, latestTool: null, asks: [], todos: [], replies: [{ seq: 15, text: 'review body' }] },
      phase: { toolCalls: 1, toolFailures: 0, reasoningBlocks: 0 }, phaseSteps: 0,
    }
    const calls: number[] = []
    const phaseEl = __test.OrchestratorPhaseCard({ t: tKey, node: { data: closedPhase }, forkAt: seq => { calls.push(seq) } })
    const branch = propsOf(phaseEl, 'dsh-orc-cardAction').find(p => p['data-action'] === 'branch')
    assert.ok(branch, 'closed phase card renders branch')
    ;(branch?.onClick as () => void)()
    assert.deepEqual(calls, [42], 'phase branch uses closeSeq, not the open seq')

    resetFakeState()
    const finalData = { seq: 75, time: 5, role: 'final', kind: 'done', reason: 'done', summary: 'final body', model: 'glm' }
    const finalCalls: number[] = []
    const finalEl = __test.FinalReplyCard({ t: tKey, node: { data: finalData }, forkAt: seq => { finalCalls.push(seq) } })
    const finalBranch = propsOf(finalEl, 'dsh-orc-cardAction').find(p => p['data-action'] === 'branch')
    assert.ok(finalBranch, 'final card renders branch')
    ;(finalBranch?.onClick as () => void)()
    assert.deepEqual(finalCalls, [75], 'final branch uses the done record seq')

    resetFakeState()
    const live = { ...closedPhase, closed: false, closeTime: null, closeSeq: null, closedReason: '', closedCard: null }
    const liveEl = __test.OrchestratorPhaseCard({
      t: tKey, node: { data: live }, useProjection: () => ({ activeCard: { openSeq: 10, role: 'planner', replies: [{ seq: 3, text: 'x' }] } }), forkAt: () => {},
    })
    const liveBranch = propsOf(liveEl, 'dsh-orc-cardAction').find(p => p['data-action'] === 'branch')
    assert.ok(liveBranch, 'live phase card shows a branch action')
    assert.equal(liveBranch?.disabled, true, 'live phase card branch is disabled')
  })

  it('copy action is disabled when the card has no prose (avoids a false failure flash)', () => {
    resetFakeState()
    const el = __test.CardActions({ t: tKey, data: { role: 'planner', replies: [] }, closed: true, branchSeq: 9, forkAt: () => {} })
    const copy = propsOf(el, 'dsh-orc-cardAction').find(p => p['data-action'] === 'copy')
    assert.equal(copy?.disabled, true, 'empty card disables copy')
  })

  it('both dictionaries carry the new card action keys', () => {
    for (const locale of ['zh', 'en']) {
      for (const key of ['cardCopy', 'cardCopied', 'cardCopyFailed', 'cardBranch', 'cardBranchLive', 'cardCopyTitle', 'cardBranchTitle']) {
        assert.ok(__test.dictionaries[locale]?.[key], `${locale}.${key}`)
      }
    }
  })
})

describe('dsh 0.3.0-rc.1 remote.models.catalog integration', () => {
  const flushCatalog = async () => {
    await new Promise(resolve => setImmediate(resolve))
    await new Promise(resolve => setImmediate(resolve))
  }

  const collectByType = (node: unknown, type: unknown): FakeElement[] => {
    if (node === null || node === undefined || typeof node !== 'object') return []
    if (Array.isArray(node)) return node.flatMap(child => collectByType(child, type))
    const el = node as FakeElement
    return [
      ...(el.type === type ? [el] : []),
      ...(Array.isArray(el.children) ? el.children.flatMap(child => collectByType(child, type)) : []),
    ]
  }

  it('populates catalogStore and RoleSection provider options from remote.models.catalog without remote.session.modelCatalog', async () => {
    const loaded = loadClient()
    const groups = [
      { id: 'zai-cn-coding-customer', name: 'Z.AI Coding', models: [{ id: 'glm-5.4', name: 'GLM-5.4' }] },
      { id: 'deepseek', name: 'DeepSeek', models: [{ id: 'deepseek-reasoner', name: 'DeepSeek Reasoner' }] },
    ]
    const { ctx } = fakeContext({ catalogGroups: groups, catalogSource: 'models' })
    loaded.mod.apply(ctx)
    await flushCatalog()

    const store = loaded.mod.__test.catalogStoreOf?.()
    assert.ok(store, 'catalogStore must be initialized')
    const snap = store!.snapshot() as { status: string, groups: unknown[], error: unknown }
    assert.equal(snap.status, 'ready')
    assert.equal(snap.error, null)
    assert.deepEqual(snap.groups, groups)

    resetFakeState()
    const section = loaded.mod.__test.RoleSection?.({
      role: 'planner',
      t,
      values: { planner: route('', ''), executor: route('', '') },
      groups: snap.groups,
      catalogStatus: snap.status,
      disabled: false,
      onRoute: () => {},
      error: null,
    })
    const selects = collectByType(section, 'select')
    const providerSelect = selects.find(el => el.props?.['data-field'] === 'planner.provider')
    assert.ok(providerSelect, 'planner.provider select renders')
    const options = collectByType(providerSelect, 'option')
    const values = options.map(opt => opt.props?.value)
    assert.deepEqual(values, ['', 'zai-cn-coding-customer', 'deepseek'])
  })

  it('falls back to legacy remote.session.modelCatalog when remote.models is absent', async () => {
    const loaded = loadClient()
    const groups = [{ id: 'legacy-provider', name: 'Legacy', models: [{ id: 'm1', name: 'M1' }] }]
    const { ctx } = fakeContext({ catalogGroups: groups, catalogSource: 'session' })
    loaded.mod.apply(ctx)
    await flushCatalog()

    const snap = loaded.mod.__test.catalogStoreOf?.().snapshot() as { status: string, groups: unknown[] }
    assert.equal(snap.status, 'ready')
    assert.deepEqual(snap.groups, groups)
  })

  it('transitions to error with empty groups when neither catalog endpoint is available', async () => {
    const loaded = loadClient()
    const { ctx } = fakeContext({ catalogSource: 'none' })
    loaded.mod.apply(ctx)
    await flushCatalog()

    const snap = loaded.mod.__test.catalogStoreOf?.().snapshot() as { status: string, groups: unknown[], error: string | null }
    assert.equal(snap.status, 'error')
    assert.deepEqual(snap.groups, [])
    assert.ok(snap.error)
  })
})
