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
    BUNDLE_KEY: string
    VIRTUAL: string
    DOCK_CSS: string
    PANEL_CSS: string
    ensureDockCss: () => void
    resolveTimelinePanelEntry: (host: unknown) => { options?: { key?: string }, component?: unknown, store?: unknown, inject?: unknown, locale?: string } | null
    EmbeddedTimelinePanel: (props: Record<string, unknown>) => unknown
    normalize: (value: unknown) => Draft
    showInSidebarOf: (value: unknown) => boolean
    sidebarVisibleFromForm: (form: unknown) => boolean
    timelineAutoOpenSidebarOf: (value: unknown) => boolean
    installTimelineSidebarAutoOpenGuard: (deps: {
      sidebar: {
        mounted: { getSnapshot: () => string | undefined, subscribe: (fn: () => void) => () => void }
        openTabIn: (sessionId: string, kind: string, options?: unknown) => unknown
        isExpanded?: () => boolean
        active?: () => { kind?: string } | undefined
      }
      sessions: {
        binding: (sessionId: string) => {
          session: {
            projections: {
              faceOf: (key: string) => { getSnapshot: () => unknown, subscribe: (fn: () => void) => () => void } | undefined
            }
          }
        } | undefined
      }
      getOrchestratorForm?: () => { getSnapshot: () => { status: string, value?: Record<string, unknown> } } | undefined
      getTimelineForm?: () => { getSnapshot: () => { status: string, value?: Record<string, unknown> }, subscribe: (fn: () => void) => () => void } | undefined
      getCatalogDefault?: () => { provider?: string, model?: string } | null
      matchMediaFn?: (query: string) => { matches: boolean }
    }) => { dispose: () => void, resync: () => void }
    hostTimelineStateOf?: (toolCatalogReply: unknown, host?: unknown) => 'on' | 'off' | 'unknown'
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
    EXTRA_TOOL_NAME_RE?: RegExp
    EXTRA_TOOL_SPLIT?: RegExp
    DANGEROUS_PLANNER_TOOLS?: Set<string>
    extraToolsOf?: (values: unknown) => string[]
    parseExtraToolsText?: (text: string) => string[]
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
    responseTextOf: (row: unknown) => string
    liveResponseTextOf: (cardEl: unknown) => string
    sameReplyPreview: (left: unknown, right: unknown) => boolean
    inspectorStore: {
      snapshot: () => { open: boolean, tab: string }
      subscribe: (fn: () => void) => () => void
      open: (tab?: string) => void
      close: () => void
      setTab: (tab: string) => void
      reset: () => void
    }
    CARD_FOLD_KEY: string
    CARD_FOLD_KEYS: Set<string>
    cardFoldStore: {
      get: (key: string) => boolean | undefined
      snapshot: () => Record<string, boolean>
      subscribe: (fn: (change: { key: string, open: boolean, fromSeq: number | null }) => void) => () => void
      set: (key: string, open: boolean, fromSeq?: number | null) => void
      reset: () => void
    }
    OrchestratorInspector: (props: Record<string, unknown>) => unknown
    phaseLogOf: (raw: unknown) => Array<{ openSeq: number, role: string, replies: Array<{ seq: number, text: string }>, live: boolean }>
    inspectorReplyCountOf: (raw: unknown) => number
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
    OrchestratorPhaseCard: (props: { t: Translate, node: { data: unknown }, useProjection?: (name: string) => unknown, useSession?: (selector: (s: Record<string, unknown>) => unknown) => unknown, forkAt?: (seq: number) => void }) => unknown
    FinalReplyCard: (props: { t: Translate, node: { data: unknown }, forkAt?: (seq: number) => void }) => unknown
    CardMarkdown: (props: { t: Translate, text: unknown, variant?: string }) => unknown
    cardCopyText: (data: unknown) => string
    copyToClipboard: (text: string) => Promise<boolean>
    CardActions: (props: { t: Translate, data: unknown, closed: boolean, branchSeq?: number, forkAt?: (seq: number) => void, onInspect?: () => void, inspectLabel?: string }) => unknown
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
    TOOL_CATALOG_RPC_METHOD?: string
    TOOL_CATALOG_TTL_MS?: number
    SUGGEST_LIMIT?: number
    trailingTokenOf?: (text: string) => string
    boundedEditDistance?: (a: string, b: string, max: number) => number
    matchToolCandidates?: (tools: ToolCatalogEntry[], query: string, opts: { added: ReadonlySet<string>, limit: number }) => {
      rows: Array<ToolCatalogEntry & { added: boolean, tier: 0 | 1 | 2 | 3 }>
      didYouMean: string | null
    }
    applyToolPick?: (text: string, name: string) => string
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
interface ToolCatalogEntry {
  name: string
  description: string
  builtin: boolean
  denied: boolean
  used: number
}
interface Draft {
  enabled: boolean
  workspaceScoped?: boolean
  showInSidebar?: boolean
  timelineAutoOpenSidebar?: boolean
  planner: Route
  executor: Route
  combos?: Record<string, { planner: Route, executor: Route }>
  executorStepCap: number
  toolFailThreshold: number
  maxReviewRounds: number
  parallelEnabled?: boolean
  maxParallelTasks?: number
  taskTimeoutMs?: number
  parallelFailurePolicy?: 'continue' | 'fail-fast'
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
  plannerExtraTools: string[]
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
  for (const effect of currentFakeEffects) {
    effect?.cleanup?.()
  }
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
function loadClient(opts: {
  MarkdownText?: unknown
  localStorage?: { getItem: (k: string) => string | null, setItem: (k: string, v: string) => void, removeItem: (k: string) => void }
} = {}): { mod: Mod, id: string } {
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
      const state = currentFakeState
      const idx = fakeStateCursor
      fakeStateCursor += 1
      if (!(idx in state)) {
        state[idx] = typeof initial === 'function' ? (initial as () => unknown)() : initial
      }
      const setState = (next: unknown) => {
        state[idx] = typeof next === 'function'
          ? (next as (prev: unknown) => unknown)(state[idx])
          : next
      }
      return [state[idx], setState]
    },
  }
  const fakeWindow: Record<string, unknown> = {
    __ModuleLoader__: {
      load: (entry: { id: string, factory: (require: (id: string) => unknown) => Mod }) => { captured = entry },
    },
  }
  if (opts.localStorage !== undefined) fakeWindow.localStorage = opts.localStorage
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
function fakeContext(services: { configForms?: { get: (entryId: string) => unknown }, uiConversation?: boolean, catalogGroups?: unknown[], catalogGroupsRef?: { current: unknown[] }, catalogDefault?: unknown, catalogSource?: 'models' | 'session' | 'none', localeRef?: { current: string }, quotaResult?: unknown, toolCatalogResult?: unknown, decisionStatsResult?: unknown, upgradeResult?: { ok: boolean, value?: unknown }, upgradeRunResult?: { ok: boolean, value?: unknown, error?: { code?: string, message?: string, details?: unknown } } } = {}) {
  const registrations: { options: Record<string, unknown>, Component: unknown }[] = []
  const injects: string[] = []
  const locales: string[] = []
  const events: string[] = []
  const registeredDefinitions: unknown[] = []
  const selectModelCalls: Record<string, unknown>[] = []
  const quotaCalls: Array<{ route: string; force?: boolean }> = []
  const statsCalls: Array<{ method: string }> = []
  const catalogCalls: Array<{ method: string; payload: unknown }> = []
  const upgradeCalls: Array<{ action: string; target?: string; locale?: string }> = []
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
            const result = typeof services.decisionStatsResult === 'function' ? (services.decisionStatsResult as () => unknown)() : services.decisionStatsResult
            if (result instanceof Error) throw result
            return result ?? { ok: true, value: { sites: {}, window: { events: 0 } } }
          }
          if (path === 'dsh-orchestrator/tool-catalog') {
            catalogCalls.push({ method: path, payload })
            const result = typeof services.toolCatalogResult === 'function' ? (services.toolCatalogResult as () => unknown)() : services.toolCatalogResult
            if (result instanceof Error) throw result
            return result ?? { ok: true, value: { source: 'live', tools: [], sessions: 0 } }
          }
          if (path === 'dsh-orchestrator/upgrade') {
            const call: { action: string; target?: string; locale?: string } = {
              action: String(payload?.action),
              target: typeof payload?.target === 'string' ? payload.target : undefined,
            }
            if (typeof payload?.locale === 'string') call.locale = payload.locale
            upgradeCalls.push(call)
            if (payload?.action === 'run') return services.upgradeRunResult ?? { ok: true, value: { version: '0.7.3', application: 'restart-required' } }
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
      getLocale: () => ({ active: services.localeRef?.current ?? 'zh', locales: [], revision: 0 }),
      getSnapshot: () => ({ active: services.localeRef?.current ?? 'zh', locales: [], revision: 0 }),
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
  return { ctx, registrations, injects, locales, events, registeredDefinitions, selectModelCalls, quotaCalls, catalogCalls, statsCalls, upgradeCalls }
}

const route = (provider: string, model: string, effort = ''): Route => ({ provider, model, effort })
const draft = (over: Partial<Draft> = {}): Draft => ({
  enabled: true,
  workspaceScoped: true,
  showInSidebar: true,
  timelineAutoOpenSidebar: false,
  planner: route('p', 'strong'),
  executor: route('p', 'cheap', 'low'),
  combos: {},
  executorStepCap: 0,
  toolFailThreshold: 2,
  maxReviewRounds: 10,
  parallelEnabled: true,
  maxParallelTasks: 3,
  taskTimeoutMs: 1200000,
  parallelFailurePolicy: 'continue',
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
  plannerExtraTools: [],
  ...over,
})

const { mod, id } = loadClient()
const { __test } = mod

describe('client bundle contract', () => {
  it('loads under the package name so the loader attaches it to the bundle row', () => {
    assert.equal(id, '@aiwayds/dsh-orchestrator')
    // connection is read via ctx.get, not injected, so surfaces without it still load the bundle.
    assert.deepEqual(mod.inject, ['slots', 'locale', 'remote', 'remote:models', 'remote:session', 'uiConversation'])
  })

  it('registers the row configuration page, sidebar, dock, and all transcript card renderers', () => {
    const { ctx, registrations, locales } = fakeContext()
    mod.apply(ctx)
    assert.deepEqual(locales, ['dshOrchestrator'])
    assert.equal(registrations.length, 10)
    assert.equal(registrations[0]?.options.name, 'plugins.row.config')
    assert.equal(registrations[0]?.options.key, ROW_KEY)
    assert.equal(registrations[0]?.options.key, `${'@aiwayds/dsh-orchestrator'}#${'dsh-orchestrator'}`)
    assert.equal(registrations[0]?.options.locale, 'dshOrchestrator')
    assert.equal(typeof registrations[0]?.Component, 'function')
    const bundle = registrations.find(entry => entry.options.name === 'plugins.bundle.config')
    assert.ok(bundle, 'plugins.bundle.config must be registered')
    assert.equal(bundle?.options.key, '@aiwayds/dsh-orchestrator')
    assert.equal(bundle?.options.key, __test.BUNDLE_KEY)
    assert.equal(bundle?.options.locale, 'dshOrchestrator')
    assert.equal(typeof bundle?.Component, 'function')
    const bundleInject = (bundle?.options.inject as () => Record<string, unknown>)()
    assert.equal(bundleInject.embedded, true)
    assert.equal(bundleInject.orchestratorForm, undefined)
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
      showInSidebar: true,
      timelineReportStyle: true,
      timelineAutoOpenSidebar: false,
      planner: route('', ''),
      executor: route('', ''),
      combos: {},
      executorStepCap: 0,
      toolFailThreshold: 2,
      maxReviewRounds: 10,
      parallelEnabled: true,
      maxParallelTasks: 3,
      taskTimeoutMs: 1200000,
      parallelFailurePolicy: 'continue',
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
      plannerExtraTools: [],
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

  it('parseExtraToolsText and extraToolsOf split delimiters, preserve case, and deduplicate', () => {
    assert.deepEqual(
      __test.parseExtraToolsText?.('webfetch, compress, decompress，search_context、acp_status; mcp__jev__check\nread'),
      ['webfetch', 'compress', 'decompress', 'search_context', 'acp_status', 'mcp__jev__check', 'read'],
    )
    assert.deepEqual(__test.parseExtraToolsText?.('WebFetch  webfetch\tWebFetch'), ['WebFetch', 'webfetch'])
    assert.deepEqual(__test.parseExtraToolsText?.('   ,，、;；\n '), [])
    assert.deepEqual(__test.parseExtraToolsText?.(''), [])
    assert.deepEqual(__test.extraToolsOf?.({ plannerExtraTools: [' webfetch ', '', 'webfetch', 42, 'Compress'] }), ['webfetch', 'Compress'])
    assert.deepEqual(__test.extraToolsOf?.({ plannerExtraTools: 'webfetch' }), [])
    assert.deepEqual(__test.extraToolsOf?.(undefined), [])
    assert.deepEqual(__test.normalize({ plannerExtraTools: ['webfetch', 'compress'] }).plannerExtraTools, ['webfetch', 'compress'])
    assert.deepEqual(__test.normalize({ plannerExtraTools: ['webfetch', 'webfetch'] }).plannerExtraTools, ['webfetch'])
    assert.deepEqual(__test.normalize({ plannerExtraTools: [1, null] }).plannerExtraTools, [])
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

  it('defaults showInSidebar to true and flips only on explicit false', () => {
    assert.equal(__test.showInSidebarOf(undefined), true)
    assert.equal(__test.normalize({}).showInSidebar, true)
    assert.equal(__test.normalize({ showInSidebar: true }).showInSidebar, true)
    assert.equal(__test.normalize({ showInSidebar: false }).showInSidebar, false)
    assert.equal(__test.normalize({ showInSidebar: 'false' }).showInSidebar, true)
    assert.deepEqual(__test.diffOps(draft({ showInSidebar: true }), draft({ showInSidebar: false })), [
      { op: 'set', path: ['showInSidebar'], value: false },
    ])
  })

  it('defaults timelineAutoOpenSidebar to false, diffs, stays global-only, and ignores non-boolean values', () => {
    assert.equal(__test.timelineAutoOpenSidebarOf(undefined), false)
    assert.equal(__test.normalize({}).timelineAutoOpenSidebar, false)
    assert.equal(__test.normalize({ timelineAutoOpenSidebar: true }).timelineAutoOpenSidebar, true)
    assert.equal(__test.normalize({ timelineAutoOpenSidebar: false }).timelineAutoOpenSidebar, false)
    assert.equal(__test.normalize({ timelineAutoOpenSidebar: 'true' }).timelineAutoOpenSidebar, false)
    assert.deepEqual(__test.diffOps(draft({ timelineAutoOpenSidebar: false }), draft({ timelineAutoOpenSidebar: true })), [
      { op: 'set', path: ['timelineAutoOpenSidebar'], value: true },
    ])
    assert.equal(__test.applied(draft({ timelineAutoOpenSidebar: false }), { timelineAutoOpenSidebar: true }).timelineAutoOpenSidebar, false)
    assert.equal(__test.applied(draft({ timelineAutoOpenSidebar: true }), { timelineAutoOpenSidebar: false }).timelineAutoOpenSidebar, true)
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

  it('emits set for plannerExtraTools changes and empty ops when unchanged', () => {
    assert.deepEqual(__test.diffOps(draft(), draft()), [])
    assert.deepEqual(__test.diffOps(draft(), draft({ plannerExtraTools: ['webfetch', 'compress'] })), [
      { op: 'set', path: ['plannerExtraTools'], value: ['webfetch', 'compress'] },
    ])
    assert.deepEqual(__test.diffOps(draft({ plannerExtraTools: ['webfetch'] }), draft({ plannerExtraTools: [] })), [
      { op: 'set', path: ['plannerExtraTools'], value: [] },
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

  it('validate rejects invalid tool names in plannerExtraTools and maps error to plannerExtraTools', () => {
    assert.deepEqual(__test.validate(draft({ plannerExtraTools: ['webfetch', 'compress', 'billion-context:compress'] }), t), [])
    assert.deepEqual(__test.validate(draft({ plannerExtraTools: ['webfetch', 'bad name'] }), t), [
      'plannerExtraToolsLabel: errExtraToolName',
    ])
    assert.match(__test.validate(draft({ plannerExtraTools: ['<script>'] }), t)[0] ?? '', /^plannerExtraToolsLabel: errExtraToolName/)
    const fields = __test.errorsToFields(['plannerExtraToolsLabel: errExtraToolName'], t)
    assert.deepEqual(fields, { plannerExtraTools: 'errExtraToolName' })
    const re = __test.EXTRA_TOOL_NAME_RE
    assert.ok(re)
    for (const ok of ['webfetch', 'WebFetch', 'mcp__jev__check', 'my.plugin/read', 'billion-context:compress']) {
      assert.match(ok, re!, `valid name ${ok}`)
    }
    for (const bad of ['', ' bad', 'bad name', '<tool>', '-bad', 'x'.repeat(129)]) {
      assert.doesNotMatch(bad, re!, `invalid name ${bad}`)
    }
    assert.ok(__test.DANGEROUS_PLANNER_TOOLS?.has('bash'))
    assert.ok(__test.DANGEROUS_PLANNER_TOOLS?.has('write'))
  })

  it('client name regex matches policy.ts and the dangerous list matches PLANNER_DENIED_GROUPS', () => {
    const clientSource = readFileSync(new URL('../../client/index.js', import.meta.url), 'utf8')
    const policySource = readFileSync(new URL('../../src/policy.ts', import.meta.url), 'utf8')
    const clientRegex = /const EXTRA_TOOL_NAME_RE\s*=\s*(\/[^\n]+\/)/.exec(clientSource)?.[1]
    const policyRegex = /export const PLANNER_EXTRA_TOOL_RE\s*=\s*(\/[^\n]+\/)/.exec(policySource)?.[1]
    assert.ok(clientRegex, 'EXTRA_TOOL_NAME_RE literal found in client/index.js')
    assert.ok(policyRegex, 'PLANNER_EXTRA_TOOL_RE literal found in src/policy.ts')
    assert.equal(clientRegex, policyRegex, 'client and server tool-name regex literals stay in sync')

    const block = /export const PLANNER_DENIED_GROUPS[\s\S]*?=\s*\[([\s\S]*?)\n\]/.exec(policySource)?.[1]
    assert.ok(block, 'PLANNER_DENIED_GROUPS block found in src/policy.ts')
    const denied = new Set<string>()
    for (const group of block.matchAll(/tools:\s*\[([^\]]*)\]/g)) {
      for (const name of group[1]!.matchAll(/'([^']+)'/g)) denied.add(name[1]!)
    }
    assert.ok(denied.size > 0, 'parsed denied tools from policy.ts')
    const dangerous = __test.DANGEROUS_PLANNER_TOOLS
    assert.ok(dangerous)
    for (const added of [
      'cron_create', 'cron_delete', 'cron_report', 'schedule_create', 'schedule_edit', 'job_kill',
      'team_task_create', 'team_task_update', 'interrupt_agent',
      'office_render', 'office_convert', 'office_recalculate',
      'terminal_read', 'terminal_close', 'terminal_signal', 'terminal_list',
    ]) {
      assert.ok(dangerous.has(added), `dangerous list includes ${added}`)
    }
    for (const name of denied) assert.ok(dangerous.has(name), `dangerous list includes policy-denied ${name}`)
    assert.deepEqual([...dangerous].sort(), [...denied].sort(), 'dangerous list and PLANNER_DENIED_GROUPS cannot drift apart')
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

describe('plannerExtraTools tool catalog matching', () => {
  const entry = (name: string, over: Partial<ToolCatalogEntry> = {}): ToolCatalogEntry => ({
    name,
    description: '',
    builtin: false,
    denied: false,
    used: 0,
    ...over,
  })

  it('trailingTokenOf returns the text after the last EXTRA_TOOL_SPLIT separator', () => {
    assert.equal(__test.trailingTokenOf?.('webfetch'), 'webfetch')
    assert.equal(__test.trailingTokenOf?.('compress, webf'), 'webf')
    assert.equal(__test.trailingTokenOf?.('compress,  webf'), 'webf')
    assert.equal(__test.trailingTokenOf?.('compress, '), '')
    assert.equal(__test.trailingTokenOf?.('a、b；c'), 'c')
    assert.equal(__test.trailingTokenOf?.('a\nb'), 'b')
    assert.equal(__test.trailingTokenOf?.(''), '')
  })

  it('boundedEditDistance handles transpositions and bails at the bound', () => {
    assert.equal(__test.boundedEditDistance?.('abc', 'abc', 0), 0)
    assert.equal(__test.boundedEditDistance?.('abc', 'acb', 1), 1, 'adjacent transposition costs 1')
    assert.equal(__test.boundedEditDistance?.('comrpess', 'compress', 1), 1, 'transposition inside a word')
    assert.equal(__test.boundedEditDistance?.('cmpress', 'compress', 1), 1, 'single insertion')
    assert.equal(__test.boundedEditDistance?.('abcd', 'badc', 1), 2, 'exceeding the bound returns max + 1')
    assert.equal(__test.boundedEditDistance?.('kitten', 'sitting', 2), 3, 'distance above max is reported as max + 1')
    assert.equal(__test.boundedEditDistance?.('web_fetech', 'web_fetch', 2), 1)
  })

  it('matchToolCandidates ranks exact over prefix over substring over subsequence and caps at the limit', () => {
    const catalog = [
      entry('read'),
      entry('reader'),
      entry('unread'),
      entry('r_e_a_d'),
      entry('something_else'),
    ]
    const result = __test.matchToolCandidates?.(catalog, 'read', { added: new Set(), limit: 8 })
    assert.deepEqual(result?.rows.map(row => row.name), ['read', 'reader', 'unread', 'r_e_a_d'])
    assert.deepEqual(result?.rows.map(row => row.tier), [0, 1, 2, 3])
    assert.equal(result?.didYouMean, null)
    assert.deepEqual(
      __test.matchToolCandidates?.(catalog, 'READ', { added: new Set(), limit: 8 })?.rows.map(row => row.name),
      ['read', 'reader', 'unread', 'r_e_a_d'],
      'matching is case-insensitive',
    )
    const many = Array.from({ length: 10 }, (_, i) => entry(`read_${String(i).padStart(2, '0')}`))
    const capped = __test.matchToolCandidates?.(many, 'read', { added: new Set(), limit: 3 })
    assert.equal(capped?.rows.length, 3)
    assert.ok(capped?.rows.every(row => row.tier === 1))
  })

  it('matchToolCandidates maps webfetch to web_fetch by subsequence matching (issue #39)', () => {
    const catalog = [
      entry('web_fetch', { builtin: true }),
      entry('compress'),
      entry('search_context'),
    ]
    const result = __test.matchToolCandidates?.(catalog, 'webfetch', { added: new Set(), limit: 8 })
    assert.deepEqual(result?.rows.map(row => row.name), ['web_fetch'])
    assert.equal(result?.rows[0]?.tier, 3)
    assert.equal(result?.didYouMean, null)
  })

  it('matchToolCandidates offers a single did-you-mean for a typo only when no tier matched', () => {
    const catalog = [entry('compress'), entry('search_context'), entry('read')]
    const typo = __test.matchToolCandidates?.(catalog, 'comrpess', { added: new Set(), limit: 8 })
    assert.deepEqual(typo?.rows, [])
    assert.equal(typo?.didYouMean, 'compress')
    const prefix = __test.matchToolCandidates?.(catalog, 'comp', { added: new Set(), limit: 8 })
    assert.ok((prefix?.rows.length ?? 0) > 0)
    assert.equal(prefix?.didYouMean, null, 'no did-you-mean while other tiers matched')
    const shortThreshold = __test.matchToolCandidates?.(catalog, 'raedxx', { added: new Set(), limit: 8 })
    assert.deepEqual(shortThreshold?.rows, [])
    assert.equal(shortThreshold?.didYouMean, null, 'names shorter than 8 use threshold 1')
    const longThreshold = __test.matchToolCandidates?.([entry('search_context')], 'saerch_contetx', { added: new Set(), limit: 8 })
    assert.equal(longThreshold?.didYouMean, 'search_context', 'names of 8+ chars allow distance 2')
  })

  it('matchToolCandidates orders a tier by used count then name and moves already-added names last', () => {
    const catalog = [
      entry('read_zz', { used: 0 }),
      entry('read_b', { used: 3 }),
      entry('read_a', { used: 3 }),
      entry('read_aa', { used: 0 }),
    ]
    const ranked = __test.matchToolCandidates?.(catalog, 'read', { added: new Set(), limit: 8 })
    assert.deepEqual(ranked?.rows.map(row => row.name), ['read_a', 'read_b', 'read_aa', 'read_zz'])
    const withAdded = __test.matchToolCandidates?.(catalog, 'read', { added: new Set(['read_b']), limit: 8 })
    assert.deepEqual(withAdded?.rows.map(row => row.name), ['read_a', 'read_aa', 'read_zz', 'read_b'])
    assert.equal(withAdded?.rows.find(row => row.name === 'read_b')?.added, true)
  })

  it('applyToolPick replaces the trailing token, keeps the typed separators, and appends a comma', () => {
    assert.equal(__test.applyToolPick?.('webf', 'web_fetch'), 'web_fetch, ')
    assert.equal(__test.applyToolPick?.('compress, webf', 'web_fetch'), 'compress, web_fetch, ')
    assert.equal(__test.applyToolPick?.('compress、web', 'web_fetch'), 'compress、web_fetch, ')
    assert.equal(__test.applyToolPick?.('', 'compress'), 'compress, ')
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
    assert.deepEqual([...new Set(injects)].sort(), ['conversation.chat.node', 'conversation.input.dock', 'conversation.input.model.options', 'main', 'plugins.bundle.config', 'plugins.row.config', 'sidebar.panellist'])
    assert.equal(panel?.options.key, 'orchestrator')
    assert.equal(entry?.options.id, 'orchestrator')
    assert.equal(typeof entry?.Component, 'function')
    const label = entry?.options.label as () => string
    assert.equal(label(), 'panelLabel')
    assert.equal(injected().orchestratorForm, undefined)
  })

  it('mounts and unmounts sidebar.panellist reactively on showInSidebar while keeping main registered', () => {
    const makeTrackedCtx = (configForms?: { get: (entryId: string) => unknown }) => {
      const base = fakeContext({ configForms })
      let sidebarInjects = 0
      let sidebarDisposes = 0
      let activeSidebar = 0
      const injectCallbacks = new Map<string, (scope: Record<string, unknown>) => void>()
      const ctx = {
        ...base.ctx,
        inject: (names: string[], cb: (scope: Record<string, unknown>) => void) => {
          for (const name of names) injectCallbacks.set(name, cb)
        },
        slots: {
          ...base.ctx.slots,
          inject: (name: string, callback: () => unknown) => {
            const dispose = base.ctx.slots.inject(name, callback)
            if (name === 'sidebar.panellist') {
              sidebarInjects += 1
              activeSidebar += 1
              return () => {
                sidebarDisposes += 1
                activeSidebar -= 1
                dispose()
              }
            }
            return dispose
          },
        },
      }
      return {
        ctx,
        registrations: base.registrations,
        injectCallbacks,
        counts: () => ({ sidebarInjects, sidebarDisposes, activeSidebar }),
      }
    }

    // Fail-open when configForms is absent or loading/error
    const loadingForm = quotaForm({ showInSidebar: false }, 'loading')
    const trackedLoading = makeTrackedCtx(loadingForm)
    mod.apply(trackedLoading.ctx)
    assert.equal(trackedLoading.counts().activeSidebar, 1, 'loading state fails open to visible')
    assert.ok(trackedLoading.registrations.some(entry => entry.options.name === 'main'))

    const errorForm = quotaForm({ showInSidebar: false }, 'error')
    const trackedError = makeTrackedCtx(errorForm)
    mod.apply(trackedError.ctx)
    assert.equal(trackedError.counts().activeSidebar, 1, 'error state fails open to visible')

    // Reactive hide -> show on ready form
    const form = quotaForm({ showInSidebar: true }, 'ready')
    const tracked = makeTrackedCtx(form)
    mod.apply(tracked.ctx)
    assert.equal(tracked.counts().activeSidebar, 1)
    assert.ok(tracked.registrations.some(entry => entry.options.name === 'main'))

    form.set({ showInSidebar: false })
    assert.equal(tracked.counts().activeSidebar, 0, 'sidebar unmounts immediately on false')
    assert.equal(tracked.counts().sidebarDisposes, 1)
    assert.ok(tracked.registrations.some(entry => entry.options.name === 'main'), 'main stays registered')

    form.set({ showInSidebar: true })
    assert.equal(tracked.counts().activeSidebar, 1, 'sidebar remounts immediately on true')
    assert.equal(tracked.counts().sidebarInjects, 2)

    // Late configForms activation via ctx.inject(['configForms'], ...)
    const lateForm = quotaForm({ showInSidebar: false }, 'ready')
    const trackedLate = makeTrackedCtx(undefined)
    mod.apply(trackedLate.ctx)
    assert.equal(trackedLate.counts().activeSidebar, 1, 'absent configForms fails open')
    const cb = trackedLate.injectCallbacks.get('configForms')
    assert.ok(cb, 'registers late configForms injector')
    cb!({ configForms: lateForm })
    assert.equal(trackedLate.counts().activeSidebar, 0, 'late configForms with false unmounts sidebar')
    lateForm.set({ showInSidebar: true })
    assert.equal(trackedLate.counts().activeSidebar, 1, 'late configForms flip to true remounts sidebar')
  })

  it('renders plugins.bundle.config cleanly when props.form is undefined and toggles showInSidebar via form.mutate', async () => {
    const calls: Array<{ ops: unknown[], revision?: unknown }> = []
    const form = {
      getSnapshot: () => ({ status: 'ready', value: { enabled: false, showInSidebar: true, workspaceScoped: true }, revision: 7, writable: true }),
      subscribe: () => () => {},
      mutate: async (ops: unknown[], revision?: unknown) => { calls.push({ ops, revision }); return true },
    }
    const { ctx, registrations } = fakeContext({ configForms: { get: () => form } })
    mod.apply(ctx)
    const bundle = registrations.find(entry => entry.options.name === 'plugins.bundle.config')
    assert.ok(bundle)
    const injected = (bundle?.options.inject as () => Record<string, unknown>)()
    resetFakeState()
    const el = renderWithState(() => (bundle?.Component as (p: unknown) => unknown)({
      t,
      view: 'page',
      form: undefined,
      ...injected,
    }))
    const expanded = expandNode(el) as FakeElement
    assert.equal(expanded.props.className, 'dsh-orc-cfg dsh-orc-cfg--row dsh-orc-cfg__body', 'bundle path uses embedded row layout without standalone scroll wrapper')
    const hasClass = (node: unknown, cls: string): boolean => {
      if (!node || typeof node !== 'object') return false
      const f = node as FakeElement
      if (typeof f.props?.className === 'string' && f.props.className.split(/\s+/).includes(cls)) return true
      return Array.isArray(f.children) && f.children.some(child => hasClass(child, cls))
    }
    assert.equal(hasClass(expanded, 'dsh-orc-cfg--panel'), false, 'no standalone panel scroll root')
    assert.equal(hasClass(expanded, 'dsh-orc-cfg__head'), false, 'no duplicate panel title header')

    const findField = (node: unknown, key: string): Record<string, unknown> | undefined => {
      if (!node || typeof node !== 'object') return undefined
      const f = node as FakeElement
      if (f.props?.['data-field'] === key) return f.props
      if (Array.isArray(f.children)) {
        for (const child of f.children) {
          const hit = findField(child, key)
          if (hit) return hit
        }
      }
      return undefined
    }
    const toggle = findField(expanded, 'showInSidebar')
    assert.ok(toggle, 'showInSidebar switch renders in bundle settings view')
    assert.equal(toggle?.checked, true)
    assert.equal(toggle?.disabled, false)
    ;(toggle?.onChange as (event: { target: { checked: boolean } }) => void)({ target: { checked: false } })
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(calls, [{ ops: [{ op: 'set', path: ['showInSidebar'], value: false }], revision: undefined }])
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

  it('TOGGLE_CSS widens [data-model-menu] when the toggle row is mounted and prevents label wrapping or combo clipping', async () => {
    const css = __test.TOGGLE_CSS
    assert.match(css, /\[data-model-menu\]:has\(\.dsh-orc-toggleRow\)\{[^}]*width:fit-content[^}]*min-width:min\(360px,calc\(100vw - 24px\)\)/)
    assert.match(css, /\.dsh-orc-toggleLabel\{[^}]*flex:1 1 auto[^}]*min-width:0[^}]*white-space:nowrap/)
    assert.match(css, /\.dsh-orc-toggleText\{[^}]*min-width:0[^}]*overflow:hidden[^}]*text-overflow:ellipsis[^}]*white-space:nowrap/)
    assert.match(css, /\.dsh-orc-toggleHint\{[^}]*flex:none/)
    assert.match(css, /\.dsh-orc-toggleCombo\{[^}]*flex:0 1 auto[^}]*min-width:0[^}]*max-width:176px/)

    const { element } = await renderToggle(
      { modelSelection: { next: { provider: 'p', model: 'm' } }, orchestrator: null },
      { session: { id: 'layout-s1', running: false } },
    )
    assert.equal(propsOf(element, 'dsh-orc-toggleLabel').length, 1)
    assert.equal(propsOf(element, 'dsh-orc-toggleText').length, 1)
    assert.equal(propsOf(element, 'dsh-orc-toggleHint').length, 1)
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
  const renderPage = (value: Record<string, unknown>, translate: Translate = t, mutate: (ops: unknown[], revision?: unknown) => Promise<boolean> = async () => true) => {
    resetFakeState()
    // FormBody is exported for tests: the row-page Component only wraps it in
    // h(FormBody, …), which a fake createElement never expands into RoleSections.
    const render = () => renderWithState(() => __test.FormBody?.({ t: translate, state: formState(value), mutate }))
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

    it('the current chip renders the translated versionLatest copy', async () => {
      const tZh: Translate = (key) => (key === 'versionLatest' ? '已是最新' : key)
      const { ctx } = fakeContext({ upgradeResult: { ok: true, value: { current: '0.7.2', latest: '0.7.2', updateAvailable: false } } })
      mod.apply(ctx)
      const { render, byType } = renderPage({}, tZh)
      render()
      await flush()
      const chip = (byType(render(), 'span') as FakeElement[]).find(el => el.props['data-role'] === 'version-chip')
      assert.ok(chip, 'the current chip renders')
      const text = textsOf(chip).join(' ')
      assert.match(text, /v0\.7\.2 · 已是最新/, 'the translator reaches upgradeChipOf, so the up-to-date copy is not a bare key')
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
      // Step 6 inline confirmation (03 §6.5, 05 §2.6): the first click only
      // opens the ask — no run may leave before the confirm control is clicked.
      const asked = render()
      assert.equal(upgradeCalls.length, 1, 'the entry click must not fire a run before confirmation')
      const confirmButton = byProp(asked, 'data-action').find(p => p['data-action'] === 'upgrade-confirm')
      assert.ok(confirmButton, 'the ask expands with an upgrade-confirm control')
      assert.ok(byProp(asked, 'data-action').find(p => p['data-action'] === 'upgrade-run'), 'the ask never replaces the chip entry button')
      ;(confirmButton['onClick'] as () => void)()
      await flush()
      assert.deepEqual(upgradeCalls[1], { action: 'run', target: '0.7.3', locale: 'zh' }, 'confirming upgrade runs toward the latest version')
    })

    it('shows the upgraded message after a successful run toward the latest version', async () => {
      const { ctx, upgradeCalls } = fakeContext({
        upgradeResult: { ok: true, value: { current: '0.7.2', latest: '0.7.3', updateAvailable: true } },
        upgradeRunResult: { ok: true, value: { version: '0.7.3', application: 'restart-required' } },
      })
      mod.apply(ctx)
      const { render, byProp, byType } = renderPage({}, tVersion)
      render()
      await flush()
      const page = render()
      const button = byProp(page, 'data-action').find(p => p['data-action'] === 'upgrade-run')
      assert.ok(button)
      ;(button['onClick'] as () => void)()
      // Same confirmation step as above: open the ask, then confirm, then the
      // original run + result assertions hold unchanged.
      const asked = render()
      assert.equal(upgradeCalls.length, 1, 'no run before the confirmation click')
      const confirmButton = byProp(asked, 'data-action').find(p => p['data-action'] === 'upgrade-confirm')
      assert.ok(confirmButton)
      ;(confirmButton['onClick'] as () => void)()
      await flush()
      assert.deepEqual(upgradeCalls[1], { action: 'run', target: '0.7.3', locale: 'zh' })
      const done = render()
      const upgraded = (byType(done, 'span') as FakeElement[]).find(el => el.props['data-role'] === 'version-chip')
      assert.ok(upgraded, 'the chip swaps to the result span')
      const text = textsOf(upgraded).join(' ')
      assert.ok(text.includes('versionUpgraded'), 'the upgraded message renders')
      assert.ok(text.includes('0.7.3'), 'the message names the installed version')
      assert.equal((upgraded!.props as Record<string, unknown>)['data-chip-state'], 'done', 'the done chip names its state')
    })

    it('shows a failed chip with retry when the run errors', async () => {
      const { ctx, upgradeCalls } = fakeContext({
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
      // Confirmation first (03 §6.5): open the ask, confirm, then the run
      // fails and the chip's failed state owns the error.
      const asked = render()
      assert.equal(upgradeCalls.length, 1, 'no run before the confirmation click')
      const confirmButton = byProp(asked, 'data-action').find(p => p['data-action'] === 'upgrade-confirm')
      assert.ok(confirmButton)
      ;(confirmButton['onClick'] as () => void)()
      await flush()
      // One render arms the settle effect (collapse), the next shows it.
      render()
      const failed = render()
      const chip = byProp(failed, 'data-role').find(p => p['data-role'] === 'version-chip')
      assert.ok(chip, 'the failed state still shows a chip')
      assert.equal(chip!['data-chip-state'], 'failed', 'the failed chip names its state')
      assert.ok(byProp(failed, 'data-action').find(p => p['data-action'] === 'upgrade-retry'), 'the retry button renders')
      assert.equal(byProp(failed, 'data-action').find(p => p['data-action'] === 'upgrade-confirm'), undefined, 'the ask collapses on settle — the ask never carries the failure')
    })

    it('C1: confirming issues one { action: run, target } and a second click while running is blocked', async () => {
      const { ctx, upgradeCalls } = fakeContext({
        upgradeResult: { ok: true, value: { current: '0.7.2', latest: '0.7.3', updateAvailable: true } },
      })
      mod.apply(ctx)
      const { render, byProp } = renderPage({}, tVersion)
      render()
      await flush()
      render()
      ;((byProp(render(), 'data-action').find(p => p['data-action'] === 'upgrade-run'))!['onClick'] as () => void)()
      const asked = render()
      const confirmButton = byProp(asked, 'data-action').find(p => p['data-action'] === 'upgrade-confirm')
      assert.ok(confirmButton)
      ;(confirmButton['onClick'] as () => void)()
      const running = render()
      assert.equal(byProp(running, 'data-chip-state').find(p => p['data-chip-state'] === 'running') !== undefined, true, 'the running chip renders')
      assert.equal(
        byProp(running, 'data-action').find(p => p['data-action'] === 'upgrade-confirm')?.['aria-disabled'],
        'true',
        'the confirm button is aria-disabled while running',
      )
      const again = byProp(render(), 'data-action').find(p => p['data-action'] === 'upgrade-confirm')
      assert.ok(again, 'the ask stays open while running')
      ;(again['onClick'] as () => void)()
      await flush()
      assert.deepEqual(
        upgradeCalls.filter(call => call.action === 'run'),
        [{ action: 'run', target: '0.7.3', locale: 'zh' }],
        'exactly one run request with the exact payload',
      )
    })

    it('C2: application restart-required renders the restart copy', async () => {
      const { ctx, upgradeCalls } = fakeContext({
        upgradeResult: { ok: true, value: { current: '0.7.2', latest: '0.7.3', updateAvailable: true } },
        upgradeRunResult: { ok: true, value: { version: '0.7.3', application: 'restart-required' } },
      })
      mod.apply(ctx)
      const { render, byProp, byType } = renderPage({}, tVersion)
      render()
      await flush()
      render()
      ;((byProp(render(), 'data-action').find(p => p['data-action'] === 'upgrade-run'))!['onClick'] as () => void)()
      const asked = render()
      ;((byProp(asked, 'data-action').find(p => p['data-action'] === 'upgrade-confirm'))!['onClick'] as () => void)()
      await flush()
      assert.deepEqual(upgradeCalls[1], { action: 'run', target: '0.7.3', locale: 'zh' })
      const chip = (byType(render(), 'span') as FakeElement[]).find(el => el.props['data-role'] === 'version-chip')
      assert.ok(chip, 'the done chip renders')
      assert.equal(chip!.props['data-chip-state'], 'done')
      const text = textsOf(chip).join(' ')
      assert.ok(text.includes('versionUpgraded'), 'the restart copy renders')
      assert.ok(!text.includes('versionApplied'), 'the applied copy does not render')
      assert.ok(text.includes('0.7.3'))
    })

    it('C3: application applied renders the applied copy', async () => {
      const { ctx } = fakeContext({
        upgradeResult: { ok: true, value: { current: '0.7.2', latest: '0.7.3', updateAvailable: true } },
        upgradeRunResult: { ok: true, value: { version: '0.7.3', application: 'applied' } },
      })
      mod.apply(ctx)
      const { render, byProp, byType } = renderPage({}, tVersion)
      render()
      await flush()
      render()
      ;((byProp(render(), 'data-action').find(p => p['data-action'] === 'upgrade-run'))!['onClick'] as () => void)()
      const asked = render()
      ;((byProp(asked, 'data-action').find(p => p['data-action'] === 'upgrade-confirm'))!['onClick'] as () => void)()
      await flush()
      const chip = (byType(render(), 'span') as FakeElement[]).find(el => el.props['data-role'] === 'version-chip')
      assert.ok(chip, 'the done chip renders')
      assert.equal(chip!.props['data-chip-state'], 'done')
      const text = textsOf(chip).join(' ')
      assert.ok(text.includes('versionApplied'), 'the applied copy renders')
      assert.ok(!text.includes('versionUpgraded'), 'the restart copy does not render')
      assert.ok(text.includes('0.7.3'))
    })

    it('C4: a missing plugin manager error message is shown verbatim', async () => {
      const message = '当前宿主没有提供插件管理器，请到插件页升级'
      const { ctx } = fakeContext({
        upgradeResult: { ok: true, value: { current: '0.7.2', latest: '0.7.3', updateAvailable: true } },
        upgradeRunResult: { ok: false, error: { code: 'host_manager_unavailable', message, details: {} } },
      })
      mod.apply(ctx)
      const { render, byProp } = renderPage({}, tVersion)
      render()
      await flush()
      render()
      ;((byProp(render(), 'data-action').find(p => p['data-action'] === 'upgrade-run'))!['onClick'] as () => void)()
      const asked = render()
      ;((byProp(asked, 'data-action').find(p => p['data-action'] === 'upgrade-confirm'))!['onClick'] as () => void)()
      await flush()
      render()
      const page = render()
      assert.equal(byProp(page, 'data-chip-state').find(p => p['data-chip-state'] === 'failed')?.['data-chip-state'], 'failed')
      const text = textsOf(page).join(' ')
      assert.ok(text.includes(message), `page text carries the error message verbatim: ${text}`)
    })

    it('C5: a disabled-plugin error message is shown verbatim', async () => {
      const message = '升级在停用旧版本时失败，插件已被停用。请到插件页重新启用或重新安装。原因：stub failure'
      const { ctx } = fakeContext({
        upgradeResult: { ok: true, value: { current: '0.7.2', latest: '0.7.3', updateAvailable: true } },
        upgradeRunResult: { ok: false, error: { code: 'upgrade_failed', message, details: {} } },
      })
      mod.apply(ctx)
      const { render, byProp } = renderPage({}, tVersion)
      render()
      await flush()
      render()
      ;((byProp(render(), 'data-action').find(p => p['data-action'] === 'upgrade-run'))!['onClick'] as () => void)()
      const asked = render()
      ;((byProp(asked, 'data-action').find(p => p['data-action'] === 'upgrade-confirm'))!['onClick'] as () => void)()
      await flush()
      render()
      const page = render()
      assert.equal(byProp(page, 'data-chip-state').find(p => p['data-chip-state'] === 'failed')?.['data-chip-state'], 'failed')
      const text = textsOf(page).join(' ')
      assert.ok(text.includes('插件已被停用。请到插件页重新启用'), `page text carries the disabled-plugin message verbatim: ${text}`)
      assert.ok(text.includes(message), 'the whole message is kept, not truncated')
    })

    it('C6: the upgrade confirmation asks the neutral question without restart wording', async () => {
      const tZh: Translate = (key, params) => {
        let text = String(__test.dictionaries.zh?.[key] ?? key)
        for (const [k, v] of Object.entries(params ?? {})) text = text.replaceAll(`{${k}}`, String(v))
        return text
      }
      const { ctx } = fakeContext({ upgradeResult: { ok: true, value: { current: '0.7.2', latest: '0.7.3', updateAvailable: true } } })
      mod.apply(ctx)
      const { render, byProp } = renderPage({}, tZh)
      render()
      await flush()
      render()
      ;((byProp(render(), 'data-action').find(p => p['data-action'] === 'upgrade-run'))!['onClick'] as () => void)()
      const asked = render()
      const text = textsOf(asked).join(' ')
      assert.ok(text.includes('升级到 0.7.3？'), `the neutral confirmation copy renders: ${text}`)
      assert.ok(!text.includes('需重启'), 'the confirmation does not mention a restart')
    })

    it('C7: the new upgrade dictionary keys exist and are non-empty in both locales', () => {
      for (const key of ['versionApplied', 'upgradeConfirm']) {
        assert.ok(__test.dictionaries.zh?.[key]?.trim(), `missing zh key ${key}`)
        assert.ok(__test.dictionaries.en?.[key]?.trim(), `missing en key ${key}`)
      }
      assert.equal(__test.dictionaries.zh?.versionApplied, '已升级到 {version}，已生效')
      assert.equal(__test.dictionaries.en?.versionApplied, 'Upgraded to {version}; applied')
      assert.equal(__test.dictionaries.en?.upgradeConfirm, 'Upgrade to {version}?')
    })

    it('C8: run carries the current UI locale, and en after switching to en', async () => {
      const confirmRun = async (localeRef: { current: string }, switchTo?: string) => {
        const { ctx, upgradeCalls } = fakeContext({
          localeRef,
          upgradeResult: { ok: true, value: { current: '0.7.2', latest: '0.7.3', updateAvailable: true } },
        })
        mod.apply(ctx)
        const { render, byProp } = renderPage({}, tVersion)
        render()
        await flush()
        render()
        ;((byProp(render(), 'data-action').find(p => p['data-action'] === 'upgrade-run'))!['onClick'] as () => void)()
        const asked = render()
        const confirmButton = byProp(asked, 'data-action').find(p => p['data-action'] === 'upgrade-confirm')
        assert.ok(confirmButton)
        if (switchTo !== undefined) localeRef.current = switchTo
        ;(confirmButton['onClick'] as () => void)()
        await flush()
        return upgradeCalls.find(call => call.action === 'run')
      }
      assert.deepEqual(await confirmRun({ current: 'zh' }), { action: 'run', target: '0.7.3', locale: 'zh' })
      assert.deepEqual(await confirmRun({ current: 'zh' }, 'en'), { action: 'run', target: '0.7.3', locale: 'en' })
      assert.deepEqual(await confirmRun({ current: 'fr' }), { action: 'run', target: '0.7.3', locale: 'en' })
    })

    it('C9: a failed upgrade shows the server message verbatim without a duplicated prefix', async () => {
      const message = '升级被取消，插件可能已被停用。请到插件页检查后重试。'
      const tZh: Translate = (key, params) => {
        let text = String(__test.dictionaries.zh?.[key] ?? key)
        for (const [k, v] of Object.entries(params ?? {})) text = text.replaceAll(`{${k}}`, String(v))
        return text
      }
      const { ctx } = fakeContext({
        upgradeResult: { ok: true, value: { current: '0.7.2', latest: '0.7.3', updateAvailable: true } },
        upgradeRunResult: { ok: false, error: { code: 'upgrade_cancelled', message, details: {} } },
      })
      mod.apply(ctx)
      const { render, byProp } = renderPage({}, tZh)
      render()
      await flush()
      render()
      ;((byProp(render(), 'data-action').find(p => p['data-action'] === 'upgrade-run'))!['onClick'] as () => void)()
      const asked = render()
      ;((byProp(asked, 'data-action').find(p => p['data-action'] === 'upgrade-confirm'))!['onClick'] as () => void)()
      await flush()
      render()
      const page = render()
      const text = textsOf(page).join(' ')
      assert.ok(text.includes(message), `page text carries the server message verbatim: ${text}`)
      assert.ok(!text.includes('升级失败'), `the failed chip adds no prefix before the server message: ${text}`)
    })

    it('C10: a failed upgrade without a server message falls back to the upgradeFailed copy', async () => {
      const tZh: Translate = (key, params) => {
        let text = String(__test.dictionaries.zh?.[key] ?? key)
        for (const [k, v] of Object.entries(params ?? {})) text = text.replaceAll(`{${k}}`, String(v))
        return text
      }
      const { ctx } = fakeContext({
        upgradeResult: { ok: true, value: { current: '0.7.2', latest: '0.7.3', updateAvailable: true } },
        upgradeRunResult: { ok: false },
      })
      mod.apply(ctx)
      const { render, byProp } = renderPage({}, tZh)
      render()
      await flush()
      render()
      ;((byProp(render(), 'data-action').find(p => p['data-action'] === 'upgrade-run'))!['onClick'] as () => void)()
      const asked = render()
      ;((byProp(asked, 'data-action').find(p => p['data-action'] === 'upgrade-confirm'))!['onClick'] as () => void)()
      await flush()
      render()
      const page = render()
      const text = textsOf(page).join(' ')
      assert.ok(text.includes('升级失败'), `the fallback copy renders: ${text}`)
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

    // --- step 6: inline second confirmations (03-ia-design-spec-v2 §6.5) ---
    describe('inline confirmations for combo deletion and upgrade', () => {
      /** The real zh copy with {placeholders} interpolated, so the question/answer wording is checked against the spec text. */
      const tZh: Translate = (key, params) => {
        let text = String(__test.dictionaries.zh?.[key] ?? key)
        for (const [k, v] of Object.entries(params ?? {})) text = text.replaceAll(`{${k}}`, String(v))
        return text
      }

      it('ships the five confirmation keys in both locales', () => {
        for (const key of ['cancel', 'comboDeleteAria', 'comboDeleteConfirm', 'comboDeleteYes', 'upgradeConfirm']) {
          assert.ok(__test.dictionaries.zh?.[key], `missing zh key ${key}`)
          assert.ok(__test.dictionaries.en?.[key], `missing en key ${key}`)
        }
      })

      it('delete combo: the entry click writes nothing; confirming unsets the combo exactly once and collapses the ask', async () => {
        const mutateCalls: unknown[][] = []
        const { render, byProp, byType } = renderPage(
          { combos: comboValue },
          tZh,
          async (ops: unknown[]) => { mutateCalls.push(ops); return true },
        )
        const initial = render()
        const entry = byProp(initial, 'data-combo-delete').find(p => p['data-combo-delete'] === 'glm')
        assert.ok(entry, 'the entry keeps its data-combo-delete marker')
        assert.equal(entry['aria-label'], '删除组合 glm', 'the entry exposes the comboDeleteAria label')
        ;(entry['onClick'] as (event: { stopPropagation: () => void }) => void)({ stopPropagation() {} })
        const asked = render()
        assert.equal(mutateCalls.length, 0, 'opening the ask writes nothing')
        const askBlock = (byType(asked, 'div') as FakeElement[]).find(el => el.props['data-role'] === 'combo-delete-ask')
        assert.ok(askBlock, 'the ask expands inline')
        assert.ok(textsOf(askBlock).some(text => text.includes('orchestrator-glm')), 'the question names the combination')
        const yesEl = (byType(askBlock, 'button') as FakeElement[]).find(el => el.props['data-action'] === 'combo-delete-confirm')
        const noEl = (byType(askBlock, 'button') as FakeElement[]).find(el => el.props['data-action'] === 'combo-delete-cancel')
        assert.ok(yesEl && noEl, 'the ask offers the answer buttons')
        assert.deepEqual(textsOf(yesEl!), ['删除'], 'the answer button uses the comboDeleteYes copy')
        assert.deepEqual(textsOf(noEl!), ['取消'], 'the answer button uses the cancel copy')
        assert.ok(byProp(asked, 'data-combo').find(p => p['data-combo'] === 'glm'), 'the combination stays before confirmation')
        const yes = byProp(askBlock, 'data-action').find(p => p['data-action'] === 'combo-delete-confirm')
        assert.ok(yes)
        ;(yes['onClick'] as () => void)()
        await flush()
        // The settle effect fires during the next render and only the render
        // after that reflects the collapsed ask (fake React mutates slots, no
        // automatic re-render).
        render()
        const settled = render()
        assert.equal(mutateCalls.length, 1, 'confirming writes exactly once')
        assert.deepEqual(mutateCalls[0], [{ op: 'unset', path: ['combos', 'glm'] }])
        assert.equal(
          byProp(settled, 'data-action').find(p => p['data-action'] === 'combo-delete-confirm'),
          undefined,
          'the ask collapses once the write settles',
        )
      })

      it('delete combo: cancel collapses the ask, never writes and keeps the combination', () => {
        const mutateCalls: unknown[][] = []
        const { render, byProp } = renderPage({ combos: comboValue }, t, async (ops: unknown[]) => { mutateCalls.push(ops); return true })
        const initial = render()
        ;((byProp(initial, 'data-combo-delete').find(p => p['data-combo-delete'] === 'glm'))!['onClick'] as (event: { stopPropagation: () => void }) => void)({ stopPropagation() {} })
        const asked = render()
        ;((byProp(asked, 'data-action').find(p => p['data-action'] === 'combo-delete-cancel'))!['onClick'] as () => void)()
        const closed = render()
        assert.equal(mutateCalls.length, 0, 'cancel never writes')
        assert.equal(byProp(closed, 'data-action').find(p => p['data-action'] === 'combo-delete-confirm'), undefined, 'cancel collapses the ask')
        assert.ok(byProp(closed, 'data-combo').find(p => p['data-combo'] === 'glm'), 'the combination stays')
        assert.ok(byProp(closed, 'data-combo-delete').find(p => p['data-combo-delete'] === 'glm'), 'the entry stays')
      })

      it('delete combo: a refused write reports through the notice bar while the ask collapses', async () => {
        const { render, byProp } = renderPage({ combos: comboValue }, t, async () => false)
        const initial = render()
        ;((byProp(initial, 'data-combo-delete').find(p => p['data-combo-delete'] === 'glm'))!['onClick'] as (event: { stopPropagation: () => void }) => void)({ stopPropagation() {} })
        const asked = render()
        ;((byProp(asked, 'data-action').find(p => p['data-action'] === 'combo-delete-confirm'))!['onClick'] as () => void)()
        await flush()
        render()
        const refused = render()
        assert.equal(
          byProp(refused, 'data-action').find(p => p['data-action'] === 'combo-delete-confirm'),
          undefined,
          'the ask collapses on a refused write too',
        )
        const noticeEls: FakeElement[] = []
        const walkNotice = (node: unknown): void => {
          if (node === null || node === undefined || typeof node !== 'object') return
          if (Array.isArray(node)) { node.forEach(walkNotice); return }
          const el = node as FakeElement
          if (el.props?.['data-role'] === 'notice') noticeEls.push(el)
          if (Array.isArray(el.children)) el.children.forEach(walkNotice)
        }
        walkNotice(refused)
        const noticeEl = noticeEls[0]
        assert.ok(noticeEl, 'the notice bar renders')
        assert.equal(noticeEl!.props.role, 'alert', 'the notice announces through role=alert (03 §6.6)')
        assert.ok(textsOf(noticeEl).includes('refused'), 'the refusal copy owns the failure, not the ask')
        assert.ok(byProp(refused, 'data-action').find(p => p['data-action'] === 'retry'), 'the notice carries the Retry button')
        // The host still holds the combo, so the optimistic row must roll back
        // into the draft (09-delete-failure-decision §3) with its entry.
        assert.ok(byProp(refused, 'data-combo').find(p => p['data-combo'] === 'glm'), 'the refused combo row renders again')
        assert.ok(byProp(refused, 'data-combo-delete').find(p => p['data-combo-delete'] === 'glm'), 'the delete entry is restored with the row')
      })

      it('delete combo: a refused write restores the row and Retry re-sends the same unset without a revision', async () => {
        const calls: { ops: unknown[], revision: unknown }[] = []
        let answer = false
        const { render, byProp } = renderPage({ combos: comboValue }, t, async (ops: unknown[], revision?: unknown) => {
          calls.push({ ops, revision })
          return answer
        })
        const initial = render()
        ;((byProp(initial, 'data-combo-delete').find(p => p['data-combo-delete'] === 'glm'))!['onClick'] as (event: { stopPropagation: () => void }) => void)({ stopPropagation() {} })
        const asked = render()
        ;((byProp(asked, 'data-action').find(p => p['data-action'] === 'combo-delete-confirm'))!['onClick'] as () => void)()
        await flush()
        render()
        const refused = render()
        assert.ok(byProp(refused, 'data-combo').find(p => p['data-combo'] === 'glm'), 'the refused row renders again')
        assert.ok(byProp(refused, 'data-combo-delete').find(p => p['data-combo-delete'] === 'glm'), 'the delete entry is restored with the row')
        assert.ok(byProp(refused, 'data-action').find(p => p['data-action'] === 'retry'), 'the notice keeps its Retry')
        answer = true
        ;((byProp(refused, 'data-action').find(p => p['data-action'] === 'retry'))!['onClick'] as () => void)()
        await flush()
        assert.equal(calls.length, 2, 'Retry re-sends the deletion exactly once')
        assert.deepEqual(calls[0]!.ops, [{ op: 'unset', path: ['combos', 'glm'] }], 'the first write unsets exactly the combo')
        assert.deepEqual(calls[1]!.ops, calls[0]!.ops, 'Retry carries the same unset')
        assert.equal(calls[1]!.revision, undefined, 'Retry must not re-send a stale revision')
        const settled = render()
        assert.equal(byProp(settled, 'data-combo').find(p => p['data-combo'] === 'glm'), undefined, 'a successful Retry removes the row again')
        assert.equal(byProp(settled, 'data-action').find(p => p['data-action'] === 'retry'), undefined, 'the notice bar clears after the successful Retry')
      })

      it('delete combo: a thrown write restores the row too and reports through the failed notice', async () => {
        const { render, byProp, byType } = renderPage({ combos: comboValue }, tZh, async () => { throw new Error('boom') })
        const initial = render()
        ;((byProp(initial, 'data-combo-delete').find(p => p['data-combo-delete'] === 'glm'))!['onClick'] as (event: { stopPropagation: () => void }) => void)({ stopPropagation() {} })
        const asked = render()
        ;((byProp(asked, 'data-action').find(p => p['data-action'] === 'combo-delete-confirm'))!['onClick'] as () => void)()
        await flush()
        render()
        const failed = render()
        assert.equal(
          byProp(failed, 'data-action').find(p => p['data-action'] === 'combo-delete-confirm'),
          undefined,
          'the ask collapses on a thrown write too',
        )
        assert.ok(byProp(failed, 'data-combo').find(p => p['data-combo'] === 'glm'), 'the thrown-write row renders again')
        assert.ok(byProp(failed, 'data-combo-delete').find(p => p['data-combo-delete'] === 'glm'), 'the delete entry is restored with the row')
        const noticeEls: FakeElement[] = []
        const walkNotice = (node: unknown): void => {
          if (node === null || node === undefined || typeof node !== 'object') return
          if (Array.isArray(node)) { node.forEach(walkNotice); return }
          const el = node as FakeElement
          if (el.props?.['data-role'] === 'notice') noticeEls.push(el)
          if (Array.isArray(el.children)) el.children.forEach(walkNotice)
        }
        walkNotice(failed)
        const noticeEl = noticeEls[0]
        assert.ok(noticeEl, 'the notice bar renders for a thrown write')
        assert.ok(textsOf(noticeEl).some(text => text.includes('boom')), 'the failure copy names the error')
        assert.ok(byProp(failed, 'data-action').find(p => p['data-action'] === 'retry'), 'the notice carries the Retry button')
        assert.equal(byProp(failed, 'data-action').find(p => p['data-action'] === 'retry')?.['disabled'], false, 'a thrown write leaves the Retry clickable too')
      })

      it('delete combo: after a failed deletion the next unrelated edit never carries the unset', async () => {
        const calls: unknown[][] = []
        // Only the deletion is refused; the unrelated edit goes through, so the
        // notice `change()` cleared stays gone instead of being re-raised.
        const { render, byProp } = renderPage({ combos: comboValue, enabled: true }, t, async (ops: unknown[]) => { calls.push(ops); return calls.length > 1 })
        const initial = render()
        ;((byProp(initial, 'data-combo-delete').find(p => p['data-combo-delete'] === 'glm'))!['onClick'] as (event: { stopPropagation: () => void }) => void)({ stopPropagation() {} })
        const asked = render()
        ;((byProp(asked, 'data-action').find(p => p['data-action'] === 'combo-delete-confirm'))!['onClick'] as () => void)()
        await flush()
        render()
        const refused = render()
        assert.ok(byProp(refused, 'data-combo').find(p => p['data-combo'] === 'glm'), 'the row is restored before the next edit')
        assert.equal(calls.length, 1, 'only the deletion was sent so far')
        // Edit an unrelated field on top of the restored draft.
        const checkbox = byProp(refused, 'data-field').find(p => p['data-field'] === 'enabled')
        assert.ok(checkbox, 'the enabled field renders')
        ;(checkbox!['onChange'] as (e: { target: { checked: boolean } }) => void)({ target: { checked: false } })
        await flush()
        assert.equal(calls.length, 2, 'the unrelated edit writes exactly once')
        assert.deepEqual(calls[1], [{ op: 'set', path: ['enabled'], value: false }], 'the deletion unset never rides along with an unrelated edit')
        const afterEdit = render()
        assert.ok(byProp(afterEdit, 'data-combo').find(p => p['data-combo'] === 'glm'), 'the combination survives the unrelated edit')
        assert.ok(byProp(afterEdit, 'data-combo-delete').find(p => p['data-combo-delete'] === 'glm'), 'its entry survives too')
        assert.equal(byProp(afterEdit, 'data-action').find(p => p['data-action'] === 'retry'), undefined, 'a new edit clears the notice bar')
      })

      it('move focus into the ask on expand and back to the entry on cancel', () => {
        const focusLog: string[] = []
        const fakeDoc = {
          querySelector: (selector: string) => ({ focus: () => { focusLog.push(selector) } }),
        }
        const globals = globalThis as { document?: unknown }
        const previous = globals.document
        globals.document = fakeDoc
        try {
          const { render, byProp } = renderPage({ combos: comboValue })
          const initial = render()
          ;((byProp(initial, 'data-combo-delete').find(p => p['data-combo-delete'] === 'glm'))!['onClick'] as (event: { stopPropagation: () => void }) => void)({ stopPropagation() {} })
          render()
          assert.deepEqual(focusLog, ['[data-action="combo-delete-confirm"]'], 'expanding the ask focuses its confirm control')
          ;((byProp(render(), 'data-action').find(p => p['data-action'] === 'combo-delete-cancel'))!['onClick'] as () => void)()
          render()
          assert.ok(focusLog.includes('[data-combo-delete="glm"]'), 'cancelling returns focus to the entry button')
        } finally {
          if (previous === undefined) delete globals.document
          else globals.document = previous
        }
      })

      it('upgrade: cancel never issues a run, collapses the ask and keeps the entry', async () => {
        const { ctx, upgradeCalls } = fakeContext({ upgradeResult: { ok: true, value: { current: '0.7.2', latest: '0.7.3', updateAvailable: true } } })
        mod.apply(ctx)
        const { render, byProp } = renderPage({}, tVersion)
        render()
        await flush()
        const page = render()
        ;((byProp(page, 'data-action').find(p => p['data-action'] === 'upgrade-run'))!['onClick'] as () => void)()
        const asked = render()
        assert.ok(byProp(asked, 'data-action').find(p => p['data-action'] === 'upgrade-confirm'))
        ;((byProp(asked, 'data-action').find(p => p['data-action'] === 'upgrade-cancel'))!['onClick'] as () => void)()
        const closed = render()
        assert.equal(upgradeCalls.length, 1, 'cancel issues no run — only the mount check remains')
        assert.equal(byProp(closed, 'data-action').find(p => p['data-action'] === 'upgrade-confirm'), undefined, 'cancel collapses the ask')
        assert.ok(byProp(closed, 'data-action').find(p => p['data-action'] === 'upgrade-run'), 'the entry button stays')
      })

      it('upgrade: confirming twice in a row issues exactly one run; the ask collapses on settle', async () => {
        const { ctx, upgradeCalls } = fakeContext({ upgradeResult: { ok: true, value: { current: '0.7.2', latest: '0.7.3', updateAvailable: true } } })
        mod.apply(ctx)
        const { render, byProp } = renderPage({}, tVersion)
        render()
        await flush()
        render()
        ;((byProp(render(), 'data-action').find(p => p['data-action'] === 'upgrade-run'))!['onClick'] as () => void)()
        const asked = render()
        const confirmButton = byProp(asked, 'data-action').find(p => p['data-action'] === 'upgrade-confirm')
        assert.ok(confirmButton)
        ;(confirmButton['onClick'] as () => void)()
        ;(confirmButton['onClick'] as () => void)()
        const running = render()
        assert.equal(byProp(running, 'data-role').find(p => p['data-role'] === 'version-chip')?.['data-chip-state'], 'running', 'the running chip names its state')
        const confirmProps = byProp(running, 'data-action').find(p => p['data-action'] === 'upgrade-confirm')
        assert.equal(confirmProps?.['aria-disabled'], 'true', 'the confirm button is aria-disabled while the run is in flight')
        await flush()
        render()
        const settled = render()
        assert.equal(upgradeCalls.filter(call => call.action === 'run').length, 1, 'a double confirm still runs once')
        assert.equal(byProp(settled, 'data-action').find(p => p['data-action'] === 'upgrade-confirm'), undefined, 'the ask collapses once the run settles')
      })

      it('upgrade: focus moves into the ask on expand and back to the entry on cancel', async () => {
        const focusLog: string[] = []
        const fakeDoc = {
          querySelector: (selector: string) => ({ focus: () => { focusLog.push(selector) } }),
        }
        const globals = globalThis as { document?: unknown }
        const previous = globals.document
        globals.document = fakeDoc
        try {
          const { ctx } = fakeContext({ upgradeResult: { ok: true, value: { current: '0.7.2', latest: '0.7.3', updateAvailable: true } } })
          mod.apply(ctx)
          const { render, byProp } = renderPage({}, tVersion)
          render()
          await flush()
          render()
          ;((byProp(render(), 'data-action').find(p => p['data-action'] === 'upgrade-run'))!['onClick'] as () => void)()
          render()
          assert.ok(focusLog.includes('[data-action="upgrade-confirm"]'), 'expanding the ask focuses its confirm control')
          ;((byProp(render(), 'data-action').find(p => p['data-action'] === 'upgrade-cancel'))!['onClick'] as () => void)()
          render()
          assert.ok(focusLog.includes('[data-action="upgrade-run"]'), 'cancelling returns focus to the entry button')
        } finally {
          if (previous === undefined) delete globals.document
          else globals.document = previous
        }
      })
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

  it('opens on the models tab and keeps all four tabpanels mounted, flipping hidden', () => {
    const { render, byProp } = renderPage({ combos: {} })
    const initial = render()
    assert.ok(byProp(initial, 'data-tab').some(p => p['data-tab'] === 'loop'))
    assert.ok(byProp(initial, 'data-tab').some(p => p['data-tab'] === 'decision'))
    // Permanent mounting (05 §2.2): every tabpanel stays in the tree and only
    // `hidden` flips. models is the default active panel; decision is mounted
    // but hidden instead of absent.
    const modelsPanel = byProp(initial, 'data-role').find(p => p['data-role'] === 'models')
    assert.ok(modelsPanel, 'the models body renders by default')
    assert.ok(modelsPanel!['hidden'] !== true, 'the models panel is the visible one')
    const decisionPanel = byProp(initial, 'data-role').find(p => p['data-role'] === 'decision')
    assert.ok(decisionPanel, 'the decision tabpanel stays mounted')
    assert.equal(decisionPanel!['hidden'], true, 'the decision panel is hidden while inactive')

    const decisionTab = byProp(initial, 'data-tab').find(p => p['data-tab'] === 'decision')
    ;(decisionTab?.['onClick'] as () => void)()
    const switched = render()
    const decisionNow = byProp(switched, 'data-role').find(p => p['data-role'] === 'decision')
    assert.ok(decisionNow, 'the decision body renders')
    assert.ok(decisionNow!['hidden'] !== true, 'the decision panel is visible after switching')
    const loopNow = byProp(switched, 'data-role').find(p => p['data-role'] === 'loop')
    assert.ok(loopNow, 'the loop panel stays mounted')
    assert.equal(loopNow!['hidden'], true, 'the loop panel is hidden while inactive')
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

  it('renders the four tabs with the ARIA contract of a segmented tablist', () => {
    const { render } = renderPage({ combos: {} })
    const page = render()
    const tabs = elementsWithProp(page, 'data-tab')
    assert.deepEqual(tabs.map(el => el.props['data-tab']), ['models', 'loop', 'decision', 'tools'], 'spec order (03-ia-design-spec-v2 §2.1)')
    const tablist = elementsWithProp(page, 'data-tab-bar')[0]
    assert.equal(tablist?.props['role'], 'tablist')
    assert.equal(tablist?.props['aria-label'], 'tabsLabel')
    for (const el of tabs) {
      const key = el.props['data-tab']
      assert.equal(el.props['role'], 'tab', `${key} is a tab`)
      assert.equal(el.props['id'], `dsh-orc-cfg-tab-${key}`)
      assert.equal(el.props['aria-controls'], `dsh-orc-cfg-panel-${key}`)
    }
    const panelOf = (key: string) => elementsWithProp(page, 'data-role').find(el => el.props['data-role'] === key)
    for (const key of ['models', 'loop', 'decision', 'tools']) {
      const panel = panelOf(key)
      assert.ok(panel, `the ${key} tabpanel is mounted`)
      assert.equal(panel!.props['role'], 'tabpanel')
      assert.equal(panel!.props['id'], `dsh-orc-cfg-panel-${key}`)
      assert.equal(panel!.props['aria-labelledby'], `dsh-orc-cfg-tab-${key}`)
      assert.equal(panel!.props['className'], 'dsh-orc-cfg__panel')
    }
    assert.equal(panelOf('models')!.props['hidden'], undefined, 'models is the default active tab')
    assert.equal(panelOf('loop')!.props['hidden'], true)
    assert.equal(panelOf('decision')!.props['hidden'], true)
    assert.equal(panelOf('tools')!.props['hidden'], true)
    assert.deepEqual(tabs.map(el => el.props['aria-selected']), ['true', 'false', 'false', 'false'])
    assert.deepEqual(tabs.map(el => el.props['tabIndex']), [0, -1, -1, -1], 'roving tabindex starts on models')
  })

  it('keeps tools-page fields rendered inside the hidden tools panel', () => {
    const { render } = renderPage({ combos: {} })
    const page = render()
    const toolsPanel = elementsWithProp(page, 'data-role').find(el => el.props['data-role'] === 'tools')
    const fieldsInside = elementsWithProp(toolsPanel, 'data-field').map(el => el.props['data-field'])
    for (const key of ['quotaEnabled', 'askStyleMode', 'plannerExtraTools']) {
      assert.ok(fieldsInside.includes(key), `${key} stays in the tree while tools is inactive`)
    }
  })

  it('renders every config field exactly once, in the tab the spec assigns it to', () => {
    // askStyle renders its three fixed picks only in custom mode, so seed a
    // custom value to see the full composite.
    const { render } = renderPage({ combos: {}, askStyle: '技术问题' })
    const page = render()
    // A RAW walk: elementsWithProp expands components, and the fake React does
    // not feed `props.children` back into components, so Field-wrapped inputs
    // would vanish. The raw children list keeps every element findable.
    const rawEls = (node: unknown, key: string): FakeElement[] => {
      if (node === null || node === undefined || typeof node !== 'object') return []
      if (Array.isArray(node)) return node.flatMap(child => rawEls(child, key))
      const el = node as FakeElement
      const own = el.props && key in el.props ? [el] : []
      return [...own, ...(Array.isArray(el.children) ? el.children.flatMap(child => rawEls(child, key)) : [])]
    }
    const fieldsOf = (tab: string): Record<string, number> => {
      const panel = rawEls(page, 'data-role').find(el => el.props['data-role'] === tab)
      const counts: Record<string, number> = {}
      for (const el of rawEls(panel, 'data-field')) {
        const key = String(el.props['data-field'])
        counts[key] = (counts[key] ?? 0) + 1
      }
      return counts
    }
    const expectOnce = (tab: string, keys: string[]) => {
      const counts = fieldsOf(tab)
      for (const key of keys) assert.equal(counts[key], 1, `${key} renders exactly once in ${tab}`)
    }
    // models (#3–10): enabled + combos; the provider/model/effort selects live
    // inside the unexpanded RoleSection components and are asserted below.
    expectOnce('models', ['enabled'])
    // loop (#12–18).
    expectOnce('loop', [
      'executorStepCap', 'toolFailThreshold', 'maxReviewRounds',
      'parallelEnabled', 'maxParallelTasks', 'taskTimeoutMs', 'parallelFailurePolicy',
    ])
    // decision (#21–30).
    expectOnce('decision', [
      'decisionEnabled', 'decisionClassify', 'decisionReview', 'decisionGoal', 'decisionBackend',
      'decisionModel', 'decisionTimeoutMs', 'decisionLogRetentionDays', 'decisionReviewMode', 'decisionReviewThreshold',
    ])
    // tools (#11, #19, #20): askStyle renders as mode select + 3 fixed picks + custom text.
    const tools = fieldsOf('tools')
    assert.equal(tools['quotaEnabled'], 1)
    assert.equal(tools['askStyleMode'], 1)
    for (const category of ['技术问题', '安全问题', '需求变化']) {
      assert.equal(tools[`askStyle.${category}`], 1, `askStyle.${category} renders once`)
    }
    assert.equal(tools['plannerExtraTools'], 1)
    // The moves: enabled/quotaEnabled left the old loop section for good.
    assert.equal(fieldsOf('loop')['enabled'], undefined)
    assert.equal(fieldsOf('loop')['quotaEnabled'], undefined)
    assert.equal(fieldsOf('models')['quotaEnabled'], undefined)
    // #1 workspaceScoped lives in the persistent scope bar, outside every panel.
    const scopeBar = rawEls(page, 'data-scope-bar')[0]
    assert.equal(rawEls(scopeBar, 'data-field').filter(el => el.props['data-field'] === 'workspaceScoped').length, 1)
    // planner/executor route editors (smoke-script contract: two provider
    // selects in the default tab) render inside the models tabpanel.
    const modelsPanel = rawEls(page, 'data-role').find(el => el.props['data-role'] === 'models')
    const roleSectionsIn = (panel: unknown): FakeElement[] =>
      rawEls(panel, 'role').filter(el => el.type === __test.RoleSection)
    assert.deepEqual(roleSectionsIn(modelsPanel).map(el => el.props['role']), ['planner', 'executor'])
    assert.ok(rawEls(modelsPanel, 'data-combo').length > 0, 'the combos card is in the models tab')
  })

  it('moves the active tab with Arrow/Home/End and flips selection, tabindex and hidden', () => {
    const { render } = renderPage({ combos: {} })
    let prevented = 0
    const press = (key: string) => {
      const current = render()
      const active = elementsWithProp(current, 'data-tab').find(el => el.props['aria-selected'] === 'true')
      ;(active!['props']['onKeyDown'] as (e: { key: string, preventDefault: () => void }) => void)(
        { key, preventDefault: () => { prevented += 1 } },
      )
    }
    const selected = () => {
      const current = render()
      return elementsWithProp(current, 'data-tab').find(el => el.props['aria-selected'] === 'true')?.props['data-tab']
    }
    const hiddenOf = (key: string) => {
      const current = render()
      return elementsWithProp(current, 'data-role').find(el => el.props['data-role'] === key)?.props['hidden']
    }
    press('ArrowRight') // models → loop
    assert.equal(prevented, 1, 'a handled navigation key prevents default')
    assert.equal(selected(), 'loop')
    assert.equal(hiddenOf('loop'), undefined)
    assert.equal(hiddenOf('models'), true)
    press('ArrowRight'); press('ArrowRight') // loop → decision → tools
    assert.equal(selected(), 'tools')
    press('ArrowRight') // wraps around to models
    assert.equal(selected(), 'models')
    press('ArrowLeft') // wraps back to tools
    assert.equal(selected(), 'tools')
    press('ArrowLeft'); press('ArrowLeft') // tools → decision → loop
    assert.equal(selected(), 'loop')
    press('End') // loop → last (tools)
    assert.equal(selected(), 'tools')
    press('Home') // tools → first (models)
    assert.equal(selected(), 'models')
  })

  it('ships the new tab keys in both locales with the spec copy', () => {
    for (const key of ['tabModels', 'tabTools', 'tabsLabel', 'tabLoop', 'tabDecision']) {
      assert.ok(__test.dictionaries.zh?.[key], `missing zh key ${key}`)
      assert.ok(__test.dictionaries.en?.[key], `missing en key ${key}`)
    }
    assert.equal(__test.dictionaries.zh?.tabModels, '模型')
    assert.equal(__test.dictionaries.en?.tabModels, 'Models')
    assert.equal(__test.dictionaries.zh?.tabTools, '工具与偏好')
    assert.equal(__test.dictionaries.en?.tabTools, 'Tools & prefs')
    assert.equal(__test.dictionaries.zh?.tabsLabel, '配置页签')
    assert.equal(__test.dictionaries.en?.tabsLabel, 'Configuration sections')
    assert.equal(__test.dictionaries.zh?.tabLoop, '循环')
    assert.equal(__test.dictionaries.en?.tabDecision, 'Decision')
  })

  it('keeps the scope bar, warning banner, version row and footer outside the tabpanels on every tab', () => {
    const { render, byProp } = renderPage({
      workspaceScoped: true,
      workspaces: { '/w': { executor: { model: 'w-cheap' } } },
    })
    let page = render()
    const scopeBtn = byProp(page, 'data-scope-path').find(p => p['data-scope-path'] === '/w')
    assert.ok(scopeBtn)
    ;(scopeBtn!['onClick'] as () => void)()
    page = render()
    const check = (tab: string) => {
      assert.ok(byProp(page, 'data-scope-bar').length === 1, `scope bar persists on ${tab}`)
      assert.ok(byProp(page, 'data-role').some(p => p['data-role'] === 'scope-warning'), `banner persists on ${tab}`)
      assert.ok(byProp(page, 'data-version-row').length === 1, `version row persists on ${tab}`)
      assert.ok(byProp(page, 'data-footer').length === 1, `footer persists on ${tab}`)
    }
    check('models')
    for (const tab of ['loop', 'decision', 'tools']) {
      const tabBtn = byProp(page, 'data-tab').find(p => p['data-tab'] === tab)
      ;(tabBtn!['onClick'] as () => void)()
      page = render()
      check(tab)
    }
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

  it('a direct done record closes the planner keeping its replies and opens a direct Final card', () => {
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
    // The replies stay on the card (TUI keeps the previews); the final card
    // repeats only the last one as its summary, and the display-level dropLast
    // hides that duplicate on the planner card.
    assert.deepEqual((closed.closedCard as { replies: { seq: number, text: string }[] }).replies, [{ seq: 12, text: 'Just run `pnpm test`.' }])
    // The row stays because the STATE carries replies (hasPhaseWork is true,
    // same shell TUI renders); nothing of the last reply shows on the card —
    // display-level dropLast hands that text to the final card's summary.
    assert.ok(pDef.buildViewNode({ key: 'k', id: '10', state: closed, matches: [{ location: { kind: 'turn', turn: 1 } }] }), 'the planner row survives: state carries replies, TUI keeps the same shell')

    const finalState = fDef.start({}, { id: '18', role: 'start', event: directEv, location: { kind: 'turn', turn: 1 } })
    assert.equal(finalState.direct, true)
    assert.equal(finalState.summary, 'Just run `pnpm test`.')
    const node = fDef.buildViewNode({ key: 'kf', id: '18', state: finalState, matches: [{ location: { kind: 'turn', turn: 1 } }] })!
    assert.equal(node.kind, 'orchestrator-final')
    assert.equal(node.anchorSeq, 18)

    // A direct answer with no work at all still leaves no phantom planner row.
    const empty = pDef.update({ state: opened }, { id: '10', role: 'end', event: roleEvent({
      ...directEv,
      data: {
        ...directEv.data, phase: { toolCalls: 0, toolFailures: 0, reasoningBlocks: 0 }, phaseSteps: 0,
        closedCard: { ...plannerCardSnapshot({ openSeq: 10, latestTool: null, asks: [] }), replies: [] },
      },
    }), location: { kind: 'turn', turn: 1 } })!
    assert.equal(pDef.buildViewNode({ key: 'k3', id: '10', state: empty, matches: [{ location: { kind: 'turn', turn: 1 } }] }), null)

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
  const expanded = expandNode(node) as FakeElement
  const element = expanded
  if (!element || !Array.isArray(element.children)) return []
  const own = element.props?.className === className ? [element.props as Record<string, unknown>] : []
  return [...own, ...element.children.flatMap(child => propsOf(child, className))]
}

/** Every element whose props contain `key`, with its children for text assertions. */
const elementsWithProp = (node: unknown, key: string): FakeElement[] => {
  if (node === null || node === undefined || typeof node !== 'object') return []
  if (Array.isArray(node)) return node.flatMap(child => elementsWithProp(child, key))
  const expanded = expandNode(node) as FakeElement
  if (!expanded || !Array.isArray(expanded.children)) return []
  const own = expanded.props && key in expanded.props ? [expanded] : []
  return [...own, ...expanded.children.flatMap(child => elementsWithProp(child, key))]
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

  // A PLANNED planner phase sealed by review (plan !== '', closedReason
  // 'review'), NOT a plan-less direct answer: its last reply auto-expands as
  // full Markdown (TUI expandLast). Plan-less planner phases render the answer
  // expanded — see the "answer card & role split" describe below.
  it('Planner phase card shows latest tool (1 line), ask_user_question Q->A, and the sealed last reply fully expanded', () => {
    resetFakeState()
    const plannerClosed = {
      seq: 10, time: 1_700_000_000_000, closeTime: 1_700_000_005_000,
      role: 'planner', prev: 'executor', reason: 'review', reviewRound: 1,
      plan: '# P', model: 'glm-5.4', closed: true, closedReason: 'review',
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
    const el = renderWithState(() => __test.OrchestratorPhaseCard({ t: tWithParams, node: { data: plannerClosed } }))
    const classes = classNamesOf(el)
    const texts = textsOf(el)

    assert.ok(classes.includes('dsh-orc-tool'))
    assert.ok(texts.includes('grep'))
    assert.ok(texts.includes('Target scope?'))
    assert.ok(texts.includes('Phase cards'))
    assert.equal(classes.includes('dsh-orc-todoBox'), false)
    assert.equal(texts.some(text => text.startsWith('cardSteps')), false, 'planner has no step metric')
    assert.ok(classes.includes('dsh-orc-replyBody'), 'the sealed last reply is auto-expanded (TUI expandLast)')
    assert.ok(texts.includes('## Findings\n\nChecked `src/projection.ts`.'), 'full Markdown visible without any click')
    assert.equal(propsOf(el, 'dsh-orc-replyBtn').length, 0, 'single reply needs no click-to-expand button')
    assert.equal(propsOf(el, 'dsh-orc-reply').filter(p => p['data-auto'] === '1').length, 1, 'auto-expanded row is marked')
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
  const liveProjection = (toolCalls: number, reasoningBlocks: number, running = true, role: 'planner' | 'executor' = 'planner') => ({
    running,
    role,
    activeCard: {
      openSeq: 42, role, startedAt: 1_700_000_010_000,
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

  it('stopped planner and executor cards hide activity pills and pulse dot while keeping static metrics', () => {
    const executorOpen = { ...liveOpen, role: 'executor', prev: 'planner', reason: 'handoff' }

    // Stopped Planner (liveView.running === false)
    resetFakeState()
    const stoppedPlannerEl = renderWithState(() => __test.OrchestratorPhaseCard({
      t: tWithParams, node: { data: liveOpen }, useProjection: () => liveProjection(7, 3, false, 'planner'),
    }))
    assert.equal(propsOf(stoppedPlannerEl, 'dsh-orc-activity').length, 0, 'stopped planner hides activity row')
    assert.equal(propsOf(stoppedPlannerEl, 'dsh-orc-actCell').length, 0, 'stopped planner hides activity pills')
    assert.equal(classNamesOf(stoppedPlannerEl).includes('dsh-orc-actSpark'), false, 'stopped planner hides sweep animation')
    assert.equal(propsOf(stoppedPlannerEl, 'dsh-orc-pulse').length, 0, 'stopped planner hides pulse dot')
    assert.ok(propsOf(stoppedPlannerEl, 'dsh-orc-nodeMetric').length > 0, 'stopped planner keeps static phase metrics')

    // Stopped Executor (liveView.running === false)
    resetFakeState()
    const stoppedExecutorEl = renderWithState(() => __test.OrchestratorPhaseCard({
      t: tWithParams, node: { data: executorOpen }, useProjection: () => liveProjection(5, 2, false, 'executor'),
    }))
    assert.equal(propsOf(stoppedExecutorEl, 'dsh-orc-activity').length, 0, 'stopped executor hides activity row')
    assert.equal(propsOf(stoppedExecutorEl, 'dsh-orc-actCell').length, 0, 'stopped executor hides activity pills')
    assert.equal(classNamesOf(stoppedExecutorEl).includes('dsh-orc-actSpark'), false, 'stopped executor hides sweep animation')
    assert.equal(propsOf(stoppedExecutorEl, 'dsh-orc-pulse').length, 0, 'stopped executor hides pulse dot')
    assert.ok(propsOf(stoppedExecutorEl, 'dsh-orc-nodeMetric').length > 0, 'stopped executor keeps static phase metrics')

    // Host useSession takes precedence over projection running flag: false hides animations
    for (const [cardData, cardRole] of [[liveOpen, 'planner'], [executorOpen, 'executor']] as const) {
      resetFakeState()
      const overriddenStopped = renderWithState(() => __test.OrchestratorPhaseCard({
        t: tWithParams,
        node: { data: cardData },
        useProjection: () => liveProjection(7, 3, true, cardRole),
        useSession: selector => selector({ running: false }),
      }))
      assert.equal(propsOf(overriddenStopped, 'dsh-orc-activity').length, 0, `${cardRole} hides activity row when useSession is false`)
      assert.equal(propsOf(overriddenStopped, 'dsh-orc-actCell').length, 0, `${cardRole} hides activity pills when useSession is false`)
      assert.equal(classNamesOf(overriddenStopped).includes('dsh-orc-actSpark'), false, `${cardRole} hides sweep animation when useSession is false`)
      assert.equal(propsOf(overriddenStopped, 'dsh-orc-pulse').length, 0, `${cardRole} hides pulse dot when useSession is false`)
    }

    // Host useSession true on an open matching card (e.g. resumed turn) renders pills & pulse dot
    resetFakeState()
    const resumedEl = renderWithState(() => __test.OrchestratorPhaseCard({
      t: tWithParams,
      node: { data: liveOpen },
      useProjection: () => liveProjection(7, 3, false, 'planner'),
      useSession: selector => selector({ running: true }),
    }))
    assert.equal(propsOf(resumedEl, 'dsh-orc-activity').length, 1, 'resumed card restores activity row')
    assert.deepEqual(propsOf(resumedEl, 'dsh-orc-actCell').map(p => p['data-kind']), ['think', 'tool'])
    assert.equal(propsOf(resumedEl, 'dsh-orc-pulse').length, 1, 'resumed card restores pulse dot')

    // Missing running flag without useSession fails closed
    resetFakeState()
    const noRunningEl = renderWithState(() => __test.OrchestratorPhaseCard({
      t: tWithParams,
      node: { data: liveOpen },
      useProjection: () => ({
        role: 'planner',
        activeCard: liveProjection(7, 3, true, 'planner').activeCard,
        phase: { toolCalls: 7, toolFailures: 0, reasoningBlocks: 3, byTool: {} },
      }),
    }))
    assert.equal(propsOf(noRunningEl, 'dsh-orc-activity').length, 0, 'missing running fails closed for activity row')
    assert.equal(propsOf(noRunningEl, 'dsh-orc-pulse').length, 0, 'missing running fails closed for pulse dot')

    // Stale or off open cards never show activity/pulse even when useSession reports running: true
    for (const [label, view] of [
      ['mismatched openSeq', {
        role: 'executor',
        activeCard: { openSeq: 99, role: 'executor', startedAt: 1, latestTool: null, asks: [], todos: [], replies: [] },
        phase: { toolCalls: 7, toolFailures: 0, reasoningBlocks: 3, byTool: {} },
      }],
      ['role null', {
        role: null,
        activeCard: liveProjection(7, 3, true, 'planner').activeCard,
        phase: { toolCalls: 7, toolFailures: 0, reasoningBlocks: 3, byTool: {} },
      }],
      ['activeCard null', {
        role: 'planner',
        activeCard: null,
        phase: { toolCalls: 7, toolFailures: 0, reasoningBlocks: 3, byTool: {} },
      }],
    ] as const) {
      resetFakeState()
      const staleEl = renderWithState(() => __test.OrchestratorPhaseCard({
        t: tWithParams,
        node: { data: liveOpen },
        useProjection: () => view,
        useSession: selector => selector({ running: true }),
      }))
      assert.equal(propsOf(staleEl, 'dsh-orc-activity').length, 0, `${label} hides activity row even if useSession is running`)
      assert.equal(propsOf(staleEl, 'dsh-orc-pulse').length, 0, `${label} hides pulse dot even if useSession is running`)
    }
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
    // Chinese host labels (运行中 / 思考 / 思考中) are stripped cleanly too.
    assert.equal(__test.reasoningTextOf({ textContent: '思考 1. Evidence dir' }), '1. Evidence dir')
    assert.equal(__test.reasoningTextOf({ textContent: '运行中 思考中：先读源码' }), '先读源码')
    assert.equal(__test.reasoningTextOf({ textContent: '思考: 检查测试' }), '检查测试')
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
    // Hook slot order in OrchestratorPhaseCard: openReplies(0), showReport(1),
    // catalog(2), thinkText(3), thinkOpen(4). The mirror effect
    // only runs against a real transcript, so seed the slots to exercise the
    // rendering itself.
    const seedThink = (text: string, open: boolean) => {
      currentFakeState[3] = text
      currentFakeState[4] = open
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

    // Executor live card now also mirrors think text, positioned AFTER todos/tasks and BEFORE latestTool.
    resetFakeState()
    seedThink('executor thought', false)
    const execEl = renderWithState(() => __test.OrchestratorPhaseCard({
      t: tWithParams,
      node: { data: { ...liveOpen, role: 'executor' } },
      useProjection: () => ({
        running: true,
        role: 'executor',
        activeCard: {
          openSeq: 42, role: 'executor', startedAt: 1_700_000_010_000,
          latestTool: { callId: 'c1', name: 'bash', content: 'pnpm test', status: 'running' },
          asks: [],
          todos: [{ no: 1, text: 'Run tests', status: 'in_progress' }],
          replies: [],
        },
        phase: { toolCalls: 7, toolFailures: 0, reasoningBlocks: 3, byTool: {} },
      }),
    }))
    assert.equal(thinkRowOf(execEl).length, 1, 'executor live card renders the think mirror')
    assert.equal(textOf(execEl), 'executor thought')
    const execClasses = classNamesOf(execEl)
    const todoIdx = execClasses.indexOf('dsh-orc-todoBox')
    const thinkIdx = execClasses.indexOf('dsh-orc-thinkRow')
    const toolIdx = execClasses.indexOf('dsh-orc-tool')
    assert.ok(todoIdx >= 0 && thinkIdx > todoIdx && toolIdx > thinkIdx, 'executor think row sits after todos and before latestTool')

    // Closed planner and closed executor cards never show a live think row.
    resetFakeState()
    seedThink('mirrored reasoning', false)
    const closedEl = renderWithState(() => __test.OrchestratorPhaseCard({
      t: tWithParams,
      node: { data: { ...liveOpen, closed: true, closeTime: 2, closedReason: 'review', closedCard: liveProjection(7, 3).activeCard, phase: { toolCalls: 7, toolFailures: 0, reasoningBlocks: 3 }, phaseSteps: 2 } },
    }))
    assert.equal(thinkRowOf(closedEl).length, 0, 'closed planner card keeps no think row')
    assert.equal(textOf(closedEl), '')

    resetFakeState()
    seedThink('executor thought', false)
    const closedExecEl = renderWithState(() => __test.OrchestratorPhaseCard({
      t: tWithParams,
      node: { data: { ...liveOpen, role: 'executor', closed: true, closeTime: 2, closedReason: 'review', closedCard: liveProjection(7, 3, false, 'executor').activeCard, phase: { toolCalls: 7, toolFailures: 0, reasoningBlocks: 3 }, phaseSteps: 2 } },
    }))
    assert.equal(thinkRowOf(closedExecEl).length, 0, 'closed executor card keeps no think row')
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

  it('sealed phase card shows every reply: earlier ones as one-line previews (click to expand) and the last one fully expanded', () => {
    resetFakeState()
    const manyReplies = [
      { seq: 11, text: 'Reply #1' },
      { seq: 12, text: 'Reply #2 with **markdown** markup' },
      { seq: 13, text: 'Reply #3' },
      { seq: 14, text: 'Reply #4' },
      { seq: 15, text: '## Reply #5\n\nFull **conclusion** paragraph.' },
    ]
    const cardData = {
      seq: 10, time: 1_700_000_000_000, closeTime: 1_700_000_005_000,
      // A planned PLANNER card sealed by review: the owner of the preview
      // reply rows (the executor card reports, the answer card expands all).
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

    const sealed = render()
    // No "latest 2" limit anymore: all five replies render.
    assert.equal(propsOf(sealed, 'dsh-orc-reply').length, 5, 'every reply renders (no RECENT_REPLIES_LIMIT folding)')
    assert.equal(propsOf(sealed, 'dsh-orc-repliesToggle').length, 0, 'the fold toggle is gone')
    // Earlier replies are one-line previews behind the click-to-expand button;
    // markdown markup is stripped from the preview line.
    const previewButtons = propsOf(sealed, 'dsh-orc-replyBtn')
    assert.equal(previewButtons.length, 4, 'the first four replies stay preview rows')
    assert.equal(previewButtons.every(p => p['aria-expanded'] === 'false'), true)
    assert.ok(textsOf(sealed).includes('Reply #2 with markdown markup'), 'preview strips markdown markup')
    assert.equal(textsOf(sealed).includes('Reply #2 with **markdown** markup'), false, 'raw markup never shows on a preview line')
    // The last reply auto-expands as full Markdown without any click.
    assert.ok(textsOf(sealed).includes('## Reply #5\n\nFull **conclusion** paragraph.'), 'last reply fully expanded by default')
    assert.equal(textsOf(sealed).filter(text => text.startsWith('replyLabel')).length, 5, 'one label per reply row')

    // Clicking an earlier preview still expands it.
    ;(previewButtons[0]?.onClick as () => void)()
    const clicked = render()
    assert.equal(propsOf(clicked, 'dsh-orc-replyBtn')[0]?.['aria-expanded'], 'true')
    assert.ok(classNamesOf(clicked).includes('dsh-orc-replyBody'), 'clicking a preview row expands its full body')
    assert.ok(textsOf(clicked).includes('Reply #1'))

    // A LIVE card keeps every reply as a plain preview row, none auto-expanded.
    resetFakeState()
    const liveEl = renderWithState(() => __test.OrchestratorPhaseCard({
      t: tWithParams,
      node: { data: { ...cardData, closed: false, closeTime: null, closedReason: '', closedCard: null } },
      useProjection: () => ({ activeCard: cardData.closedCard }),
    }))
    assert.equal(propsOf(liveEl, 'dsh-orc-replyBtn').length, 5, 'live card renders all replies as preview rows')
    assert.equal(textsOf(liveEl).includes('## Reply #5\n\nFull **conclusion** paragraph.'), false, 'no auto-expanded markdown on a live card')

    // A planner card sealed by `done` drops its LAST reply (the final card owns
    // that text as its summary) and expands nothing: survivors are previews.
    resetFakeState()
    const doneEl = renderWithState(() => __test.OrchestratorPhaseCard({
      t: tWithParams, node: { data: { ...cardData, closedReason: 'done' } },
    }))
    assert.equal(textsOf(doneEl).includes('## Reply #5\n\nFull **conclusion** paragraph.'), false, 'last reply dropped on a done-sealed planner card')
    assert.equal(propsOf(doneEl, 'dsh-orc-reply').length, 4, 'earlier replies survive as context previews')
    assert.equal(propsOf(doneEl, 'dsh-orc-replyBtn').length, 4)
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

    it('(b2) plan-less planner sealed by done: dropLast applies to the answer branch too — earlier replies render, the last is hidden', () => {
      resetFakeState()
      const earlier = '先看了一下日志。'
      const conclusion = '## 结论\n\n直接回答的末段，由终卡 summary 呈现。'
      const el = renderWithState(() => __test.OrchestratorPhaseCard({
        t: tWithParams,
        node: {
          data: {
            seq: 30, time: 1_700_000_010_000, closeTime: 1_700_000_015_000,
            role: 'planner', prev: 'off', reason: 'user', reviewRound: 0,
            plan: '', model: 'glm-5.4', closed: true, closedReason: 'done',
            closedCard: {
              openSeq: 30, role: 'planner', startedAt: 1_700_000_010_000,
              latestTool: null, asks: [], todos: [],
              replies: [
                { seq: 31, text: earlier },
                { seq: 33, text: '中间过程记录。' },
                { seq: 35, text: conclusion },
              ],
            },
            phase: { toolCalls: 0, toolFailures: 0, reasoningBlocks: 2 },
            phaseSteps: 0,
          },
        },
      }))
      const texts = textsOf(el)
      const answerBlocks = propsOf(el, 'dsh-orc-finalBody').filter(p => p['data-kind'] === 'answer')
      assert.equal(answerBlocks.length, 2, 'the first n-1 replies render as answer blocks')
      assert.ok(texts.includes(earlier), 'earlier answer replies stay visible')
      assert.equal(texts.some(text => text.includes('直接回答的末段')), false, 'the last reply is dropped (the final card owns it as its summary)')
    })

    it('(c) executor card: internal report expanded by default with the last reply in full, never labelled as LLM/answer', () => {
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
              replies: [
                { seq: 46, text: '步骤 1：构建通过。' },
                { seq: 48, text: '报告：构建通过，测试全绿。' },
              ],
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
      assert.equal(reportBtn?.['aria-expanded'], 'true', 'the internal report starts EXPANDED (TUI parity)')
      assert.ok(classNamesOf(el).includes('dsh-orc-reportBody'), 'the report body renders without any click')
      // Exactly ONE preview row (the earlier reply): if the last reply were
      // also rendered as a preview alongside its expanded body, the count
      // would be 2 and the text would appear twice — this pairing proves the
      // last reply renders once, expanded only.
      assert.equal(propsOf(el, 'dsh-orc-reportPreview').length, 1, 'the earlier reply is the single preview row; the last is never double-rendered')
      assert.ok(texts.includes('报告：构建通过，测试全绿。'), 'the sealed last reply is fully expanded by default')
      assert.ok(texts.includes('步骤 1：构建通过。'), 'earlier replies still show as preview lines')
      assert.equal(propsOf(el, 'dsh-orc-replyBtn').length, 0, 'executor previews carry no click-to-expand buttons')
      assert.equal(texts.some(text => text.startsWith('replyLabel')), false, 'no "LLM 回复" label on the executor card')
      assert.equal(texts.some(text => text.startsWith('answerLabel')), false, 'no answer label on the executor card')

      // The toggle still collapses the report on demand (slot 1 = showReport).
      resetFakeState()
      currentFakeState[1] = false
      const foldedEl = renderWithState(() => __test.OrchestratorPhaseCard({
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
      assert.equal(propsOf(foldedEl, 'dsh-orc-reportBtn')[0]?.['aria-expanded'], 'false', 'collapsing hides the report body')
      assert.equal(classNamesOf(foldedEl).includes('dsh-orc-reportBody'), false)
    })

    it('(d) review-state planner (review/progress/tool-failures or closed as such): last reply auto-expanded, no click needed', () => {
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
      assert.ok(texts.includes('复核完成：步骤全部通过。'), 'the reply is fully visible without any click (TUI expandLast)')
      assert.equal(propsOf(el, 'dsh-orc-replyBtn').length, 0, 'a single sealed reply needs no click-to-expand button')
      assert.ok(classNamesOf(el).includes('dsh-orc-replyBody'))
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

    it('(g) empty final summary is backfilled from the just-sealed planner card, whose display then drops that reply', () => {
      resetFakeState()
      const doneRecord = (summary: unknown) => ({
        type: __test.ROLE_RECORD,
        seq: 75,
        time: 1_700_000_050_000,
        data: {
          role: 'planner', prev: 'planner', reason: 'done', reviewRound: 1, plan: '# P',
          notes: null, selection: { model: 'strong' },
          ...(summary === undefined ? {} : { summary }),
          closedCard: {
            openSeq: 60, role: 'planner', startedAt: 1_700_000_030_000,
            latestTool: null, asks: [], todos: [],
            replies: [
              { seq: 63, text: '复核进行中。' },
              { seq: 68, text: '## 结论\n\n全部通过，可以合入。' },
            ],
          },
        },
      })
      const fDef = __test.finalTimelineDefinition
      assert.deepEqual(fDef.match(doneRecord('x')), { id: '75', role: 'start' })

      // No summary on the record: backfill from the sealed card's LAST reply.
      const backfilled = fDef.start({}, { id: '75', role: 'start', event: doneRecord(undefined), location: { kind: 'turn', turn: 1 } })
      assert.equal(backfilled.summary, '## 结论\n\n全部通过，可以合入。')

      // A present summary wins untouched; blank string counts as empty.
      assert.equal(fDef.start({}, { id: '75', role: 'start', event: doneRecord('自带总结'), location: { kind: 'turn', turn: 1 } }).summary, '自带总结')
      assert.equal(fDef.start({}, { id: '75', role: 'start', event: doneRecord('  '), location: { kind: 'turn', turn: 1 } }).summary, '## 结论\n\n全部通过，可以合入。')
      // No sealed card / no replies: summary stays empty (FinalReplyCard falls back).
      const noCard = fDef.start({}, {
        id: '75', role: 'start',
        event: { type: __test.ROLE_RECORD, seq: 75, time: 1, data: { role: 'planner', reason: 'done', closedCard: null } },
        location: { kind: 'turn', turn: 1 },
      })
      assert.equal(noCard.summary, '')

      // Display pairing: the final card shows the backfilled text exactly once,
      // and the done-sealed planner card drops it from its own replies.
      resetFakeState()
      const finalEl = renderWithState(() => __test.FinalReplyCard({ t: tWithParams, node: { data: backfilled } }))
      const finalOccurrences = textsOf(finalEl).filter(text => text.includes('全部通过，可以合入。')).length
      assert.ok(finalOccurrences >= 1, 'the final card shows the backfilled conclusion')

      resetFakeState()
      const plannerEl = renderWithState(() => __test.OrchestratorPhaseCard({
        t: tWithParams,
        node: {
          data: {
            seq: 60, time: 1_700_000_030_000, closeTime: 1_700_000_050_000,
            role: 'planner', prev: 'executor', reason: 'review', reviewRound: 1,
            plan: '# P', model: 'glm-5.4', closed: true, closedReason: 'done',
            closedCard: doneRecord(undefined).data.closedCard,
            phase: { toolCalls: 2, toolFailures: 0, reasoningBlocks: 1 },
            phaseSteps: 0,
          },
        },
      }))
      const plannerTexts = textsOf(plannerEl)
      assert.equal(plannerTexts.some(text => text.includes('全部通过，可以合入。')), false, 'the dropped reply never repeats on the planner card')
      assert.ok(plannerTexts.includes('复核进行中。'), 'earlier replies survive as context previews')
    })

    it('(h) planner with only reasoning blocks and a tool call but no reply text renders without replies and without crashing', () => {
      resetFakeState()
      const el = renderWithState(() => __test.OrchestratorPhaseCard({
        t: tWithParams,
        node: {
          data: {
            seq: 20, time: 1_700_000_010_000, closeTime: 1_700_000_015_000,
            role: 'planner', prev: 'off', reason: 'user', reviewRound: 0,
            plan: '# P', model: 'glm-5.4', closed: true, closedReason: 'handoff',
            closedCard: {
              openSeq: 20, role: 'planner', startedAt: 1_700_000_010_000,
              latestTool: { callId: 't9', name: 'read', content: 'src/index.ts', status: 'done' },
              asks: [], todos: [],
              replies: [],
            },
            phase: { toolCalls: 4, toolFailures: 0, reasoningBlocks: 3 },
            phaseSteps: 0,
          },
        },
      }))
      assert.equal(propsOf(el, 'dsh-orc-reply').length, 0, 'no reply rows without reply text')
      assert.equal(propsOf(el, 'dsh-orc-replies').length, 0, 'no reply region at all')
      assert.ok(classNamesOf(el).includes('dsh-orc-card'), 'the card itself still renders')
      assert.ok(textsOf(el).includes('read'), 'the tool row keeps rendering')
    })

    it('(i) sessionTodosOf ignores planner activeCard.todos while dockTaskBadgeOf shows planner progress', () => {
      const plannerLive = {
        role: 'planner',
        reason: 'activate',
        plan: null,
        sessionTodos: [],
        activeCard: {
          openSeq: 10,
          role: 'planner',
          startedAt: 1,
          latestTool: null,
          asks: [],
          todos: [
            { no: 1, text: 'Read file', status: 'completed' },
            { no: 2, text: 'Write plan', status: 'in_progress' },
          ],
          replies: [],
        },
      }
      assert.deepEqual(__test.sessionTodosOf(plannerLive), [])
      const badge = __test.dockTaskBadgeOf(plannerLive, [], true, tWithParams)
      assert.equal(badge.kind, 'plan')
      assert.equal(badge.text, 'dockPlanTodoProgress{"done":"1","total":"2"}')
    })

    it('(j) planner phase card shows live blue todos, collapses when closed, and toggles open on click', () => {
      __test.cardFoldStore.reset()
      try {
      const todos = [
        { no: 1, text: 'Inspect projection.ts', status: 'completed' },
        { no: 2, text: 'Draft plan', status: 'in_progress' },
      ]
      resetFakeState()
      const liveEl = renderWithState(() => __test.OrchestratorPhaseCard({
        t: tWithParams,
        node: {
          data: {
            seq: 10, time: 1_700_000_000_000, closeTime: null,
            role: 'planner', prev: 'off', reason: 'activate', reviewRound: 0,
            plan: '', model: 'opus', closed: false, closedReason: '', closedCard: null,
            phase: null, phaseSteps: 0,
          },
        },
        useProjection: () => ({
          role: 'planner', running: true, phase: { toolCalls: 2, toolFailures: 0, reasoningBlocks: 1 },
          activeCard: { openSeq: 10, role: 'planner', startedAt: 1, latestTool: null, asks: [], todos, replies: [] },
        }),
      }))
      const liveTexts = textsOf(liveEl)
      assert.ok(liveTexts.includes('cardPlannerTodoTitle{}'))
      assert.ok(liveTexts.includes('Inspect projection.ts'))
      assert.ok(liveTexts.includes('Draft plan'))
      assert.equal(propsOf(liveEl, 'dsh-orc-todoBox')[0]?.['data-role'], 'planner')

      resetFakeState()
      const closedData = {
        seq: 10, time: 1_700_000_000_000, closeTime: 1_700_000_010_000,
        role: 'planner', prev: 'executor', reason: 'review', reviewRound: 1,
        plan: '# P', model: 'opus', closed: true, closedReason: 'handoff',
        closedCard: {
          openSeq: 10, role: 'planner', startedAt: 1, latestTool: null, asks: [],
          todos: todos.map(t => ({ ...t, status: 'completed' })),
          replies: [],
        },
        phase: { toolCalls: 2, toolFailures: 0, reasoningBlocks: 1 },
        phaseSteps: 0,
      }
      const expandedByDefaultEl = renderWithState(() => __test.OrchestratorPhaseCard({ t: tWithParams, node: { data: closedData } }))
      assert.ok(textsOf(expandedByDefaultEl).includes('cardReviewTodoCollapsed{"done":"2","total":"2"}'))
      assert.ok(textsOf(expandedByDefaultEl).includes('Inspect projection.ts'), 'closed planner todos render expanded by default')

      const toggleBtn = propsOf(expandedByDefaultEl, 'dsh-orc-todoCollapseBtn').find(p => p['data-action'] === 'toggle-planner-todos')
      assert.ok(toggleBtn, 'closed planner todo collapse button exists')
      ;(toggleBtn.onClick as () => void)()
      const collapsedEl = renderWithState(() => __test.OrchestratorPhaseCard({ t: tWithParams, node: { data: closedData } }))
      assert.equal(textsOf(collapsedEl).includes('Inspect projection.ts'), false, 'clicking toggle collapses closed planner todos')

      const expandBtn = propsOf(collapsedEl, 'dsh-orc-todoCollapseBtn').find(p => p['data-action'] === 'toggle-planner-todos')
      assert.ok(expandBtn, 'closed planner todo expand button exists')
      ;(expandBtn.onClick as () => void)()
      const reExpandedEl = renderWithState(() => __test.OrchestratorPhaseCard({ t: tWithParams, node: { data: closedData } }))
      assert.ok(textsOf(reExpandedEl).includes('Inspect projection.ts'), 'clicking toggle again re-expands closed planner todos')
      } finally {
        __test.cardFoldStore.reset()
      }
    })

    it('(k) plannerTimelineDefinition captures handoffPlan/handoffNotes and card renders R0 expanded / R1 notes-first', () => {
      __test.cardFoldStore.reset()
      try {
      const pDef = __test.plannerTimelineDefinition
      const startState = pDef.start({ matches: [] }, {
        role: 'start',
        event: {
          seq: 10, time: 1_700_000_000_000,
          data: { role: 'planner', prev: 'off', reason: 'activate', reviewRound: 0, plan: null, selection: { model: 'opus' } },
        },
      }) as Record<string, unknown>
      assert.equal(startState.handoffPlan, '')
      assert.equal(startState.handoffNotes, '')

      const r0Plan = '# Fix bug\n\n## Steps\n1. Edit code\n2. Run tests'
      const r0Closed = pDef.update({ state: startState }, {
        role: 'end',
        event: {
          seq: 20, time: 1_700_000_010_000,
          data: {
            role: 'executor', prev: 'planner', reason: 'handoff', reviewRound: 0,
            plan: r0Plan, notes: null, planTruncated: true,
            closedCard: { openSeq: 10, role: 'planner', startedAt: 1, latestTool: null, asks: [], todos: [], replies: [] },
          },
        },
      }) as Record<string, unknown>
      assert.equal(r0Closed.handoffPlan, r0Plan)
      assert.equal(r0Closed.handoffNotes, '')
      assert.equal(r0Closed.handoffTruncated, true)

      // R0: Plan expanded by default
      resetFakeState()
      const r0El = renderWithState(() => __test.OrchestratorPhaseCard({ t: tWithParams, node: { data: r0Closed } }))
      assert.ok(textsOf(r0El).includes('handoffPlanLabel{}'))
      assert.equal(propsOf(r0El, 'dsh-orc-handoffBlock').find(p => p['data-kind'] === 'plan')?.['data-open'], '1')
      assert.ok(textsOf(r0El).some(t => t.includes('1. Edit code')))

      // R1: Notes expanded by default, Plan collapsed until clicked
      const r1Closed = {
        ...r0Closed,
        reviewRound: 1,
        handoffNotes: 'Please add unit tests.',
      }
      resetFakeState()
      const r1El = renderWithState(() => __test.OrchestratorPhaseCard({ t: tWithParams, node: { data: r1Closed } }))
      assert.equal(propsOf(r1El, 'dsh-orc-handoffBlock').find(p => p['data-kind'] === 'notes')?.['data-open'], '1')
      assert.equal(propsOf(r1El, 'dsh-orc-handoffBlock').find(p => p['data-kind'] === 'plan')?.['data-open'], '0')
      assert.ok(textsOf(r1El).some(t => t.includes('Please add unit tests.')))
      assert.equal(textsOf(r1El).some(t => t.includes('1. Edit code')), false, 'R1 full plan stays collapsed initially')

      const planToggle = propsOf(r1El, 'dsh-orc-handoffToggle').find(p => p['data-action'] === 'toggle-handoff-plan')
      assert.ok(planToggle)
      ;(planToggle.onClick as () => void)()
      const r1Expanded = renderWithState(() => __test.OrchestratorPhaseCard({ t: tWithParams, node: { data: r1Closed } }))
      assert.ok(textsOf(r1Expanded).some(t => t.includes('1. Edit code')), 'clicking R1 plan toggle expands full plan')

      // cardCopyText fallback copies handoff notes + plan when replies is empty
      assert.equal(__test.cardCopyText({ replies: [], handoffNotes: 'Fix X', handoffPlan: '# P' }), 'Fix X\n\n# P')
      assert.equal(__test.cardCopyText({ replies: [{ seq: 1, text: 'Reply' }], handoffPlan: '# P' }), 'Reply')
      } finally {
        __test.cardFoldStore.reset()
      }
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
    assert.match(__test.DOCK_CSS, /\.dsh-orc-right\{[^}]*flex:0 1 auto;margin-left:auto;min-width:0/)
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

  it('plannerExtraTools resolves workspace → global, omitted workspace key inherits, explicit [] clears global', () => {
    const base = draft({ plannerExtraTools: ['webfetch', 'compress'] })
    assert.deepEqual(__test.applied(base, {}).plannerExtraTools, ['webfetch', 'compress'])
    assert.deepEqual(__test.applied(base, { plannerExtraTools: ['search_context'] }).plannerExtraTools, ['search_context'])
    assert.deepEqual(__test.applied(base, { plannerExtraTools: [] }).plannerExtraTools, [])
  })

  it('workspaceOps sets plannerExtraTools, persists explicit [] over non-empty global, unsets when reverted to global, and preserves sibling overrides', () => {
    const base = draft({ plannerExtraTools: ['webfetch'] })
    assert.deepEqual(
      __test.workspaceOps(base, '/w', draft({ plannerExtraTools: ['search_context'] }), {}),
      [{ op: 'set', path: ['workspaces', '/w', 'plannerExtraTools'], value: ['search_context'] }],
    )
    assert.deepEqual(
      __test.workspaceOps(base, '/w', draft({ plannerExtraTools: [] }), {}),
      [{ op: 'set', path: ['workspaces', '/w', 'plannerExtraTools'], value: [] }],
    )
    assert.deepEqual(
      __test.workspaceOps(base, '/w', draft({ plannerExtraTools: ['webfetch'] }), { plannerExtraTools: ['search_context'] }),
      [
        { op: 'unset', path: ['workspaces', '/w', 'plannerExtraTools'] },
        { op: 'unset', path: ['workspaces', '/w'] },
      ],
    )
    assert.deepEqual(
      __test.workspaceOps(base, '/w', draft({ enabled: false, plannerExtraTools: ['webfetch'] }), { enabled: false, plannerExtraTools: ['search_context'] }),
      [{ op: 'unset', path: ['workspaces', '/w', 'plannerExtraTools'] }],
      'sibling overrides stay when only plannerExtraTools is reverted',
    )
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
  const mount = (
    value: Record<string, unknown>,
    answer: (call: Call, n: number) => Promise<boolean> = async () => true,
    translate: Translate = t,
  ) => {
    resetFakeState()
    const calls: Call[] = []
    const state = { status: 'ready', writable: true, revision: 7, value: { ...base, ...value } }
    const render = () => renderWithState(() => __test.FormBody?.({
      t: translate, state,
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
    // Simulate the host unmounting FormBody: run every registered effect cleanup.
    const unmount = () => {
      for (const effect of currentFakeEffects) {
        effect.cleanup?.()
        effect.cleanup = undefined
      }
    }
    return { render, byProp, rolesOf, calls, unmount }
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

  it('two invalid fields keep both inline errors (merged per key, not replaced)', () => {
    const { render, byProp } = mount({})
    const page = render()
    const stepCap = byProp(page, 'data-field').find(p => p['data-field'] === 'executorStepCap')
    const fail = byProp(page, 'data-field').find(p => p['data-field'] === 'toolFailThreshold')
    ;(stepCap!['onChange'] as (e: { target: { value: string } }) => void)({ target: { value: '9999' } })
    ;(fail!['onChange'] as (e: { target: { value: string } }) => void)({ target: { value: '0' } })
    const errors = byProp(render(), 'data-error').map(p => p['data-error'])
    assert.ok(errors.includes('executorStepCap'), 'the first invalid field keeps its error')
    assert.ok(errors.includes('toolFailThreshold'), 'the second invalid field must not overwrite the first')
  })

  it('a commit-time validation failure flags field rows only (no notice, no Retry)', async () => {
    const { render, byProp, calls } = mount({})
    const page = render()
    const input = byProp(page, 'data-field').find(p => p['data-field'] === 'executorStepCap')
    ;(input!['onChange'] as (e: { target: { value: string } }) => void)({ target: { value: '9999' } })
    await new Promise(resolve => setTimeout(resolve, 500))
    const after = render()
    assert.equal(calls.length, 0, 'an invalid value must never reach mutate')
    assert.ok(byProp(after, 'data-error').some(p => p['data-error'] === 'executorStepCap'), 'the error stays on the field row')
    assert.equal(byProp(after, 'data-action').some(p => p['data-action'] === 'retry'), false, 'validation failure must not render the notice Retry')
  })

  it('an invalid combo name flags the input inline, never mutates, and clears when typing again', () => {
    const { render, byProp, calls } = mount({})
    const page = render()
    const input = byProp(page, 'data-field').find(p => p['data-field'] === 'comboNew')
    assert.equal(input!['aria-invalid'], undefined, 'no error yet')
    ;(input!['onChange'] as (e: { target: { value: string } }) => void)({ target: { value: 'Bad_Name' } })
    const addBtn = byProp(render(), 'data-action').find(p => p['data-action'] === 'comboNew')
    ;(addBtn!['onClick'] as () => void)()
    const after = render()
    const error = byProp(after, 'data-error').find(p => p['data-error'] === 'comboNew')
    assert.ok(error, 'the name error must render with data-error="comboNew"')
    assert.equal(byProp(after, 'data-action').some(p => p['data-action'] === 'retry'), false, 'a local input error must not use the notice bar')
    assert.equal(calls.length, 0, 'an invalid name must never reach mutate')
    const flaggedInput = byProp(after, 'data-field').find(p => p['data-field'] === 'comboNew')
    assert.equal(flaggedInput!['aria-invalid'], true, 'the input is flagged aria-invalid')
    assert.equal(flaggedInput!['aria-describedby'], 'dsh-orc-cfg-combo-new-error', 'aria-describedby points at the error node')
    const described = byProp(after, 'id').find(p => p['id'] === 'dsh-orc-cfg-combo-new-error')
    assert.ok(described, 'the error node carries the described id')
    ;((byProp(after, 'data-field').find(p => p['data-field'] === 'comboNew'))!['onChange'] as (e: { target: { value: string } }) => void)({ target: { value: 'glm' } })
    assert.equal(byProp(render(), 'data-error').some(p => p['data-error'] === 'comboNew'), false, 'typing again clears the error')
  })

  it('an invalid number marks its control aria-invalid and clears the flag with the error', async () => {
    const { render, byProp, calls } = mount({})
    const page = render()
    const input = byProp(page, 'data-field').find(p => p['data-field'] === 'executorStepCap')
    assert.equal(input!['aria-invalid'], undefined, 'a valid value carries no invalid flag')
    ;(input!['onChange'] as (e: { target: { value: string } }) => void)({ target: { value: '9999' } })
    await new Promise(resolve => setTimeout(resolve, 500))
    const after = render()
    assert.equal(calls.length, 0, 'the invalid value is still never written')
    const flagged = byProp(after, 'data-field').find(p => p['data-field'] === 'executorStepCap')
    assert.equal(flagged!['aria-invalid'], true, 'the control itself is flagged aria-invalid')
    assert.equal(flagged!['aria-describedby'], 'dsh-orc-cfg-err-executorStepCap', 'aria-describedby points at the row error node')
    const described = byProp(after, 'id').find(p => p['id'] === 'dsh-orc-cfg-err-executorStepCap')
    assert.ok(described, 'the described error node renders')
    assert.equal(described!['data-error'], 'executorStepCap', 'the described node is the data-error node')
    ;((byProp(after, 'data-field').find(p => p['data-field'] === 'executorStepCap'))!['onChange'] as (e: { target: { value: string } }) => void)({ target: { value: '12' } })
    await new Promise(resolve => setTimeout(resolve, 500))
    const cleared = render()
    assert.equal(byProp(cleared, 'data-error').some(p => p['data-error'] === 'executorStepCap'), false, 'a valid value clears the error text')
    const unflagged = byProp(cleared, 'data-field').find(p => p['data-field'] === 'executorStepCap')
    assert.equal(unflagged!['aria-invalid'], undefined, 'the invalid flag clears with the error')
    assert.equal(unflagged!['aria-describedby'], undefined, 'the describedby reference clears with the error')
  })

  it('an invalid extra-tools value marks the text control aria-invalid and clears the flag with the error', async () => {
    const { render, byProp, calls } = mount({})
    const page = render()
    const input = byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    assert.equal(input!['aria-invalid'], undefined, 'a valid list carries no invalid flag')
    ;(input!['onChange'] as (e: { target: { value: string } }) => void)({ target: { value: 'bad name!' } })
    await new Promise(resolve => setTimeout(resolve, 500))
    const after = render()
    assert.equal(calls.length, 0, 'an invalid tool name is never written')
    const flagged = byProp(after, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    assert.equal(flagged!['aria-invalid'], true, 'the text control is flagged aria-invalid')
    assert.equal(flagged!['aria-describedby'], 'dsh-orc-cfg-err-plannerExtraTools', 'aria-describedby points at the row error node')
    const described = byProp(after, 'id').find(p => p['id'] === 'dsh-orc-cfg-err-plannerExtraTools')
    assert.ok(described && described['data-error'] === 'plannerExtraTools', 'the described node is the data-error node')
    ;((byProp(after, 'data-field').find(p => p['data-field'] === 'plannerExtraTools'))!['onChange'] as (e: { target: { value: string } }) => void)({ target: { value: 'read_file' } })
    ;((byProp(after, 'data-field').find(p => p['data-field'] === 'plannerExtraTools'))!['onBlur'] as () => void)()
    await new Promise(resolve => setImmediate(resolve))
    const cleared = render()
    assert.equal(byProp(cleared, 'data-error').some(p => p['data-error'] === 'plannerExtraTools'), false, 'a valid value clears the error text')
    const unflagged = byProp(cleared, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    assert.equal(unflagged!['aria-invalid'], undefined, 'the invalid flag clears with the error')
    assert.equal(unflagged!['aria-describedby'], undefined, 'the describedby reference clears with the error')
  })

  it('a route error marks every route control aria-invalid via the section error node', () => {
    const { byProp } = mount({})
    const base = {
      role: 'planner', t, values: { planner: route('p', 'm') }, groups: [],
      catalogStatus: 'ready', disabled: false, onRoute: () => {}, feedback: null,
    }
    const clean = __test.RoleSection?.({ ...base, error: null }) as unknown as FakeElement
    const cleanControls = byProp(clean, 'data-field').filter(p => String(p['data-field']).startsWith('planner.'))
    assert.ok(cleanControls.length >= 3, 'the three route controls render')
    for (const control of cleanControls) {
      assert.equal(control['aria-invalid'], undefined, 'no route error: no invalid flag')
      assert.equal(control['aria-describedby'], undefined)
    }
    const invalid = __test.RoleSection?.({
      ...base, error: 'errRoutes', errorId: 'dsh-orc-cfg-err-planner',
    }) as unknown as FakeElement
    const errorNode = byProp(invalid, 'data-error').find(p => p['data-error'] === 'planner')
    assert.ok(errorNode, 'the route error renders with its data-error key')
    assert.equal(errorNode!['id'], 'dsh-orc-cfg-err-planner', 'the error node carries the described id')
    const invalidControls = byProp(invalid, 'data-field').filter(p => String(p['data-field']).startsWith('planner.'))
    assert.ok(invalidControls.length >= 3, 'the three route controls render')
    for (const control of invalidControls) {
      assert.equal(control['aria-invalid'], true, 'a route error flags the control invalid')
      assert.equal(control['aria-describedby'], 'dsh-orc-cfg-err-planner', 'aria-describedby targets the section error node')
    }
  })

  it('a duplicate combo name flags the input inline and a valid add clears it', () => {
    const { render, byProp, calls } = mount({ combos: { glm: { planner: route('p', 'm'), executor: route('p', 'm') } } })
    const page = render()
    const input = byProp(page, 'data-field').find(p => p['data-field'] === 'comboNew')
    ;(input!['onChange'] as (e: { target: { value: string } }) => void)({ target: { value: 'glm' } })
    const addBtn = byProp(render(), 'data-action').find(p => p['data-action'] === 'comboNew')
    ;(addBtn!['onClick'] as () => void)()
    assert.ok(byProp(render(), 'data-error').some(p => p['data-error'] === 'comboNew'), 'a duplicate name shows inline')
    assert.equal(calls.length, 0, 'a duplicate name must never reach mutate')
    const fixed = render()
    ;((byProp(fixed, 'data-field').find(p => p['data-field'] === 'comboNew'))!['onChange'] as (e: { target: { value: string } }) => void)({ target: { value: 'glm2' } })
    const addBtn2 = byProp(render(), 'data-action').find(p => p['data-action'] === 'comboNew')
    ;(addBtn2!['onClick'] as () => void)()
    assert.equal(byProp(render(), 'data-error').some(p => p['data-error'] === 'comboNew'), false, 'a valid add clears the error')
  })

  it('a valid number is NOT written while typing and is written once on blur', async () => {
    const { render, byProp, calls } = mount({})
    const page = render()
    const input = byProp(page, 'data-field').find(p => p['data-field'] === 'maxReviewRounds')
    ;(input!['onChange'] as (e: { target: { value: string } }) => void)({ target: { value: '8' } })
    await new Promise(resolve => setTimeout(resolve, 500))
    assert.equal(calls.length, 0, 'typing must never write, even after the old debounce window')
    const typed = byProp(render(), 'data-field').find(p => p['data-field'] === 'maxReviewRounds')
    assert.equal(typed!['value'], 8, 'the typed value stays in the draft')
    ;(typed!['onBlur'] as () => void)()
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(calls.length, 1, 'blur issues exactly one write')
    assert.deepEqual(calls[0].ops, [{ op: 'set', path: ['maxReviewRounds'], value: 8 }])
    ;(typed!['onBlur'] as () => void)()
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(calls.length, 1, 'a second blur without edits writes nothing')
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
    assert.equal(retry!['disabled'], false, 'the refusal leaves the Retry clickable (only a write in flight disables it)')
    assert.equal(calls.length, 1, 'nothing re-sent until Retry is clicked')
    answer = true
    ;(retry!['onClick'] as () => void)()
    // Synchronously after the click the retry write is in flight: the notice
    // stays up and the Retry disables until the write settles.
    const inFlight = render()
    assert.equal(byProp(inFlight, 'data-action').find(p => p['data-action'] === 'retry')?.['disabled'], true, 'the Retry disables while the retry write is in flight')
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(calls.length, 2, 'Retry re-sends the write')
    assert.deepEqual(calls[1].ops, calls[0].ops, 'Retry carries the same change')
    assert.equal(calls[1].revision, undefined, 'Retry must not re-send a stale revision')
  })

  it('the notice bar is a full row under the tab bar; the footer keeps only the current-effective line', async () => {
    const { render, byProp } = mount({}, async () => false)
    const page = render()
    const checkbox = byProp(page, 'data-field').find(p => p['data-field'] === 'enabled')
    ;(checkbox!['onChange'] as (e: { target: { checked: boolean } }) => void)({ target: { checked: false } })
    await new Promise(resolve => setImmediate(resolve))
    const refused = render()
    // DOM order (03 §2.3): version row → notice → tabpanels → footer.
    const order: string[] = []
    const els: FakeElement[] = []
    const walk = (node: unknown): void => {
      if (node === null || node === undefined || typeof node !== 'object') return
      if (Array.isArray(node)) { node.forEach(walk); return }
      const el = node as FakeElement
      els.push(el)
      const props = el.props ?? {}
      if (props['data-version-row'] !== undefined) order.push('bar')
      if (props['data-role'] === 'notice') order.push('notice')
      if (props['role'] === 'tabpanel') order.push('panel')
      if (props['data-footer'] !== undefined) order.push('footer')
      if (Array.isArray(el.children)) el.children.forEach(walk)
    }
    walk(refused)
    const barAt = order.indexOf('bar')
    const noticeAt = order.indexOf('notice')
    const panelAt = order.indexOf('panel')
    const footerAt = order.indexOf('footer')
    assert.ok(barAt !== -1 && noticeAt > barAt, 'the notice renders below the tab bar')
    assert.ok(panelAt !== -1 && noticeAt < panelAt, 'the notice renders above the tabpanels')
    assert.ok(footerAt !== -1 && noticeAt < footerAt, 'the notice renders above the footer')
    assert.equal(byProp(refused, 'data-action').filter(p => p['data-action'] === 'retry').length, 1, 'Retry stays unique in the tree')
    // The footer keeps the read-only current line (live=off) and never shows
    // the failure copy; the notice owns it through role=alert.
    const footerEl = els.find(el => el.props['data-footer'] !== undefined)!
    const footerTexts = textsOf(footerEl)
    assert.ok(footerTexts.join(' ').includes('currentTitle'), 'the footer still shows the current-effective line')
    assert.equal(footerTexts.join(' ').includes('refused'), false, 'the footer no longer carries the failure copy')
    const statusLine = (byProp(refused, 'role') as unknown as Record<string, unknown>[]).find(p => p['role'] === 'status')
    assert.ok(statusLine, 'the footer line keeps role=status')
    assert.equal(statusLine!['aria-live'], 'off', 'the current line is deliberately not live')
    // Switching tabs is local navigation: the notice stays.
    const loopTab = byProp(refused, 'data-tab').find(p => p['data-tab'] === 'loop')
    ;(loopTab!['onClick'] as () => void)()
    const onLoop = render()
    assert.ok(byProp(onLoop, 'data-role').some(p => p['data-role'] === 'notice'), 'the notice persists across a tab switch')
  })

  // Inline write feedback per field row (03-ia-design-spec-v2 §6.2, 05 §3.3-5).
  const fbOf = (page: unknown, key: string): FakeElement | undefined => {
    const walk = (node: unknown): FakeElement[] => {
      if (node === null || node === undefined || typeof node !== 'object') return []
      if (Array.isArray(node)) return node.flatMap(child => walk(child))
      const el = node as FakeElement
      const own = el.props['data-feedback'] === key ? [el] : []
      return [...own, ...(Array.isArray(el.children) ? el.children.flatMap(child => walk(child)) : [])]
    }
    return walk(page)[0]
  }
  const tick = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

  it('a successful write shows 已保存 on the edited row and clears it after 2.5s', async () => {
    const { render, byProp, calls } = mount({})
    const page = render()
    const checkbox = byProp(page, 'data-field').find(p => p['data-field'] === 'enabled')
    ;(checkbox!['onChange'] as (e: { target: { checked: boolean } }) => void)({ target: { checked: false } })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(calls.length, 1)
    const after = render()
    const fb = fbOf(after, 'enabled')
    assert.ok(fb, 'the edited row carries the feedback slot')
    assert.equal(fb!.props['data-feedback-state'], 'saved')
    assert.equal(fb!.children[0], 'saveSaved', 'the row shows the saved copy')
    assert.equal(fb!.props['aria-live'], undefined, 'row success feedback is deliberately not a live region')
    assert.equal(fb!.props['role'], undefined, 'row success feedback announces nothing')
    assert.equal(fbOf(after, 'quotaEnabled'), undefined, 'no feedback leaks onto untouched rows')
    await tick(2600)
    assert.equal(fbOf(render(), 'enabled'), undefined, 'the saved feedback disappears after 2.5s')
  })

  it('a write that settles within 150ms never flashes 保存中', async () => {
    const { render, byProp } = mount({})
    const page = render()
    const checkbox = byProp(page, 'data-field').find(p => p['data-field'] === 'enabled')
    ;(checkbox!['onChange'] as (e: { target: { checked: boolean } }) => void)({ target: { checked: false } })
    await tick(80)
    const after = render()
    assert.equal(byProp(after, 'data-feedback').some(p => p['data-feedback-state'] === 'saving'), false, 'no saving flash on a fast write')
    assert.equal(fbOf(after, 'enabled')?.props['data-feedback-state'], 'saved')
  })

  it('a write still in flight after 150ms shows 保存中, then 已保存', async () => {
    const { render, byProp } = mount({}, async () => { await tick(300); return true })
    const page = render()
    const checkbox = byProp(page, 'data-field').find(p => p['data-field'] === 'enabled')
    ;(checkbox!['onChange'] as (e: { target: { checked: boolean } }) => void)({ target: { checked: false } })
    await tick(250)
    const during = render()
    assert.equal(fbOf(during, 'enabled')?.props['data-feedback-state'], 'saving', 'a slow write shows the saving state')
    await tick(150)
    assert.equal(fbOf(render(), 'enabled')?.props['data-feedback-state'], 'saved')
  })

  it('Retry success shows 已保存 on the pending field row and clears the notice and its Retry', async () => {
    let answer = false
    const { render, byProp, calls } = mount({}, async () => answer)
    const page = render()
    const checkbox = byProp(page, 'data-field').find(p => p['data-field'] === 'enabled')
    ;(checkbox!['onChange'] as (e: { target: { checked: boolean } }) => void)({ target: { checked: false } })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(fbOf(render(), 'enabled'), undefined, 'a refused write leaves no row success feedback')
    const retry = byProp(render(), 'data-action').find(p => p['data-action'] === 'retry')
    assert.ok(retry, 'a refused write offers Retry')
    answer = true
    ;(retry!['onClick'] as () => void)()
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(calls.length, 2)
    const after = render()
    assert.equal(fbOf(after, 'enabled')?.props['data-feedback-state'], 'saved', 'Retry success lands on the pending field row')
    assert.equal(byProp(after, 'data-action').some(p => p['data-action'] === 'retry'), false, 'the notice (and its unique Retry) is gone')
  })

  it('a legal field blocked by another invalid field shows the autosaveInvalid warning on its own row', async () => {
    const { render, byProp, calls } = mount({})
    const page = render()
    const cap = byProp(page, 'data-field').find(p => p['data-field'] === 'executorStepCap')
    ;(cap!['onChange'] as (e: { target: { value: string } }) => void)({ target: { value: '9999' } })
    await tick(500)
    assert.equal(calls.length, 0, 'the invalid edit never reaches mutate')
    const checkbox = byProp(render(), 'data-field').find(p => p['data-field'] === 'enabled')
    ;(checkbox!['onChange'] as (e: { target: { checked: boolean } }) => void)({ target: { checked: false } })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(calls.length, 0, 'the blocked write never reaches mutate either')
    const after = render()
    const warn = fbOf(after, 'enabled')
    assert.ok(warn, 'the blocked legal row carries a feedback slot')
    assert.equal(warn!.props['data-feedback-state'], 'warn')
    assert.equal(warn!.children[0], 'autosaveInvalid', 'the shared warning copy shows on the blocked row')
    assert.equal(warn!.props['aria-invalid'], undefined, 'the blocked field is not flagged invalid')
    assert.ok(byProp(after, 'data-error').some(p => p['data-error'] === 'executorStepCap'), 'the invalid field keeps its own red error')
  })

  it('issue #68: clears stale warn feedback after a subsequent valid save or clean no-op, and footer reflects accepted config only', async () => {
    const footerTextOf = (page: unknown): string => {
      const walk = (node: unknown): FakeElement[] => {
        if (node === null || node === undefined || typeof node !== 'object') return []
        if (Array.isArray(node)) return node.flatMap(walk)
        const el = node as FakeElement
        return [
          ...(el.props && el.props['data-footer'] !== undefined ? [el] : []),
          ...(Array.isArray(el.children) ? el.children.flatMap(walk) : []),
        ]
      }
      const el = walk(page)[0]
      assert.ok(el, 'footer renders')
      return textsOf(el).join(' ')
    }

    // 1. Combo repro: create agent-plan, set Planner only (blocked -> warn),
    // verify footer still shows unconfigured accepted state; then fill Executor
    // -> save succeeds, Planner's stale warn clears, Executor shows saved, footer updates.
    const { render, byProp, calls } = mount({ combos: {} })
    const initial = render()
    const comboInput = byProp(initial, 'data-field').find(p => p['data-field'] === 'comboNew')
    ;(comboInput!['onChange'] as (e: { target: { value: string } }) => void)({ target: { value: 'agent-plan' } })
    const createBtn = byProp(render(), 'data-action').find(p => p['data-action'] === 'comboNew')
    ;(createBtn!['onClick'] as () => void)()
    await new Promise(resolve => setImmediate(resolve))
    const callsAfterCreate = calls.length

    const findRoleSections = (node: unknown): FakeElement[] => {
      if (node === null || node === undefined || typeof node !== 'object') return []
      if (Array.isArray(node)) return node.flatMap(findRoleSections)
      const el = node as FakeElement
      return [
        ...(el.type === __test.RoleSection ? [el] : []),
        ...(Array.isArray(el.children) ? el.children.flatMap(findRoleSections) : []),
      ]
    }
    const roleSectionOf = (role: string): FakeElement => {
      const found = findRoleSections(render()).find(el => el.props['role'] === role)
      assert.ok(found, `${role} RoleSection renders`)
      return found
    }
    const onRouteOf = (role: string, fieldName: string, value: string) => {
      ;(roleSectionOf(role).props['onRoute'] as (r: string, f: string, v: string) => void)(role, fieldName, value)
    }

    onRouteOf('planner', 'provider', 'p')
    await new Promise(resolve => setImmediate(resolve))
    onRouteOf('planner', 'model', 'strong')
    await new Promise(resolve => setImmediate(resolve))

    assert.equal(calls.length, callsAfterCreate, 'incomplete combo must not save')
    const blockedPage = render()
    const blockedPlannerFb = (findRoleSections(blockedPage).find(el => el.props['role'] === 'planner')?.props['feedback'] as FakeElement | null)
    assert.equal(blockedPlannerFb?.props['data-feedback-state'], 'warn')
    assert.match(footerTextOf(blockedPage), /notConfigured → notConfigured/, 'footer must show accepted empty routes, not unsaved planner draft')

    onRouteOf('executor', 'provider', 'p')
    await new Promise(resolve => setImmediate(resolve))
    onRouteOf('executor', 'model', 'cheap')
    await new Promise(resolve => setImmediate(resolve))

    assert.equal(calls.length, callsAfterCreate + 1, 'complete combo saves once')
    const savedPage = render()
    const savedPlannerFb = (findRoleSections(savedPage).find(el => el.props['role'] === 'planner')?.props['feedback'] as FakeElement | null)
    const savedExecutorFb = (findRoleSections(savedPage).find(el => el.props['role'] === 'executor')?.props['feedback'] as FakeElement | null)
    assert.equal(savedPlannerFb, null, 'stale warn on planner clears once combo saves')
    assert.equal(savedExecutorFb?.props['data-feedback-state'], 'saved')
    assert.match(footerTextOf(savedPage), /p\/strong → p\/cheap/, 'footer updates to confirmed accepted combo routes')

    // 2. Clean no-op (reverting invalid edit) clears warn feedback too; refused enabled toggle does not leak into footer.
    const rig2 = mount({ enabled: false })
    const cap2 = rig2.byProp(rig2.render(), 'data-field').find(p => p['data-field'] === 'executorStepCap')
    ;(cap2!['onChange'] as (e: { target: { value: string } }) => void)({ target: { value: '9999' } })
    await tick(500)
    const enabled2 = rig2.byProp(rig2.render(), 'data-field').find(p => p['data-field'] === 'enabled')
    ;(enabled2!['onChange'] as (e: { target: { checked: boolean } }) => void)({ target: { checked: true } })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(fbOf(rig2.render(), 'enabled')?.props['data-feedback-state'], 'warn')
    assert.match(footerTextOf(rig2.render()), /currentOff/, 'unsaved enabled=true must not remove currentOff from footer')
    const capRevert = rig2.byProp(rig2.render(), 'data-field').find(p => p['data-field'] === 'executorStepCap')
    ;(capRevert!['onChange'] as (e: { target: { value: string } }) => void)({ target: { value: '0' } })
    ;(capRevert!['onBlur'] as () => void)()
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(fbOf(rig2.render(), 'enabled'), undefined, 'resolving invalid edit clears stale warn feedback')

    // 2b. Clean no-op (ops.length === 0) clears warn feedback too.
    const rig2b = mount({ enabled: false, executorStepCap: 0 })
    const cap2b = rig2b.byProp(rig2b.render(), 'data-field').find(p => p['data-field'] === 'executorStepCap')
    ;(cap2b!['onChange'] as (e: { target: { value: string } }) => void)({ target: { value: '9999' } })
    const en2b = rig2b.byProp(rig2b.render(), 'data-field').find(p => p['data-field'] === 'enabled')
    ;(en2b!['onChange'] as (e: { target: { checked: boolean } }) => void)({ target: { checked: false } })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(fbOf(rig2b.render(), 'enabled')?.props['data-feedback-state'], 'warn')
    const cap2bRevert = rig2b.byProp(rig2b.render(), 'data-field').find(p => p['data-field'] === 'executorStepCap')
    ;(cap2bRevert!['onChange'] as (e: { target: { value: string } }) => void)({ target: { value: '0' } })
    ;(cap2bRevert!['onBlur'] as () => void)()
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(rig2b.calls.length, 0, 'clean revert sends zero ops')
    assert.equal(fbOf(rig2b.render(), 'enabled'), undefined, 'clean no-op clears stale warn feedback')

    const rig3 = mount({ enabled: false }, async () => false)
    const en3 = rig3.byProp(rig3.render(), 'data-field').find(p => p['data-field'] === 'enabled')
    ;(en3!['onChange'] as (e: { target: { checked: boolean } }) => void)({ target: { checked: true } })
    await new Promise(resolve => setImmediate(resolve))
    assert.match(footerTextOf(rig3.render()), /currentOff/, 'refused enabled write must not flip footer')
  })

  it('queued and settled writes keep each field feedback on its own row (no cross-talk)', async () => {
    const { render, byProp } = mount({ quotaEnabled: true }, async () => { await tick(40); return true })
    const page = render()
    const enabled = byProp(page, 'data-field').find(p => p['data-field'] === 'enabled')
    ;(enabled!['onChange'] as (e: { target: { checked: boolean } }) => void)({ target: { checked: false } })
    const quota = byProp(page, 'data-field').find(p => p['data-field'] === 'quotaEnabled')
    ;(quota!['onChange'] as (e: { target: { checked: boolean } }) => void)({ target: { checked: false } })
    await tick(300)
    const after = render()
    assert.equal(fbOf(after, 'enabled')?.props['data-feedback-state'], 'saved')
    assert.equal(fbOf(after, 'quotaEnabled')?.props['data-feedback-state'], 'saved', 'the queued change reports on its own row')
    assert.equal(byProp(after, 'data-feedback').filter(p => p['data-feedback-state'] === 'saved').length, 2, 'exactly the two edited rows show saved')
  })

  it('adds the saveSaving/saveSaved pair to both locales', () => {
    assert.equal(__test.dictionaries.zh.saveSaving, '保存中…')
    assert.equal(__test.dictionaries.zh.saveSaved, '已保存')
    assert.equal(__test.dictionaries.en.saveSaving, 'Saving…')
    assert.equal(__test.dictionaries.en.saveSaved, 'Saved')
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
    assert.equal(calls.length, 2, 'typing a custom category writes nothing')
    ;(custom!['onBlur'] as () => void)()
    await new Promise(resolve => setImmediate(resolve))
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

  // ---- typing only drafts; the write happens on blur -----------------------
  const fire = (props: Record<string, unknown> | undefined, name: string, event?: unknown) => {
    const handler = props?.[name] as ((e: unknown) => void) | undefined
    assert.equal(typeof handler, 'function', `${name} handler must exist`)
    handler!(event)
  }
  const typed = (page: unknown, name: string) => byPropOf(page, 'data-field').find(p => p['data-field'] === name)
  const settle = async () => { for (let i = 0; i < 3; i += 1) await new Promise(resolve => setImmediate(resolve)) }

  it('typing multiple characters into every text/number field issues zero writes, even after idling past the old debounce', async () => {
    const { render, calls, rolesOf } = mount({ decisionModel: '', askStyle: 'none', plannerExtraTools: [] })
    let page = render()
    for (const chunk of ['j', 'je', 'jev', 'jev-1.14']) {
      fire(typed(page, 'decisionModel'), 'onChange', { target: { value: chunk } })
      page = render()
      fire(typed(page, 'maxReviewRounds'), 'onChange', { target: { value: chunk.length === 1 ? '1' : chunk.length === 2 ? '12' : '12' } })
      page = render()
      fire(typed(page, 'decisionReviewThreshold'), 'onChange', { target: { value: '0.8' } })
      page = render()
      fire(typed(page, 'plannerExtraTools'), 'onChange', { target: { value: chunk } })
      page = render()
      const planner = rolesOf(page)[0]!
      ;(planner['onRouteType'] as (role: string, field: string, value: string) => void)('planner', 'model', chunk)
      page = render()
    }
    assert.equal(typed(page, 'decisionModel')?.['value'], 'jev-1.14', 'the draft shows the final typed text')
    await new Promise(resolve => setTimeout(resolve, 520))
    assert.equal(calls.length, 0, 'no write may fire while typing, even after 520ms of idle')
  })

  it('blurring each typed field writes its final value exactly once', async () => {
    const { render, calls, rolesOf } = mount({ decisionModel: '', askStyle: 'none', plannerExtraTools: [], maxReviewRounds: 10 })
    let page = render()
    for (const chunk of ['g', 'ge', 'gem', 'gemini-decision-1']) {
      fire(typed(page, 'decisionModel'), 'onChange', { target: { value: chunk } })
      page = render()
    }
    assert.equal(calls.length, 0)
    fire(typed(page, 'decisionModel'), 'onBlur')
    await settle()
    assert.equal(calls.length, 1, 'one blur -> one write')
    assert.deepEqual(calls[0]!.ops, [{ op: 'set', path: ['decisionModel'], value: 'gemini-decision-1' }])
    fire(typed(page, 'decisionModel'), 'onBlur')
    await settle()
    assert.equal(calls.length, 1, 'blurring an unchanged field writes nothing')

    for (const chunk of ['8', '12', '15']) {
      fire(typed(page, 'maxReviewRounds'), 'onChange', { target: { value: chunk } })
      page = render()
    }
    assert.equal(calls.length, 1, 'typing a number writes nothing')
    fire(typed(page, 'maxReviewRounds'), 'onBlur')
    await settle()
    assert.equal(calls.length, 2, 'the number is written once on blur')
    assert.deepEqual(calls[1]!.ops, [{ op: 'set', path: ['maxReviewRounds'], value: 15 }])

    const planner = rolesOf(page)[0]!
    ;(planner['onRouteType'] as (role: string, field: string, value: string) => void)('planner', 'model', 'custom-model')
    page = render()
    assert.equal(calls.length, 2, 'typing a manual model id writes nothing')
    ;(rolesOf(page)[0]!['onRouteCommit'] as () => void)()
    await settle()
    assert.equal(calls.length, 3)
    assert.deepEqual(calls[2]!.ops, [{ op: 'set', path: ['planner', 'model'], value: 'custom-model' }])
  })

  it('decisionReviewThreshold: typing writes nothing; blur writes the final value once; a second blur is a no-op', async () => {
    const { render, calls } = mount({})
    let page = render()
    for (const chunk of ['0', '0.', '0.8']) {
      fire(typed(page, 'decisionReviewThreshold'), 'onChange', { target: { value: chunk } })
      page = render()
    }
    await new Promise(resolve => setTimeout(resolve, 450))
    assert.equal(calls.length, 0, 'typing a ratio must not write while focused')
    assert.equal(typed(page, 'decisionReviewThreshold')?.['value'], 0.8, 'the draft shows the typed ratio')
    fire(typed(page, 'decisionReviewThreshold'), 'onBlur')
    await settle()
    assert.equal(calls.length, 1, 'blur writes the ratio exactly once')
    assert.deepEqual(calls[0]!.ops, [{ op: 'set', path: ['decisionReviewThreshold'], value: 0.8 }])
    fire(typed(render(), 'decisionReviewThreshold'), 'onBlur')
    await settle()
    assert.equal(calls.length, 1, 'a second blur without edits writes nothing')
  })

  it('every text/number config input drafts while typing and commits its own value on blur (guard)', async () => {
    // [data-field, typed text, expected write path, expected value]
    const cases: Array<[string, string, string, unknown]> = [
      ['decisionModel', 'jev-1.14', 'decisionModel', 'jev-1.14'],
      ['decisionTimeoutMs', '5000', 'decisionTimeoutMs', 5000],
      ['decisionLogRetentionDays', '14', 'decisionLogRetentionDays', 14],
      ['decisionReviewThreshold', '0.8', 'decisionReviewThreshold', 0.8],
      ['executorStepCap', '40', 'executorStepCap', 40],
      ['toolFailThreshold', '3', 'toolFailThreshold', 3],
      ['maxReviewRounds', '8', 'maxReviewRounds', 8],
      ['maxParallelTasks', '4', 'maxParallelTasks', 4],
      ['taskTimeoutMs', '120000', 'taskTimeoutMs', 120000],
      ['askStyle.custom', '发布节奏', 'askStyle', '技术问题、发布节奏'],
      ['plannerExtraTools', 'compress', 'plannerExtraTools', ['compress']],
    ]
    const initial = { decisionModel: '', askStyle: '技术问题', plannerExtraTools: [] as string[] }
    // Discover every text/number input rendered by the page (RoleSection is a
    // separate component not expanded by the fake renderer; it is covered by
    // its own test). `comboNew` is the local-only create-combo name input.
    const first = mount(initial)
    const tree = first.render()
    const discovered: string[] = []
    const walk = (node: unknown): void => {
      if (node === null || node === undefined || typeof node !== 'object') return
      if (Array.isArray(node)) { node.forEach(walk); return }
      const el = node as FakeElement
      const props = el.props ?? {}
      if ((el.type === 'input') && (props['type'] === 'text' || props['type'] === 'number') && typeof props['data-field'] === 'string' && props['data-field'] !== 'comboNew') {
        discovered.push(props['data-field'])
        assert.equal(typeof props['onBlur'], 'function', `${props['data-field']} must have an onBlur handler`)
        assert.equal(typeof props['onChange'], 'function', `${props['data-field']} must have an onChange handler`)
      }
      if (Array.isArray(el.children)) el.children.forEach(walk)
    }
    walk(tree)
    assert.deepEqual(discovered.slice().sort(), cases.map(c => c[0]).sort(), 'every text/number config input is covered by this guard')
    for (const [field, text, path, value] of cases) {
      const { render, calls } = mount(initial)
      let page = render()
      const input = typed(page, field)
      assert.ok(input, `${field} must render`)
      fire(input, 'onChange', { target: { value: text } })
      page = render()
      assert.equal(calls.length, 0, `${field}: typing must not call mutate`)
      const again = typed(page, field)
      assert.equal(typeof again?.['onBlur'], 'function', `${field}: onBlur must be wired`)
      fire(again, 'onBlur')
      await settle()
      assert.equal(calls.length, 1, `${field}: blur must issue exactly one write`)
      assert.deepEqual(calls[0]!.ops, [{ op: 'set', path: path.split('.'), value }], `${field}: blur writes the typed value`)
      fire(typed(render(), field), 'onBlur')
      await settle()
      assert.equal(calls.length, 1, `${field}: a second blur writes nothing`)
    }
  })

  it('typing an invalid number drafts and flags it; blur writes nothing and keeps the inline error', async () => {
    const { render, calls } = mount({})
    let page = render()
    fire(typed(page, 'executorStepCap'), 'onChange', { target: { value: '9999' } })
    page = render()
    assert.ok(byPropOf(page, 'data-error').some(p => p['data-error'] === 'executorStepCap'), 'live inline error while typing')
    assert.equal(calls.length, 0)
    fire(typed(page, 'executorStepCap'), 'onBlur')
    await settle()
    page = render()
    assert.equal(calls.length, 0, 'an invalid value never reaches mutate, not even on blur')
    assert.ok(byPropOf(page, 'data-error').some(p => p['data-error'] === 'executorStepCap'), 'the error stays after blur')
    assert.equal(typed(page, 'executorStepCap')?.['value'], 9999, 'the invalid draft stays on screen')
  })

  it('selects and checkboxes still write immediately, exactly once', async () => {
    const { render, calls } = mount({ decisionBackend: 'native', askStyle: 'none' })
    let page = render()
    fire(typed(page, 'decisionBackend'), 'onChange', { target: { value: 'go' } })
    await settle()
    assert.equal(calls.length, 1)
    assert.deepEqual(calls[0]!.ops, [{ op: 'set', path: ['decisionBackend'], value: 'go' }])
    page = render()
    fire(typed(page, 'enabled'), 'onChange', { target: { checked: false } })
    await settle()
    assert.equal(calls.length, 2)
    assert.deepEqual(calls[1]!.ops, [{ op: 'set', path: ['enabled'], value: false }])
  })

  it('a blur arriving while a write is in flight is parked and commits after it settles (no overlap)', async () => {
    let releaseFirst!: (ok: boolean) => void
    let first = true
    const { render, calls } = mount({ decisionModel: '' }, async () => {
      if (!first) return true
      first = false
      return new Promise<boolean>(resolve => { releaseFirst = resolve })
    })
    let page = render()
    fire(typed(page, 'enabled'), 'onChange', { target: { checked: false } })
    page = render()
    await settle()
    assert.equal(calls.length, 1, 'the immediate checkbox write is in flight')
    fire(typed(page, 'decisionModel'), 'onChange', { target: { value: 'jev-1.14' } })
    page = render()
    fire(typed(page, 'decisionModel'), 'onBlur')
    await settle()
    assert.equal(calls.length, 1, 'the blur must not overlap the in-flight write')
    assert.equal(typed(render(), 'decisionModel')?.['value'], 'jev-1.14', 'the typed draft stays visible while parked')
    releaseFirst(true)
    await settle()
    assert.equal(calls.length, 2, 'the parked draft commits once the first write settles')
    assert.deepEqual(calls[1]!.ops, [{ op: 'set', path: ['decisionModel'], value: 'jev-1.14' }])
    assert.equal(calls[1]!.ops.some(op => op.path.join('.') === 'enabled'), false, 'the parked write builds on the settled value')
  })

  it('a draft typed and blurred while an earlier write is in flight survives that write settling successfully', async () => {
    let release!: (ok: boolean) => void
    const { render, calls } = mount({ decisionModel: '', maxReviewRounds: 10 }, async () => new Promise<boolean>(resolve => { release = resolve }))
    let page = render()
    fire(typed(page, 'enabled'), 'onChange', { target: { checked: false } })
    page = render()
    await settle()
    assert.equal(calls.length, 1, 'the immediate write is in flight')
    // The user types and blurs while that write is still unsettled.
    fire(typed(page, 'decisionModel'), 'onChange', { target: { value: 'jev-1' } })
    page = render()
    fire(typed(page, 'decisionModel'), 'onBlur')
    await settle()
    assert.equal(calls.length, 1, 'the blurred draft waits for the in-flight write')
    assert.equal(typed(render(), 'decisionModel')?.['value'], 'jev-1', 'the typed draft is not wiped')
    release(true)
    await settle()
    page = render()
    assert.equal(typed(page, 'decisionModel')?.['value'], 'jev-1', 'the draft survives the first write settling successfully')
    assert.equal(calls.length, 2, 'the parked draft commits once the first write settles')
    assert.deepEqual(calls[1]!.ops, [{ op: 'set', path: ['decisionModel'], value: 'jev-1' }])
    release(true)
    await settle()
    page = render()
    assert.equal(typed(page, 'decisionModel')?.['value'], 'jev-1', 'the saved value is still displayed after everything settles')
    assert.equal(typed(page, 'enabled')?.['checked'], false, 'the earlier checkbox change is kept')
  })

  it('typed edits plus a trailing immediate change while a write is in flight all land, none lost or overlapped', async () => {
    let release!: (ok: boolean) => void
    const { render, calls } = mount({ decisionModel: '', quotaEnabled: true }, async () => new Promise<boolean>(resolve => { release = resolve }))
    let page = render()
    fire(typed(page, 'enabled'), 'onChange', { target: { checked: false } })
    page = render()
    await settle()
    assert.equal(calls.length, 1, 'the immediate change is in flight')
    // Typed and blurred, then another immediate change toggled — all while the first write is unsettled.
    fire(typed(page, 'decisionModel'), 'onChange', { target: { value: 'jev-1.14' } })
    page = render()
    fire(typed(page, 'decisionModel'), 'onBlur')
    fire(typed(page, 'quotaEnabled'), 'onChange', { target: { checked: false } })
    await settle()
    assert.equal(calls.length, 1, 'nothing overlaps the in-flight write')
    for (let i = 0; i < 4; i += 1) { release(true); await settle() }
    const written = calls.slice(1).flatMap(call => call.ops)
    assert.ok(written.some(op => op.path.join('.') === 'quotaEnabled' && op.value === false), 'the trailing immediate change lands')
    assert.ok(written.some(op => op.path.join('.') === 'decisionModel' && op.value === 'jev-1.14'), 'the typed draft lands too')
    for (const call of calls.slice(1)) {
      assert.equal(call.ops.some(op => op.path.join('.') === 'enabled'), false, 'no follow-up write reverts the settled change')
    }
    page = render()
    assert.equal(typed(page, 'decisionModel')?.['value'], 'jev-1.14', 'the typed value stays displayed')
    assert.equal(typed(page, 'quotaEnabled')?.['checked'], false, 'the checkbox change is kept')
    assert.equal(typed(page, 'enabled')?.['checked'], false)
  })

  it('switching scope flushes an uncommitted typed draft exactly once', async () => {
    const { render, calls } = mount({ workspaceScoped: true, workspaces: { '/w': {} } })
    let page = render()
    fire(typed(page, 'maxReviewRounds'), 'onChange', { target: { value: '8' } })
    page = render()
    assert.equal(calls.length, 0)
    fire(byPropOf(page, 'data-scope-path').find(p => p['data-scope-path'] === '/w'), 'onClick')
    await settle()
    assert.equal(calls.length, 1, 'scope switch flushes the typed draft once')
    assert.deepEqual(calls[0]!.ops, [{ op: 'set', path: ['maxReviewRounds'], value: 8 }])
    // The blur that follows the click must not send it again.
    fire(typed(render(), 'maxReviewRounds'), 'onBlur')
    await settle()
    assert.equal(calls.length, 1, 'no double write after the fallback flush')
  })

  it('switching page tab flushes an uncommitted typed draft exactly once', async () => {
    const { render, calls } = mount({ decisionModel: '' })
    let page = render()
    fire(typed(page, 'decisionModel'), 'onChange', { target: { value: 'jev-1.14' } })
    page = render()
    assert.equal(calls.length, 0)
    fire(byPropOf(page, 'data-tab').find(p => p['data-tab'] === 'loop'), 'onClick')
    await settle()
    assert.equal(calls.length, 1, 'tab switch flushes the typed draft once')
    assert.deepEqual(calls[0]!.ops, [{ op: 'set', path: ['decisionModel'], value: 'jev-1.14' }])
    fire(typed(render(), 'decisionModel'), 'onBlur')
    await settle()
    assert.equal(calls.length, 1, 'the later blur is a no-op')
  })

  it('unmounting the page flushes an uncommitted typed draft exactly once', async () => {
    const { render, calls, unmount } = mount({ decisionModel: '' })
    let page = render()
    fire(typed(page, 'decisionModel'), 'onChange', { target: { value: 'jev-1.14' } })
    page = render()
    assert.equal(calls.length, 0)
    unmount()
    await settle()
    assert.equal(calls.length, 1, 'unmount flushes the typed draft once')
    assert.deepEqual(calls[0]!.ops, [{ op: 'set', path: ['decisionModel'], value: 'jev-1.14' }])
    unmount()
    await settle()
    assert.equal(calls.length, 1, 'a second unmount is a no-op')
  })

  it('switching combo tab flushes an uncommitted typed draft', async () => {
    const { render, calls } = mount({ decisionModel: '', combos: { glm: { planner: route('p', 'strong'), executor: route('p', 'cheap') } } })
    let page = render()
    fire(typed(page, 'decisionModel'), 'onChange', { target: { value: 'jev-1.14' } })
    page = render()
    fire(byPropOf(page, 'data-combo').find(p => p['data-combo'] === 'glm'), 'onClick')
    await settle()
    assert.equal(calls.length, 1, 'combo switch flushes the typed draft once')
    assert.deepEqual(calls[0]!.ops, [{ op: 'set', path: ['decisionModel'], value: 'jev-1.14' }])
  })

  it('RoleSection: the manual model id input types via onRouteType and commits on blur; the selects still call onRoute', async () => {
    const onRouteCalls: unknown[][] = []
    const onRouteTypeCalls: unknown[][] = []
    let commits = 0
    const element = __test.RoleSection!({
      role: 'planner', t, values: { planner: route('p', 'm') }, groups: [{ id: 'p', models: [] }], catalogStatus: 'ready',
      disabled: false, error: null,
      onRoute: (...args: unknown[]) => { onRouteCalls.push(args) },
      onRouteType: (...args: unknown[]) => { onRouteTypeCalls.push(args) },
      onRouteCommit: () => { commits += 1 },
      feedback: null,
    }) as unknown as FakeElement
    const modelInput = byPropOf(element, 'data-field').find(p => p['data-field'] === 'planner.model')
    assert.equal(modelInput?.['type'], 'text', 'a provider without catalog models gets the free-text model input')
    fire(modelInput, 'onChange', { target: { value: 'my-model' } })
    assert.deepEqual(onRouteTypeCalls, [['planner', 'model', 'my-model']], 'typing goes to the draft-only path')
    assert.equal(onRouteCalls.length, 0, 'typing never takes the immediate path')
    assert.equal(commits, 0)
    fire(modelInput, 'onBlur')
    assert.equal(commits, 1, 'blur commits the typed model id')
    const effort = byPropOf(element, 'data-field').find(p => p['data-field'] === 'planner.provider')
    fire(effort, 'onChange', { target: { value: 'q' } })
    assert.equal(onRouteCalls.length, 1, 'selects still write immediately')
  })

  it('plannerExtraTools: renders input, parsed chips, and a non-blocking warning for dangerous tools', () => {
    const { render, byProp } = mount({ plannerExtraTools: ['webfetch', 'bash', 'compress'] })
    const page = render()
    assert.ok(byProp(page, 'data-role').some(p => p['data-role'] === 'planner-extra-tools'), 'the section renders')
    const input = byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    assert.ok(input, 'the text input renders')
    assert.equal(input!['value'], 'webfetch, bash, compress')
    assert.deepEqual(
      byProp(page, 'data-chip').map(p => p['data-chip']),
      ['webfetch', 'bash', 'compress'],
      'each parsed tool renders as a read-only chip',
    )
    assert.ok(
      byProp(page, 'data-role').some(p => p['data-role'] === 'planner-extra-tools-warn'),
      'dangerous tools raise the warning banner',
    )
    const safe = mount({ plannerExtraTools: ['webfetch', 'compress'] })
    const safePage = safe.render()
    assert.equal(
      safe.byProp(safePage, 'data-role').some(p => p['data-role'] === 'planner-extra-tools-warn'),
      false,
      'safe-only configuration raises no warning',
    )
  })

  it('plannerExtraTools: keeps the raw draft text while typing and writes parsed tokens on blur', async () => {
    const { render, byProp, calls } = mount({ plannerExtraTools: [] })
    const page = render()
    const input = byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    ;(input!['onChange'] as (e: { target: { value: string } }) => void)({ target: { value: 'webfetch, ' } })
    const typed = render()
    const input2 = byProp(typed, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    assert.equal(input2!['value'], 'webfetch, ', 'the trailing comma survives the controlled round-trip')
    await new Promise(resolve => setTimeout(resolve, 500))
    assert.equal(calls.length, 0, 'typing writes nothing, even after the old debounce window')
    ;(input2!['onBlur'] as () => void)()
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(calls.length, 1)
    assert.deepEqual(calls[0].ops, [{ op: 'set', path: ['plannerExtraTools'], value: ['webfetch'] }])
  })

  it('plannerExtraTools: a dangerous tool still saves and the warning names the concrete tool', async () => {
    const tWithParams: Translate = (key, params) => key + JSON.stringify(params ?? {})
    const { render, byProp, calls } = mount({ plannerExtraTools: [] }, async () => true, tWithParams)
    const input = byProp(render(), 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    ;(input!['onChange'] as (e: { target: { value: string } }) => void)({ target: { value: 'bash, webfetch' } })
    await new Promise(resolve => setTimeout(resolve, 500))
    assert.equal(calls.length, 0, 'typing writes nothing')
    ;(input!['onBlur'] as () => void)()
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(calls.length, 1, 'the warning is non-blocking: the write still fires on blur')
    assert.deepEqual(calls[0].ops, [{ op: 'set', path: ['plannerExtraTools'], value: ['bash', 'webfetch'] }])
    const walk = (node: unknown): unknown => {
      if (node === null || node === undefined || typeof node !== 'object') return null
      if (Array.isArray(node)) {
        for (const child of node) {
          const found = walk(child)
          if (found !== null) return found
        }
        return null
      }
      const el = node as { props?: Record<string, unknown>, children?: unknown[] }
      if (el.props?.['data-role'] === 'planner-extra-tools-warn') return el
      if (Array.isArray(el.children)) {
        for (const child of el.children) {
          const found = walk(child)
          if (found !== null) return found
        }
      }
      return null
    }
    const warn = walk(render())
    assert.ok(warn, 'the dangerous name raises the warning')
    assert.match(textsOf(warn).join(''), /"tools":"bash"/, 'the warning copy carries the concrete tool name')
  })

  it('plannerExtraTools: an invalid tool name is flagged beside the field and never written', async () => {
    const { render, byProp, calls } = mount({ plannerExtraTools: [] })
    const page = render()
    const input = byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    ;(input!['onChange'] as (e: { target: { value: string } }) => void)({ target: { value: 'webfetch, bad!' } })
    ;(input!['onBlur'] as () => void)()
    await new Promise(resolve => setTimeout(resolve, 500))
    assert.equal(calls.length, 0, 'an invalid name must never reach mutate')
    const flagged = byProp(render(), 'data-error').find(p => p['data-error'] === 'plannerExtraTools')
    assert.ok(flagged, 'the invalid field shows an inline error')
  })

  it('plannerExtraTools: a workspace override shows the reset-to-global action and unsets the leaf', async () => {
    const { render, byProp, calls } = mount({
      workspaceScoped: true,
      workspaces: { '/w': { plannerExtraTools: ['webfetch'] } },
      plannerExtraTools: ['compress'],
    })
    const page = render()
    const scope = byProp(page, 'data-scope-path').find(p => p['data-scope-path'] === '/w')
    assert.ok(scope)
    ;(scope!['onClick'] as () => void)()
    const scoped = render()
    const input = byProp(scoped, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    assert.equal(input!['value'], 'webfetch')
    const reset = byProp(scoped, 'data-action').find(p => p['data-action'] === 'plannerExtraToolsReset')
    assert.ok(reset, 'an overridden workspace offers Inherit global')
    ;(reset!['onClick'] as () => void)()
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(calls[0].ops, [
      { op: 'unset', path: ['workspaces', '/w', 'plannerExtraTools'] },
      { op: 'unset', path: ['workspaces', '/w'] },
    ])
  })

  it('plannerExtraTools: reset emits an unset even when the stored override equals the global value', async () => {
    const { render, byProp, calls } = mount({
      workspaceScoped: true,
      workspaces: { '/w': { plannerExtraTools: ['webfetch'] } },
      plannerExtraTools: ['webfetch'],
    })
    const page = render()
    ;(byProp(page, 'data-scope-path').find(p => p['data-scope-path'] === '/w')!['onClick'] as () => void)()
    const scoped = render()
    const reset = byProp(scoped, 'data-action').find(p => p['data-action'] === 'plannerExtraToolsReset')
    assert.ok(reset, 'a redundant equal override still offers Inherit global')
    ;(reset!['onClick'] as () => void)()
    const afterClick = render()
    assert.equal(
      byProp(afterClick, 'data-action').some(p => p['data-action'] === 'plannerExtraToolsReset'),
      false,
      'the override badge clears before the Host snapshot confirms the write',
    )
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(calls[0].ops, [
      { op: 'unset', path: ['workspaces', '/w', 'plannerExtraTools'] },
      { op: 'unset', path: ['workspaces', '/w'] },
    ])
  })

  it('plannerExtraTools: an inherited workspace shows the global list and no reset action', () => {
    const { render, byProp } = mount({
      workspaceScoped: true,
      workspaces: { '/w': {} },
      plannerExtraTools: ['compress'],
    })
    const page = render()
    ;(byProp(page, 'data-scope-path').find(p => p['data-scope-path'] === '/w')!['onClick'] as () => void)()
    const scoped = render()
    const input = byProp(scoped, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    assert.equal(input!['value'], 'compress', 'inherits the global list')
    assert.equal(
      byProp(scoped, 'data-action').some(p => p['data-action'] === 'plannerExtraToolsReset'),
      false,
      'no reset action when nothing is overridden',
    )
  })

  const catalogTools: ToolCatalogEntry[] = [
    { name: 'web_fetch', description: 'Fetch a web page', builtin: true, denied: false, used: 0 },
    { name: 'web_reader', description: 'Read a web page', builtin: false, denied: false, used: 4 },
    { name: 'webhook', description: 'Send a web hook', builtin: false, denied: true, used: 0 },
  ]

  const mountToolCatalog = (catalogResult: unknown, value: Record<string, unknown> = { plannerExtraTools: [] }) => {
    const fake = fakeContext({ toolCatalogResult: catalogResult })
    mod.apply(fake.ctx)
    const mounted = mount(value)
    // The catalog is fetched once on mount since step 5 (03 §8.3): no tab
    // click is needed here. The per-test assertions below keep their strength.
    const settle = () => new Promise(resolve => setImmediate(resolve))
    const focus = async () => {
      let page = mounted.render()
      await settle()
      page = mounted.render()
      const input = mounted.byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
      ;(input!['onFocus'] as () => void)()
      await settle()
      return mounted.render()
    }
    return { ...mounted, catalogCalls: fake.catalogCalls, settle, focus }
  }

  it('FormBody renders the suggestion listbox with combobox aria props and marks built-in and added rows unselectable', async () => {
    const { render, byProp } = mountToolCatalog({ ok: true, value: { source: 'live', tools: catalogTools, sessions: 1 } })
    let page = render()
    await new Promise(resolve => setImmediate(resolve))
    page = render()
    let input = byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    assert.equal(input?.['role'], 'combobox')
    assert.equal(input?.['aria-autocomplete'], 'list')
    assert.equal(input?.['aria-controls'], undefined, 'no aria-controls while the listbox is not rendered')
    assert.equal(input?.['aria-expanded'], 'false')
    ;(input!['onChange'] as (e: { target: { value: string } }) => void)({ target: { value: 'webhook, web' } })
    page = render()
    input = byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    assert.equal(input?.['aria-expanded'], 'true')
    assert.equal(input?.['aria-controls'], 'orc-extra-tools-suggest', 'aria-controls points at the rendered listbox')
    const listbox = elementsWithProp(page, 'data-role').find(el => el.props['data-role'] === 'planner-extra-tools-suggest')
    assert.ok(listbox, 'the suggestion listbox renders while typing')
    assert.equal(listbox!.props['role'], 'listbox')
    assert.equal(listbox!.props['id'], 'orc-extra-tools-suggest')
    assert.equal(listbox!.props['aria-label'], 'toolsSuggestAriaLabel')
    const options = elementsWithProp(listbox, 'data-option')
    assert.deepEqual(options.map(el => el.props['data-option']), ['web_reader', 'web_fetch', 'webhook'])
    for (const option of options) {
      assert.equal(option.props['role'], 'option')
      assert.equal(option.props['id'], `orc-extra-tools-opt-${String(option.props['data-option'])}`)
    }
    assert.equal(input?.['aria-activedescendant'], 'orc-extra-tools-opt-web_reader')
    const byName = (name: string) => options.find(el => el.props['data-option'] === name)!
    assert.equal(byName('web_reader').props['aria-selected'], 'true')
    assert.equal(byName('web_reader').props['data-active'], 'true')
    assert.equal(byName('web_reader').props['aria-disabled'], undefined)
    assert.match(textsOf(byName('web_reader')).join(' '), /toolsBadgeUsed/)
    assert.equal(byName('web_fetch').props['aria-selected'], 'false')
    assert.equal(byName('web_fetch').props['aria-disabled'], 'true')
    assert.match(textsOf(byName('web_fetch')).join(' '), /toolsBadgeBuiltin/)
    assert.equal(byName('webhook').props['aria-disabled'], 'true')
    assert.match(textsOf(byName('webhook')).join(' '), /toolsBadgeAdded/)
    let prevented = 0
    ;(byName('web_fetch').props['onMouseDown'] as (e: { preventDefault: () => void }) => void)({ preventDefault: () => { prevented += 1 } })
    assert.equal(prevented, 1)
    page = render()
    const afterBuiltin = byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    assert.equal(afterBuiltin?.['value'], 'webhook, web', 'a built-in row is not selectable')
  })

  it('FormBody moves the active option with arrow keys, picks it on Enter, and closes on Escape', async () => {
    const tools: ToolCatalogEntry[] = [
      { name: 'compress', description: '', builtin: false, denied: false, used: 0 },
      { name: 'compress_async', description: '', builtin: false, denied: false, used: 0 },
      { name: 'compress_builtin', description: '', builtin: true, denied: false, used: 0 },
    ]
    const { render, byProp, settle } = mountToolCatalog({ ok: true, value: { source: 'live', tools, sessions: 1 } })
    let page = render()
    await settle()
    page = render()
    let input = byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    ;(input!['onChange'] as (e: { target: { value: string } }) => void)({ target: { value: 'compress' } })
    page = render()
    input = byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    assert.equal(input?.['aria-activedescendant'], 'orc-extra-tools-opt-compress')
    ;(input!['onKeyDown'] as (e: { key: string, preventDefault: () => void }) => void)({ key: 'ArrowDown', preventDefault: () => {} })
    page = render()
    input = byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    assert.equal(input?.['aria-activedescendant'], 'orc-extra-tools-opt-compress_async', 'arrow down skips the built-in row')
    ;(input!['onKeyDown'] as (e: { key: string, preventDefault: () => void }) => void)({ key: 'ArrowUp', preventDefault: () => {} })
    page = render()
    input = byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    assert.equal(input?.['aria-activedescendant'], 'orc-extra-tools-opt-compress')
    ;(input!['onKeyDown'] as (e: { key: string, preventDefault: () => void }) => void)({ key: 'ArrowUp', preventDefault: () => {} })
    page = render()
    input = byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    assert.equal(input?.['aria-activedescendant'], 'orc-extra-tools-opt-compress_async', 'arrow up wraps around')
    let prevented = 0
    ;(input!['onKeyDown'] as (e: { key: string, preventDefault: () => void }) => void)({ key: 'Enter', preventDefault: () => { prevented += 1 } })
    assert.equal(prevented, 1, 'Enter on an active suggestion prevents default')
    page = render()
    input = byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    assert.equal(input?.['value'], 'compress_async, ', 'Enter replaces the trailing token')
    assert.equal(input?.['aria-expanded'], 'false')
    assert.equal(
      elementsWithProp(page, 'data-role').some(el => el.props['data-role'] === 'planner-extra-tools-suggest'),
      false,
      'the listbox closes after picking (the trailing token is empty)',
    )
    ;(input!['onChange'] as (e: { target: { value: string } }) => void)({ target: { value: 'compress_async' } })
    page = render()
    input = byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    assert.ok(elementsWithProp(page, 'data-role').some(el => el.props['data-role'] === 'planner-extra-tools-suggest'))
    ;(input!['onKeyDown'] as (e: { key: string, preventDefault: () => void }) => void)({ key: 'Escape', preventDefault: () => {} })
    page = render()
    input = byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    assert.equal(input?.['aria-expanded'], 'false')
    assert.equal(
      elementsWithProp(page, 'data-role').some(el => el.props['data-role'] === 'planner-extra-tools-suggest'),
      false,
      'Escape closes the listbox',
    )
  })

  it('FormBody renders the degraded caption for static and ptc-degraded catalogs, a failure caption for failed, and nothing for live', async () => {
    const catalogNodeOf = async (result: unknown) => {
      const { focus } = mountToolCatalog(result)
      const page = await focus()
      const node = elementsWithProp(page, 'data-role').find(el => el.props['data-role'] === 'planner-extra-tools-catalog')
      assert.ok(node, 'the catalog state line renders while focused')
      return node!
    }
    const live = await catalogNodeOf({ ok: true, value: { source: 'live', tools: catalogTools, sessions: 1 } })
    assert.equal(live.props['data-catalog-state'], 'live')
    assert.equal(textsOf(live).join(''), '', 'live shows no caption')

    const degraded = await catalogNodeOf({ ok: true, value: { source: 'static', reason: 'empty', tools: catalogTools, sessions: 0 } })
    assert.equal(degraded.props['data-catalog-state'], 'static')
    assert.equal(degraded.props['data-catalog-reason'], 'empty')
    assert.match(textsOf(degraded).join(''), /toolsCatalogDegraded/)

    const ptc = await catalogNodeOf({ ok: true, value: { source: 'ptc-degraded', reason: 'ptc', tools: catalogTools, sessions: 0 } })
    assert.equal(ptc.props['data-catalog-state'], 'ptc-degraded')
    assert.equal(ptc.props['data-catalog-reason'], 'ptc')
    assert.match(textsOf(ptc).join(''), /toolsCatalogPtc/)

    const failed = await catalogNodeOf(new Error('tool-catalog route missing'))
    assert.equal(failed.props['data-catalog-state'], 'failed')
    assert.match(textsOf(failed).join(''), /toolsCatalogFailed/)
  })

  it('FormBody always carries a persistent copy-free tool-catalog-state marker in every catalog state', async () => {
    const markerStateOf = async (result: unknown) => {
      const mounted = mountToolCatalog(result)
      let page = mounted.render()
      await mounted.settle()
      page = mounted.render()
      const marker = elementsWithProp(page, 'data-role').find(el => el.props['data-role'] === 'tool-catalog-state')
      assert.ok(marker, 'the persistent state marker renders without focusing the input')
      assert.equal(textsOf(marker).join(''), '', 'the marker is copy-free')
      return marker!.props['data-catalog-state']
    }
    assert.equal(await markerStateOf({ ok: true, value: { source: 'live', tools: catalogTools, sessions: 1 } }), 'live')
    assert.equal(await markerStateOf({ ok: true, value: { source: 'static', reason: 'empty', tools: catalogTools, sessions: 0 } }), 'static')
    assert.equal(await markerStateOf({ ok: true, value: { source: 'ptc-degraded', reason: 'ptc', tools: catalogTools, sessions: 0 } }), 'ptc-degraded')
    assert.equal(await markerStateOf(new Error('tool-catalog route missing')), 'failed')
  })

  it('FormBody keeps accepting free text when the catalog RPC fails or returns unknown names (no strong validation)', async () => {
    const failed = mountToolCatalog(new Error('tool-catalog route missing'))
    let page = failed.render()
    await failed.settle()
    page = failed.render()
    let input = failed.byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    ;(input!['onChange'] as (e: { target: { value: string } }) => void)({ target: { value: 'custom_tool' } })
    await new Promise(resolve => setTimeout(resolve, 500))
    assert.equal(failed.calls.length, 0, 'typing writes nothing while focused')
    page = failed.render()
    input = failed.byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    assert.equal(input?.['value'], 'custom_tool', 'the failed catalog never invalidates free text')
    const failedCaption = elementsWithProp(page, 'data-role').find(el => el.props['data-role'] === 'planner-extra-tools-catalog')
    assert.equal(failedCaption?.props['data-catalog-state'], 'failed')
    ;(input!['onBlur'] as () => void)()
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(failed.calls[0]?.ops, [{ op: 'set', path: ['plannerExtraTools'], value: ['custom_tool'] }], 'blur writes the free text')

    const live = mountToolCatalog({
      ok: true,
      value: {
        source: 'live',
        tools: [{ name: 'compress', description: 'Compress data', builtin: false, denied: false, used: 0 }],
        sessions: 1,
      },
    })
    let livePage = live.render()
    await live.settle()
    livePage = live.render()
    let liveInput = live.byProp(livePage, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    ;(liveInput!['onChange'] as (e: { target: { value: string } }) => void)({ target: { value: 'unknown_tool_xyz' } })
    await new Promise(resolve => setTimeout(resolve, 500))
    assert.equal(live.calls.length, 0, 'typing writes nothing while focused')
    livePage = live.render()
    liveInput = live.byProp(livePage, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    assert.equal(liveInput?.['value'], 'unknown_tool_xyz', 'the typed text is shown verbatim')
    const emptyRow = elementsWithProp(livePage, 'data-role').find(el => el.props['data-role'] === 'planner-extra-tools-suggest-empty')
    assert.ok(emptyRow, 'an unmatched query renders the empty suggestion line')
    assert.match(textsOf(emptyRow).join(''), /^toolsSuggestEmpty$/)
    assert.equal(live.byProp(livePage, 'data-error').some(p => p['data-error'] === 'plannerExtraTools'), false)
    ;(liveInput!['onBlur'] as () => void)()
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(live.calls[0]?.ops, [{ op: 'set', path: ['plannerExtraTools'], value: ['unknown_tool_xyz'] }], 'names outside the catalog still save on blur')
    livePage = live.render()
    liveInput = live.byProp(livePage, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    assert.equal(liveInput?.['value'], 'unknown_tool_xyz', 'the committed value renders after blur')
  })

  it('FormBody reuses a fresh live catalog on refocus within the TTL but refetches after a failure', async () => {
    const live = mountToolCatalog({ ok: true, value: { source: 'live', tools: catalogTools, sessions: 1 } })
    let page = live.render()
    await live.settle()
    page = live.render()
    assert.equal(live.catalogCalls.length, 1, 'one catalog read on mount')
    assert.deepEqual(live.catalogCalls[0]?.payload, {})
    let input = live.byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    ;(input!['onFocus'] as () => void)()
    page = live.render()
    input = live.byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    ;(input!['onBlur'] as () => void)()
    page = live.render()
    input = live.byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    ;(input!['onFocus'] as () => void)()
    page = live.render()
    assert.equal(live.catalogCalls.length, 1, 'a fresh live reply is reused on refocus')

    const failed = mountToolCatalog(new Error('first read fails'))
    page = failed.render()
    await failed.settle()
    page = failed.render()
    assert.equal(failed.catalogCalls.length, 1)
    input = failed.byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    ;(input!['onFocus'] as () => void)()
    await failed.settle()
    page = failed.render()
    assert.equal(failed.catalogCalls.length, 2, 'a failed catalog is retried when the input regains focus')
    input = failed.byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    assert.equal(input?.['aria-expanded'], 'false', 'no listbox without a ready catalog')
  })

  it('FormBody selects a selectable suggestion row on mouse down', async () => {
    const { render, byProp, settle } = mountToolCatalog({ ok: true, value: { source: 'live', tools: catalogTools, sessions: 1 } })
    let page = render()
    await settle()
    page = render()
    let input = byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    ;(input!['onChange'] as (e: { target: { value: string } }) => void)({ target: { value: 'web' } })
    page = render()
    const option = elementsWithProp(page, 'data-option').find(el => el.props['data-option'] === 'web_reader')
    assert.ok(option, 'the selectable suggestion row renders')
    let prevented = 0
    ;(option!.props['onMouseDown'] as (e: { preventDefault: () => void }) => void)({ preventDefault: () => { prevented += 1 } })
    assert.equal(prevented, 1)
    page = render()
    input = byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    assert.equal(input?.['value'], 'web_reader, ', 'mouse down picks the selectable row')
  })

  it('FormBody picks the didYouMean suggestion by click and by Enter', async () => {
    const tools: ToolCatalogEntry[] = [{ name: 'compress', description: 'Compress data', builtin: false, denied: false, used: 0 }]
    for (const via of ['click', 'enter'] as const) {
      const { render, byProp, settle } = mountToolCatalog({ ok: true, value: { source: 'live', tools, sessions: 1 } })
      let page = render()
      await settle()
      page = render()
      let input = byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
      ;(input!['onChange'] as (e: { target: { value: string } }) => void)({ target: { value: 'conpress' } })
      page = render()
      let prevented = 0
      if (via === 'click') {
        const dym = elementsWithProp(page, 'data-role').find(el => el.props['data-role'] === 'planner-extra-tools-dym')
        assert.ok(dym, 'the didYouMean row renders when nothing matched')
        assert.equal(dym!.props['data-option'], 'compress')
        ;(dym!.props['onMouseDown'] as (e: { preventDefault: () => void }) => void)({ preventDefault: () => { prevented += 1 } })
      } else {
        input = byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
        ;(input!['onKeyDown'] as (e: { key: string, preventDefault: () => void }) => void)({ key: 'Enter', preventDefault: () => { prevented += 1 } })
      }
      assert.equal(prevented, 1, `the didYouMean pick via ${via} prevents default`)
      page = render()
      input = byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
      assert.equal(input?.['value'], 'compress, ', `didYouMean picked via ${via}`)
    }
  })

  it('FormBody ignores combobox keys while an IME composition is active', async () => {
    const tools: ToolCatalogEntry[] = [{ name: 'compress', description: 'Compress data', builtin: false, denied: false, used: 0 }]
    const { render, byProp, settle } = mountToolCatalog({ ok: true, value: { source: 'live', tools, sessions: 1 } })
    let page = render()
    await settle()
    page = render()
    let input = byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    ;(input!['onChange'] as (e: { target: { value: string } }) => void)({ target: { value: 'compress' } })
    page = render()
    let prevented = 0
    const preventDefault = () => { prevented += 1 }
    input = byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    ;(input!['onKeyDown'] as (e: Record<string, unknown>) => void)({ key: 'Enter', isComposing: true, preventDefault })
    ;(input!['onKeyDown'] as (e: Record<string, unknown>) => void)({ key: 'Enter', keyCode: 229, preventDefault })
    ;(input!['onKeyDown'] as (e: Record<string, unknown>) => void)({ key: 'Escape', isComposing: true, preventDefault })
    assert.equal(prevented, 0, 'composing keys are left to the IME')
    page = render()
    input = byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    assert.equal(input?.['value'], 'compress', 'Enter during composition does not pick the row')
    assert.equal(input?.['aria-expanded'], 'true', 'Escape during composition does not close the listbox')
  })

  it('FormBody refetches a catalog only after the TTL expires, for live and degraded replies alike', async () => {
    const realNow = Date.now
    let now = 1_700_000_000_000
    Date.now = () => now
    try {
      const replies = [
        { source: 'live', tools: catalogTools, sessions: 1 },
        { source: 'ptc-degraded', reason: 'ptc', tools: catalogTools, sessions: 0 },
        { source: 'static', reason: 'empty', tools: catalogTools, sessions: 0 },
      ]
      for (const reply of replies) {
        const mounted = mountToolCatalog({ ok: true, value: reply })
        let page = mounted.render()
        await mounted.settle()
        page = mounted.render()
        assert.equal(mounted.catalogCalls.length, 1)
        let input = mounted.byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
        ;(input!['onFocus'] as () => void)()
        page = mounted.render()
        input = mounted.byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
        ;(input!['onBlur'] as () => void)()
        page = mounted.render()
        input = mounted.byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
        ;(input!['onFocus'] as () => void)()
        page = mounted.render()
        assert.equal(mounted.catalogCalls.length, 1, `${reply.source} reply is reused within the TTL`)
        now += (__test.TOOL_CATALOG_TTL_MS as number) + 1
        input = mounted.byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
        ;(input!['onBlur'] as () => void)()
        page = mounted.render()
        input = mounted.byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
        ;(input!['onFocus'] as () => void)()
        await mounted.settle()
        assert.equal(mounted.catalogCalls.length, 2, `${reply.source} refetches after the TTL expires`)
      }
    } finally {
      Date.now = realNow
    }
  })

  it('FormBody fetches the tool catalog once on mount, without any tab click (03 §8.3)', async () => {
    const mounted = mountToolCatalog({ ok: true, value: { source: 'live', tools: catalogTools, sessions: 1 } })
    mounted.render()
    await mounted.settle()
    const page = mounted.render()
    assert.equal(mounted.catalogCalls.length, 1, 'the mount fetch fires with no tab click')
    assert.deepEqual(mounted.catalogCalls[0]?.payload, {})
    const input = mounted.byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    ;(input!['onFocus'] as () => void)()
    await mounted.settle()
    assert.equal(mounted.catalogCalls.length, 1, 'a fresh mount reply is reused on focus without a second request')
  })

  it('FormBody keeps the catalog across tab switches inside the TTL and refetches on a switch after it expires', async () => {
    const realNow = Date.now
    let now = 1_700_000_000_000
    Date.now = () => now
    try {
      const mounted = mountToolCatalog({ ok: true, value: { source: 'live', tools: catalogTools, sessions: 1 } })
      let page = mounted.render()
      await mounted.settle()
      page = mounted.render()
      assert.equal(mounted.catalogCalls.length, 1)
      for (const tab of ['tools', 'decision', 'loop']) {
        const tabBtn = mounted.byProp(page, 'data-tab').find(p => p['data-tab'] === tab)
        ;(tabBtn!['onClick'] as () => void)()
        page = mounted.render()
        await mounted.settle()
        page = mounted.render()
        assert.equal(mounted.catalogCalls.length, 1, `switching to ${tab} inside the TTL reuses the memo without a request`)
      }
      now += (__test.TOOL_CATALOG_TTL_MS as number) + 1
      // The loop above left the page on `loop`; switching to another tab now
      // crosses the expired TTL and must refetch.
      const modelsTab = mounted.byProp(page, 'data-tab').find(p => p['data-tab'] === 'models')
      ;(modelsTab!['onClick'] as () => void)()
      page = mounted.render()
      await mounted.settle()
      page = mounted.render()
      assert.equal(mounted.catalogCalls.length, 2, 'a tab switch after the TTL expires refetches')
    } finally {
      Date.now = realNow
    }
  })

  it('FormBody does not drop a catalog reply that is still in flight when the user switches tabs (05 §2.3 risk)', async () => {
    let release: (result: unknown) => void = () => {}
    const mounted = mountToolCatalog(() => new Promise(resolve => { release = resolve }))
    mounted.render()
    const done = mounted.settle()
    const toolsTab = mounted.byProp(mounted.render(), 'data-tab').find(p => p['data-tab'] === 'tools')
    ;(toolsTab!['onClick'] as () => void)()
    mounted.render()
    release({ ok: true, value: { source: 'live', tools: catalogTools, sessions: 1 } })
    await done
    await mounted.settle()
    const page = mounted.render()
    assert.equal(mounted.catalogCalls.length, 1, 'the in-flight reply is kept across the tab switch')
    const input = mounted.byProp(page, 'data-field').find(p => p['data-field'] === 'plannerExtraTools')
    ;(input!['onFocus'] as () => void)()
    await mounted.settle()
    assert.equal(mounted.catalogCalls.length, 1, 'the resolved memo is fresh on refocus — no extra request')
    const focused = await mounted.focus()
    const node = elementsWithProp(focused, 'data-role').find(el => el.props['data-role'] === 'planner-extra-tools-catalog')
    assert.equal(node?.props['data-catalog-state'], 'live', 'the catalog is live, not failed, after the tab switch')
  })

  it('FormBody decision telemetry: loading before the tab opens, one fetch per entry, no polling (03 §8.2, 05 §2.5)', async () => {
    const fake = fakeContext({ decisionStatsResult: { ok: true, value: { enabled: true, sites: {
      classify: { calls: 3, compared: 2, agreed: 1 }, review: { calls: 0, compared: 0 }, goal: { calls: 1, compared: 1, agreed: 1 },
    }, window: { events: 4 } } } })
    mod.apply(fake.ctx)
    const mounted = mount({ combos: {} })
    const { render, byProp } = mounted
    let page = render()
    const statsSection = elementsWithProp(page, 'data-role').find(el => el.props['data-role'] === 'decision-stats')
    assert.ok(statsSection, 'the stats section is mounted with the decision tabpanel')
    assert.equal(elementsWithProp(page, 'data-role').some(el => String(el.props['data-role']).startsWith('decision-stats-')), false, 'loading renders neither the empty line nor the table before the tab opens')
    assert.equal(fake.statsCalls.length, 0, 'no RPC before the decision tab opens')
    const decisionTab = byProp(page, 'data-tab').find(p => p['data-tab'] === 'decision')
    ;(decisionTab!['onClick'] as () => void)()
    page = render()
    await new Promise(resolve => setImmediate(resolve))
    page = render()
    assert.equal(fake.statsCalls.length, 1, 'exactly one RPC when the tab opens')
    assert.equal(byProp(page, 'data-role').some(p => p['data-role'] === 'decision-stats-table'), true, 'the table renders when data exists')
    // Staying on the tab must not poll; leaving and re-entering refetches once.
    await new Promise(resolve => setImmediate(resolve))
    page = render()
    assert.equal(fake.statsCalls.length, 1, 'no polling while the tab stays open')
    const modelsTab = byProp(page, 'data-tab').find(p => p['data-tab'] === 'models')
    ;(modelsTab!['onClick'] as () => void)()
    page = render()
    const decisionTabAgain = byProp(page, 'data-tab').find(p => p['data-tab'] === 'decision')
    ;(decisionTabAgain!['onClick'] as () => void)()
    page = render()
    await new Promise(resolve => setImmediate(resolve))
    page = render()
    assert.equal(fake.statsCalls.length, 2, 're-entering the tab refetches once')
    assert.equal(byProp(page, 'data-role').some(p => p['data-role'] === 'decision-stats-failed'), false, 'a successful refetch clears any failed state')
  })

  it('FormBody decision telemetry renders the failed node for ok:false, malformed envelopes, throws, and a missing connection', async () => {
    const mountStats = async (decisionStatsResult: unknown, dropConnection = false) => {
      const fake = fakeContext({ decisionStatsResult })
      if (dropConnection) delete (fake.ctx as { connection?: unknown }).connection
      mod.apply(fake.ctx)
      const mounted = mount({ combos: {} })
      const { render, byProp } = mounted
      let page = render()
      const decisionTab = byProp(page, 'data-tab').find(p => p['data-tab'] === 'decision')
      ;(decisionTab!['onClick'] as () => void)()
      page = render()
      await new Promise(resolve => setImmediate(resolve))
      page = render()
      const failed = elementsWithProp(page, 'data-role').find(el => el.props['data-role'] === 'decision-stats-failed')
      return {
        failed,
        failedText: failed ? textsOf(failed).join('') : '',
        hasTable: byProp(page, 'data-role').some(p => p['data-role'] === 'decision-stats-table'),
        hasEmpty: byProp(page, 'data-role').some(p => p['data-role'] === 'decision-stats-empty'),
        calls: fake.statsCalls.length,
      }
    }
    const okFalse = await mountStats({ ok: false, error: { code: 'IO_ERROR' } })
    assert.ok(okFalse.failed, 'ok:false renders the failed node')
    assert.match(okFalse.failedText, /decisionStatsFailed/)
    assert.equal(okFalse.hasTable, false, 'no table on failure')
    assert.equal(okFalse.hasEmpty, false, 'a failure is not disguised as “no data”')

    const malformed = await mountStats({ ok: true })
    assert.ok(malformed.failed, 'an ok:true envelope without a value object is failed, not empty')

    const thrown = await mountStats(new Error('decision-stats route missing'))
    assert.ok(thrown.failed, 'a rejected call renders the failed node')
    assert.equal(thrown.calls, 1)

    const noConnection = await mountStats({ ok: true, value: { sites: {} } }, true)
    assert.ok(noConnection.failed, 'a missing connection service renders the failed node')
    assert.equal(noConnection.calls, 0)

    const text = await mountStats({ ok: true, value: { enabled: true, sites: {
      classify: { calls: 2, compared: 1, agreed: 1 }, review: { calls: 0, compared: 0 }, goal: { calls: 0, compared: 0 },
    }, window: { events: 2 } } })
    assert.equal(text.failed, undefined, 'a good reply has no failed node')
  })

  it('FormBody decision telemetry keeps the disabled all-zero behaviour when the decision layer is off (03 §8.2)', async () => {
    const fake = fakeContext({ decisionStatsResult: { ok: true, value: { enabled: false, sites: {
      classify: { calls: 0, compared: 0 }, review: { calls: 0, compared: 0 }, goal: { calls: 0, compared: 0 },
    }, window: { events: 0 } } } })
    mod.apply(fake.ctx)
    const mounted = mount({ combos: {} })
    const { render, byProp } = mounted
    let page = render()
    const decisionTab = byProp(page, 'data-tab').find(p => p['data-tab'] === 'decision')
    ;(decisionTab!['onClick'] as () => void)()
    page = render()
    await new Promise(resolve => setImmediate(resolve))
    page = render()
    assert.equal(byProp(page, 'data-role').some(p => p['data-role'] === 'decision-stats-disabled'), true, 'the disabled line renders')
    assert.equal(byProp(page, 'data-role').some(p => p['data-role'] === 'decision-stats-table'), false, 'no table while disabled')
    assert.equal(byProp(page, 'data-role').some(p => p['data-role'] === 'decision-stats-failed'), false, 'enabled:false is ready, not failed')
    assert.equal(byProp(page, 'data-role').some(p => p['data-role'] === 'decision-stats-empty'), false, 'disabled wins over the empty line')
  })

  it('FormBody ships the decisionStatsFailed copy in both locales (03 §10)', () => {
    for (const [locale, expected] of [['zh', '决策统计读取失败。'], ['en', 'Failed to read decision statistics.']] as const) {
      const dict = __test.dictionaries[locale] as Record<string, string>
      assert.equal(dict.decisionStatsFailed, expected)
    }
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

describe('parallel UI: settings, 6-state card, and dock badge', () => {
  const t: Translate = (key, vars) => {
    let out = key
    if (vars) {
      for (const [k, v] of Object.entries(vars)) out = out.replaceAll(`{${k}}`, String(v))
    }
    return out
  }

  it('normalizes, validates, diffs, and inherits parallel config fields', () => {
    const def = __test.normalize(undefined)
    assert.equal(def.parallelEnabled, true)
    assert.equal(def.maxParallelTasks, 3)
    assert.equal(def.taskTimeoutMs, 1200000)
    assert.equal(def.parallelFailurePolicy, 'continue')

    assert.deepEqual(__test.diffOps(draft(), draft({ parallelEnabled: false, maxParallelTasks: 5, taskTimeoutMs: 0, parallelFailurePolicy: 'fail-fast' })), [
      { op: 'set', path: ['parallelEnabled'], value: false },
      { op: 'set', path: ['parallelFailurePolicy'], value: 'fail-fast' },
      { op: 'set', path: ['maxParallelTasks'], value: 5 },
      { op: 'set', path: ['taskTimeoutMs'], value: 0 },
    ])

    const invalidTimeout = __test.validate(draft({ taskTimeoutMs: 5000 }), t)
    assert.ok(invalidTimeout.some(e => e.includes('taskTimeoutShort')))
    assert.deepEqual(__test.validate(draft({ taskTimeoutMs: 0 }), t), [])

    const wsApplied = __test.applied(draft(), { parallelEnabled: false, maxParallelTasks: 2, parallelFailurePolicy: 'fail-fast' })
    assert.equal(wsApplied.parallelEnabled, false)
    assert.equal(wsApplied.maxParallelTasks, 2)
    assert.equal(wsApplied.parallelFailurePolicy, 'fail-fast')
  })

  it('renders 6-state parallel tasks in OrchestratorPhaseCard and parallel/error states in dockTaskBadgeOf', () => {
    const tasks = [
      { id: 't1', title: 'Setup', dependsOn: [], mode: 'subagent', status: 'completed', durationMs: 1200, toolCalls: 2, toolFailures: 0 },
      { id: 't2', title: 'API', dependsOn: ['t1'], mode: 'subagent', status: 'running', childSessionId: 'sess_child_2', latestTool: 'edit src/api.ts', toolCalls: 3, toolFailures: 0 },
      { id: 't3', title: 'UI', dependsOn: ['t1'], mode: 'subagent', status: 'failed', error: 'type error', toolCalls: 1, toolFailures: 1 },
      { id: 't4', title: 'Integrate', dependsOn: ['t3'], mode: 'inline', status: 'blocked', blockedBy: 't3', toolCalls: 0, toolFailures: 0 },
      { id: 't5', title: 'Cleanup', dependsOn: [], mode: 'subagent', status: 'cancelled', toolCalls: 0, toolFailures: 0 },
      { id: 't6', title: 'Wait', dependsOn: [], mode: 'subagent', status: 'pending', toolCalls: 0, toolFailures: 0 },
    ]
    const node = {
      data: {
        seq: 10,
        time: 1000,
        closeTime: null,
        role: 'executor',
        prev: 'planner',
        reason: 'handoff',
        reviewRound: 0,
        plan: '# P',
        model: 'cheap',
        closed: false,
        closedReason: '',
        closedCard: null,
        phase: null,
        phaseSteps: null,
      },
    }
    resetFakeState()
    const el = __test.OrchestratorPhaseCard({
      t,
      node,
      useProjection: () => ({
        activeCard: { openSeq: 10, role: 'executor', startedAt: 1000, latestTool: null, asks: [], todos: [], replies: [], tasks },
        phase: { toolCalls: 6, toolFailures: 1, reasoningBlocks: 1, byTool: {} },
      }),
    })
    assert.ok(classNamesOf(el).includes('dsh-orc-taskBox'))
    assert.equal(classNamesOf(el).includes('dsh-orc-todoBox'), false)
    assert.deepEqual(
      propsOf(el, 'dsh-orc-taskItem').map(p => p['data-state']),
      ['completed', 'running', 'failed', 'blocked', 'cancelled', 'pending'],
    )

    const runningBadge = __test.dockTaskBadgeOf({ taskItems: tasks.filter(x => x.status !== 'failed') }, [], true, t)
    assert.equal(runningBadge.state, 'live')
    assert.match(runningBadge.text, /dockTaskParallel/)

    const failedBadge = __test.dockTaskBadgeOf({ taskItems: tasks }, [], true, t)
    assert.equal(failedBadge.state, 'error')
    assert.match(failedBadge.text, /dockTaskFailed/)
  })

  it('liveResponseTextOf mirrors the last response row in span and degrades safely', () => {
    const mkRow = (kind: string, part: string, text: string) => ({
      getAttribute: (name: string) => (name === 'data-chat-flow-kind' ? kind : name === 'data-chat-group-part' ? part : null),
      textContent: text,
    })
    const cardRow = mkRow('orchestrator-planner', '', '')
    const resp1 = mkRow('assistant-step', 'response', 'First draft')
    const think = mkRow('assistant-step', 'reasoning', 'Thinking…')
    const resp2 = mkRow('assistant-step', 'response', '  Second **reply**  ')
    const nextCard = mkRow('orchestrator-executor', '', '')
    const afterResp = mkRow('assistant-step', 'response', 'Belongs to executor')
    const parent = { querySelectorAll: () => [cardRow, resp1, think, resp2, nextCard, afterResp] }
    ;(cardRow as unknown as { parentNode: unknown }).parentNode = parent
    const cardEl = { closest: () => cardRow }
    assert.equal(__test.liveResponseTextOf(cardEl), 'Second **reply**')
    assert.equal(__test.responseTextOf(null), '')
    assert.equal(__test.liveResponseTextOf(null), '')
    assert.equal(__test.liveResponseTextOf({}), '')
  })

  it('live cards render streaming reply mirror, dedupe settled text, and expand live executor report', () => {
    const tWithParams = t
    // Planner live card with streaming reply text (slot 6)
    resetFakeState()
    currentFakeState[6] = '正在生成复核意见…'
    const livePlannerEl = renderWithState(() => __test.OrchestratorPhaseCard({
      t: tWithParams,
      node: { data: { seq: 42, time: 1_000, role: 'planner', prev: 'executor', reason: 'review', reviewRound: 1, plan: '# P', model: 'opus', closed: false, closedReason: '', closedCard: null, phase: null, phaseSteps: null } },
      useProjection: () => ({
        running: true,
        role: 'planner',
        activeCard: { openSeq: 42, role: 'planner', startedAt: 1_000, latestTool: null, asks: [], todos: [], replies: [] },
        phase: { toolCalls: 1, toolFailures: 0, reasoningBlocks: 1, byTool: {} },
      }),
    }))
    assert.ok(classNamesOf(livePlannerEl).includes('dsh-orc-streamRow'), 'streaming row renders while running')
    assert.ok(textsOf(livePlannerEl).some(txt => txt.includes('正在生成复核意见…')))

    // Dedupe when streaming text matches last settled reply
    resetFakeState()
    currentFakeState[6] = '已 settled 的回复'
    const dedupEl = renderWithState(() => __test.OrchestratorPhaseCard({
      t: tWithParams,
      node: { data: { seq: 42, time: 1_000, role: 'planner', prev: 'executor', reason: 'review', reviewRound: 1, plan: '# P', model: 'opus', closed: false, closedReason: '', closedCard: null, phase: null, phaseSteps: null } },
      useProjection: () => ({
        running: true,
        role: 'planner',
        activeCard: { openSeq: 42, role: 'planner', startedAt: 1_000, latestTool: null, asks: [], todos: [], replies: [{ seq: 45, text: '已 settled 的回复' }] },
        phase: { toolCalls: 1, toolFailures: 0, reasoningBlocks: 1, byTool: {} },
      }),
    }))
    assert.equal(classNamesOf(dedupEl).includes('dsh-orc-streamRow'), false, 'settled reply suppresses duplicate stream row')

    // Stopped card suppresses streaming row
    resetFakeState()
    currentFakeState[6] = '正在生成…'
    const stoppedEl = renderWithState(() => __test.OrchestratorPhaseCard({
      t: tWithParams,
      node: { data: { seq: 42, time: 1_000, role: 'planner', prev: 'executor', reason: 'review', reviewRound: 1, plan: '# P', model: 'opus', closed: false, closedReason: '', closedCard: null, phase: null, phaseSteps: null } },
      useProjection: () => ({
        running: false,
        role: 'planner',
        activeCard: { openSeq: 42, role: 'planner', startedAt: 1_000, latestTool: null, asks: [], todos: [], replies: [] },
        phase: { toolCalls: 1, toolFailures: 0, reasoningBlocks: 1, byTool: {} },
      }),
    }))
    assert.equal(classNamesOf(stoppedEl).includes('dsh-orc-streamRow'), false, 'stopped card hides stream row')

    // Live executor expands its last settled reply inside dsh-orc-reportBody
    resetFakeState()
    const liveExecEl = renderWithState(() => __test.OrchestratorPhaseCard({
      t: tWithParams,
      node: { data: { seq: 42, time: 1_000, role: 'executor', prev: 'planner', reason: 'handoff', reviewRound: 1, plan: '# P', model: 'cheap', closed: false, closedReason: '', closedCard: null, phase: null, phaseSteps: null } },
      useProjection: () => ({
        running: true,
        role: 'executor',
        activeCard: {
          openSeq: 42, role: 'executor', startedAt: 1_000, latestTool: null, asks: [], todos: [],
          replies: [
            { seq: 43, text: '早先一步' },
            { seq: 44, text: '最新执行结果 Markdown' },
          ],
        },
        phase: { toolCalls: 2, toolFailures: 0, reasoningBlocks: 1, byTool: {} },
      }),
    }))
    assert.ok(classNamesOf(liveExecEl).includes('dsh-orc-reportBody'), 'live executor expands its last settled reply')
    assert.equal(propsOf(liveExecEl, 'dsh-orc-reportPreview').length, 1, 'earlier reply stays preview')
    assert.ok(textsOf(liveExecEl).includes('最新执行结果 Markdown'))
  })

  it('CardActions inspect button routes plan-only planner handoff to plan tab and others to replies', () => {
    const tWithParams = t
    __test.inspectorStore.reset()
    // Plan-only closed planner handoff (replies = [])
    resetFakeState()
    const planOnlyEl = renderWithState(() => __test.OrchestratorPhaseCard({
      t: tWithParams,
      node: {
        data: {
          seq: 10, time: 1_000, closeTime: 2_000, role: 'planner', prev: null, reason: 'user',
          reviewRound: 0, plan: '# P', model: 'opus', closed: true, closedReason: 'handoff',
          closedCard: { openSeq: 10, role: 'planner', startedAt: 1_000, latestTool: null, asks: [], todos: [], replies: [] },
          phase: { toolCalls: 3, toolFailures: 0, reasoningBlocks: 2 }, phaseSteps: 1,
        },
      },
    }))
    const planBtn = propsOf(planOnlyEl, 'dsh-orc-cardAction').find(p => p['data-action'] === 'inspect')
    assert.ok(planBtn, 'inspect button renders on plan-only handoff card')
    ;(planBtn!.onClick as () => void)()
    assert.deepEqual(__test.inspectorStore.snapshot(), { open: true, tab: 'plan' })

    // Card with replies opens replies tab
    __test.inspectorStore.reset()
    resetFakeState()
    const withReplyEl = renderWithState(() => __test.OrchestratorPhaseCard({
      t: tWithParams,
      node: {
        data: {
          seq: 20, time: 1_000, closeTime: 2_000, role: 'planner', prev: 'executor', reason: 'review',
          reviewRound: 1, plan: '# P', model: 'opus', closed: true, closedReason: 'handoff',
          closedCard: { openSeq: 20, role: 'planner', startedAt: 1_000, latestTool: null, asks: [], todos: [], replies: [{ seq: 21, text: 'r1' }] },
          phase: { toolCalls: 2, toolFailures: 0, reasoningBlocks: 1 }, phaseSteps: 1,
        },
      },
    }))
    const replyBtn = propsOf(withReplyEl, 'dsh-orc-cardAction').find(p => p['data-action'] === 'inspect')
    assert.ok(replyBtn)
    ;(replyBtn!.onClick as () => void)()
    assert.deepEqual(__test.inspectorStore.snapshot(), { open: true, tab: 'replies' })
    __test.inspectorStore.reset()
  })

  it('OrchestratorDock opens OrchestratorInspector across plan, replies (with filter & fold), and activity tabs; dictionaries include all new keys', () => {
    const tWithParams = t
    const newKeys = [
      'replyLiveLabel', 'cardInspect', 'cardInspectReplies', 'cardInspectPlan',
      'dockInspect', 'dockInspectCount', 'inspectorTitle', 'inspectorClose',
      'inspectorTabPlan', 'inspectorTabReplies', 'inspectorTabActivity',
      'inspectorFilterAll', 'inspectorFilterPlanner', 'inspectorFilterExecutor',
      'inspectorExpandAll', 'inspectorCollapseAll', 'inspectorEmptyReplies',
      'inspectorPhaseNoReplies', 'inspectorLiveTag', 'inspectorFinalSummary',
    ]
    for (const locale of ['zh', 'en']) {
      for (const key of newKeys) {
        assert.ok(__test.dictionaries[locale]?.[key], `${locale}.${key}`)
      }
    }

    const raw = {
      role: 'planner',
      reason: 'review',
      plan: '# Ship it\n1. Build\n2. Test',
      notes: 'Keep minimal',
      reviewRound: 1,
      selection: { provider: 'p', model: 'm' },
      running: true,
      switches: 2,
      sessionSteps: 5,
      sessionActivity: { toolCalls: 6, toolFailures: 1, reasoningBlocks: 3, byTool: {} },
      sessionTodos: [{ no: 1, text: 'Build', status: 'completed' }],
      history: [
        { role: 'planner', reason: 'activate', at: 1_000 },
        { role: 'executor', reason: 'handoff', at: 2_000 },
      ],
      phaseLog: [
        { openSeq: 1, role: 'planner', openReason: 'activate', closedReason: 'handoff', reviewRound: 0, startedAt: 1_000, closedAt: 2_000, replies: [], phase: { toolCalls: 2, toolFailures: 0, reasoningBlocks: 1, byTool: {} } },
        { openSeq: 2, role: 'executor', openReason: 'handoff', closedReason: 'review', reviewRound: 0, startedAt: 2_000, closedAt: 3_000, replies: [{ seq: 21, text: 'Exec done' }], phase: { toolCalls: 3, toolFailures: 0, reasoningBlocks: 1, byTool: {} }, phaseSteps: 2 },
      ],
      activeCard: { openSeq: 3, role: 'planner', startedAt: 3_000, latestTool: null, asks: [], todos: [], replies: [{ seq: 31, text: 'Reviewing' }] },
      phase: { toolCalls: 1, toolFailures: 0, reasoningBlocks: 1, byTool: {} },
    }
    assert.equal(__test.inspectorReplyCountOf(raw), 2)

    __test.inspectorStore.reset()
    resetFakeState()
    const dockClosed = renderWithState(() => __test.OrchestratorDock({ t: tWithParams, useProjection: () => raw }))
    const inspectBtn = propsOf(dockClosed, 'dsh-orc-inspectBtn')[0]
    assert.ok(inspectBtn, 'dock renders inspect button')
    assert.equal(classNamesOf(dockClosed).includes('dsh-orc-drawer'), false)

    // Render inspector on all 3 tabs
    resetFakeState()
    const repliesEl = renderWithState(() => __test.OrchestratorInspector({ raw, t: tWithParams, tab: 'replies', onTab: () => {}, onClose: () => {} }))
    assert.equal(propsOf(repliesEl, 'dsh-orc-phaseGroup').length, 3, 'merges 2 phaseLog entries + 1 live activeCard')
    assert.ok(textsOf(repliesEl).some(txt => txt.includes('Reviewing')), 'newest live phase is expanded by default')
    // Oldest phase is collapsed by default; expand all (slot 1 = 'all') reveals its reply body
    assert.equal(textsOf(repliesEl).some(txt => txt.includes('Exec done')), true, 'collapsed preview still shows one-line text')
    assert.equal(propsOf(repliesEl, 'dsh-orc-replyBtn').length, 2, 'one clean clickable button per item, no double replyAuto')

    // Newest phase renders first in the drawer (openSeq 3 -> 2 -> 1)
    assert.deepEqual(
      propsOf(repliesEl, 'dsh-orc-phaseGroup').map(p => p['data-role']),
      ['planner', 'executor', 'planner'],
    )

    // Filter to executor only (slot 0 = roleFilter)
    resetFakeState()
    currentFakeState[0] = 'executor'
    const execOnlyEl = renderWithState(() => __test.OrchestratorInspector({ raw, t: tWithParams, tab: 'replies', onTab: () => {}, onClose: () => {} }))
    assert.equal(propsOf(execOnlyEl, 'dsh-orc-phaseGroup').length, 1)

    // Stylesheet safety: drawer groups and items must never shrink/crush inside flex scroll container
    assert.match(__test.DOCK_CSS, /\.dsh-orc-phaseGroup\{[^}]*flex:none/)
    assert.match(__test.DOCK_CSS, /\.dsh-orc-drawer \.dsh-orc-reply\{[^}]*flex:none/)
    assert.match(__test.DOCK_CSS, /\.dsh-orc-drawer\{[^}]*z-index:1001/)
    assert.match(__test.DOCK_CSS, /--dsh-frame-chrome-top,0px/)

    // Plan tab
    resetFakeState()
    const planEl = renderWithState(() => __test.OrchestratorInspector({ raw, t: tWithParams, tab: 'plan', onTab: () => {}, onClose: () => {} }))
    assert.ok(textsOf(planEl).some(txt => txt.includes('# Ship it')))
    assert.ok(textsOf(planEl).some(txt => txt.includes('Keep minimal')))

    // Activity tab
    resetFakeState()
    const actEl = renderWithState(() => __test.OrchestratorInspector({ raw, t: tWithParams, tab: 'activity', onTab: () => {}, onClose: () => {} }))
    assert.equal(propsOf(actEl, 'dsh-orc-tlRow').length, 2)
    __test.inspectorStore.reset()
  })

  it('OrchestratorPhaseCard renders collapsible per-round thoughts without leaking into cardCopyText', () => {
    for (const locale of ['zh', 'en']) {
      assert.ok(__test.dictionaries[locale]?.thoughtRoundsLabel)
      assert.ok(__test.dictionaries[locale]?.thoughtLabel)
    }
    const cardData = {
      seq: 50, time: 1_000, role: 'planner', prev: null, reason: 'user',
      reviewRound: 0, plan: '# P', model: 'minimax-m4', closed: false, closedReason: '', closedCard: null, phase: null, phaseSteps: null,
    }
    const proj = {
      running: true,
      role: 'planner',
      activeCard: {
        openSeq: 50, role: 'planner', startedAt: 1_000, latestTool: null, asks: [], todos: [],
        replies: [{ seq: 53, text: 'Reply only' }],
        thoughts: [
          { seq: 51, text: 'Round 1 thought' },
          { seq: 52, text: 'Round 2 thought' },
        ],
      },
      phase: { toolCalls: 2, toolFailures: 0, reasoningBlocks: 2, byTool: {} },
    }
    // Collapsed by default (slot 7 = false)
    resetFakeState()
    const collapsed = renderWithState(() => __test.OrchestratorPhaseCard({ t, node: { data: cardData }, useProjection: () => proj }))
    assert.ok(classNamesOf(collapsed).includes('dsh-orc-thoughtList'))
    assert.equal(classNamesOf(collapsed).includes('dsh-orc-thoughtItems'), false)

    // Expanded when slot 7 = true
    resetFakeState()
    currentFakeState[7] = true
    const expanded = renderWithState(() => __test.OrchestratorPhaseCard({ t, node: { data: cardData }, useProjection: () => proj }))
    assert.equal(propsOf(expanded, 'dsh-orc-thoughtItem').length, 2)
    assert.ok(textsOf(expanded).includes('Round 1 thought'))
    assert.ok(textsOf(expanded).includes('Round 2 thought'))

    // cardCopyText never includes thoughts
    assert.equal(__test.cardCopyText({ replies: proj.activeCard.replies, thoughts: proj.activeCard.thoughts }), 'Reply only')
    // inspectorReplyCountOf counts both replies and thoughts
    assert.equal(__test.inspectorReplyCountOf(proj), 3)
  })
})

describe('panel stylesheet and the two layout paths', () => {
  const PANEL_CSS: string = __test.PANEL_CSS ?? ''
  const bodyState = {
    status: 'ready', writable: true, revision: 1,
    value: {
      enabled: true, workspaceScoped: false,
      planner: route('p', 'strong'), executor: route('p', 'cheap', 'low'),
      combos: {},
    },
  }

  /** Elements whose own className carries the token-scope root class token. */
  const rootScoped = (node: unknown): FakeElement[] => {
    if (node === null || node === undefined || typeof node !== 'object') return []
    if (Array.isArray(node)) return node.flatMap(rootScoped)
    const el = expandNode(node) as FakeElement
    if (!el || !Array.isArray(el.children)) return []
    const own = typeof el.props?.className === 'string' && (el.props.className as string).split(' ').includes('dsh-orc-cfg')
      ? [el]
      : []
    return [...own, ...el.children.flatMap(rootScoped)]
  }

  it('PANEL_CSS ships the light and dark token sets; dark is keyed off the host body attribute only', () => {
    assert.match(PANEL_CSS, /\.dsh-orc-cfg\{[^}]*--orc-cfg-bg:#F4F6F8/)
    assert.match(PANEL_CSS, /\.dsh-orc-cfg\{[^}]*--orc-cfg-ink:#14212B/)
    assert.match(PANEL_CSS, /body\[data-ds-dark-theme\] \.dsh-orc-cfg\{[^}]*--orc-cfg-bg:#121417/)
    assert.match(PANEL_CSS, /body\[data-ds-dark-theme\] \.dsh-orc-cfg\{[^}]*--orc-cfg-ink:#E8EEF2/)
    // No self-made theme mechanism, no OS sniffing: only the host key.
    assert.equal(PANEL_CSS.includes('data-theme'), false)
    assert.equal(PANEL_CSS.includes('prefers-color-scheme'), false)
  })

  it('PANEL_CSS breaks by container width, not viewport: no @media except reduced motion', () => {
    // Split-based so a comment can never pass for an at-rule.
    const mediaTails = PANEL_CSS.split('@media').slice(1)
    assert.ok(mediaTails.length >= 1, 'the reduced-motion block must exist')
    for (const tail of mediaTails) {
      assert.ok(tail.startsWith(' (prefers-reduced-motion'), `viewport @media is forbidden, found: @media${tail.slice(0, 40)}`)
    }
    assert.match(PANEL_CSS, /@container dsh-orc-cfg \(width < 680px\)/)
    assert.match(PANEL_CSS, /@container dsh-orc-cfg \(width < 480px\)/)
  })

  it('PANEL_CSS owns the notice bar and the narrow telemetry table (03 §6.6, §9.5)', () => {
    // Notice bar: danger-tinted full row; the Retry button renders inside it.
    const noticeRule = PANEL_CSS.match(/\.dsh-orc-cfg__notice\{[^}]*\}/)?.[0] ?? ''
    assert.match(noticeRule, /flex-wrap:wrap/)
    assert.match(noticeRule, /var\(--orc-cfg-danger-bg\)/)
    assert.match(PANEL_CSS, /\.dsh-orc-cfg__notice-text\{min-width:0;overflow-wrap:break-word\}/)
    // Telemetry table: the wrap is the overflow guard; cells keep nowrap so
    // narrow widths never collapse into one character per line.
    assert.match(PANEL_CSS, /\.dsh-orc-cfg__table-wrap\{overflow-x:auto;min-width:0\}/)
    const cellRule = PANEL_CSS.match(/\.dsh-orc-cfg__table th,\.dsh-orc-cfg__table td\{[^}]*\}/)?.[0] ?? ''
    assert.match(cellRule, /white-space:nowrap/)
    // The <680px container query retightens padding and flexes the site
    // column so five columns fit a 400px container without scrolling.
    const narrowAt = PANEL_CSS.indexOf('@container dsh-orc-cfg (width < 680px){')
    assert.notEqual(narrowAt, -1, 'the 680px container query exists')
    const narrow = PANEL_CSS.slice(narrowAt, PANEL_CSS.indexOf('/* reduced motion', narrowAt))
    assert.ok(narrow.includes('.dsh-orc-cfg__table th,.dsh-orc-cfg__table td{padding:5px 6px}'), 'narrow containers retighten the table padding')
    assert.ok(narrow.includes('.dsh-orc-cfg__table .site{min-width:72px}'), 'the site column stays legible at 400px')
  })

  it('PANEL_CSS keeps the host clearance, the measured bar-height variable, the :where reset and the [hidden] guard', () => {
    assert.match(PANEL_CSS, /--dsh-frame-top-clearance/)
    assert.match(PANEL_CSS, /--orc-cfg-bar-h/)
    assert.match(PANEL_CSS, /\.dsh-orc-cfg :where\(button,input,select,textarea\)\{font:inherit;color:inherit\}/)
    assert.match(PANEL_CSS, /\.dsh-orc-cfg \[hidden\]\{display:none!important\}/)
    assert.match(PANEL_CSS, /\.dsh-orc-cfg__panel\[hidden\]\{display:none!important\}/)
    // Host alias names forbidden by the DOCK_CSS locks are not re-used here.
    assert.equal(PANEL_CSS.includes('--dsw-alias-state-info-primary'), false)
    assert.equal(PANEL_CSS.includes('--dsw-alias-state-warning-primary'), false)
  })

  it('the panel root scrolls itself (bounded flex) and the sticky bar pins flush to top:0 with collapsed-sidebar-gated clearance', () => {
    const panelRule = PANEL_CSS.match(/\.dsh-orc-cfg--panel\{[^}]*\}/)?.[0] ?? ''
    assert.match(panelRule, /flex:1 1 0%/)
    assert.match(panelRule, /min-height:0/)
    assert.match(panelRule, /overflow-y:auto/)
    assert.match(panelRule, /overscroll-behavior:contain/)
    assert.match(panelRule, /scroll-padding-top:calc\(var\(--orc-cfg-bar-h\) \+ 8px\)/)
    assert.ok(panelRule.includes('min(var(--dsh-frame-top-clearance,0px), var(--dsh-frame-leading-clearance,0px))'))
    const stickyRule = PANEL_CSS.match(/\.dsh-orc-cfg--panel \.dsh-orc-cfg__bar\{[^}]*\}/)?.[0] ?? ''
    assert.match(stickyRule, /position:sticky/)
    assert.match(stickyRule, /top:0;/)
    assert.equal(stickyRule.includes('top:var(--dsh-frame-top-clearance'), false)
    assert.ok(stickyRule.includes('padding-top:max(12px, min(var(--dsh-frame-top-clearance,0px), var(--dsh-frame-leading-clearance,0px)))'))
    assert.match(stickyRule, /border-bottom:1px solid var\(--orc-cfg-line\)/)
    assert.match(stickyRule, /z-index:10/)
    assert.match(PANEL_CSS, /\.dsh-orc-cfg--row \.dsh-orc-cfg__bar\{position:static\}/)
  })

  it('the row root never scrolls itself: no overflow and no height on .dsh-orc-cfg--row', () => {
    const rowRule = PANEL_CSS.match(/\.dsh-orc-cfg--row\{[^}]*\}/)?.[0] ?? ''
    assert.ok(rowRule.length > 0, 'the row root rule must exist')
    assert.equal(rowRule.includes('overflow'), false)
    assert.equal(rowRule.includes('height'), false)
    assert.match(rowRule, /max-width:960px/)
    assert.match(rowRule, /margin-inline:auto/)
  })

  it('the panel path mounts exactly one token-scope root (the outer shell), a neutral body and its title block', () => {
    const { ctx, registrations } = fakeContext()
    mod.apply(ctx)
    const entry = registrations.find(item => item.options.name === 'main')
    const form = { getSnapshot: () => bodyState, subscribe: () => () => {}, mutate: async () => true }
    resetFakeState()
    const el = renderWithState(() => (entry?.Component as (p: unknown) => unknown)({ t, orchestratorForm: form }))
    const roots = rootScoped(el)
    assert.equal(roots.length, 1, 'exactly one .dsh-orc-cfg root per path')
    assert.equal(roots[0].props['data-orchestrator-panel'], '')
    assert.equal(roots[0].props.className, 'dsh-orc-cfg dsh-orc-cfg--panel')
    assert.equal(propsOf(el, 'dsh-orc-cfg__head').length, 1, 'the title block renders on the panel path')
    // The inner config body stays neutral: no root class, no row modifier.
    const bodies = propsOf(el, 'dsh-orc-cfg__body')
    assert.equal(bodies.length, 1)
    assert.equal(bodies[0]['data-orchestrator-config'], '')
    assert.ok(!String(bodies[0].className).includes('dsh-orc-cfg--row'))
    assert.ok(!(String(bodies[0].className).split(' ').includes('dsh-orc-cfg')))
    // The sticky bar rides the version row.
    assert.equal(propsOf(el, 'dsh-orc-cfg__bar').length, 1)
  })

  it('the row path mounts exactly one token-scope root carrying the row modifier and never a title block', () => {
    const { ctx, registrations } = fakeContext()
    mod.apply(ctx)
    const rowPage = registrations.find(entry => entry.options.name === 'plugins.row.config')
    resetFakeState()
    const el = renderWithState(() => (rowPage?.Component as (p: unknown) => unknown)({
      t, view: 'page',
      form: { state: bodyState, mutate: async () => true },
    }))
    const roots = rootScoped(el)
    assert.equal(roots.length, 1, 'exactly one .dsh-orc-cfg root per path')
    assert.equal(roots[0].props['data-orchestrator-config'], '')
    assert.equal(roots[0].props.className, 'dsh-orc-cfg dsh-orc-cfg--row dsh-orc-cfg__body')
    assert.equal(propsOf(el, 'dsh-orc-cfg__head').length, 0, 'the row path has no own title block')
    // It is the query container itself (container-type lives on dsh-orc-cfg__body).
    assert.equal(propsOf(el, 'dsh-orc-cfg__bar').length, 1)
  })

  it('the field row renders as the three-column grid (info / control / feedback) with class-carried layout', () => {
    resetFakeState()
    const el = renderWithState(() => __test.FormBody?.({ t, state: bodyState, mutate: async () => true }))
    const rows = propsOf(el, 'dsh-orc-cfg__row')
    assert.ok(rows.length >= 8, 'every writable Field renders as a dsh-orc-cfg__row')
    const infos = propsOf(el, 'dsh-orc-cfg__info')
    assert.ok(infos.length >= rows.length, 'each row has its info cell')
    const controls = propsOf(el, 'dsh-orc-cfg__control')
    assert.ok(controls.length >= rows.length, 'each row has its control cell')
    // Feedback spans mount on first edit (fbSpan returns null until then), so
    // the cell shape is asserted on the stylesheet, not the idle tree.
    assert.match(PANEL_CSS, /\.dsh-orc-cfg__feedback\{[^}]*min-height:20px/)
  })

  it('grid-cell fields stack: Field wraps its row in a dsh-orc-cfg__cell container and the cell query collapses nested rows', () => {
    resetFakeState()
    const el = renderWithState(() => __test.FormBody?.({ t, state: bodyState, mutate: async () => true }))
    const rows = propsOf(el, 'dsh-orc-cfg__row')
    assert.ok(rows.length >= 8)
    // Every Field row sits inside its own inline-size measurement container,
    // so a row inside an S.grid cell measures the cell, not the whole body.
    // The two hand-built full-width rows (askStyle mode, plannerExtraTools)
    // are never grid cells and stay unwrapped on purpose.
    const cells = propsOf(el, 'dsh-orc-cfg__cell')
    assert.ok(cells.length >= rows.length - 2, 'every Field row is wrapped in a dsh-orc-cfg__cell container')
    // PANEL_CSS: the cell is a named container; nested rows stack below 560px
    // (label + hint on top, full-width control, feedback below) instead of
    // crushing the three-column grid into ~170px cells.
    assert.match(PANEL_CSS, /\.dsh-orc-cfg__cell\{container-type:inline-size;container-name:dsh-orc-cell;min-width:0\}/)
    const cellAt = PANEL_CSS.indexOf('@container dsh-orc-cell (width < 560px){')
    assert.notEqual(cellAt, -1, 'the cell container query exists')
    const cellBlock = PANEL_CSS.slice(cellAt, PANEL_CSS.indexOf('}', cellAt))
    assert.ok(
      cellBlock.includes('.dsh-orc-cfg__row{grid-template-columns:minmax(0,1fr)'),
      'cell rows collapse to one full-width column',
    )
    const cellFullBlock = PANEL_CSS.slice(cellAt, PANEL_CSS.indexOf('/* reduced motion', cellAt))
    assert.ok(cellFullBlock.includes('.dsh-orc-cfg__info{display:contents}'), 'cell info flattens so controls align horizontally')
    assert.ok(cellFullBlock.includes('.dsh-orc-cfg__label{order:1}'), 'label comes first')
    assert.ok(cellFullBlock.includes('.dsh-orc-cfg__control{order:2}'), 'control aligns right under the label')
    assert.ok(cellFullBlock.includes('.dsh-orc-cfg__hint{order:3'), 'hint sits below the control so variable line counts never shift inputs')
    assert.ok(cellFullBlock.includes('.dsh-orc-cfg__feedback{order:4}'), 'feedback stays below the hint')
    // Cascade: declared after the body narrow rules, so a row inside a narrow
    // cell stacks even when the <680px/<480px body queries match it too.
    const narrow480At = PANEL_CSS.indexOf('@container dsh-orc-cfg (width < 480px){')
    assert.ok(cellAt > narrow480At, 'the cell stack rule wins the cascade after the body narrow rules')
  })

  it('the selected tab keeps font-weight 600: button styles carry no font shorthand that could reset it', () => {
    resetFakeState()
    const el = renderWithState(() => __test.FormBody?.({ t, state: bodyState, mutate: async () => true }))
    const styled = elementsWithProp(el, 'style')
    const selected = styled.filter(node => (node.props.style as Record<string, unknown>)?.['fontWeight'] === 600)
    assert.ok(selected.length >= 1, 'a selected tab (fontWeight 600) renders')
    for (const node of selected) {
      const style = node.props.style as Record<string, unknown>
      assert.equal('font' in style, false, 'no font shorthand may sit next to fontWeight 600 (it resets the weight to 400)')
    }
  })

  it('ensurePanelCss injects <style data-dsh-orchestrator-panel> exactly once with PANEL_CSS', async () => {
    const injected: { attr: string, text: string }[] = []
    const fakeDocument = {
      // mutePhaseReplies(document.body) runs on a scheduled microtask; give it
      // an inert body so the flush below cannot throw.
      body: { querySelectorAll: () => [] },
      querySelector: (selector: string) => {
        const match = /data-dsh-orchestrator-(panel|dock|toggle)/.exec(selector)
        if (!match) return null
        return injected.find(tag => tag.attr === match[1]) ?? null
      },
      createElement: () => {
        const record = { attr: '', text: '' }
        return {
          __record: record,
          setAttribute: (name: string) => { record.attr = name.replace('data-dsh-orchestrator-', '') },
          set textContent(value: string) { record.text = value },
        }
      },
      head: {
        appendChild: (tag: { __record?: { attr: string, text: string } }) => {
          if (tag.__record) injected.push(tag.__record)
        },
      },
    }
    // No addEventListener on the fake document keeps the quota poller out;
    // mutePhaseReplies tolerates a missing body on the scheduled microtask.
    const globals = globalThis as { document?: unknown }
    const previous = globals.document
    globals.document = fakeDocument
    try {
      const { ctx } = fakeContext()
      mod.apply(ctx)
      const { ctx: second } = fakeContext()
      mod.apply(second)
      // Flush the microtask scheduled by apply() while the fake document is
      // still installed, so restoring the global cannot strand it.
      await new Promise(resolve => setImmediate(resolve))
    } finally {
      if (previous === undefined) delete globals.document
      else globals.document = previous
    }
    const panelTags = injected.filter(tag => tag.attr === 'panel')
    assert.equal(panelTags.length, 1, 'the panel stylesheet must be injected once across applies')
    assert.equal(panelTags[0].text, PANEL_CSS)
    assert.equal(injected.some(tag => tag.attr === 'dock'), true)
  })
})

describe('phase card fold memory and downward inheritance', () => {
  const tWithParams = t
  const closedPlanner = (seq: number, overrides: Record<string, unknown> = {}) => ({
    seq, time: 1_700_000_000_000 + seq, closeTime: 1_700_000_010_000 + seq,
    role: 'planner', prev: 'off', reason: 'activate', reviewRound: 0,
    plan: '# P', model: 'opus', closed: true, closedReason: 'handoff',
    handoffPlan: '# Plan\n\n## Steps\n1. Edit code',
    handoffNotes: '',
    handoffTruncated: false,
    closedCard: {
      openSeq: seq, role: 'planner', startedAt: 1, latestTool: null, asks: [],
      todos: [
        { no: 1, text: 'Inspect files', status: 'completed' },
        { no: 2, text: 'Draft plan', status: 'completed' },
      ],
      replies: [],
      thoughts: [{ seq: seq + 1, text: `Thought ${seq}` }],
    },
    phase: { toolCalls: 1, toolFailures: 0, reasoningBlocks: 1 },
    phaseSteps: 1,
    ...overrides,
  })

  const closedExecutor = (seq: number) => ({
    seq, time: 1_700_000_000_000 + seq, closeTime: 1_700_000_010_000 + seq,
    role: 'executor', prev: 'planner', reason: 'handoff', reviewRound: 0,
    plan: '# P', model: 'cheap', closed: true, closedReason: 'review',
    closedCard: {
      openSeq: seq, role: 'executor', startedAt: 1, latestTool: null, asks: [],
      todos: [],
      replies: [{ seq: seq + 1, text: `Exec report ${seq}` }],
      thoughts: [],
    },
    phase: { toolCalls: 2, toolFailures: 0, reasoningBlocks: 0 },
    phaseSteps: 2,
  })

  function makeBucket() {
    return {
      state: [] as unknown[],
      effects: [] as { deps: unknown[] | undefined, cleanup?: () => void }[],
      refs: [] as Array<{ current: unknown }>,
    }
  }

  function renderInBucket<T>(bucket: ReturnType<typeof makeBucket>, fn: () => T): T {
    const prevState = currentFakeState
    const prevEffects = currentFakeEffects
    const prevRefs = currentFakeRefs
    const prevStateCursor = fakeStateCursor
    const prevEffectCursor = fakeEffectCursor
    const prevRefCursor = fakeRefCursor
    currentFakeState = bucket.state
    currentFakeEffects = bucket.effects
    currentFakeRefs = bucket.refs
    try {
      return renderWithState(fn)
    } finally {
      bucket.state = currentFakeState
      bucket.effects = currentFakeEffects
      bucket.refs = currentFakeRefs
      currentFakeState = prevState
      currentFakeEffects = prevEffects
      currentFakeRefs = prevRefs
      fakeStateCursor = prevStateCursor
      fakeEffectCursor = prevEffectCursor
      fakeRefCursor = prevRefCursor
    }
  }

  function cleanupBucket(bucket: ReturnType<typeof makeBucket>) {
    for (const effect of bucket.effects) {
      effect.cleanup?.()
      effect.cleanup = undefined
    }
  }

  it('remembers R0 handoff plan collapse for subsequent cards and allows re-expanding', () => {
    __test.cardFoldStore.reset()
    try {
      // Card 1 (seq 10): expanded by default, click to collapse
      resetFakeState()
      const c1Data = closedPlanner(10)
      const c1Open = renderWithState(() => __test.OrchestratorPhaseCard({ t: tWithParams, node: { data: c1Data } }))
      assert.equal(propsOf(c1Open, 'dsh-orc-handoffBlock').find(p => p['data-kind'] === 'plan')?.['data-open'], '1')
      const c1Toggle = propsOf(c1Open, 'dsh-orc-handoffToggle').find(p => p['data-action'] === 'toggle-handoff-plan')
      assert.ok(c1Toggle)
      ;(c1Toggle.onClick as () => void)()
      assert.equal(__test.cardFoldStore.get('handoffPlan'), false)

      // Card 2 (seq 50): newly mounted card inherits collapsed state, then user re-expands
      resetFakeState()
      const c2Data = closedPlanner(50)
      const c2Collapsed = renderWithState(() => __test.OrchestratorPhaseCard({ t: tWithParams, node: { data: c2Data } }))
      assert.equal(propsOf(c2Collapsed, 'dsh-orc-handoffBlock').find(p => p['data-kind'] === 'plan')?.['data-open'], '0')
      assert.equal(textsOf(c2Collapsed).some(text => text.includes('1. Edit code')), false)
      const c2Toggle = propsOf(c2Collapsed, 'dsh-orc-handoffToggle').find(p => p['data-action'] === 'toggle-handoff-plan')
      assert.ok(c2Toggle)
      ;(c2Toggle.onClick as () => void)()
      const c2Expanded = renderWithState(() => __test.OrchestratorPhaseCard({ t: tWithParams, node: { data: c2Data } }))
      assert.equal(propsOf(c2Expanded, 'dsh-orc-handoffBlock').find(p => p['data-kind'] === 'plan')?.['data-open'], '1')
      assert.ok(textsOf(c2Expanded).some(text => text.includes('1. Edit code')))
      assert.equal(__test.cardFoldStore.get('handoffPlan'), true)

      // Card 3 (seq 90): inherits expanded state
      resetFakeState()
      const c3El = renderWithState(() => __test.OrchestratorPhaseCard({ t: tWithParams, node: { data: closedPlanner(90) } }))
      assert.equal(propsOf(c3El, 'dsh-orc-handoffBlock').find(p => p['data-kind'] === 'plan')?.['data-open'], '1')
    } finally {
      resetFakeState()
      __test.cardFoldStore.reset()
    }
  })

  it('syncs mounted cards strictly downward (seq > clickedSeq)', () => {
    __test.cardFoldStore.reset()
    const b1 = makeBucket()
    const b2 = makeBucket()
    try {
      const c1Data = closedPlanner(10)
      const c2Data = closedPlanner(30)
      const c1First = renderInBucket(b1, () => __test.OrchestratorPhaseCard({ t: tWithParams, node: { data: c1Data } }))
      const c2First = renderInBucket(b2, () => __test.OrchestratorPhaseCard({ t: tWithParams, node: { data: c2Data } }))
      assert.equal(propsOf(c1First, 'dsh-orc-handoffBlock').find(p => p['data-kind'] === 'plan')?.['data-open'], '1')
      assert.equal(propsOf(c2First, 'dsh-orc-handoffBlock').find(p => p['data-kind'] === 'plan')?.['data-open'], '1')

      // Collapsing card 1 (seq 10) collapses mounted card 2 (seq 30)
      const c1Toggle = propsOf(c1First, 'dsh-orc-handoffToggle').find(p => p['data-action'] === 'toggle-handoff-plan')
      assert.ok(c1Toggle)
      ;(c1Toggle.onClick as () => void)()
      const c1After = renderInBucket(b1, () => __test.OrchestratorPhaseCard({ t: tWithParams, node: { data: c1Data } }))
      const c2After = renderInBucket(b2, () => __test.OrchestratorPhaseCard({ t: tWithParams, node: { data: c2Data } }))
      assert.equal(propsOf(c1After, 'dsh-orc-handoffBlock').find(p => p['data-kind'] === 'plan')?.['data-open'], '0')
      assert.equal(propsOf(c2After, 'dsh-orc-handoffBlock').find(p => p['data-kind'] === 'plan')?.['data-open'], '0')

      // Expanding card 2 (seq 30) expands card 2 only; card 1 (seq 10) stays collapsed
      const c2Toggle = propsOf(c2After, 'dsh-orc-handoffToggle').find(p => p['data-action'] === 'toggle-handoff-plan')
      assert.ok(c2Toggle)
      ;(c2Toggle.onClick as () => void)()
      const c1Final = renderInBucket(b1, () => __test.OrchestratorPhaseCard({ t: tWithParams, node: { data: c1Data } }))
      const c2Final = renderInBucket(b2, () => __test.OrchestratorPhaseCard({ t: tWithParams, node: { data: c2Data } }))
      assert.equal(propsOf(c1Final, 'dsh-orc-handoffBlock').find(p => p['data-kind'] === 'plan')?.['data-open'], '0')
      assert.equal(propsOf(c2Final, 'dsh-orc-handoffBlock').find(p => p['data-kind'] === 'plan')?.['data-open'], '1')
    } finally {
      cleanupBucket(b1)
      cleanupBucket(b2)
      __test.cardFoldStore.reset()
    }
  })

  it('inherits handoffPlan and plannerTodos when a live card transitions to sealed', () => {
    __test.cardFoldStore.reset()
    const b1 = makeBucket()
    const b2 = makeBucket()
    try {
      const c1Data = closedPlanner(10)
      const c2Live = closedPlanner(30, { closed: false, closedReason: '', handoffPlan: '', closedCard: null })
      const c1El = renderInBucket(b1, () => __test.OrchestratorPhaseCard({ t: tWithParams, node: { data: c1Data } }))
      renderInBucket(b2, () => __test.OrchestratorPhaseCard({
        t: tWithParams,
        node: { data: c2Live },
        useProjection: () => ({
          role: 'planner', running: true, phase: { toolCalls: 1, toolFailures: 0, reasoningBlocks: 1 },
          activeCard: c1Data.closedCard,
        }),
      }))

      // Collapse both handoffPlan and plannerTodos on card 1
      ;(propsOf(c1El, 'dsh-orc-handoffToggle').find(p => p['data-action'] === 'toggle-handoff-plan')!.onClick as () => void)()
      ;(propsOf(c1El, 'dsh-orc-todoCollapseBtn').find(p => p['data-action'] === 'toggle-planner-todos')!.onClick as () => void)()

      // Card 2 seals as R0: both handoffPlan and plannerTodos render collapsed
      const c2Sealed = renderInBucket(b2, () => __test.OrchestratorPhaseCard({ t: tWithParams, node: { data: closedPlanner(30) } }))
      assert.equal(propsOf(c2Sealed, 'dsh-orc-handoffBlock').find(p => p['data-kind'] === 'plan')?.['data-open'], '0')
      assert.equal(propsOf(c2Sealed, 'dsh-orc-todoCollapse')[0]?.['data-open'], '0')
    } finally {
      cleanupBucket(b1)
      cleanupBucket(b2)
      __test.cardFoldStore.reset()
    }
  })

  it('keeps handoffPlan, handoffNotes, and handoffFullPlan preferences independent', () => {
    __test.cardFoldStore.reset()
    try {
      // Collapse R0 handoffPlan
      resetFakeState()
      const r0 = renderWithState(() => __test.OrchestratorPhaseCard({ t: tWithParams, node: { data: closedPlanner(10) } }))
      ;(propsOf(r0, 'dsh-orc-handoffToggle').find(p => p['data-action'] === 'toggle-handoff-plan')!.onClick as () => void)()

      // R1 notes still start expanded; R1 full plan starts collapsed; collapse R1 notes
      resetFakeState()
      const r1Data = closedPlanner(20, { reviewRound: 1, reason: 'review', handoffNotes: 'Fix edge case.' })
      const r1 = renderWithState(() => __test.OrchestratorPhaseCard({ t: tWithParams, node: { data: r1Data } }))
      assert.equal(propsOf(r1, 'dsh-orc-handoffBlock').find(p => p['data-kind'] === 'notes')?.['data-open'], '1')
      assert.equal(propsOf(r1, 'dsh-orc-handoffBlock').find(p => p['data-kind'] === 'plan')?.['data-open'], '0')
      ;(propsOf(r1, 'dsh-orc-handoffToggle').find(p => p['data-action'] === 'toggle-handoff-notes')!.onClick as () => void)()
      ;(propsOf(r1, 'dsh-orc-handoffToggle').find(p => p['data-action'] === 'toggle-handoff-plan')!.onClick as () => void)()
      assert.equal(__test.cardFoldStore.get('handoffNotes'), false)
      assert.equal(__test.cardFoldStore.get('handoffFullPlan'), true)
      assert.equal(__test.cardFoldStore.get('handoffPlan'), false)

      // R2 inherits collapsed notes + expanded full plan
      resetFakeState()
      const r2Data = closedPlanner(40, { reviewRound: 2, reason: 'review', handoffNotes: 'Second review.' })
      const r2 = renderWithState(() => __test.OrchestratorPhaseCard({ t: tWithParams, node: { data: r2Data } }))
      assert.equal(propsOf(r2, 'dsh-orc-handoffBlock').find(p => p['data-kind'] === 'notes')?.['data-open'], '0')
      assert.equal(propsOf(r2, 'dsh-orc-handoffBlock').find(p => p['data-kind'] === 'plan')?.['data-open'], '1')
    } finally {
      resetFakeState()
      __test.cardFoldStore.reset()
    }
  })

  it('remembers plannerTodos, executorReport, thoughts, and thinkRow choices', () => {
    __test.cardFoldStore.reset()
    try {
      // plannerTodos: default open -> collapse -> next card closed
      resetFakeState()
      const p1 = renderWithState(() => __test.OrchestratorPhaseCard({ t: tWithParams, node: { data: closedPlanner(10) } }))
      ;(propsOf(p1, 'dsh-orc-todoCollapseBtn').find(p => p['data-action'] === 'toggle-planner-todos')!.onClick as () => void)()
      resetFakeState()
      const p2 = renderWithState(() => __test.OrchestratorPhaseCard({ t: tWithParams, node: { data: closedPlanner(20) } }))
      assert.equal(propsOf(p2, 'dsh-orc-todoCollapse')[0]?.['data-open'], '0')

      // thoughts: default closed -> expand -> next card open
      ;(propsOf(p2, 'dsh-orc-replyBtn').find(p => p['data-action'] === 'toggle-thoughts')!.onClick as () => void)()
      resetFakeState()
      const p3 = renderWithState(() => __test.OrchestratorPhaseCard({ t: tWithParams, node: { data: closedPlanner(30) } }))
      assert.equal(propsOf(p3, 'dsh-orc-thoughtList')[0]?.['data-open'], '1')

      // executorReport: default open -> collapse -> next card closed
      resetFakeState()
      const e1 = renderWithState(() => __test.OrchestratorPhaseCard({ t: tWithParams, node: { data: closedExecutor(40) } }))
      assert.equal(propsOf(e1, 'dsh-orc-internalReport')[0]?.['data-open'], '1')
      ;(propsOf(e1, 'dsh-orc-reportBtn')[0]!.onClick as () => void)()
      resetFakeState()
      const e2 = renderWithState(() => __test.OrchestratorPhaseCard({ t: tWithParams, node: { data: closedExecutor(50) } }))
      assert.equal(propsOf(e2, 'dsh-orc-internalReport')[0]?.['data-open'], '0')

      // thinkRow: default closed -> expand -> next live card open
      const liveCard = (seq: number) => ({
        seq, time: 1_700_000_000_000 + seq, closeTime: null,
        role: 'planner', prev: 'off', reason: 'activate', reviewRound: 0,
        plan: '# P', model: 'opus', closed: false, closedReason: '', closedCard: null,
        phase: null, phaseSteps: null,
      })
      const liveProj = (seq: number) => ({
        role: 'planner', running: true, phase: { toolCalls: 0, toolFailures: 0, reasoningBlocks: 1 },
        activeCard: { openSeq: seq, role: 'planner', startedAt: 1, latestTool: null, asks: [], todos: [], replies: [] },
      })
      resetFakeState()
      currentFakeState[3] = 'streaming thought 1'
      const l1 = renderWithState(() => __test.OrchestratorPhaseCard({ t: tWithParams, node: { data: liveCard(60) }, useProjection: () => liveProj(60) }))
      assert.equal(propsOf(l1, 'dsh-orc-thinkRow')[0]?.['data-open'], '0')
      ;(propsOf(l1, 'dsh-orc-thinkRow')[0]!.onClick as () => void)()
      resetFakeState()
      currentFakeState[3] = 'streaming thought 2'
      const l2 = renderWithState(() => __test.OrchestratorPhaseCard({ t: tWithParams, node: { data: liveCard(70) }, useProjection: () => liveProj(70) }))
      assert.equal(propsOf(l2, 'dsh-orc-thinkRow')[0]?.['data-open'], '1')
    } finally {
      resetFakeState()
      __test.cardFoldStore.reset()
    }
  })

  it('persists preferences to localStorage and ignores invalid or throwing storage', () => {
    const map = new Map<string, string>()
    const fakeStorage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => { map.set(k, v) },
      removeItem: (k: string) => { map.delete(k) },
    }
    const first = loadClient({ localStorage: fakeStorage })
    first.mod.__test.cardFoldStore.set('handoffPlan', false, 10)
    const raw = map.get(first.mod.__test.CARD_FOLD_KEY)
    assert.ok(raw)
    assert.deepEqual(JSON.parse(raw), { handoffPlan: false })

    // Reload picks up saved preference
    const second = loadClient({ localStorage: fakeStorage })
    assert.equal(second.mod.__test.cardFoldStore.get('handoffPlan'), false)

    // Invalid JSON, unknown keys, and non-boolean values are safely ignored
    map.set(first.mod.__test.CARD_FOLD_KEY, '{bad json')
    assert.deepEqual(loadClient({ localStorage: fakeStorage }).mod.__test.cardFoldStore.snapshot(), {})
    map.set(first.mod.__test.CARD_FOLD_KEY, JSON.stringify({ handoffPlan: false, unknownKey: true, thoughts: 'yes' }))
    assert.deepEqual(loadClient({ localStorage: fakeStorage }).mod.__test.cardFoldStore.snapshot(), { handoffPlan: false })

    // reset() clears storage
    second.mod.__test.cardFoldStore.reset()
    assert.equal(map.has(first.mod.__test.CARD_FOLD_KEY), false)

    // Throwing storage degrades cleanly to in-memory
    const throwingStorage = {
      getItem: () => { throw new Error('blocked') },
      setItem: () => { throw new Error('blocked') },
      removeItem: () => { throw new Error('blocked') },
    }
    const resilient = loadClient({ localStorage: throwingStorage })
    resilient.mod.__test.cardFoldStore.set('executorReport', false, 1)
    assert.equal(resilient.mod.__test.cardFoldStore.get('executorReport'), false)
    resilient.mod.__test.cardFoldStore.reset()
    assert.equal(resilient.mod.__test.cardFoldStore.get('executorReport'), undefined)
  })
})

describe('per-round reply metadata (time & round)', () => {
  const tWithParams: Translate = (key, params) => key + JSON.stringify(params ?? {})
  const hhmm = (at: number) => {
    const d = new Date(at)
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  }

  it('renders HH:MM and Round N chips on planner replies, omits them for legacy replies, and keeps FinalReplyCard clean', () => {
    const t1 = new Date(2026, 11, 23, 23, 17, 43).getTime()
    const t2 = new Date(2026, 11, 23, 23, 24, 3).getTime()
    resetFakeState()
    const el = renderWithState(() => __test.OrchestratorPhaseCard({
      t: tWithParams,
      node: {
        data: {
          seq: 10, time: t1, closeTime: t2,
          role: 'planner', prev: 'executor', reason: 'review', reviewRound: 1,
          plan: '# P', model: 'volvo-auto', closed: true, closedReason: 'review',
          closedCard: {
            openSeq: 10, role: 'planner', startedAt: t1,
            latestTool: null, asks: [], todos: [],
            replies: [
              { seq: 12, text: '已核对两个 MR。', time: t1, round: 17 },
              { seq: 14, text: '退回修正 3 处文档缺陷。', time: t2, round: 20 },
            ],
          },
          phase: { toolCalls: 4, toolFailures: 0, reasoningBlocks: 2 },
          phaseSteps: 0,
        },
      },
    }))
    const times = textsOf(el)
    assert.equal(propsOf(el, 'dsh-orc-replyTime').length, 2)
    assert.equal(propsOf(el, 'dsh-orc-replyRound').length, 2)
    assert.ok(times.includes(hhmm(t1)))
    assert.ok(times.includes(hhmm(t2)))
    assert.ok(times.some(s => s.includes('replyRound') && s.includes('"17"')))
    assert.ok(times.some(s => s.includes('replyRound') && s.includes('"20"')))

    // Legacy replies without time/round render no empty chips
    resetFakeState()
    const legacyEl = renderWithState(() => __test.OrchestratorPhaseCard({
      t: tWithParams,
      node: {
        data: {
          seq: 10, time: t1, closeTime: t2,
          role: 'planner', prev: 'executor', reason: 'review', reviewRound: 1,
          plan: '# P', model: 'volvo-auto', closed: true, closedReason: 'review',
          closedCard: {
            openSeq: 10, role: 'planner', startedAt: t1,
            latestTool: null, asks: [], todos: [],
            replies: [
              { seq: 12, text: 'Old reply 1' },
              { seq: 14, text: 'Old reply 2' },
            ],
          },
          phase: { toolCalls: 0, toolFailures: 0, reasoningBlocks: 0 },
          phaseSteps: 0,
        },
      },
    }))
    assert.equal(propsOf(legacyEl, 'dsh-orc-replyTime').length, 0)
    assert.equal(propsOf(legacyEl, 'dsh-orc-replyRound').length, 0)

    // FinalReplyCard stays clean (Option 1: no cross-phase round list injected)
    resetFakeState()
    const finalEl = renderWithState(() => __test.FinalReplyCard({
      t: tWithParams,
      node: {
        data: {
          seq: 99, time: t2, role: 'final', reason: 'done',
          reviewRound: 1, model: 'volvo-auto',
          summary: '复核通过，本片交付完成。',
          phase: { toolCalls: 12, toolFailures: 0, reasoningBlocks: 3 },
          phaseSteps: 5,
        },
      },
    }))
    assert.equal(propsOf(finalEl, 'dsh-orc-reply').length, 0)
    assert.equal(propsOf(finalEl, 'dsh-orc-replyRound').length, 0)
  })

  it('renders first-pass planner with planning work or handoff as per-round reply rows (not answerLabel)', () => {
    const t1 = new Date(2026, 11, 23, 23, 17, 43).getTime()
    const t2 = new Date(2026, 11, 23, 23, 24, 3).getTime()
    resetFakeState()
    const handoffEl = renderWithState(() => __test.OrchestratorPhaseCard({
      t: tWithParams,
      node: {
        data: {
          seq: 20, time: t1, closeTime: t2,
          role: 'planner', prev: 'off', reason: 'user', reviewRound: 0,
          plan: '', model: 'volvo-auto', closed: true, closedReason: 'handoff',
          closedCard: {
            openSeq: 20, role: 'planner', startedAt: t1,
            latestTool: { callId: 't1', name: 'orchestrator_handoff', content: 'handoff', status: 'done' },
            asks: [],
            todos: [{ no: 1, text: 'Check gitops repo', status: 'completed' }],
            replies: [
              { seq: 21, text: '已定位工作区。', time: t1, round: 1 },
              { seq: 25, text: '计划已定稿，移交 Executor。', time: t2, round: 12 },
            ],
          },
          phase: { toolCalls: 5, toolFailures: 0, reasoningBlocks: 2 },
          phaseSteps: 0,
        },
      },
    }))
    assert.equal(textsOf(handoffEl).some(text => text.startsWith('answerLabel')), false)
    assert.equal(propsOf(handoffEl, 'dsh-orc-reply').length, 2)
    assert.equal(propsOf(handoffEl, 'dsh-orc-replyBtn').length, 1)
    assert.ok(textsOf(handoffEl).some(s => s.includes('replyRound') && s.includes('"12"')))
  })

  it('renders time and round chips inside Executor internalReport, thoughtListNode, and OrchestratorInspector', () => {
    const t1 = new Date(2026, 11, 23, 23, 31, 51).getTime()
    const t2 = new Date(2026, 11, 23, 23, 34, 37).getTime()
    // Executor report (slot 1 showReport defaults to true) + thought list (slot 7 showThoughts = true)
    resetFakeState()
    currentFakeState[7] = true
    const execEl = renderWithState(() => __test.OrchestratorPhaseCard({
      t: tWithParams,
      node: {
        data: {
          seq: 40, time: t1, closeTime: t2,
          role: 'executor', prev: 'planner', reason: 'handoff', reviewRound: 0,
          plan: '# P', model: 'cheap', closed: true, closedReason: 'review',
          closedCard: {
            openSeq: 40, role: 'executor', startedAt: t1,
            latestTool: null, asks: [], todos: [],
            replies: [
              { seq: 41, text: '阶段进度汇报。', time: t1, round: 11 },
              { seq: 45, text: '两个 MR 已提交。', time: t2, round: 16 },
            ],
            thoughts: [
              { seq: 42, text: 'Checking YAML diff…', time: t1, round: 12 },
            ],
          },
          phase: { toolCalls: 3, toolFailures: 0, reasoningBlocks: 1 },
          phaseSteps: 2,
        },
      },
    }))
    const execTexts = textsOf(execEl)
    assert.equal(propsOf(execEl, 'dsh-orc-replyBtn').filter(p => p['data-action'] !== 'toggle-thoughts').length, 0)
    assert.ok(execTexts.some(s => s.includes('replyRound') && s.includes('"16"')), 'report header shows latest round chip')
    assert.ok(execTexts.some(s => s.includes('replyRound') && s.includes('"11"') && s.includes('阶段进度汇报。')), 'preview line prefixes time/round')
    assert.ok(execTexts.some(s => s.includes('replyRound') && s.includes('"12"')), 'thought item renders round chip')

    // OrchestratorInspector renders chips on merged reply/thought rows
    resetFakeState()
    const inspEl = renderWithState(() => __test.OrchestratorInspector({
      t: tWithParams,
      tab: 'replies',
      onTab: () => {},
      onClose: () => {},
      raw: {
        phaseLog: [{
          openSeq: 10, role: 'planner', openReason: 'user', closedReason: 'handoff',
          reviewRound: 0, startedAt: t1, closedAt: t2,
          replies: [{ seq: 15, text: 'Plan ready', time: t2, round: 6 }],
          thoughts: [{ seq: 12, text: 'Thinking…', time: t1, round: 2 }],
        }],
      },
    }))
    const inspTexts = textsOf(inspEl)
    assert.equal(propsOf(inspEl, 'dsh-orc-replyTime').length, 2)
    assert.equal(propsOf(inspEl, 'dsh-orc-replyRound').length, 2)
    assert.ok(inspTexts.some(s => s.includes('replyRound') && s.includes('"2"')))
    assert.ok(inspTexts.some(s => s.includes('replyRound') && s.includes('"6"')))
  })

  it('hostTimelineStateOf and FormBody render prominent Timeline enable notice', () => {
    const fn = __test.hostTimelineStateOf
    assert.equal(typeof fn, 'function')
    assert.equal(fn!(null), 'unknown')
    assert.equal(fn!({ tools: [{ name: 'bash' }] }), 'off')
    assert.equal(fn!({ tools: [{ name: 'timeline_tree' }, { name: 'timeline_tasks' }] }), 'on')
    assert.equal(fn!(null, { get: (k: string) => (k === 'sidebarRightTabs' ? { get: (id: string) => (id === 'timeline' ? {} : undefined) } : undefined) }), 'on')
    assert.equal(fn!(null, { get: (k: string) => (k === 'sidebarRightTabs' ? { list: () => [{ id: 'timeline' }] } : undefined) }), 'on')

    const noticeKeys = [
      'timelineNoticeOffTitle', 'timelineNoticeOffPill', 'timelineNoticeOffDesc', 'timelineNoticeOffFoot',
      'timelineNoticeOnTitle', 'timelineNoticeOnPill', 'timelineNoticeOnDesc', 'timelineNoticeOnFoot',
      'timelineNoticePathWebLabel', 'timelineNoticePathWebSteps',
      'timelineNoticePathTuiLabel', 'timelineNoticePathTuiSteps',
      'timelineNoticePathSidebarLabel', 'timelineNoticePathSidebarSteps',
      'timelineNoticePathFallbackLabel', 'timelineNoticePathFallbackSteps',
    ]
    for (const key of noticeKeys) {
      assert.ok(__test.dictionaries.zh?.[key]?.trim(), `missing zh key ${key}`)
      assert.ok(__test.dictionaries.en?.[key]?.trim(), `missing en key ${key}`)
    }

    resetFakeState()
    const el = renderWithState(() => __test.FormBody?.({
      t: (key: string) => __test.dictionaries.zh?.[key] ?? key,
      state: { status: 'ready', writable: true, value: __test.normalize({}) },
    }))
    const banners = propsOf(el, 'dsh-orc-cfg__tl-banner')
    assert.equal(banners.length, 1, 'FormBody renders one prominent Timeline notice banner')
    assert.equal(banners[0]!['data-timeline-state'], 'unknown')
    const txt = textsOf(el).join(' ')
    assert.match(txt, /dsh-timeline/)
    assert.match(txt, /自动弹出 Timeline 右侧栏/)
  })

  it('FormBody renders timelineAutoOpenSidebar toggle defaulting to false and writes updates', () => {
    const noticeKeys = [
      'timelineAutoOpenSidebarTitle',
      'timelineAutoOpenSidebarHintOn',
      'timelineAutoOpenSidebarHintOff',
      'timelineAutoOpenSidebarScopeOnly',
    ]
    for (const key of noticeKeys) {
      assert.ok(__test.dictionaries.zh?.[key]?.trim(), `missing zh key ${key}`)
      assert.ok(__test.dictionaries.en?.[key]?.trim(), `missing en key ${key}`)
    }
    const calls: { ops: unknown[], revision: unknown }[] = []
    resetFakeState()
    const el = renderWithState(() => __test.FormBody?.({
      t: (key: string) => __test.dictionaries.zh?.[key] ?? key,
      state: { status: 'ready', writable: true, value: __test.normalize({}), revision: 3 },
      mutate: async (ops, revision) => { calls.push({ ops, revision }); return true },
    }))
    const toggle = propsOf(el, 'dsh-orc-cfg__switch').find(p => p['data-field'] === 'timelineAutoOpenSidebar')
    assert.ok(toggle, 'timelineAutoOpenSidebar switch renders in FormBody')
    assert.equal(toggle!['checked'], false)
    ;(toggle!['onChange'] as (e: { target: { checked: boolean } }) => void)({ target: { checked: true } })
    assert.deepEqual(calls, [{ ops: [{ op: 'set', path: ['timelineAutoOpenSidebar'], value: true }], revision: undefined }])
  })

  it('installTimelineSidebarAutoOpenGuard suppresses/allows auto-open only for Orchestrator sessions', async () => {
    const flushMicrotasks = async () => {
      await Promise.resolve()
      await Promise.resolve()
    }

    const createSource = <T,>(initial: T) => {
      let value = initial
      const listeners = new Set<() => void>()
      return {
        getSnapshot: () => value,
        subscribe: (fn: () => void) => {
          listeners.add(fn)
          return () => { listeners.delete(fn) }
        },
        set: (next: T) => {
          value = next
          for (const fn of [...listeners]) fn()
        },
      }
    }

    const createRig = (opts: {
      sessionId?: string
      initialTrees?: unknown[]
      orcRole?: string | null
      modelProvider?: string
      orcAutoOpen?: boolean
      orcStatus?: string
      tlAutoOpen?: boolean
      tlStatus?: string
      wide?: boolean
      timelineSubscribesFirst?: boolean
      prototypeOpenTabIn?: boolean
    } = {}) => {
      const sid = opts.sessionId ?? 's-1'
      const mounted = createSource<string | undefined>(sid)
      const timeline = createSource({ trees: opts.initialTrees ?? [] })
      const orc = createSource(opts.orcRole === undefined ? { role: 'planner' } : (opts.orcRole === null ? { role: null } : { role: opts.orcRole }))
      const modelSelection = createSource({ next: opts.modelProvider ? { provider: opts.modelProvider, model: 'm' } : { provider: 'openai', model: 'gpt' } })
      const orcForm = createSource<{ status: string, value?: Record<string, unknown> }>({
        status: opts.orcStatus ?? 'ready',
        value: opts.orcAutoOpen === undefined ? {} : { timelineAutoOpenSidebar: opts.orcAutoOpen },
      })
      const tlForm = createSource<{ status: string, value?: Record<string, unknown> }>({
        status: opts.tlStatus ?? 'ready',
        value: { autoOpenSidebar: opts.tlAutoOpen !== false },
      })
      const opened: Array<{ sessionId: string, kind: string, options: unknown }> = []
      let expanded = false
      let activeKind: string | undefined = undefined

      const baseOpenTabIn = (sessionId: string, kind: string, options?: unknown) => {
        opened.push({ sessionId, kind, options })
        if (kind === 'timeline') {
          expanded = true
          activeKind = 'timeline'
        }
        return 'tab-1'
      }

      const proto = opts.prototypeOpenTabIn ? { openTabIn: baseOpenTabIn } : Object.prototype
      const sidebar = Object.create(proto) as {
        mounted: typeof mounted
        openTabIn: typeof baseOpenTabIn
        isExpanded: () => boolean
        active: () => { kind?: string } | undefined
      }
      sidebar.mounted = mounted
      sidebar.isExpanded = () => expanded
      sidebar.active = () => (activeKind ? { kind: activeKind } : undefined)
      if (!opts.prototypeOpenTabIn) sidebar.openTabIn = baseOpenTabIn

      const sessions = {
        binding: (id: string) => (id === sid ? {
          session: {
            projections: {
              faceOf: (key: string) => {
                if (key === 'timeline') return timeline
                if (key === 'orchestrator') return orc
                if (key === 'modelSelection') return modelSelection
                return undefined
              },
            },
          },
        } : undefined),
      }

      // Simulated upstream dsh-timeline observer
      let stopTlMock: (() => void) | undefined
      const mountFakeTimelinePlugin = () => {
        let hasTree: boolean | undefined = undefined
        let firstTreePending = false
        const observe = () => {
          const view = timeline.getSnapshot()
          if (hasTree !== true) {
            firstTreePending = hasTree === false && view.trees.length > 0
            hasTree = view.trees.length > 0
          }
          if (!firstTreePending) return
          const snap = tlForm.getSnapshot()
          if (snap.status === 'loading') return
          firstTreePending = false
          if (
            snap.value?.autoOpenSidebar === true
            && view.trees.length > 0
            && !(mounted.getSnapshot() === sid && expanded && activeKind === 'timeline')
            && opts.wide !== false
          ) {
            sidebar.openTabIn(sid, 'timeline')
          }
        }
        const u1 = timeline.subscribe(observe)
        const u2 = tlForm.subscribe(observe)
        observe()
        stopTlMock = () => { u1(); u2() }
      }

      if (opts.timelineSubscribesFirst) mountFakeTimelinePlugin()
      const guard = __test.installTimelineSidebarAutoOpenGuard({
        sidebar,
        sessions,
        getOrchestratorForm: () => orcForm,
        getTimelineForm: () => tlForm,
        matchMediaFn: () => ({ matches: opts.wide !== false }),
      })
      if (!opts.timelineSubscribesFirst) mountFakeTimelinePlugin()

      return {
        sid,
        sidebar,
        mounted,
        timeline,
        orc,
        modelSelection,
        orcForm,
        tlForm,
        opened,
        baseOpenTabIn,
        disposeAll: () => {
          stopTlMock?.()
          guard.dispose()
        },
        disposeGuard: () => guard.dispose(),
      }
    }

    // 1. Default (false) + dsh-timeline subscribed BEFORE guard -> suppressed
    {
      const r = createRig({ timelineSubscribesFirst: true })
      r.timeline.set({ trees: [{ id: 't1' }] })
      await flushMicrotasks()
      assert.equal(r.opened.length, 0)
      r.disposeAll()
    }

    // 2. Default (false) + guard subscribed BEFORE dsh-timeline -> suppressed
    {
      const r = createRig({ timelineSubscribesFirst: false })
      r.timeline.set({ trees: [{ id: 't1' }] })
      await flushMicrotasks()
      assert.equal(r.opened.length, 0)
      r.disposeAll()
    }

    // 3. Deferred timeline-experimental settings (loading -> ready) -> suppressed in both orders
    for (const first of [true, false]) {
      const r = createRig({ timelineSubscribesFirst: first, tlStatus: 'loading', tlAutoOpen: true })
      r.timeline.set({ trees: [{ id: 't1' }] })
      assert.equal(r.opened.length, 0)
      r.tlForm.set({ status: 'ready', value: { autoOpenSidebar: true } })
      await flushMicrotasks()
      assert.equal(r.opened.length, 0, `deferred settings must stay suppressed (timelineFirst=${first})`)
      r.disposeAll()
    }

    // 4. Manual opens pass through while timelineAutoOpenSidebar is false
    {
      const r = createRig({ timelineSubscribesFirst: true })
      // Before any tree (/timeline)
      r.sidebar.openTabIn(r.sid, 'timeline')
      assert.equal(r.opened.length, 1)
      // Explicit options object
      r.sidebar.openTabIn(r.sid, 'timeline', { openMode: 'foreground' })
      assert.equal(r.opened.length, 2)
      // After first tree burst is over (button click / TaskDock / TaskCard)
      r.timeline.set({ trees: [{ id: 't1' }] })
      assert.equal(r.opened.length, 2, 'auto-open still suppressed')
      await flushMicrotasks()
      r.sidebar.openTabIn(r.sid, 'timeline')
      assert.equal(r.opened.length, 3, 'manual open after first tree passes through')
      r.disposeAll()
    }

    // 5. Non-orchestrator session is untouched
    {
      const r = createRig({ timelineSubscribesFirst: true, orcRole: null, modelProvider: 'openai' })
      r.timeline.set({ trees: [{ id: 't1' }] })
      await flushMicrotasks()
      assert.equal(r.opened.length, 1)
      r.disposeAll()
    }

    // 6a. timelineAutoOpenSidebar: true + dsh-timeline opens synchronously -> no double open
    {
      const r = createRig({ timelineSubscribesFirst: true, orcAutoOpen: true, tlAutoOpen: true, wide: true })
      r.timeline.set({ trees: [{ id: 't1' }] })
      await flushMicrotasks()
      assert.equal(r.opened.length, 1)
      r.disposeAll()
    }

    // 6b. timelineAutoOpenSidebar: true + dsh-timeline autoOpenSidebar: false -> fallback opens once on wide viewport
    {
      const r = createRig({ timelineSubscribesFirst: true, orcAutoOpen: true, tlAutoOpen: false, wide: true })
      r.timeline.set({ trees: [{ id: 't1' }] })
      await flushMicrotasks()
      assert.equal(r.opened.length, 1)
      r.disposeAll()
    }

    // 6c. Narrow viewport skips fallback open even when timelineAutoOpenSidebar: true
    {
      const r = createRig({ timelineSubscribesFirst: true, orcAutoOpen: true, tlAutoOpen: false, wide: false })
      r.timeline.set({ trees: [{ id: 't1' }] })
      await flushMicrotasks()
      assert.equal(r.opened.length, 0)
      r.disposeAll()
    }

    // 7. dispose() cleanly restores both own-property and prototype-inherited openTabIn
    {
      const own = createRig({ prototypeOpenTabIn: false })
      assert.notEqual(own.sidebar.openTabIn, own.baseOpenTabIn)
      own.disposeGuard()
      assert.equal(own.sidebar.openTabIn, own.baseOpenTabIn)
      assert.equal(Object.prototype.hasOwnProperty.call(own.sidebar, 'openTabIn'), true)

      const inherited = createRig({ prototypeOpenTabIn: true })
      assert.equal(Object.prototype.hasOwnProperty.call(inherited.sidebar, 'openTabIn'), true)
      inherited.disposeGuard()
      assert.equal(Object.prototype.hasOwnProperty.call(inherited.sidebar, 'openTabIn'), false)
      assert.equal(inherited.sidebar.openTabIn, inherited.baseOpenTabIn)
    }

    // 8. Mounting a session that already has trees does NOT auto-open even when timelineAutoOpenSidebar: true
    {
      const r = createRig({ initialTrees: [{ id: 'existing' }], orcAutoOpen: true, tlAutoOpen: false, wide: true })
      await flushMicrotasks()
      assert.equal(r.opened.length, 0)
      r.disposeAll()
    }
  })

  it('OrchestratorPhaseCard renders embedded Timeline without throwing ReferenceError (pluginCtx safe)', () => {
    const sampleTimeline = {
      treeId: 'tree-reg',
      title: '聚合原型 v3 改进',
      progress: 0.5,
      status: 'active',
      counts: { done: 1, active: 1, pending: 0, blocked: 0, paused: 0, total: 2 },
      tasks: [
        { id: 'plan-v3', parent: null, title: '梳理视觉问题', kind: 'leaf', status: 'done', progress: 1, done: [1, 1], weight: 1, note: '' },
        { id: 'impl-v3', parent: null, title: '实施打磨改动', kind: 'leaf', status: 'active', progress: 0, done: [0, 1], weight: 1, note: '正在修改样式' },
      ],
    }

    // Open Planner card reading live projection with activeCard.timeline
    resetFakeState()
    const openPlannerEl = renderWithState(() => __test.OrchestratorPhaseCard({
      t: (key: string) => __test.dictionaries.zh?.[key] ?? key,
      useSession: (sel: (s: Record<string, unknown>) => unknown) => sel({ running: true }),
      useProjection: (name: string) => (name === 'orchestrator' ? {
        role: 'planner',
        activeCard: {
          openSeq: 100,
          role: 'planner',
          startedAt: Date.now(),
          latestTool: null,
          asks: [],
          todos: [],
          replies: [],
          timeline: sampleTimeline,
        },
      } : undefined),
      node: {
        data: {
          seq: 100,
          time: Date.now(),
          role: 'planner',
          reason: 'user',
          reviewRound: 0,
          plan: '',
          model: 'glm-5.4 · max',
          closed: false,
          closedReason: '',
          closedCard: null,
          phase: null,
          phaseSteps: null,
        },
      },
    }))
    const plannerTxt = textsOf(openPlannerEl).join(' ')
    assert.match(plannerTxt, /🌳 聚合原型 v3 改进/)
    assert.match(plannerTxt, /\[impl-v3\]/)
    assert.match(plannerTxt, /50%/)
    assert.match(plannerTxt, /正在修改样式/)

    // Closed Executor card carrying closedCard.timeline
    resetFakeState()
    const closedExecEl = renderWithState(() => __test.OrchestratorPhaseCard({
      t: (key: string) => __test.dictionaries.zh?.[key] ?? key,
      useSession: (sel: (s: Record<string, unknown>) => unknown) => sel({ running: false }),
      useProjection: () => undefined,
      node: {
        data: {
          seq: 120,
          time: Date.now(),
          role: 'executor',
          reason: 'handoff',
          reviewRound: 0,
          plan: '# Plan',
          model: 'glm-5.3 · high',
          closed: true,
          closedReason: 'review',
          closedCard: {
            openSeq: 120,
            role: 'executor',
            startedAt: Date.now() - 1000,
            latestTool: null,
            asks: [],
            todos: [],
            replies: [],
            timeline: sampleTimeline,
          },
          phase: { toolCalls: 2, toolFailures: 0, reasoningBlocks: 1 },
          phaseSteps: 1,
        },
      },
    }))
    const execTxt = textsOf(closedExecEl).join(' ')
    assert.match(execTxt, /🌳 聚合原型 v3 改进/)
    assert.match(execTxt, /\[plan-v3\]/)
    assert.match(execTxt, /\[impl-v3\]/)
  })

  it('OrchestratorPhaseCard embeds native dsh-timeline Panel on live cards and falls back cleanly on closed/absent cards', () => {
    const sampleTimeline = {
      treeId: 'tree-embed',
      title: '内嵌原生面板测试',
      progress: 0.5,
      status: 'active',
      counts: { done: 1, active: 1, pending: 0, blocked: 0, paused: 0, total: 2 },
      tasks: [
        { id: 't1', parent: null, title: '第一步', kind: 'leaf', status: 'done', progress: 1, done: [1, 1], weight: 1, note: '' },
        { id: 't2', parent: null, title: '第二步', kind: 'leaf', status: 'active', progress: 0, done: [0, 1], weight: 1, note: '' },
      ],
    }

    const receivedProps: Array<Record<string, unknown>> = []
    let storeCreatedFor: string | undefined
    let selectionConsumed = 0
    const FakeTimelinePanel = (p: Record<string, unknown>) => {
      receivedProps.push(p)
      return { type: 'div', props: { 'data-fake-native-timeline': '1' }, children: ['NATIVE_TIMELINE_PANEL'] }
    }
    const clockSrc = { getSnapshot: () => 123456, subscribe: () => () => {} }
    const settingsSrc = { getSnapshot: () => ({ status: 'ready', value: { progressDecimals: 2 } }), subscribe: () => () => {} }
    const localeSrc = { getSnapshot: () => ({ active: 'zh' }), subscribe: () => () => {} }
    const selectionSrc = { getSnapshot: () => 's-embed', subscribe: () => () => {} }
    const tlEntry = {
      options: { key: '@deepseek-ai/dsh-timeline' },
      locale: 'timeline',
      store: {
        create: (sid: string) => {
          storeCreatedFor = sid
          return {
            getSnapshot: () => ({ tab: 'tasks', tree: null, details: { tasks: [], timeline: [] } }),
            subscribe: () => () => {},
            actions: { update: () => {} },
          }
        },
      },
      inject: () => ({
        hooks: { clock: clockSrc, settings: settingsSrc, selection: selectionSrc, locale: localeSrc },
        consumeSelection: () => { selectionConsumed += 1 },
        requestTask: async () => {},
      }),
      component: FakeTimelinePanel,
    }

    const { ctx } = fakeContext()
    const ctxWithSlots = {
      ...ctx,
      slots: {
        ...ctx.slots,
        entriesOfSlot: (key: string) => (key === 'sidebar.right.pane.tab' ? [tlEntry] : []),
        subscribe: () => () => {},
      },
      sidebarRight: { openTabIn: () => 'tab-1' },
      get: (name: string) => (name === 'sidebarRight' ? { openTabIn: () => 'tab-1' } : (ctx.get as (n: string) => unknown)(name)),
    }
    mod.apply(ctxWithSlots)
    try {
      assert.equal(__test.resolveTimelinePanelEntry(ctxWithSlots), tlEntry)

      // 1. Live open card mounts native EmbeddedTimelinePanel with isolated store and noop selection
      resetFakeState()
      const liveEl = renderWithState(() => __test.OrchestratorPhaseCard({
        t: (key: string) => __test.dictionaries.zh?.[key] ?? key,
        useSession: (sel: (s: Record<string, unknown>) => unknown) => sel({ running: true, sessionId: 's-embed' }),
        useProjection: (name: string) => (name === 'orchestrator' ? {
          role: 'planner',
          activeCard: {
            openSeq: 200,
            role: 'planner',
            startedAt: Date.now(),
            latestTool: null,
            asks: [],
            todos: [],
            replies: [],
            timeline: sampleTimeline,
          },
        } : { trees: [] }),
        node: {
          data: {
            seq: 200,
            time: Date.now(),
            role: 'planner',
            reason: 'user',
            reviewRound: 0,
            plan: '',
            model: 'glm-5.4 · max',
            closed: false,
            closedReason: '',
            closedCard: null,
            phase: null,
            phaseSteps: null,
          },
        },
      }))
      const embeds = propsOf(liveEl, 'dsh-orc-tlEmbed')
      assert.equal(embeds.length, 1, 'live open card wraps native Timeline panel')
      assert.equal(embeds[0]!['data-timeline-embed'], 'native')

      // Expand EmbeddedTimelinePanel inside test tree
      const walkEmbed = (node: unknown): unknown => {
        if (node === null || node === undefined || typeof node !== 'object') return null
        if (Array.isArray(node)) {
          for (const child of node) {
            const hit = walkEmbed(child)
            if (hit) return hit
          }
          return null
        }
        const el = node as FakeElement
        if (el.type === __test.EmbeddedTimelinePanel) return el
        if (Array.isArray(el.children)) return walkEmbed(el.children)
        return null
      }
      const embedEl = walkEmbed(liveEl) as FakeElement | null
      assert.ok(embedEl, 'EmbeddedTimelinePanel element is emitted')
      resetFakeState()
      const embedRendered = renderWithState(() => __test.EmbeddedTimelinePanel(embedEl!.props))
      // Walk into the unexpanded FakeElement tree and invoke FakeTimelinePanel directly
      const walkType = (node: unknown, target: unknown): FakeElement | null => {
        if (node === null || node === undefined || typeof node !== 'object') return null
        if (Array.isArray(node)) {
          for (const child of node) {
            const hit = walkType(child, target)
            if (hit) return hit
          }
          return null
        }
        const el = node as FakeElement
        if (el.type === target) return el
        if (Array.isArray(el.children)) return walkType(el.children, target)
        return null
      }
      const panelEl = walkType(embedRendered, FakeTimelinePanel)
      assert.ok(panelEl, 'EmbeddedTimelinePanel emits native Timeline Panel element')
      FakeTimelinePanel(panelEl!.props)
      assert.equal(storeCreatedFor, 's-embed', 'isolated store created for sessionId')
      assert.equal(receivedProps.length, 1, 'native Timeline Panel component rendered')
      const panelProps = receivedProps[0]!
      assert.equal(panelProps['sessionId'], 's-embed')
      assert.equal(typeof panelProps['useClock'], 'function')
      assert.equal(typeof panelProps['useSettings'], 'function')
      assert.equal(typeof panelProps['useLocale'], 'function')
      assert.equal(typeof panelProps['useStore'], 'function')
      assert.equal((panelProps['useSelection'] as () => unknown)(), null, 'embedded panel must ignore sidebar selection signal')
      ;(panelProps['consumeSelection'] as () => void)()
      assert.equal(selectionConsumed, 0, 'embedded panel must never consume sidebar selection')
      assert.deepEqual((panelProps['useTabInfo'] as () => unknown)(), { sidebar: { expanded: true }, tab: { visible: true } })
      assert.equal(propsOf(embedRendered, 'dsh-orc-tlEmbed').length, 1)

      // 2. Closed historical card keeps frozen dsh-orc-tlBox snapshot (does not mount live Panel)
      resetFakeState()
      const closedEl = renderWithState(() => __test.OrchestratorPhaseCard({
        t: (key: string) => __test.dictionaries.zh?.[key] ?? key,
        useSession: (sel: (s: Record<string, unknown>) => unknown) => sel({ running: false, sessionId: 's-embed' }),
        useProjection: () => undefined,
        node: {
          data: {
            seq: 200,
            time: Date.now(),
            role: 'planner',
            reason: 'user',
            reviewRound: 0,
            plan: '# Plan',
            model: 'glm-5.4 · max',
            closed: true,
            closedReason: 'handoff',
            closedCard: {
              openSeq: 200,
              role: 'planner',
              startedAt: Date.now() - 1000,
              latestTool: null,
              asks: [],
              todos: [],
              replies: [],
              timeline: sampleTimeline,
            },
            phase: { toolCalls: 1, toolFailures: 0, reasoningBlocks: 0 },
            phaseSteps: 1,
          },
        },
      }))
      assert.equal(propsOf(closedEl, 'dsh-orc-tlEmbed').length, 0, 'closed card must not mount live Timeline Panel')
      assert.equal(propsOf(closedEl, 'dsh-orc-tlBox').length, 1, 'closed card keeps frozen dsh-orc-tlBox snapshot')
    } finally {
      mod.apply(fakeContext().ctx)
    }
  })

  it('DOCK_CSS fixes tlItemRow collision, undefined tokens, dock overlap, and ensureDockCss refreshes stale style tags', () => {
    assert.match(__test.DOCK_CSS, /\.dsh-orc-tlItemRow\{/)
    assert.doesNotMatch(__test.DOCK_CSS, /\.dsh-orc-tlRow\[data-kind=/)
    assert.doesNotMatch(__test.DOCK_CSS, /var\(--orc-chip\)/)
    assert.doesNotMatch(__test.DOCK_CSS, /var\(--orc-muted\)/)
    assert.doesNotMatch(__test.DOCK_CSS, /var\(--orc-err-soft\)/)
    assert.match(__test.DOCK_CSS, /container-name:orc-dock/)
    assert.match(__test.DOCK_CSS, /@container orc-dock \(max-width:640px\)/)
    assert.match(__test.DOCK_CSS, /\.dsh-orc-tlEmbed\b/)

    const prevDoc = (globalThis as { document?: unknown }).document
    const existingTag = {
      textContent: '/* stale */',
      setAttribute: () => {},
    }
    let appended = 0
    ;(globalThis as { document?: unknown }).document = {
      querySelector: (sel: string) => (sel === 'style[data-dsh-orchestrator-dock]' ? existingTag : null),
      createElement: () => ({ textContent: '', setAttribute: () => {} }),
      head: { appendChild: () => { appended += 1 } },
    }
    try {
      __test.ensureDockCss()
      assert.equal(appended, 0, 'reuses existing style tag')
      assert.equal(existingTag.textContent, __test.DOCK_CSS, 'refreshes stale style tag on hot reload')
    } finally {
      if (prevDoc === undefined) delete (globalThis as { document?: unknown }).document
      else (globalThis as { document?: unknown }).document = prevDoc
    }
  })

  it('OrchestratorPhaseCard hides planner round replies and per-round thoughts when Timeline is active, keeping executor report and Inspector', () => {
    const t1 = new Date(2026, 11, 29, 14, 10, 0).getTime()
    const t2 = new Date(2026, 11, 29, 14, 12, 0).getTime()
    const sampleTimeline = {
      treeId: 'tree-hide-rounds',
      title: '隐藏轮次回复测试',
      progress: 0.5,
      status: 'active',
      counts: { done: 1, active: 1, pending: 0, blocked: 0, paused: 0, total: 2 },
      tasks: [
        { id: 't1', parent: null, title: '第一步', kind: 'leaf', status: 'done', progress: 1, done: [1, 1], weight: 1, note: '' },
        { id: 't2', parent: null, title: '第二步', kind: 'leaf', status: 'active', progress: 0, done: [0, 1], weight: 1, note: '' },
      ],
    }

    // 1. Open Planner card with activeCard.timeline, plan: '', replies (with time/round), and thoughts (slot 7 = true)
    const openPlannerProj = {
      running: true,
      role: 'planner',
      activeCard: {
        openSeq: 300,
        role: 'planner',
        startedAt: t1,
        latestTool: null,
        asks: [],
        todos: [],
        replies: [
          { seq: 301, text: 'Planner round 1 reply', time: t1, round: 1 },
          { seq: 302, text: 'Planner round 2 reply', time: t2, round: 2 },
        ],
        thoughts: [
          { seq: 303, text: 'Planner round 1 thought', time: t1, round: 1 },
        ],
        timeline: sampleTimeline,
      },
      phase: { toolCalls: 1, toolFailures: 0, reasoningBlocks: 1, byTool: {} },
    }
    resetFakeState()
    currentFakeState[7] = true
    const openPlannerEl = renderWithState(() => __test.OrchestratorPhaseCard({
      t: tWithParams,
      useSession: (sel: (s: Record<string, unknown>) => unknown) => sel({ running: true }),
      useProjection: (name: string) => (name === 'orchestrator' ? openPlannerProj : undefined),
      node: {
        data: {
          seq: 300,
          time: t1,
          role: 'planner',
          reason: 'user',
          reviewRound: 0,
          plan: '',
          model: 'glm-5.4 · max',
          closed: false,
          closedReason: '',
          closedCard: null,
          phase: null,
          phaseSteps: null,
        },
      },
    }))
    assert.equal(propsOf(openPlannerEl, 'dsh-orc-replies').length, 0)
    assert.equal(propsOf(openPlannerEl, 'dsh-orc-reply').length, 0)
    assert.equal(propsOf(openPlannerEl, 'dsh-orc-answers').length, 0)
    assert.equal(propsOf(openPlannerEl, 'dsh-orc-thoughtList').length, 0)
    assert.equal(propsOf(openPlannerEl, 'dsh-orc-thoughtItem').length, 0)
    assert.equal(propsOf(openPlannerEl, 'dsh-orc-tlBox').length, 1)

    // Inspector still counts and shows all replies and thoughts
    assert.equal(__test.inspectorReplyCountOf(openPlannerProj), 3)
    resetFakeState()
    const inspEl = renderWithState(() => __test.OrchestratorInspector({
      t: tWithParams,
      tab: 'replies',
      onTab: () => {},
      onClose: () => {},
      raw: openPlannerProj,
    }))
    const inspText = textsOf(inspEl).join(' ')
    assert.match(inspText, /Planner round 1 reply/)
    assert.match(inspText, /Planner round 2 reply/)
    assert.match(inspText, /Planner round 1 thought/)

    // 2. Closed Planner card with closedCard.timeline, replies, thoughts, and handoffPlan
    resetFakeState()
    currentFakeState[7] = true
    const closedPlannerEl = renderWithState(() => __test.OrchestratorPhaseCard({
      t: tWithParams,
      useSession: (sel: (s: Record<string, unknown>) => unknown) => sel({ running: false }),
      useProjection: () => undefined,
      node: {
        data: {
          seq: 310,
          time: t1,
          closeTime: t2,
          role: 'planner',
          reason: 'user',
          reviewRound: 0,
          plan: '# Plan',
          handoffPlan: '# Plan\n\n## Steps\n1. Do work',
          model: 'glm-5.4 · max',
          closed: true,
          closedReason: 'handoff',
          closedCard: {
            openSeq: 310,
            role: 'planner',
            startedAt: t1,
            latestTool: null,
            asks: [],
            todos: [],
            replies: [{ seq: 311, text: 'Planner handoff reply', time: t2, round: 3 }],
            thoughts: [{ seq: 312, text: 'Planner handoff thought', time: t1, round: 2 }],
            timeline: sampleTimeline,
          },
          phase: { toolCalls: 2, toolFailures: 0, reasoningBlocks: 1 },
          phaseSteps: 0,
        },
      },
    }))
    assert.equal(propsOf(closedPlannerEl, 'dsh-orc-replies').length, 0)
    assert.equal(propsOf(closedPlannerEl, 'dsh-orc-thoughtList').length, 0)
    assert.equal(propsOf(closedPlannerEl, 'dsh-orc-tlBox').length, 1)
    assert.equal(propsOf(closedPlannerEl, 'dsh-orc-handoff').length, 1)

    // 3. Closed Executor card with closedCard.timeline, replies, and thoughts (slot 7 = true)
    resetFakeState()
    currentFakeState[7] = true
    const closedExecEl = renderWithState(() => __test.OrchestratorPhaseCard({
      t: tWithParams,
      useSession: (sel: (s: Record<string, unknown>) => unknown) => sel({ running: false }),
      useProjection: () => undefined,
      node: {
        data: {
          seq: 320,
          time: t1,
          closeTime: t2,
          role: 'executor',
          reason: 'handoff',
          reviewRound: 0,
          plan: '# Plan',
          model: 'glm-5.3 · high',
          closed: true,
          closedReason: 'review',
          closedCard: {
            openSeq: 320,
            role: 'executor',
            startedAt: t1,
            latestTool: null,
            asks: [],
            todos: [],
            replies: [{ seq: 321, text: 'Executor internal summary', time: t2, round: 4 }],
            thoughts: [{ seq: 322, text: 'Executor thought', time: t1, round: 3 }],
            timeline: sampleTimeline,
          },
          phase: { toolCalls: 3, toolFailures: 0, reasoningBlocks: 1 },
          phaseSteps: 2,
        },
      },
    }))
    assert.equal(propsOf(closedExecEl, 'dsh-orc-thoughtList').length, 0)
    assert.equal(propsOf(closedExecEl, 'dsh-orc-thoughtItem').length, 0)
    assert.equal(propsOf(closedExecEl, 'dsh-orc-internalReport').length, 1)
    assert.equal(propsOf(closedExecEl, 'dsh-orc-tlBox').length, 1)
  })

  it('FormBody renders scopeBar and Timeline notice banner at the bottom with tlBanner last', () => {
    resetFakeState()
    const el = renderWithState(() => __test.FormBody?.({
      t: (key: string) => __test.dictionaries.zh?.[key] ?? key,
      state: { status: 'ready', writable: true, value: __test.normalize({}) },
    })) as FakeElement

    const order: string[] = []
    const walk = (node: unknown): void => {
      if (node === null || node === undefined || typeof node !== 'object') return
      if (Array.isArray(node)) { node.forEach(walk); return }
      const item = node as FakeElement
      const props = item.props ?? {}
      if (props['data-version-row'] !== undefined) order.push('bar')
      if (props['role'] === 'tabpanel') order.push('panel')
      if (props['data-footer'] !== undefined) order.push('footer')
      if (props['data-scope-bar'] !== undefined) order.push('scopeBar')
      if (props['data-role'] === 'timeline-notice') order.push('tlBanner')
      if (Array.isArray(item.children)) item.children.forEach(walk)
    }
    walk(el)

    const barAt = order.indexOf('bar')
    const panelAt = order.indexOf('panel')
    const lastPanelAt = order.lastIndexOf('panel')
    const footerAt = order.indexOf('footer')
    const scopeBarAt = order.indexOf('scopeBar')
    const tlBannerAt = order.indexOf('tlBanner')

    assert.ok(barAt !== -1 && panelAt > barAt, `tab bar must precede tabpanels (${order.join(' -> ')})`)
    assert.ok(footerAt > lastPanelAt, `footer must follow tabpanels (${order.join(' -> ')})`)
    assert.ok(scopeBarAt > footerAt, `scopeBar must follow footer (${order.join(' -> ')})`)
    assert.ok(tlBannerAt > scopeBarAt, `tlBanner must follow scopeBar (${order.join(' -> ')})`)
    assert.equal(tlBannerAt, order.length - 1, `tlBanner must be the last landmark (${order.join(' -> ')})`)

    const topChildren = (Array.isArray(el.children) ? el.children : []).filter(child => child !== null && child !== undefined && child !== false) as FakeElement[]
    assert.equal(topChildren[topChildren.length - 1]?.props?.['data-role'], 'timeline-notice', 'tlBanner must be the last top-level child of FormBody')
  })
})
