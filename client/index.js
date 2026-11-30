/**
 * dsh-orchestrator, browser half.
 *
 * Registers the row's configuration page on the Web/Desktop Plugins page
 * (`plugins.row.config`, keyed `<package>#<row>`), so planner/executor routes
 * and the loop limits are editable without the `/orchestrator config` wizard.
 *
 * Plain artifact: the browser module loader evaluates this file and calls the
 * factory with the host's `require` (React is a host singleton). No build step.
 *
 * Contract (see dsh-client-ui-plugin-manager slot-contract.ts):
 *   props = { t, view: 'page'|'summary', form?: { state, mutate } }
 *   form.state  = ConfigFormSnapshot: { status, value, base, user, revision, writable }
 *   form.mutate = (ops: {op:'set'|'unset', path: string[], value?}[], expectedRevision?) => Promise<boolean>
 * Saves are one revision-fenced mutation; every key is `.volatile()` on the
 * host, so an accepted write hot-reloads the plugin without a remount.
 */
window.__ModuleLoader__.load({
  id: '@aiwayds/dsh-orchestrator',
  factory(require) {
    'use strict'
    const React = require('react')
    const h = React.createElement
    const { useEffect, useState } = React

    /** Locale namespace owned by this plugin (registered below). */
    const NS = 'dshOrchestrator'
    /** Loader entry id this bundle mounts; the Plugins pages and the sidebar panel both address it. */
    const ENTRY_ID = 'dsh-orchestrator'
    /** Main-panel key and sidebar entry id: one id, so the row opens the panel the sidebar names. */
    const PANEL_ID = 'orchestrator'
    /** Key the Plugins page dispatches for this bundle's row (see cordis.patch.yml). */
    const ROW_KEY = '@aiwayds/dsh-orchestrator#dsh-orchestrator'
    /** The plugin's own virtual route; a role must never point at it. */
    const VIRTUAL = 'dsh-orchestrator'
    /** Scope sentinel for the global layer; workspace scopes are absolute paths. */
    const GLOBAL_SCOPE = '__global__'
    /** Browser-local memory of the last scope this user edited. */
    const SCOPE_KEY = 'dsh.orchestrator.scope'
    /** Record type written by the host half on every role change. */
    const ROLE_RECORD = 'plugin:dsh-orchestrator/role'

    /** Host clamps the same values in the loop; these are the documented bounds. */
    const LIMITS = {
      executorStepCap: { min: 5, max: 500, fallback: 30, label: 'stepCapShort' },
      toolFailThreshold: { min: 1, max: 20, fallback: 2, label: 'failShort' },
      maxReviewRounds: { min: 1, max: 10, fallback: 2, label: 'roundsShort' },
    }
    const ROLES = ['planner', 'executor']
    const ROUTE_FIELDS = ['provider', 'model', 'effort']

    const dictionaries = {
      zh: {
        panelLabel: 'Orchestrator',
        panelTitle: 'Orchestrator',
        panelDesc: '改动保存后立即生效，无需重启。',
        summaryUnconfigured: '未配置 planner / executor',
        intro: '规划用强模型、执行用便宜模型；角色随步骤自动切换，模型徽章始终显示 Orchestrator。',
        plannerTitle: 'Planner（规划 + 复核）',
        plannerDesc: '写工具被拒：只探索、写计划，再用 orchestrator_handoff 交接。',
        executorTitle: 'Executor（执行计划）',
        executorDesc: '照计划干活，完成后交回 planner 复核。',
        provider: 'Provider',
        model: '模型',
        effort: 'Reasoning effort',
        effortDefault: '模型默认',
        notConfigured: '（未配置）',
        pickProvider: '选择 provider…',
        pickModel: '选择模型…',
        unavailableOption: '（当前值，目录中不可见）',
        catalogLoading: '正在读取模型目录…',
        catalogError: '模型目录读取失败；已有路由仍可保存。',
        manualModel: '模型 id（该 provider 没有可列出的模型）',
        limitsTitle: '循环阈值',
        enabledTitle: '启用 Orchestrator',
        enabledHintOn: '开：模型选择器提供 Orchestrator，也可用 /orchestrator on 进入循环。',
        enabledHintOff: '关：不提供 Orchestrator 路由，/orchestrator 命令也会报错。',
        stepCapLabel: '每 N 个 executor 步做一次 progress review',
        stepCapShort: 'progress review 间隔',
        stepCapHint: '5–500，默认 30',
        failLabel: '连续 N 次工具失败后回到 planner',
        failShort: '失败阈值',
        failHint: '1–20，默认 2',
        roundsLabel: 'plan 最多 send-back 轮数',
        roundsShort: '复核轮数',
        roundsHint: '1–10，默认 2',
        save: '保存',
        discard: '放弃修改',
        saving: '保存中…',
        saved: '已保存；下一次角色切换生效。',
        noChanges: '没有改动。',
        refused: 'Host 拒绝了这次写入（配置可能已在别处修改），请再保存一次。',
        failed: '写入失败：{error}',
        unavailable: '该 Host 没有暴露这个插件的可写配置。',
        loading: '正在读取配置…',
        readOnly: '当前 profile 不可写；只能查看。',
        currentTitle: '当前生效',
        currentOff: '未启用',
        dirty: '有未保存的修改',
        errRoutes: '启用前需要 planner 和 executor 各自的 provider 与模型。',
        errSelf: 'provider 不能是插件自己的虚拟路由 dsh-orchestrator。',
        errSame: 'planner 与 executor 是同一个模型 + 同一个 effort，Orchestrator 不会激活。',
        errRange: '需要 {min}–{max} 之间的整数。',
        scopeTitle: '配置作用域',
        scopeGlobal: '全局（所有工作区）',
        scopeHint: '默认按工作区独立保存：同一插件在不同目录可以有各自的 planner / executor；关闭后共用全局配置。',
        workspaceScopedTitle: '按工作区独立保存',
        workspaceScopedOn: '开：保存写入当前工作区，其他工作区不受影响。',
        workspaceScopedOff: '关：所有工作区共用下面的全局配置，已保存的工作区配置保留但不生效。',
        noWorkspaces: '还没有已注册的工作区：先在左侧添加工作区，或先在全局作用域配置。',
        savedWorkspace: '已保存到工作区：{path}',
        workspaceOnlyHint: '这一层只写与全局不同的值；改回与全局一致会自动继承全局。',
        workspaceFallback: '（工作区）',
        dockTitle: 'Orchestrator',
        rolePlanner: '规划',
        roleExecutor: '执行',
        reviewRound: '复核 {round}',
        steps: '执行 {steps} 步',
        failures: '失败 {count}',
        switches: '{count} 次切换',
        plan: '计划',
        notes: '复核备注',
        timeline: '时间线',
        current: '当前模型',
        emptyPlan: '还没有计划',
        emptyTimeline: '还没有角色切换',
        truncated: '（计划超出长度限制，尾部已截断）',
        reasonActivate: '激活',
        reasonOff: '关闭',
        reasonHandoff: '交接给执行',
        reasonReview: '复核 executor',
        reasonProgress: '进度复核',
        reasonFailures: '连续失败',
        reasonUser: '新消息',
        reasonModel: '手动切换模型',
      },
      en: {
        panelLabel: 'Orchestrator',
        panelTitle: 'Orchestrator',
        panelDesc: 'Changes apply on save; no restart needed.',
        summaryUnconfigured: 'planner / executor not configured',
        intro: 'Plan with the strong model, execute with the cheap one. Roles switch per step while the badge stays Orchestrator.',
        plannerTitle: 'Planner (plan + review)',
        plannerDesc: 'Write tools are denied: explore, write the plan, hand off with orchestrator_handoff.',
        executorTitle: 'Executor (carries out the plan)',
        executorDesc: 'Does the work, then hands back to the planner for review.',
        provider: 'Provider',
        model: 'Model',
        effort: 'Reasoning effort',
        effortDefault: 'Model default',
        notConfigured: '(not configured)',
        pickProvider: 'Choose a provider…',
        pickModel: 'Choose a model…',
        unavailableOption: '(current value, not in catalog)',
        catalogLoading: 'Reading the model catalog…',
        catalogError: 'The model catalog failed to load; existing routes can still be saved.',
        manualModel: 'Model id (this provider lists no models)',
        limitsTitle: 'Loop limits',
        enabledTitle: 'Enable Orchestrator',
        enabledHintOn: 'On: the picker offers Orchestrator, and /orchestrator on enters the loop.',
        enabledHintOff: 'Off: the Orchestrator route is hidden and /orchestrator reports an error.',
        stepCapLabel: 'Progress review every N executor steps',
        stepCapShort: 'progress review interval',
        stepCapHint: '5–500, default 30',
        failLabel: 'Return to the planner after N consecutive tool failures',
        failShort: 'failure threshold',
        failHint: '1–20, default 2',
        roundsLabel: 'Maximum plan send-backs',
        roundsShort: 'review rounds',
        roundsHint: '1–10, default 2',
        save: 'Save',
        discard: 'Discard changes',
        saving: 'Saving…',
        saved: 'Saved; it applies at the next role switch.',
        noChanges: 'No changes.',
        refused: 'The Host refused the write (the configuration may have changed elsewhere). Save again.',
        failed: 'Write failed: {error}',
        unavailable: 'This Host does not expose a writable configuration for this plugin.',
        loading: 'Reading the configuration…',
        readOnly: 'This profile is not writable; the page is read-only.',
        currentTitle: 'In effect',
        currentOff: 'disabled',
        dirty: 'Unsaved changes',
        errRoutes: 'Enable requires a provider and model for both planner and executor.',
        errSelf: 'A provider cannot be the plugin\'s own virtual route, dsh-orchestrator.',
        errSame: 'The planner and executor are the same model with the same effort; Orchestrator will not activate.',
        errRange: 'Needs an integer between {min} and {max}.',
        scopeTitle: 'Configuration scope',
        scopeGlobal: 'Global (all workspaces)',
        scopeHint: 'Saved per workspace by default: the same plugin can use different planner / executor routes in different folders. Off shares the global configuration.',
        workspaceScopedTitle: 'Save separately per workspace',
        workspaceScopedOn: 'On: saves go to the current workspace and leave other workspaces alone.',
        workspaceScopedOff: 'Off: every workspace uses the global configuration below; saved workspace values stay on disk but are ignored.',
        noWorkspaces: 'No workspace is registered yet: add one in the sidebar first, or configure the global scope.',
        savedWorkspace: 'Saved to workspace: {path}',
        workspaceOnlyHint: 'This layer stores only values that differ from the global one; matching the global value inherits it again.',
        workspaceFallback: '(workspace)',
        dockTitle: 'Orchestrator',
        rolePlanner: 'Plan',
        roleExecutor: 'Execute',
        reviewRound: 'Review {round}',
        steps: '{steps} steps',
        failures: '{count} failed',
        switches: '{count} switches',
        plan: 'Plan',
        notes: 'Review notes',
        timeline: 'Timeline',
        current: 'Current model',
        emptyPlan: 'No plan yet',
        emptyTimeline: 'No role switches yet',
        truncated: '(plan truncated at the length limit)',
        reasonActivate: 'Activated',
        reasonOff: 'Off',
        reasonHandoff: 'Handed to the executor',
        reasonReview: 'Reviewing the executor',
        reasonProgress: 'Progress review',
        reasonFailures: 'Consecutive failures',
        reasonUser: 'New message',
        reasonModel: 'Model switched by hand',
      },
    }

    // ---------------------------------------------------------------- pure helpers

    /** Read a route's three strings with empty-string sentinels. */
    function routeOf(values, role) {
      const raw = values && typeof values === 'object' && values[role] && typeof values[role] === 'object' ? values[role] : {}
      const read = (key) => (typeof raw[key] === 'string' ? raw[key] : '')
      return { provider: read('provider'), model: read('model'), effort: read('effort') }
    }

    /** An integer field, or the documented fallback when the wire omits it. */
    function countOf(values, key) {
      const raw = values && typeof values === 'object' ? values[key] : undefined
      if (Number.isInteger(raw)) return raw
      if (typeof raw === 'number' && Number.isFinite(raw)) return raw
      return LIMITS[key].fallback
    }

    /** Whether the plugin applies per-workspace overrides (schema default: on). */
    function scopedOf(values) {
      return !(values !== null && typeof values === 'object' && values.workspaceScoped === false)
    }

    /** The saved per-workspace overrides, tolerant of a missing or invalid map. */
    function overridesOf(values) {
      const map = values !== null && typeof values === 'object' ? values.workspaces : undefined
      return map !== null && typeof map === 'object' && !Array.isArray(map) ? map : {}
    }

    /** Last scope this browser edited (`GLOBAL_SCOPE` or an absolute path). */
    function readScopeChoice() {
      try {
        const value = window.localStorage.getItem(SCOPE_KEY)
        return typeof value === 'string' && value !== '' ? value : null
      } catch (_storageFailure) {
        return null
      }
    }

    /** Remember the edited scope; a browser without storage keeps it in memory only. */
    function writeScopeChoice(scope) {
      try { window.localStorage.setItem(SCOPE_KEY, scope) } catch (_storageFailure) { /* private mode */ }
    }

    /** The full draft shape; missing wire keys take their schema defaults. */
    function normalize(values) {
      return {
        enabled: values !== null && typeof values === 'object' && values.enabled === true,
        workspaceScoped: scopedOf(values),
        planner: routeOf(values, 'planner'),
        executor: routeOf(values, 'executor'),
        executorStepCap: countOf(values, 'executorStepCap'),
        toolFailThreshold: countOf(values, 'toolFailThreshold'),
        maxReviewRounds: countOf(values, 'maxReviewRounds'),
      }
    }

    /** `provider/model (effort)`, or the localized placeholder. */
    function routeText(route, t) {
      if (!route || route.provider === '' || route.model === '') return t('notConfigured')
      return `${route.provider}/${route.model}${route.effort === '' ? '' : ` (${route.effort})`}`
    }

    /** Whether two roles would collapse into one route (the host refuses to activate then). */
    function sameRoute(a, b) {
      return a.provider === b.provider && a.model === b.model && a.effort === b.effort
    }

    /** A route is usable when both provider and model are present and it is not the virtual route. */
    function routeReady(route) {
      return route.provider !== '' && route.model !== '' && route.provider !== VIRTUAL
    }

    /** Validation messages for a draft, in the shape the page shows. */
    function validate(values, t) {
      const errors = []
      const needsRoutes = values.enabled || ROLES.some(role => {
        const route = values[role]
        return route.provider !== '' || route.model !== '' || route.effort !== ''
      })
      if (needsRoutes) {
        for (const role of ROLES) {
          const route = values[role]
          if (!routeReady(route)) {
            if (route.provider === VIRTUAL) errors.push(`${role}: ${t('errSelf')}`)
            else errors.push(`${role}: ${t('errRoutes')}`)
          }
        }
        if (errors.length === 0 && sameRoute(values.planner, values.executor)) errors.push(t('errSame'))
      }
      for (const [key, limit] of Object.entries(LIMITS)) {
        const value = values[key]
        if (!Number.isInteger(value) || value < limit.min || value > limit.max) {
          errors.push(`${t(limit.label)}: ${t('errRange', { min: limit.min, max: limit.max })}`)
        }
      }
      return errors
    }

    /** Only the leaves that differ from the accepted values, as settings path ops. */
    function diffOps(accepted, next) {
      const ops = []
      const put = (path, value, previous) => {
        if (JSON.stringify(value) !== JSON.stringify(previous)) ops.push({ op: 'set', path, value })
      }
      put(['enabled'], next.enabled, accepted.enabled)
      put(['workspaceScoped'], next.workspaceScoped, accepted.workspaceScoped)
      for (const role of ROLES) {
        for (const field of ROUTE_FIELDS) put([role, field], next[role][field], accepted[role][field])
      }
      for (const key of Object.keys(LIMITS)) put([key], next[key], accepted[key])
      return ops
    }

    /** Every leaf a draft carries, in the order the form lays them out. */
    const LEAF_PATHS = [
      ['enabled'],
      ['planner', 'provider'],
      ['planner', 'model'],
      ['planner', 'effort'],
      ['executor', 'provider'],
      ['executor', 'model'],
      ['executor', 'effort'],
      ['executorStepCap'],
      ['toolFailThreshold'],
      ['maxReviewRounds'],
    ]

    /** One leaf of a (possibly partial) nested object. */
    function leafAt(values, path) {
      let node = values
      for (const key of path) {
        if (node === null || typeof node !== 'object') return undefined
        node = node[key]
      }
      return node
    }

    /** Fold one workspace override onto the global draft; absent leaves inherit. */
    function applied(base, override) {
      const source = override !== null && typeof override === 'object' ? override : {}
      const route = (role) => {
        const raw = source[role] !== null && typeof source[role] === 'object' ? source[role] : {}
        return {
          provider: typeof raw.provider === 'string' ? raw.provider : base[role].provider,
          model: typeof raw.model === 'string' ? raw.model : base[role].model,
          effort: typeof raw.effort === 'string' ? raw.effort : base[role].effort,
        }
      }
      const count = (key) => (typeof source[key] === 'number' ? source[key] : base[key])
      return {
        enabled: typeof source.enabled === 'boolean' ? source.enabled : base.enabled,
        workspaceScoped: base.workspaceScoped,
        planner: route('planner'),
        executor: route('executor'),
        executorStepCap: count('executorStepCap'),
        toolFailThreshold: count('toolFailThreshold'),
        maxReviewRounds: count('maxReviewRounds'),
      }
    }

    /**
     * Path ops that store only the leaves a workspace overrides, and unset the
     * ones the user brought back to the global value (so the file stays small
     * and a later global edit reaches this workspace again).
     */
    function workspaceOps(base, path, next, previous) {
      const ops = []
      for (const leaf of LEAF_PATHS) {
        const value = leafAt(next, leaf)
        const before = leafAt(previous, leaf)
        if (before !== undefined && JSON.stringify(before) === JSON.stringify(value)) continue
        if (JSON.stringify(value) === JSON.stringify(leafAt(base, leaf))) {
          if (before !== undefined) ops.push({ op: 'unset', path: ['workspaces', path, ...leaf] })
          continue
        }
        ops.push({ op: 'set', path: ['workspaces', path, ...leaf], value })
      }
      // Every leaf went back to the global value: drop the empty workspace entry
      // instead of leaving `workspaces: { path: {} }` behind.
      if (ops.length > 0 && ops.every(op => op.op === 'unset')) ops.push({ op: 'unset', path: ['workspaces', path] })
      return ops
    }

    /** One catalog model's reasoning efforts, tolerant of adapters without metadata. */
    function effortIds(model) {
      const efforts = model && model.reasoning && Array.isArray(model.reasoning.efforts) ? model.reasoning.efforts : []
      return efforts.map(effort => (typeof effort === 'string' ? effort : effort && effort.id)).filter(id => typeof id === 'string' && id !== '')
    }

    /** The catalog entry for an exact route, if the current generation advertises it. */
    function modelOf(groups, provider, model) {
      const group = Array.isArray(groups) ? groups.find(candidate => candidate.id === provider) : undefined
      const entry = group && Array.isArray(group.models) ? group.models.find(candidate => candidate.id === model) : undefined
      return entry
    }

    // ---------------------------------------------------------------- catalog store

    /**
     * The live model catalog, shared by both role pickers. `refresh()` is wired
     * to the Host events that can change routes; a failed read keeps the last
     * good directory so an offline page still edits the stored routes.
     */
    function createCatalog(load) {
      let state = { status: 'idle', groups: [], error: null }
      const listeners = new Set()
      let generation = 0
      const publish = (next) => {
        state = next
        for (const listener of [...listeners]) {
          try { listener() } catch (_listenerFailure) { /* a broken subscriber must not stop the page */ }
        }
      }
      return {
        snapshot: () => state,
        subscribe: (listener) => {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        refresh: async () => {
          const current = ++generation
          if (state.status !== 'ready') publish({ status: 'loading', groups: state.groups, error: null })
          try {
            const response = await load()
            if (current !== generation) return
            if (response && response.ok && response.value) {
              publish({ status: 'ready', groups: Array.isArray(response.value.groups) ? response.value.groups : [], error: null })
            } else {
              publish({ status: state.groups.length === 0 ? 'error' : 'ready', groups: state.groups, error: 'modelCatalog failed' })
            }
          } catch (error) {
            if (current !== generation) return
            publish({
              status: state.groups.length === 0 ? 'error' : 'ready',
              groups: state.groups,
              error: String(error && error.message ? error.message : error),
            })
          }
        },
      }
    }

    /**
     * The registered workspaces, read from the Client `workspaces` service when
     * the composition provides one. The configuration page needs the paths to
     * offer a scope per workspace; a deployment without the service still edits
     * the global layer and any override the config document already carries.
     */
    function createWorkspaceStore(read) {
      let state = read()
      const listeners = new Set()
      return {
        snapshot: () => state,
        subscribe: (listener) => {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        refresh: () => {
          state = read()
          for (const listener of [...listeners]) {
            try { listener() } catch (_listenerFailure) { /* a broken subscriber must not stop the page */ }
          }
        },
      }
    }

    // ---------------------------------------------------------------- styles

    const S = {
      page: { display: 'grid', gap: '18px', color: 'var(--dsw-alias-label-primary)', fontSize: '13px', lineHeight: '1.55' },
      intro: { margin: 0, maxWidth: '72ch', color: 'var(--dsw-alias-label-secondary)' },
      section: {
        border: '1px solid var(--dsw-alias-border-l1)',
        borderRadius: '10px',
        padding: '14px 16px',
        display: 'grid',
        gap: '12px',
        background: 'var(--dsw-alias-bg-layer-1)',
      },
      sectionHead: { display: 'flex', alignItems: 'baseline', gap: '8px', flexWrap: 'wrap' },
      sectionTitle: { margin: 0, fontSize: '13px', fontWeight: 600 },
      sectionDesc: { margin: 0, color: 'var(--dsw-alias-label-secondary)', fontSize: '12px' },
      grid: { display: 'grid', gap: '10px', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' },
      field: { display: 'grid', gap: '4px', minWidth: 0 },
      label: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary)' },
      hint: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary)', margin: 0 },
      control: {
        width: '100%',
        boxSizing: 'border-box',
        padding: '6px 8px',
        borderRadius: '6px',
        border: '1px solid var(--dsw-alias-border-l2)',
        background: 'var(--dsw-alias-bg-base)',
        color: 'var(--dsw-alias-label-primary)',
        font: 'inherit',
        fontSize: '13px',
      },
      switchRow: { display: 'flex', alignItems: 'flex-start', gap: '8px' },
      switch: { marginTop: '2px', accentColor: 'var(--dsw-alias-brand-primary)' },
      footer: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' },
      status: { margin: 0, fontSize: '12px', color: 'var(--dsw-alias-label-secondary)', flex: '1 1 220px' },
      error: { margin: 0, fontSize: '12px', color: 'var(--dsw-alias-state-error-primary)' },
      saved: { margin: 0, fontSize: '12px', color: 'var(--dsw-alias-state-success-primary)' },
      actions: { display: 'flex', gap: '8px', marginLeft: 'auto' },
      button: {
        padding: '5px 12px',
        borderRadius: '6px',
        border: '1px solid var(--dsw-alias-border-l2)',
        background: 'transparent',
        color: 'var(--dsw-alias-label-primary)',
        font: 'inherit',
        fontSize: '12px',
        cursor: 'pointer',
      },
      primary: {
        padding: '5px 12px',
        borderRadius: '6px',
        border: '1px solid var(--dsw-alias-brand-primary)',
        background: 'var(--dsw-alias-brand-primary)',
        color: '#fff',
        font: 'inherit',
        fontSize: '12px',
        cursor: 'pointer',
      },
      panel: {
        height: '100%',
        boxSizing: 'border-box',
        overflowY: 'auto',
        padding: '28px 32px 48px',
        display: 'grid',
        gap: '16px',
        alignContent: 'start',
        maxWidth: '980px',
        color: 'var(--dsw-alias-label-primary)',
      },
      panelHead: { display: 'grid', gap: '6px', maxWidth: '72ch', marginBottom: '2px' },
      panelTitle: { margin: 0, fontSize: '20px', fontWeight: 600, lineHeight: 1.3 },
      panelDesc: { margin: 0, fontSize: '13px', lineHeight: 1.55, color: 'var(--dsw-alias-label-secondary)' },
      scopeGroup: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' },
      scopeLabel: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary)', marginRight: '2px' },
      scopeActive: {
        borderColor: 'var(--dsw-alias-brand-primary)',
        background: 'var(--dsw-alias-bg-layer-2)',
        fontWeight: 600,
      },
    }

    // ---------------------------------------------------------------- components

    function Field({ label, hint, children, field }) {
      return h('div', { style: S.field, 'data-field-row': field },
        h('label', { style: S.label }, label),
        children,
        hint ? h('p', { style: S.hint }, hint) : null,
      )
    }

    function RoleSection({ role, t, values, groups, catalogStatus, disabled, onRoute }) {
      const route = values[role]
      const modelInfo = modelOf(groups, route.provider, route.model)
      const group = Array.isArray(groups) ? groups.find(candidate => candidate.id === route.provider) : undefined
      const models = group && Array.isArray(group.models) ? group.models : []
      const efforts = effortIds(modelInfo)
      // The plugin's own virtual route is never a legal role target; hiding it
      // here keeps the picker honest before validation runs.
      const providers = (Array.isArray(groups) ? groups : []).filter(candidate => candidate.id !== VIRTUAL)
      const providerKnown = providers.some(candidate => candidate.id === route.provider)
      const modelKnown = models.some(candidate => candidate.id === route.model)
      const effortKnown = efforts.includes(route.effort)
      // Without a provider there is no catalog to pick from; a provider the
      // catalog cannot list keeps its stored model as free text. While the
      // catalog is still loading the select stays (the stored model is an
      // option), so the control does not swap under the pointer.
      const modelByText = route.provider !== '' && models.length === 0 && catalogStatus !== 'loading'

      return h('section', { style: S.section, 'data-role': role },
        h('div', { style: S.sectionHead },
          h('h4', { style: S.sectionTitle }, t(role === 'planner' ? 'plannerTitle' : 'executorTitle')),
        ),
        h('p', { style: S.sectionDesc }, t(role === 'planner' ? 'plannerDesc' : 'executorDesc')),
        h('div', { style: S.grid },
          h(Field, { label: t('provider'), field: `${role}.provider` },
            h('select', {
              style: S.control,
              value: route.provider,
              disabled,
              'aria-label': `${role === 'planner' ? 'Planner' : 'Executor'} ${t('provider')}`,
              'data-field': `${role}.provider`,
              onChange: event => { onRoute(role, 'provider', event.target.value) },
            },
            h('option', { value: '' }, t('pickProvider')),
            providers.map(candidate => h('option', { key: candidate.id, value: candidate.id }, candidate.name || candidate.id)),
            !providerKnown && route.provider !== ''
              ? h('option', { value: route.provider }, `${route.provider} ${t('unavailableOption')}`)
              : null,
            ),
          ),
          h(Field, { label: t('model'), field: `${role}.model` },
            modelByText
              ? h('input', {
                style: S.control,
                type: 'text',
                value: route.model,
                disabled,
                placeholder: t('manualModel'),
                'aria-label': `${role === 'planner' ? 'Planner' : 'Executor'} ${t('model')}`,
                'data-field': `${role}.model`,
                onChange: event => { onRoute(role, 'model', event.target.value) },
              })
              : h('select', {
                style: S.control,
                value: route.model,
                disabled,
                'aria-label': `${role === 'planner' ? 'Planner' : 'Executor'} ${t('model')}`,
                'data-field': `${role}.model`,
                onChange: event => { onRoute(role, 'model', event.target.value) },
              },
              h('option', { value: '' }, t('pickModel')),
              models.map(model => h('option', { key: model.id, value: model.id }, model.name || model.id)),
              !modelKnown && route.model !== ''
                ? h('option', { value: route.model }, `${route.model} ${t('unavailableOption')}`)
                : null,
              ),
          ),
          h(Field, { label: t('effort'), field: `${role}.effort` },
            h('select', {
              style: S.control,
              value: route.effort,
              disabled,
              'aria-label': `${role === 'planner' ? 'Planner' : 'Executor'} ${t('effort')}`,
              'data-field': `${role}.effort`,
              onChange: event => { onRoute(role, 'effort', event.target.value) },
            },
            h('option', { value: '' }, t('effortDefault')),
            efforts.map(effort => h('option', { key: effort, value: effort }, effort)),
            !effortKnown && route.effort !== ''
              ? h('option', { value: route.effort }, `${route.effort} ${t('unavailableOption')}`)
              : null,
            ),
          ),
        ),
      )
    }

    /**
     * The configuration body shared by the two surfaces that edit this entry:
     * the Plugins row page (whose Host shell injects `form`) and the sidebar
     * panel (which reads the same `configForms` entry itself). `state` is the
     * accepted snapshot, `mutate` the revision-fenced write.
     *
     * Two layers, both in the plugin entry's config document:
     * - the global values, always shown as the "Global" scope;
     * - per-workspace overrides (`workspaces[<absolute path>]`), edited when a
     *   workspace scope is selected. `workspaceScoped` (default on) decides
     *   whether the Host applies them.
     */
    function FormBody({ t, state, mutate }) {
      const snapshot = state
      const [catalog, setCatalog] = useState(() => (catalogStore !== null ? catalogStore.snapshot() : { status: 'idle', groups: [], error: null }))
      const [draft, setDraft] = useState(null)
      const [saving, setSaving] = useState(false)
      const [notice, setNotice] = useState(null)
      const [scope, setScope] = useState(() => readScopeChoice() || GLOBAL_SCOPE)
      const [workspaceRows, setWorkspaceRows] = useState(() => (workspaceStore !== null ? workspaceStore.snapshot() : []))
      useEffect(() => (catalogStore === null
        ? undefined
        : catalogStore.subscribe(() => { setCatalog(catalogStore.snapshot()) })), [])
      useEffect(() => (workspaceStore === null
        ? undefined
        : workspaceStore.subscribe(() => { setWorkspaceRows(workspaceStore.snapshot()) })), [])

      // A new Host revision (our own save, or an edit elsewhere) refences the
      // draft, so a retry after a refusal always carries the current revision.
      useEffect(() => {
        const revision = snapshot ? snapshot.revision : undefined
        setDraft(current => (current !== null && revision !== undefined && current.revision !== revision
          ? { ...current, revision }
          : current))
      }, [snapshot ? snapshot.revision : undefined])

      const raw = snapshot && snapshot.value && typeof snapshot.value === 'object' ? snapshot.value : {}
      const scoped = scopedOf(raw)
      const overrides = overridesOf(raw)
      const globalDraft = normalize(raw)

      // Scope rows: registered workspaces first, then any saved override whose
      // workspace was removed from the registry (the value must stay reachable).
      const known = []
      const seen = new Set()
      for (const row of workspaceRows) {
        if (row.path === '' || seen.has(row.path)) continue
        seen.add(row.path)
        known.push({ path: row.path, title: row.title || row.path })
      }
      for (const path of Object.keys(overrides)) {
        if (seen.has(path)) continue
        seen.add(path)
        known.push({ path, title: path })
      }

      const scopedPath = scoped && scope !== GLOBAL_SCOPE && seen.has(scope) ? scope : null
      const effectiveScope = scopedPath === null ? GLOBAL_SCOPE : scopedPath
      const previousOverride = scopedPath === null ? undefined : (overrides[scopedPath] || {})
      const accepted = scopedPath === null ? globalDraft : applied(globalDraft, previousOverride)
      const editing = draft !== null
      const values = editing ? draft.values : accepted
      const usable = snapshot !== undefined && snapshot.status === 'ready'
      const writable = usable && snapshot.writable === true
      const disabled = !writable || saving

      const edit = (mutate) => {
        setNotice(null)
        setDraft(current => {
          const base = current !== null ? current : { values: accepted, revision: snapshot ? snapshot.revision : undefined }
          return { values: mutate(base.values), revision: base.revision }
        })
      }

      const selectScope = (next) => {
        setDraft(null)
        setNotice(null)
        setScope(next)
        writeScopeChoice(next)
      }

      const toggleScoped = (checked) => {
        setNotice(null)
        setScope(GLOBAL_SCOPE)
        writeScopeChoice(GLOBAL_SCOPE)
        setDraft(current => {
          const base = current !== null && scopedPath === null ? current.values : globalDraft
          return { values: { ...base, workspaceScoped: checked }, revision: snapshot ? snapshot.revision : undefined }
        })
      }

      const onRoute = (role, field, value) => {
        edit(current => {
          const next = { ...current, [role]: { ...current[role], [field]: value } }
          if (field === 'provider') next[role].model = ''
          if (field === 'provider' || field === 'model') next[role].effort = ''
          return next
        })
      }

      const onCount = (key, text) => {
        edit(current => ({ ...current, [key]: text === '' ? '' : Number(text) }))
      }

      const save = async () => {
        if (!mutate || saving || !writable) return
        const next = editing ? draft.values : accepted
        const errors = validate(next, t)
        if (errors.length > 0) {
          setNotice({ kind: 'error', text: errors[0] })
          return
        }
        const ops = scopedPath === null
          ? diffOps(accepted, next)
          : workspaceOps(globalDraft, scopedPath, next, previousOverride)
        if (ops.length === 0) {
          setDraft(null)
          setNotice({ kind: 'saved', text: t('noChanges') })
          return
        }
        setSaving(true)
        setNotice(null)
        const revision = editing ? draft.revision : snapshot.revision
        try {
          const acceptedWrite = await mutate(ops, revision)
          if (acceptedWrite) {
            setDraft(null)
            setNotice({ kind: 'saved', text: scopedPath === null ? t('saved') : t('savedWorkspace', { path: scopedPath }) })
          } else {
            setNotice({ kind: 'error', text: t('refused') })
          }
        } catch (error) {
          setNotice({ kind: 'error', text: t('failed', { error: String(error && error.message ? error.message : error) }) })
        } finally {
          setSaving(false)
        }
      }

      if (snapshot === undefined) return h('p', { style: S.status }, t('unavailable'))
      if (snapshot.status === 'loading') return h('p', { style: S.status }, t('loading'))
      if (snapshot.status === 'unavailable') return h('p', { style: S.status }, t('unavailable'))
      if (!usable) return h('p', { style: S.status }, t('unavailable'))

      const scopeButton = (path, label) => h('button', {
        key: path,
        type: 'button',
        style: path === effectiveScope ? Object.assign({}, S.button, S.scopeActive) : S.button,
        disabled,
        'data-scope-path': path,
        onClick: () => { selectScope(path) },
      }, label)

      return h('div', { style: S.page, 'data-orchestrator-config': '' },
        h('p', { style: S.intro }, t('intro')),
        !writable ? h('p', { style: S.hint }, t('readOnly')) : null,
        h('section', { style: S.section, 'data-scope-bar': '' },
          h('div', { style: S.switchRow },
            h('input', {
              id: 'dsh-orchestrator-workspace-scoped',
              type: 'checkbox',
              style: S.switch,
              checked: scoped,
              disabled,
              'data-field': 'workspaceScoped',
              onChange: event => { toggleScoped(event.target.checked) },
            }),
            h('div', {},
              h('label', { htmlFor: 'dsh-orchestrator-workspace-scoped', style: S.label }, t('workspaceScopedTitle')),
              h('p', { style: S.hint }, t(scoped ? 'workspaceScopedOn' : 'workspaceScopedOff')),
            ),
          ),
          scoped
            ? h('div', { style: S.scopeGroup },
              h('span', { style: S.scopeLabel }, t('scopeTitle')),
              scopeButton(GLOBAL_SCOPE, t('scopeGlobal')),
              known.map(row => scopeButton(row.path, row.title)),
            )
            : null,
          scoped && known.length === 0 ? h('p', { style: S.hint }, t('noWorkspaces')) : null,
          scoped && scopedPath !== null ? h('p', { style: S.hint }, t('workspaceOnlyHint')) : null,
        ),
        catalog.status === 'loading' ? h('p', { style: S.hint }, t('catalogLoading')) : null,
        catalog.status === 'error' ? h('p', { style: S.hint }, t('catalogError')) : null,
        h(RoleSection, {
          role: 'planner',
          t,
          values,
          groups: catalog.groups,
          catalogStatus: catalog.status,
          disabled,
          onRoute,
        }),
        h(RoleSection, {
          role: 'executor',
          t,
          values,
          groups: catalog.groups,
          catalogStatus: catalog.status,
          disabled,
          onRoute,
        }),
        h('section', { style: S.section, 'data-role': 'loop' },
          h('div', { style: S.sectionHead },
            h('h4', { style: S.sectionTitle }, t('limitsTitle')),
            editing ? h('span', { style: S.hint }, t('dirty')) : null,
          ),
          h('div', { style: S.switchRow },
            h('input', {
              id: 'dsh-orchestrator-enabled',
              type: 'checkbox',
              style: S.switch,
              checked: values.enabled,
              disabled,
              'data-field': 'enabled',
              onChange: event => { edit(current => ({ ...current, enabled: event.target.checked })) },
            }),
            h('div', {},
              h('label', { htmlFor: 'dsh-orchestrator-enabled', style: S.label }, t('enabledTitle')),
              h('p', { style: S.hint }, t(values.enabled ? 'enabledHintOn' : 'enabledHintOff')),
            ),
          ),
          h('div', { style: S.grid },
            h(Field, { label: t('stepCapLabel'), hint: t('stepCapHint'), field: 'executorStepCap' },
              h('input', {
                style: S.control,
                type: 'number',
                min: LIMITS.executorStepCap.min,
                max: LIMITS.executorStepCap.max,
                step: 1,
                value: values.executorStepCap,
                disabled,
                'aria-label': t('stepCapLabel'),
                'data-field': 'executorStepCap',
                onChange: event => { onCount('executorStepCap', event.target.value) },
              }),
            ),
            h(Field, { label: t('failLabel'), hint: t('failHint'), field: 'toolFailThreshold' },
              h('input', {
                style: S.control,
                type: 'number',
                min: LIMITS.toolFailThreshold.min,
                max: LIMITS.toolFailThreshold.max,
                step: 1,
                value: values.toolFailThreshold,
                disabled,
                'aria-label': t('failLabel'),
                'data-field': 'toolFailThreshold',
                onChange: event => { onCount('toolFailThreshold', event.target.value) },
              }),
            ),
            h(Field, { label: t('roundsLabel'), hint: t('roundsHint'), field: 'maxReviewRounds' },
              h('input', {
                style: S.control,
                type: 'number',
                min: LIMITS.maxReviewRounds.min,
                max: LIMITS.maxReviewRounds.max,
                step: 1,
                value: values.maxReviewRounds,
                disabled,
                'aria-label': t('roundsLabel'),
                'data-field': 'maxReviewRounds',
                onChange: event => { onCount('maxReviewRounds', event.target.value) },
              }),
            ),
          ),
        ),
        h('div', { style: S.footer, 'data-footer': 'save' },
          h('p', { style: notice && notice.kind === 'error' ? S.error : notice && notice.kind === 'saved' ? S.saved : S.status, role: 'status' },
            notice
              ? notice.text
              : `${t('currentTitle')}: ${snapshot.value && snapshot.value.enabled === true ? '' : `${t('currentOff')} · `}${routeText(accepted.planner, t)} → ${routeText(accepted.executor, t)}${scopedPath === null ? '' : ` · ${scopedPath}`}`),
          h('div', { style: S.actions },
            editing
              ? h('button', {
                type: 'button',
                style: S.button,
                disabled: saving,
                'data-action': 'discard',
                onClick: () => { setDraft(null); setNotice(null) },
              }, t('discard'))
              : null,
            h('button', {
              type: 'button',
              style: Object.assign({}, S.primary, (!editing || disabled) ? { opacity: 0.55, cursor: 'default' } : {}),
              disabled: !editing || disabled,
              'data-action': 'save',
              onClick: () => { void save() },
            }, saving ? t('saving') : t('save')),
          ),
        ),
      )
    }

    /**
     * The Plugins row page the manager opens from the row's *Configure* control:
     * it owns the shell (title, breadcrumb, navigation) and hands the Host's
     * `form` to the shared body, so the row page keeps working unchanged.
     */
    function RowConfigPage(props) {
      const t = (typeof props.t === 'function' ? props.t : (key) => key)
      const form = props.form
      const state = form && form.state ? form.state : undefined
      if (props.view === 'summary') {
        const enabled = state ? state.value && state.value.enabled === true : false
        if (!enabled) return t('summaryUnconfigured')
        const accepted = state && state.value && typeof state.value === 'object' ? normalize(state.value) : normalize({})
        return `${routeText(accepted.planner, t)} → ${routeText(accepted.executor, t)}`
      }
      if (!form || !form.state) return h('p', { style: S.status }, t('unavailable'))
      return h(FormBody, { t, state: form.state, mutate: form.mutate })
    }

    /** The sidebar entry's glyph: two cycling arrows, drawn in the sidebar's own color. */
    function OrchestratorPanelIcon({ size }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 2,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
        focusable: 'false',
      },
      h('path', { d: 'm17 2 4 4-4 4' }),
      h('path', { d: 'M3 11v-1a4 4 0 0 1 4-4h14' }),
      h('path', { d: 'm7 22-4-4 4-4' }),
      h('path', { d: 'M21 13v1a4 4 0 0 1-4 4H3' }),
      )
    }

    /**
     * The sidebar panel: the same configuration body without the Plugins page
     * around it. The Host's `configForms` service is read here (not injected)
     * because the panel must survive a deployment that never provides it.
     */
    function OrchestratorPanel(props) {
      const t = (typeof props.t === 'function' ? props.t : (key) => key)
      const form = props.orchestratorForm
      const [state, setState] = useState(() => (form && typeof form.getSnapshot === 'function' ? form.getSnapshot() : undefined))
      useEffect(() => {
        if (!form || typeof form.subscribe !== 'function') return undefined
        setState(form.getSnapshot())
        return form.subscribe(() => { setState(form.getSnapshot()) })
      }, [form])

      return h('div', { style: S.panel, 'data-orchestrator-panel': '' },
        h('header', { style: S.panelHead },
          h('h1', { style: S.panelTitle }, t('panelTitle')),
          h('p', { style: S.panelDesc }, t('panelDesc')),
        ),
        form && state
          ? h(FormBody, { t, state, mutate: (ops, revision) => form.mutate(ops, revision) })
          : h('p', { style: S.status }, t('unavailable')),
      )
    }

    // The route page also renders the summary view; both share the module's one
    // catalog store, loaded on apply and refreshed on Host model events.
    let catalogStore = null
    // Registered workspaces, shared by every surface that offers a scope.
    let workspaceStore = null

    /** The browser plugin. */
    /** ------------------------------------------------------------------ dock */

    /**
     * Parse the numbered steps out of the plan's `## Steps` section.
     * Only `1.` / `1)` items count: sub-bullets belong to the step above them,
     * and a fenced block is content, not structure. The original number is kept
     * so the dock shows the plan's own numbering.
     */
    function planSteps(plan) {
      if (typeof plan !== 'string' || plan === '') return []
      const out = []
      let inSteps = false
      let fenced = false
      for (const line of plan.split('\n')) {
        if (/^\s*(?:```|~~~)/.test(line)) { fenced = !fenced; continue }
        if (fenced) continue
        if (/^##\s+steps\b/i.test(line)) { inSteps = true; continue }
        if (inSteps && /^##\s/.test(line)) { inSteps = false; continue }
        if (!inSteps) continue
        // No leading whitespace: an indented number is a sub-item of the step above.
        const match = /^(\d+)[.)]\s+(.+)$/.exec(line)
        if (match) out.push({ no: parseInt(match[1], 10), text: match[2] })
      }
      return out
    }

    /** Chip row for one plan: the numbered step titles only. Reuses `planSteps`. */
    function stepChips(plan) {
      return planSteps(plan)
    }

    /** `model · effort`, or '' when the projection carries no route. */
    function modelLabel(selection) {
      if (!selection || typeof selection !== 'object') return ''
      const model = typeof selection.model === 'string' ? selection.model : ''
      const effort = typeof selection.reasoningEffort === 'string' ? selection.reasoningEffort : ''
      if (model === '') return ''
      return effort === '' ? model : `${model} · ${effort}`
    }

    /** Reason → locale key, for the timeline. */
    const REASON_KEYS = {
      activate: 'reasonActivate',
      off: 'reasonOff',
      handoff: 'reasonHandoff',
      review: 'reasonReview',
      progress: 'reasonProgress',
      'tool-failures': 'reasonFailures',
      user: 'reasonUser',
      'model-changed': 'reasonModel',
    }

    /** Clock time (host local) of one event (epoch ms). */
    function clockOf(at) {
      if (typeof at !== 'number' || !Number.isFinite(at)) return ''
      const date = new Date(at)
      const pad = (n) => String(n).padStart(2, '0')
      return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
    }

    /** Reason transitions the timeline row describes; equal roles are folded away by `match`. */
    function roleText(role, t) {
      return t(role === 'executor' ? 'roleExecutor' : 'rolePlanner')
    }

    /**
     * One role-switch row in the transcript: built from each plugin role record
     * with a changed role. Each event owns its own Context (id = seq), so one
     * row per switch; replays use the same seq and keep their position.
     *
     * `groupTree: 'turn'` keeps the row inside its Turn but outside the Turn's
     * process disclosure, like the official turn-error / turn-max-tokens rows.
     * The records land between an executor step's tool calls, so an absent
     * groupTree would join the surrounding step run and vanish with the
     * completed Turn's folded process.
     */
    const timelineDefinition = {
      kind: 'orchestrator-role',
      target: 'chat',
      match(event) {
        if (event.type !== ROLE_RECORD) return null
        const data = event.data
        if (data === null || typeof data !== 'object') return null
        if (data.prev === data.role) return null
        return { id: String(event.seq), role: 'start' }
      },
      start(context, match) {
        const data = match.event.data
        const selection = data.selection !== null && typeof data.selection === 'object' ? data.selection : {}
        const model = typeof selection.model === 'string' && selection.model !== ''
          ? selection.model + (typeof selection.reasoningEffort === 'string' && selection.reasoningEffort !== '' ? ` · ${selection.reasoningEffort}` : '')
          : ''
        return {
          seq: match.event.seq,
          time: match.event.time,
          role: data.role === null ? 'off' : data.role,
          prev: data.prev === null ? 'off' : data.prev,
          reason: typeof data.reason === 'string' ? data.reason : 'user',
          reviewRound: Number.isInteger(data.reviewRound) ? data.reviewRound : 0,
          plan: typeof data.plan === 'string' ? data.plan : '',
          model,
        }
      },
      update: (context) => context.state,
      buildViewNode(context) {
        if (context.state === undefined) return null
        return {
          key: context.key,
          kind: 'orchestrator-role',
          id: context.id,
          target: 'chat',
          anchorSeq: context.state.seq,
          location: context.matches.length > 0 ? context.matches[0].location : { kind: 'session' },
          visibility: 'visible',
          groupTree: 'turn',
          data: context.state,
        }
      },
    }

    /** Transcript row for one role switch (scheme 3/4 of widget-designs.html). */
    function RoleSwitchRow(props) {
      const t = typeof props.t === 'function' ? props.t : (key) => key
      const node = props.node
      const data = node && node.data ? node.data : {}
      const reason = t(REASON_KEYS[data.reason] ?? 'reasonUser')
      const detail = data.model !== ''
        ? `${t('reviewRound', { round: String(data.reviewRound ?? 0) })} · ${t('current')} ${data.model}`
        : t('reviewRound', { round: String(data.reviewRound ?? 0) })
      const steps = data.reason === 'handoff' ? stepChips(data.plan) : []
      return h('div', { className: 'dsh-orc-node', 'data-kind': data.reason, 'data-orchestrator-node': '' },
        h('span', { className: 'dsh-orc-nodeIcon' },
          h('svg', { width: 15, height: 15, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
            h('path', { d: 'm17 2 4 4-4 4' }),
            h('path', { d: 'M3 11v-1a4 4 0 0 1 4-4h14' }),
            h('path', { d: 'm7 22-4-4 4-4' }),
            h('path', { d: 'M21 13v1a4 4 0 0 1-4 4H3' }))),
        h('span', { className: 'dsh-orc-nodeBody' },
          h('span', { className: 'dsh-orc-nodeLine' },
            h('span', { className: 'dsh-orc-chip', 'data-role': data.prev }, roleText(data.prev, t)),
            h('span', { className: 'dsh-orc-nodeArrow' }, '→'),
            h('span', { className: 'dsh-orc-chip', 'data-role': data.role }, roleText(data.role, t)),
            h('span', { className: 'dsh-orc-nodeReason' }, reason),
            h('span', { className: 'dsh-orc-nodeTime' }, clockOf(data.time))),
          h('span', { className: 'dsh-orc-nodeDetail' }, detail),
          steps.length > 0
            ? h('span', { className: 'dsh-orc-steps' },
              ...steps.map((step, index) => h('span', {
                key: `s${index}`,
                className: 'dsh-orc-stepChip',
                title: `${step.no}. ${step.text}`,
              }, `${step.no}. ${step.text}`)))
            : null))
    }

    const DOCK_CSS = `
.dsh-orc-node{display:flex;align-items:flex-start;gap:8px;margin:4px 0;padding:8px 12px;border-radius:10px;background:var(--dsw-alias-bg-layer-1);font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary)}
.dsh-orc-nodeIcon{flex:none;display:inline-flex;color:var(--dsw-alias-label-tertiary);padding-top:2px}
.dsh-orc-nodeBody{display:flex;flex-direction:column;gap:1px;min-width:0}
.dsh-orc-nodeLine{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.dsh-orc-nodeLine .dsh-orc-chip{font-weight:500}
.dsh-orc-nodeArrow{color:var(--dsw-alias-label-tertiary)}
.dsh-orc-nodeReason{color:var(--dsw-alias-label-primary-dimmed)}
.dsh-orc-nodeTime{margin-left:auto;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums;font-size:12px}
.dsh-orc-nodeDetail{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px}
.dsh-orc-steps{display:flex;gap:6px;flex-wrap:nowrap;overflow-x:auto;margin-top:4px;padding-bottom:2px}
.dsh-orc-stepChip{flex:none;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;border-radius:999px;padding:1px 9px;font-size:12px;line-height:18px;background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 12%,transparent);color:var(--dsw-alias-label-primary-dimmed)}
[data-orchestrator-muted][data-chat-group-part="response"]{display:none}
.dsh-orc-dock{box-sizing:border-box;width:calc(100% - var(--dsh-composer-side-clearance) - var(--dsh-composer-side-clearance) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset));margin:0 auto;display:flex;flex-direction:column;gap:6px;font-size:12px}
.dsh-orc-bar{isolation:isolate;box-sizing:border-box;width:100%;max-width:calc(var(--dsh-composer-card-max-width) - 4 * var(--dsh-composer-dock-inset));--dsw-elevation-stroke-color:var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-md);height:32px;box-shadow:var(--dsw-elevation-panel);border:0;align-items:center;gap:8px;margin:0 auto;padding:3px 6px 3px 11px;display:flex;position:relative;cursor:pointer;background:0 0;color:var(--dsw-alias-label-primary);font:inherit;text-align:left}
.dsh-orc-bar:before{z-index:-1;border-radius:inherit;background:var(--dsw-specific-menu);backdrop-filter:var(--dsw-menu-backdrop-filter);content:"";pointer-events:none;position:absolute;inset:0}
.dsh-orc-bar:hover:before{background:var(--dsw-alias-interactive-bg-hover)}
.dsh-orc-bar:focus-visible{outline:2px solid var(--dsw-alias-state-focus-border);outline-offset:2px}
.dsh-orc-glyph{flex:none;display:inline-flex;color:var(--dsw-alias-label-tertiary)}
.dsh-orc-title{flex:none;font-size:13px;font-weight:500;line-height:22px}
.dsh-orc-chip{flex:none;border-radius:999px;padding:1px 8px;font-size:11px;line-height:16px;font-weight:500}
.dsh-orc-chip[data-role="planner"]{background:color-mix(in srgb,var(--dsw-alias-state-info-primary) 14%,transparent);color:var(--dsw-alias-state-info-primary)}
.dsh-orc-chip[data-role="executor"]{background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 14%,transparent);color:var(--dsw-alias-state-success-primary)}
.dsh-orc-chip[data-role="off"]{background:color-mix(in srgb,currentColor 10%,transparent);opacity:.72}
.dsh-orc-metric{flex:none;color:var(--dsw-alias-label-primary-dimmed);font-variant-numeric:tabular-nums;line-height:20px}
.dsh-orc-metric[data-warn="1"]{color:var(--dsw-alias-state-error-primary)}
.dsh-orc-model{min-width:0;margin-left:auto;color:var(--dsw-alias-label-tertiary);text-overflow:ellipsis;white-space:nowrap;overflow:hidden;max-width:40%;line-height:20px}
.dsh-orc-switch{flex:none;color:var(--dsw-alias-label-tertiary);background:0 0;border:0;border-radius:999px;padding:1px 7px;cursor:pointer;font:inherit;font-size:11px}
.dsh-orc-switch:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary)}
.dsh-orc-chevron{flex:none;display:inline-flex;color:var(--dsw-alias-label-tertiary);transition:transform .15s ease}
.dsh-orc-chevron[data-open="1"]{transform:rotate(180deg)}
.dsh-orc-panel{box-sizing:border-box;width:100%;max-width:calc(var(--dsh-composer-card-max-width) - 4 * var(--dsh-composer-dock-inset));margin:0 auto;border-radius:var(--dsw-radius-md);background:var(--dsw-specific-menu);box-shadow:var(--dsw-elevation-panel);padding:10px 12px;display:flex;flex-direction:column;gap:10px;max-height:38vh;overflow:auto}
.dsh-orc-section{display:flex;flex-direction:column;gap:4px}
.dsh-orc-heading{color:var(--dsw-alias-label-tertiary);font-size:11px;font-weight:500;letter-spacing:.02em}
.dsh-orc-step{display:flex;gap:7px;align-items:baseline;color:var(--dsw-alias-label-primary-dimmed)}
.dsh-orc-stepNo{flex:none;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums;font-size:11px}
.dsh-orc-notes{white-space:pre-wrap;color:var(--dsw-alias-label-primary-dimmed);font-size:12px;line-height:18px}
.dsh-orc-empty{color:var(--dsw-alias-label-tertiary)}
.dsh-orc-route{display:flex;gap:8px;color:var(--dsw-alias-label-tertiary)}
.dsh-orc-routeValue{color:var(--dsw-alias-label-primary-dimmed)}
@media (prefers-reduced-motion:reduce){.dsh-orc-chevron{transition:none}}
`

    /** Inject the dock stylesheet once. */
    function ensureDockCss() {
      if (typeof document === 'undefined') return
      if (document.querySelector('style[data-dsh-orchestrator-dock]') !== null) return
      const tag = document.createElement('style')
      tag.setAttribute('data-dsh-orchestrator-dock', '')
      tag.textContent = DOCK_CSS
      document.head.appendChild(tag)
    }

    /**
     * Silence the executor's intermediate replies while its phase is running.
     *
     * The transcript is a flat row of `[data-chat-flow-kind]` wrappers. A
     * handoff row opens an executor phase and the next role row (review,
     * progress, tool-failures, off, …) closes it. Only `assistant-step` rows
     * with group part `response` are muted: reasoning and tool calls stay
     * untouched, and the final answer after the closing row stays visible.
     * Idempotent: every call clears prior marks and recomputes all ranges.
     */
    function muteExecutorReplies(container) {
      if (!container || typeof container.querySelectorAll !== 'function') return
      const handoffs = Array.from(container.querySelectorAll('.dsh-orc-node[data-kind="handoff"]'))
      const marked = Array.from(container.querySelectorAll('[data-orchestrator-muted]'))
      for (const node of marked) node.removeAttribute('data-orchestrator-muted')
      for (const handoff of handoffs) {
        const wrapper = typeof handoff.closest === 'function'
          ? handoff.closest('[data-chat-flow-kind]')
          : null
        if (!wrapper) continue
        let cursor = wrapper.nextElementSibling
        while (cursor) {
          if (typeof cursor.querySelectorAll === 'function' && cursor.querySelectorAll('.dsh-orc-node').length > 0) break
          const kind = typeof cursor.getAttribute === 'function' ? cursor.getAttribute('data-chat-flow-kind') : null
          const part = typeof cursor.getAttribute === 'function' ? cursor.getAttribute('data-chat-group-part') : null
          if (kind === 'assistant-step' && part === 'response') cursor.setAttribute('data-orchestrator-muted', '')
          cursor = cursor.nextElementSibling
        }
      }
    }

    /** Chevron glyph. */
    function chevron(open) {
      return h('span', { className: 'dsh-orc-chevron', ...(open ? { 'data-open': '1' } : {}) },
        h('svg', { width: 12, height: 12, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
          h('path', { d: 'm6 9 6 6 6-6' })))
    }

    /**
     * The conversation dock: one status line plus an expandable body.
     *
     * Renders nothing while the projection has no role, so an inactive session
     * looks untouched. The line carries the role chip, the review round, the
     * executor's step count, failures, the current route, and the switch count;
     * the body carries the plan's steps and the review notes. Role transitions
     * live in the transcript itself (see `timelineDefinition`), not in the dock.
     */
    function OrchestratorDock(props) {
      ensureDockCss()
      const t = (typeof props.t === 'function' ? props.t : (key) => key)
      const [open, setOpen] = React.useState(false)
      const raw = props.useProjection('orchestrator')
      if (!raw || raw.role === null || raw.role === undefined) return null
      const role = raw.role
      const steps = planSteps(raw.plan)
      const model = modelLabel(raw.selection)
      const switches = Number.isInteger(raw.switches) ? raw.switches : 0
      const roleKey = role === 'executor' ? 'roleExecutor' : 'rolePlanner'
      const metrics = []
      if (raw.plan !== null && raw.plan !== undefined) metrics.push({ text: t('reviewRound', { round: String(raw.reviewRound ?? 0) }) })
      if (Number.isInteger(raw.executorSteps) && raw.executorSteps > 0) metrics.push({ text: t('steps', { steps: String(raw.executorSteps) }) })
      if (Number.isInteger(raw.consecutiveFailures) && raw.consecutiveFailures > 0) metrics.push({ text: t('failures', { count: String(raw.consecutiveFailures) }), warn: true })

      return h('div', { className: 'dsh-orc-dock', 'data-orchestrator-dock': '' },
        h('button', {
          type: 'button',
          className: 'dsh-orc-bar',
          'aria-expanded': open ? 'true' : 'false',
          'aria-label': t('dockTitle'),
          onClick: () => setOpen((value) => !value),
        },
        h('span', { className: 'dsh-orc-glyph' },
          h('svg', { width: 13, height: 13, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
            h('path', { d: 'm17 2 4 4-4 4' }),
            h('path', { d: 'M3 11v-1a4 4 0 0 1 4-4h14' }),
            h('path', { d: 'm7 22-4-4 4-4' }),
            h('path', { d: 'M21 13v1a4 4 0 0 1-4 4H3' }))),
        h('span', { className: 'dsh-orc-title' }, t('dockTitle')),
        h('span', { className: 'dsh-orc-chip', 'data-role': role }, t(roleKey)),
        ...metrics.map((metric, index) => h('span', { key: `m${index}`, className: 'dsh-orc-metric', ...(metric.warn === true ? { 'data-warn': '1' } : {}) }, metric.text)),
        h('span', { className: 'dsh-orc-model' }, model),
        switches > 0
          ? h('span', {
              className: 'dsh-orc-switch',
              title: t('timeline'),
              onClick: (event) => { event.stopPropagation(); setOpen(true) },
            }, t('switches', { count: String(switches) }))
          : null,
        chevron(open)),

        open
          ? h('div', { className: 'dsh-orc-panel', 'data-orchestrator-panel': '' },
            h('div', { className: 'dsh-orc-section' },
              h('span', { className: 'dsh-orc-heading' }, t('plan')),
              steps.length === 0
                ? h('span', { className: 'dsh-orc-empty' }, t('emptyPlan'))
                : steps.map((step, index) => h('div', { key: `s${index}`, className: 'dsh-orc-step' },
                  h('span', { className: 'dsh-orc-stepNo' }, `${step.no}.`),
                  h('span', null, step.text)))),
            raw.planTruncated === true ? h('span', { className: 'dsh-orc-empty' }, t('truncated')) : null,
            raw.notes === null || raw.notes === undefined
              ? null
              : h('div', { className: 'dsh-orc-section' },
                h('span', { className: 'dsh-orc-heading' }, t('notes')),
                h('div', { className: 'dsh-orc-notes' }, raw.notes)),
            h('div', { className: 'dsh-orc-route' },
              h('span', null, t('current')),
              h('span', { className: 'dsh-orc-routeValue' }, model === '' ? t('unavailable') : model)))
          : null)
    }


    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, dictionaries), 'dsh-orchestrator: dictionaries')

      const loadCatalog = async () => {
        const remote = ctx.remote
        if (!remote || !remote.session || typeof remote.session.modelCatalog !== 'function') {
          return { ok: false, error: { message: 'modelCatalog unavailable' } }
        }
        return remote.session.modelCatalog()
      }
      catalogStore = createCatalog(loadCatalog)
      void catalogStore.refresh()

      const workspaceService = () => {
        try { return typeof ctx.get === 'function' ? ctx.get('workspaces') : undefined } catch (_lookupFailure) { return undefined }
      }
      const readWorkspaces = () => {
        const list = workspaceService()?.list
        if (!list || typeof list.getSnapshot !== 'function') return []
        const snapshot = list.getSnapshot()
        const items = snapshot && Array.isArray(snapshot.items) ? snapshot.items : []
        return items
          .map(row => ({
            path: typeof row.path === 'string' ? row.path : '',
            title: typeof row.displayTitle === 'string' && row.displayTitle !== ''
              ? row.displayTitle
              : (typeof row.title === 'string' && row.title !== '' ? row.title : ''),
          }))
          .filter(row => row.path !== '')
      }
      workspaceStore = createWorkspaceStore(readWorkspaces)
      // The workspace service may mount after this bundle: an optional
      // injection resolves whenever it does, and keeps the list fresh.
      if (typeof ctx.inject === 'function') {
        ctx.inject(['workspaces'], (scope) => {
          const list = scope.workspaces?.list
          if (!list) return
          workspaceStore.refresh()
          if (typeof list.subscribe !== 'function') return
          scope.effect(() => list.subscribe(() => { workspaceStore.refresh() }), 'dsh-orchestrator: workspace scopes')
        })
      }
      ctx.effect(() => ctx.remote.$on('llm/adapters-updated', () => { void catalogStore.refresh() }), 'dsh-orchestrator: adapter invalidations')
      ctx.effect(() => ctx.remote.$on('settings/document-updated', () => { void catalogStore.refresh() }), 'dsh-orchestrator: settings invalidations')
      ctx.effect(() => ctx.on('connection/reset', () => { void catalogStore.refresh() }), 'dsh-orchestrator: connection reset')

      // The sidebar panel reads the Host mirror through the settings service
      // instead of the Plugins page shell: the same `configForms` entry the row
      // page is handed. Resolved lazily so a deployment that never provides
      // ui-settings keeps this half alive and only the panel shows as
      // unavailable.
      const panelForm = () => {
        const forms = typeof ctx.get === 'function' ? ctx.get('configForms') : undefined
        const form = forms && typeof forms.get === 'function' ? forms.get(ENTRY_ID) : undefined
        if (!form) return undefined
        return {
          getSnapshot: () => form.getSnapshot(),
          subscribe: (listener) => form.subscribe(listener),
          mutate: (ops, revision) => form.mutate(ops, revision),
        }
      }

      ctx.effect(() => ctx.slots.inject('plugins.row.config', () => ctx.slots.register({
        name: 'plugins.row.config',
        key: ROW_KEY,
        locale: NS,
      }, RowConfigPage)), 'dsh-orchestrator: row configuration page')

      // The central page behind the sidebar entry. Registered as its own main
      // key, so selecting it never binds a Session and leaving it returns to
      // the conversation untouched.
      ctx.effect(() => ctx.slots.inject('main', function* () {
        yield ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
          locale: NS,
          inject: () => ({ orchestratorForm: panelForm() }),
        }, OrchestratorPanel)
      }), 'dsh-orchestrator: settings panel')

      // One id, two seats: the panel list draws the label and owns selection,
      // this half owns the glyph and the page.
      ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 20,
        label: () => ctx.locale.bind(NS)('panelLabel'),
        locale: NS,
      }, OrchestratorPanelIcon)), 'dsh-orchestrator: sidebar entry')

      // Role transitions as transcript rows. The engine matches the plugin
      // records by type, so each switch keeps its log position across reloads.
      // Inject the stylesheet even when the dock is inactive: old sessions can
      // still replay switch rows after `/orchestrator off`.
      ensureDockCss()
      if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
        const observer = new MutationObserver((records) => {
          // Streaming chunks mutate text nodes every frame; only a structural
          // change can open or close an executor phase or add a reply row.
          const structural = records.some((record) => {
            for (const node of Array.from(record.addedNodes)) {
              if (node && typeof node === 'object' && typeof node.querySelectorAll === 'function'
                && (node.querySelectorAll('.flowItem, .dsh-orc-node').length > 0
                  || (typeof node.matches === 'function' && node.matches('.flowItem, .dsh-orc-node')))) return true
            }
            for (const node of Array.from(record.removedNodes)) {
              if (node && typeof node === 'object' && typeof node.querySelectorAll === 'function'
                && (node.querySelectorAll('.flowItem, .dsh-orc-node').length > 0
                  || (typeof node.matches === 'function' && node.matches('.flowItem, .dsh-orc-node')))) return true
            }
            return false
          })
          if (structural) muteExecutorReplies(document.body)
        })
        ctx.effect(() => {
          observer.observe(document.body, { childList: true, subtree: true })
          return () => observer.disconnect()
        }, 'dsh-orchestrator: mute executor replies')
      }
      const conversation = ctx.uiConversation
      if (conversation && conversation.events && typeof conversation.events.register === 'function') {
        ctx.effect(() => ctx.uiConversation.events.register(timelineDefinition), 'dsh-orchestrator: timeline nodes')
        ctx.effect(() => ctx.slots.inject('conversation.chat.node', () => ctx.slots.register({
          name: 'conversation.chat.node',
          key: 'orchestrator-role',
          locale: NS,
        }, RoleSwitchRow)), 'dsh-orchestrator: transcript role rows')
      }

      // The conversation dock: one status line + an expandable body. Renders
      // nothing unless the session projects a role, so inactive sessions are
      // untouched; the dock belongs to the conversation scope, not this panel.
      ctx.effect(() => ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
        name: 'conversation.input.dock',
        id: 'orchestrator',
        order: 15,
        locale: NS,
      }, OrchestratorDock)), 'dsh-orchestrator: orchestrator dock')
    }

    return {
      inject: ['slots', 'locale', 'remote', 'remote.session', 'uiConversation'],
      apply,
      __test: {
        NS, ROW_KEY, VIRTUAL, ROLE_RECORD, LIMITS, DOCK_CSS, dictionaries, normalize, routeText, sameRoute, routeReady, validate, diffOps, planSteps, stepChips, muteExecutorReplies, modelLabel, REASON_KEYS, clockOf, timelineDefinition,
        effortIds, modelOf, createCatalog, scopedOf, overridesOf, applied, workspaceOps, leafAt, LEAF_PATHS, GLOBAL_SCOPE,
      },
    }
  },
})
