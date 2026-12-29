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
    const { useEffect, useMemo, useRef, useState } = React
    const useSyncExternalStore = typeof React.useSyncExternalStore === 'function' ? React.useSyncExternalStore : null
    let MarkdownText = null
    let Switch = null
    let createPortal = null
    try {
      const reactDom = require('react-dom')
      if (reactDom && typeof reactDom.createPortal === 'function') createPortal = reactDom.createPortal
    } catch (_missingReactDom) { /* unit tests run without react-dom */ }
    try {
      const uiPrimitives = require('@deepseek-ai/dsh-client-ui-primitives')
      if (uiPrimitives && typeof uiPrimitives.MarkdownText === 'function' || (uiPrimitives && typeof uiPrimitives.MarkdownText === 'object' && uiPrimitives.MarkdownText !== null)) {
        MarkdownText = uiPrimitives.MarkdownText
      }
      if (uiPrimitives && typeof uiPrimitives.Switch === 'function') {
        Switch = uiPrimitives.Switch
      }
    } catch (_missingPrimitives) { /* unit tests run without web-frontend primitives */ }

    /** Locale namespace owned by this plugin (registered below). */
    const NS = 'dshOrchestrator'
    /** Loader entry id this bundle mounts; the Plugins pages and the sidebar panel both address it. */
    const ENTRY_ID = 'dsh-orchestrator'
    /** Upstream Timeline config form id (matches `@deepseek-ai/dsh-timeline`). */
    const TIMELINE_CONFIG_ID = 'timeline-experimental'
    /** Viewport query matching dsh-timeline's wide-screen auto-open guard. */
    const SIDEBAR_AUTO_OPEN_QUERY = '(width > 768px)'
    /** Main-panel key and sidebar entry id: one id, so the row opens the panel the sidebar names. */
    const PANEL_ID = 'orchestrator'
    /** Key the Plugins page dispatches for this bundle's row (see cordis.patch.yml). */
    const ROW_KEY = '@aiwayds/dsh-orchestrator#dsh-orchestrator'
    /** Key the Plugin Detail Settings tab dispatches for this bundle (`plugins.bundle.config`). */
    const BUNDLE_KEY = '@aiwayds/dsh-orchestrator'
    /** The plugin's own virtual route; a role must never point at it. */
    const VIRTUAL = 'dsh-orchestrator'
    /** Scope sentinel for the global layer; workspace scopes are absolute paths. */
    const GLOBAL_SCOPE = '__global__'
    /** Browser-local memory of the last scope this user edited. */
    const SCOPE_KEY = 'dsh.orchestrator.scope'
    /** Browser-local memory of phase-card collapsible section preferences. */
    const CARD_FOLD_KEY = 'dsh.orchestrator.cardFolds'
    const CARD_FOLD_KEYS = new Set([
      'executorReport',
      'thinkRow',
      'thoughts',
      'plannerTodos',
      'handoffPlan',
      'handoffFullPlan',
      'handoffNotes',
    ])
    /** Record type written by the host half on every role change. */
    const ROLE_RECORD = 'plugin:dsh-orchestrator/role'
    /** Record type written by the host half when sealing an open direct-answer phase card. */
    const PHASE_RECORD = 'plugin:dsh-orchestrator/phase'
    /** Max collapsed rows listed in the panel, and their text budget. */
    const MUTED_LIMIT = 50
    const MUTED_CHARS = 160

    /** Host clamps the same values in the loop; these are the documented bounds. */
    const LIMITS = {
      executorStepCap: { min: 0, max: 500, fallback: 0, label: 'stepCapShort' },
      toolFailThreshold: { min: 1, max: 20, fallback: 2, label: 'failShort' },
      maxReviewRounds: { min: 1, max: 20, fallback: 10, label: 'roundsShort' },
      maxParallelTasks: { min: 1, max: 8, fallback: 3, label: 'maxParallelShort' },
      taskTimeoutMs: { min: 0, max: 3600000, fallback: 1200000, label: 'taskTimeoutShort' },
      // `decisionReviewThreshold` is deliberately absent: it is a 0-1 ratio, not
      // an integer, so it gets its own input and its own check.
      decisionTimeoutMs: { min: 100, max: 60000, fallback: 3000, label: 'decisionTimeoutShort' },
      decisionLogRetentionDays: { min: 1, max: 30, fallback: 7, label: 'decisionRetentionShort' },
    }
    const ROLES = ['planner', 'executor']
    /**
     * The decision backends the page may offer. `zen` is declared on the host
     * but reserved (resolving it throws), so it is deliberately absent here.
     */
    const DECISION_BACKENDS = ['native', 'go']
    /** Every decision-layer key the page owns; one list so diffOps cannot drift. */
    const DECISION_KEYS = [
      'decisionEnabled', 'decisionClassify', 'decisionReview', 'decisionGoal',
      'decisionBackend', 'decisionModel', 'decisionTimeoutMs',
      'decisionReviewMode', 'decisionReviewThreshold', 'decisionLogRetentionDays',
    ]
    const ROUTE_FIELDS = ['provider', 'model', 'effort']
    /** The one shape every named combo must satisfy (default route keeps its own name). */
    const COMBO_NAME_RE = /^[a-z0-9][a-z0-9-]{0,31}$/

    const dictionaries = {
      zh: {
        panelLabel: 'Orchestrator',
        panelTitle: 'Orchestrator',
        panelDesc: '改动自动保存，立即生效，无需重启。',
        summaryUnconfigured: '未配置 planner / executor',
        intro: '规划用强模型、执行用便宜模型；角色随步骤自动切换，模型徽章始终显示 Orchestrator。',
        plannerTitle: 'Planner（规划 + 复核）',
        plannerDesc: '写工具被拒：只探索、写计划，再用 orchestrator_handoff 交接。',
        executorTitle: 'Executor（执行计划）',
        executorDesc: '照计划干活，完成后交回 planner 复核。',
        combosTitle: '组合（多套 planner / executor）',
        comboDefault: 'orchestrator（默认）',
        comboNew: '新建组合',
        comboNewPlaceholder: '组合名（如 glm）',
        comboDelete: '删除组合',
        comboDeleteAria: '删除组合 {name}',
        comboDeleteConfirm: '删除组合 orchestrator-{name}？该组合的 planner / executor 设置会一并删除。',
        comboDeleteYes: '删除',
        cancel: '取消',
        comboScopeHint: '组合只在全局作用域编辑；工作区覆盖仅作用于默认组合。',
        comboCurrent: '当前组合',
        errComboName: '组合名需用小写字母、数字或连字符（1–32 位），且不能是 orchestrator。',
        errComboExists: '这个组合名已存在。',
        provider: 'Provider',
        model: '模型',
        effort: 'Reasoning effort',
        effortDefault: '模型默认',
        notConfigured: '（未配置）',
        pickProvider: '选择 provider…',
        pickModel: '选择模型…',
        unavailableOption: '（当前值，目录中不可见）',
        catalogLoading: '正在读取模型目录…',
        catalogError: '模型目录读取失败；已有路由仍可配置。',
        manualModel: '模型 id（该 provider 没有可列出的模型）',
        limitsTitle: '循环阈值',
        quotaTitle: '显示模型额度',
        quotaHintOn: '开：dock 上 max 右侧显示当前模型的套餐用量（opencode go / zai / minimax）。',
        quotaHintOff: '关：不显示额度，也不会向 provider 发起用量查询。',
        quotaScopeOnly: '（仅全局作用域可改）',
        enabledTitle: '启用 Orchestrator',
        enabledHintOn: '开：模型选择器提供 Orchestrator，也可用 /orchestrator on 进入循环。',
        enabledHintOff: '关：不提供 Orchestrator 路由，/orchestrator 命令也会报错。',
        stepCapLabel: '每 N 个 executor 步做一次 progress review',
        stepCapShort: 'progress review 间隔',
        stepCapHint: '0–500，默认 0（关闭定时步数打断，仅靠连续失败与 Executor 主动汇报回切，更利于保留缓存；建议 0 或 50–100）',
        failLabel: '连续 N 次工具失败后回到 planner',
        failShort: '失败阈值',
        failHint: '1–20，默认 2',
        roundsLabel: 'plan 最多 send-back 轮数',
        roundsShort: '复核轮数',
        roundsHint: '1–20，默认 10',
        askStyleTitle: '决策风格（需要用户拍板的类别）',
        askStyleHint: '留空 = 未配置：首次会话询问一次并记录；none = 全部由 agent 自行决策；否则勾选类别或填写自定义类别（逗号/顿号分隔）。工作区留空表示继承全局。',
        askStyleMode: '模式',
        askStyleUnset: '未配置（首次询问并记录）',
        askStyleInherit: '继承全局',
        askStyleNone: '全由 agent 决策（不问用户）',
        askStyleCustom: '指定类别',
        askStyleCategories: '需要用户确认的类别',
        askStyleTech: '技术问题',
        askStyleSecurity: '安全问题',
        askStyleScope: '需求变化',
        askStyleCustomLabel: '自定义类别',
        askStyleCustomPlaceholder: '例如：发布节奏、数据迁移',
        plannerExtraToolsTitle: 'Planner 额外允许的工具',
        plannerExtraToolsHint: '在内置只读白名单之外，额外放行给 planner 调用的工具名（逗号、空格或换行分隔，大小写敏感）。仅建议添加只读或上下文管理工具（如 compress, decompress, search_context, acp_status）；安全责任由配置者承担，请勿随意添加执行命令或写文件类工具。输入时会按当前部署的真实工具名给出候选；「近期调用过」统计自当前打开的会话（任意角色）。',
        plannerExtraToolsLabel: '额外工具名列表',
        plannerExtraToolsPlaceholder: '例如：compress, decompress, search_context, acp_status',
        plannerExtraToolsInherited: '当前继承全局配置（修改后仅覆盖此工作区；留空可显式清空此工作区的额外工具）。',
        plannerExtraToolsOverridden: '当前工作区已覆盖全局配置。',
        plannerExtraToolsReset: '恢复继承全局',
        plannerExtraToolsWarnDangerous: '注意：{tools} 属于高风险执行/写入/调度类工具，放行后 planner 可绕过规划/执行角色边界，请确认这是你的预期。',
        toolsCatalogLoading: '正在读取工具清单…',
        toolsCatalogDegraded: '未读到实时工具清单，候选来自内置名单，第三方插件工具可能缺失。',
        toolsCatalogPtc: 'PTC 工具注册表模式下实时清单不可用，候选来自内置名单。',
        toolsCatalogFailed: '工具候选不可用（仍可手动输入）。',
        toolsCatalogBuiltinDesc: '内置 planner 白名单已包含，无需添加',
        toolsCatalogDeniedDesc: '内置名单：高风险工具（planner 默认拒绝）',
        toolsBadgeBuiltin: '内置',
        toolsBadgeUsed: '近期调用过',
        toolsBadgeDenied: '高风险',
        toolsBadgeAdded: '已添加',
        toolsSuggestEmpty: '没有匹配的工具名（仍可手动输入）',
        toolsSuggestDidYouMean: '你是不是想要：{name}？',
        toolsSuggestAriaLabel: '工具名候选',
        errExtraToolName: '工具名 "{name}" 格式无效（仅允许字母/数字开头，包含字母、数字、_ . : / -，长度 1–128）。',
        autosaveInvalid: '有字段无效，未写入。',
        saveSaving: '保存中…',
        saveSaved: '已保存',
        retry: '重试',
        refused: 'Host 拒绝了这次写入（配置可能已在别处修改），请重试。',
        failed: '写入失败：{error}',
        unavailable: '该 Host 没有暴露这个插件的可写配置。',
        loading: '正在读取配置…',
        readOnly: '当前 profile 不可写；只能查看。',
        currentTitle: '当前生效',
        currentOff: '未启用',
        errRoutes: '启用前需要 planner 和 executor 各自的 provider 与模型。',
        errSelf: 'provider 不能是插件自己的虚拟路由 dsh-orchestrator。',
        errSame: 'planner 与 executor 是同一个模型 + 同一个 effort，Orchestrator 不会激活。',
        errRange: '需要 {min}–{max} 之间的整数。',
        scopeTitle: '配置作用域',
        scopeGlobal: '全局（所有工作区）',
        scopeHint: '默认按工作区独立配置：同一插件在不同目录可以有各自的 planner / executor；关闭后共用全局配置。',
        workspaceScopedTitle: '按工作区独立保存',
        workspaceScopedOn: '开：改动写入当前工作区，其他工作区不受影响。',
        workspaceScopedOff: '关：所有工作区共用下面的全局配置，已保存的工作区配置保留但不生效。',
        showInSidebarTitle: '显示在左侧导航栏',
        showInSidebarHintOn: '开：左侧导航栏显示 Orchestrator 快捷入口。',
        showInSidebarHintOff: '关：隐藏左侧导航栏入口；仍可在插件详情的「设置」中打开并重新开启。',
        showInSidebarScopeOnly: '（仅全局作用域可改）',
        timelineReportStyleTitle: 'Timeline 报告去 AI 味语言优化',
        timelineReportStyleHintOn: '开：timeline-report 路由到 Planner，并附加精炼的 unslop / 说人话单行 JSON 约束。',
        timelineReportStyleHintOff: '关：仅使用 dsh-timeline 自带的报告提示词。',
        timelineAutoOpenSidebarTitle: '自动弹出 Timeline 右侧栏',
        timelineAutoOpenSidebarHintOn: '开：使用 Orchestrator 且首次创建 Timeline 任务树时，自动弹出右侧 Timeline 面板（仅宽屏）。不影响未使用 Orchestrator 的会话。',
        timelineAutoOpenSidebarHintOff: '关（默认）：使用 Orchestrator 时不自动弹出右侧 Timeline 面板（阶段卡片与 Dock 已内嵌进度树；仍可随时手动点击「打开 Timeline ↗」或运行 /timeline）。不影响未使用 Orchestrator 的会话。',
        timelineAutoOpenSidebarScopeOnly: '（仅全局作用域可改）',
        timelineNoticeOffTitle: '⚠ 想用 Timeline 任务树替代旧版 Todo？需先在宿主手动开启',
        timelineNoticeOffPill: '当前：旧版 Todo 模式',
        timelineNoticeOffDesc: '官方实验性插件 @deepseek-ai/dsh-timeline 默认关闭。dsh-orchestrator 不会替你强开，避免无提示改变已有 Todo 工作流。开启后自动切换为 Timeline 任务树（Web / dsh-opentui / dsh-tui-pi 卡片内嵌进度树、Dock 与 Inspector 同步支持）。',
        timelineNoticeOffFoot: '无需修改 Orchestrator 配置，自动生效；关闭 Timeline 后自动回退为 Todo。使用 Orchestrator 时右侧栏默认不自动弹出，可在上方「自动弹出 Timeline 右侧栏」切换。',
        timelineNoticeOnTitle: '✓ 已检测到宿主开启 Timeline · 正在使用 Timeline 任务树模式',
        timelineNoticeOnPill: '当前：Timeline 已激活',
        timelineNoticeOnDesc: 'Planner 与 Executor 已共享 Timeline 任务树（替代旧版 todo_write），Web、dsh-opentui、dsh-tui-pi 均会在阶段卡片内嵌渲染树状进度。',
        timelineNoticeOnFoot: '默认 dsh-timeline 会屏蔽 todo_write（allowTodo: false），无需重复维护两套清单。',
        timelineNoticePathWebLabel: 'Web / Desktop：',
        timelineNoticePathWebSteps: 'Plugins → More → Timeline → 开启',
        timelineNoticePathTuiLabel: 'TUI（opentui / tui-pi）：',
        timelineNoticePathTuiSteps: '/plugins → 启用 Timeline',
        timelineNoticePathSidebarLabel: '右侧栏自动弹出（Orchestrator）：',
        timelineNoticePathSidebarSteps: '默认关闭 · 可在上方「自动弹出 Timeline 右侧栏」开启',
        timelineNoticePathFallbackLabel: '想回退到 Todo：',
        timelineNoticePathFallbackSteps: 'Plugins → Timeline → 关闭',
        noWorkspaces: '还没有已注册的工作区：先在左侧添加工作区，或先在全局作用域配置。',
        workspaceOnlyHint: '这一层只写与全局不同的值；改回与全局一致会自动继承全局。',
        workspaceFallback: '（工作区）',
        scopeWarning: '正在编辑工作区 {path} 的专属配置：模型额度与决策层是全局配置，需切回「全局」才能修改。',
        scopeBack: '切回全局',
        versionLatest: '已是最新',
        versionUpdate: '有新版本 {latest}',
        upgrade: '升级',
        upgrading: '升级中…',
        upgradeConfirm: '升级到 {version}？',
        versionUpgraded: '已升级到 {version}，重启应用后生效',
        versionApplied: '已升级到 {version}，已生效',
        upgradeFailed: '升级失败',
        dockTitle: 'Orchestrator',
        rolePlanner: '规划',
        roleExecutor: '执行',
        reviewRound: '复核 {round}',
        steps: '执行 {steps} 步',
        failures: '失败 {count}',
        commands: '命令 {count}',
        thinkBlocks: '思考块 {count}',
        cardSteps: '执行 {steps} 步',
        cardCommands: '命令 {count}',
        cardFailures: '失败 {count}',
        cardThinkBlocks: '思考块 {count}',
        actThink: '思考块',
        actTool: '命令',
        thinkLabel: '思考',
        thoughtLabel: '思考',
        thoughtRoundsLabel: '每轮思考 ({count})',
        thinkExpand: '展开思考（最多 12 行）',
        thinkCollapse: '收起思考',
        activityTitle: '本次输入以来',
        activityTotal: '命令 {commands} · 失败 {failures} · 思考块 {blocks}',
        activityByTool: '按工具',
        activityEmpty: '本次输入后还没有工具调用',
        activityMutedTitle: '已收起的内容',
        activityMutedEmpty: '没有收起任何内容',
        activityMutedMore: '还有 {count} 条未显示',
        consecutive: '连续失败 {count}',
        switches: '{count} 次切换',
        plan: '计划',
        notes: '复核备注',
        timeline: '时间线',
        statusPlanning: '规划/审计中',
        statusReviewing: '复核中',
        statusExecuting: '执行中',
        statusDone: '已完成',
        statusAnswering: '回答中',
        answerLabel: '回答',
        answerLiveLabel: '回答中',
        internalReportLabel: '内部执行报告',
        internalReportExpand: '展开报告',
        current: '当前模型',
        emptyPlan: '还没有计划',
        emptyTimeline: '还没有角色切换',
        truncated: '（计划超出长度限制，尾部已截断）',
        doneTitle: '已完成',
        doneFallbackSummary: '本轮编排已完成。',
        reasonActivate: '激活',
        reasonOff: '关闭',
        reasonHandoff: '交接给执行',
        reasonReview: '复核 executor',
        reasonProgress: '进度复核',
        reasonFailures: '连续失败',
        reasonUser: '新消息',
        reasonModel: '手动切换模型',
        reasonDone: '已完成总结',
        reasonDirect: '直接回答',
        badgePlanner: 'Planner',
        badgeExecutor: 'Executor',
        badgeFinal: '最终回复',
        cardTodoTitle: 'Planner 分配计划（Todo）',
        cardPlannerTodoTitle: '规划清单（Todo）',
        cardReviewTodoTitle: '复核清单（Todo）',
        cardPlannerTodoCollapsed: '规划清单 · {done}/{total} 已完成',
        cardReviewTodoCollapsed: '复核清单 · {done}/{total} 已完成',
        cardTodoProgress: '{done}/{total} 已完成',
        handoffPlanLabel: '交接输出 · Plan',
        handoffNotesLabel: '复核打回意见（Notes）',
        handoffFullPlanLabel: '完整计划（Plan）',
        handoffStepsCount: '{count} 步',
        dockPlanTodoProgress: '规划 {done}/{total}',
        todoDone: '已完成',
        todoLive: '进行中',
        todoPending: '待处理',
        timelineOpenSidebar: '打开 Timeline ↗',
        timelinePaused: '已暂停',
        timelineBlocked: '已阻塞',
        timelineRetired: '已移除',
        timelinePausedCount: '{count} 暂停',
        timelineBlockedCount: '{count} 阻塞',
        dockTimelineProgress: 'Timeline {pct}% · {done}/{total}',
        toolRunning: '运行中…',
        toolDone: '已完成',
        toolFailed: '失败',
        askTitlePending: 'ask_user_question · 等待用户选择',
        askTitleDone: 'ask_user_question · 已确认 {count} 项',
        askPending: '待用户选择…',
        askCancelled: '已跳过/取消',
        replyLabel: 'LLM 回复',
        replyRound: 'Round {round}',
        replyLiveLabel: '回复中',
        replyExpand: '点击展开',
        replyCollapse: '收起',
        cardCopy: '复制',
        cardCopied: '已复制',
        cardCopyFailed: '复制失败',
        cardBranch: '新会话分支',
        cardBranchLive: '当前阶段尚未结束，暂不能分支',
        cardCopyTitle: '复制这张卡片的回答与内部报告（Markdown）',
        cardBranchTitle: '以这张卡片结束处为界，创建一个新会话并切换过去',
        cardInspect: '详情',
        cardInspectReplies: '详情 · {count} 条回复',
        cardInspectPlan: '查看交接计划',
        dockInspect: '详情',
        dockInspectCount: '详情 · {count}',
        inspectorTitle: 'Orchestrator 详情',
        inspectorClose: '关闭',
        inspectorTabPlan: 'Plan 计划',
        inspectorTabReplies: 'Replies 阶段回复',
        inspectorTabActivity: 'Activity 时间线',
        inspectorFilterAll: '全部',
        inspectorFilterPlanner: '仅 Planner',
        inspectorFilterExecutor: '仅 Executor',
        inspectorExpandAll: '全部展开',
        inspectorCollapseAll: '全部折叠',
        inspectorEmptyReplies: '暂无阶段回复',
        inspectorPhaseNoReplies: '本阶段无正文回复',
        inspectorLiveTag: '进行中',
        inspectorFinalSummary: '最终总结',
        finalStatus: '本轮编排已完成',
        finalDirectStatus: '直接回复',
        finalSummaryMeta: '全流程汇总：{summary}',
        mdCopy: '复制',
        mdCopied: '已复制',
        mdCode: '代码',
        mdWrap: '自动换行',
        mdUnwrap: '取消换行',
        mdFootnotes: '脚注',
        dockRolePlan: 'Plan',
        dockRoleExecutor: 'Executor',
        dockRunning: '运行中',
        dockIdle: '空闲',
        dockDone: '已完成',
        dockTaskProgress: '任务 {done}/{total}',
        dockPlanPending: '待规划',
        dockPlanPlanning: '规划中',
        dockPlanReady: '已规划',
        dockPlanReviewing: '复核中',
        dockTotalTools: '工具 {count}',
        dockTotalSteps: '{steps} 步',
        dockThinkDefault: '默认',
        dockSessionActivityTitle: '当前会话汇总',
        dockSessionActivityTotal: '工具 {commands} · 失败 {failures} · 步骤 {steps} · 思考块 {blocks}',
        quotaTip: '{win} 窗口剩余 {remaining}% · {reset}后重置',
        quotaTipNoReset: '{win} 窗口剩余 {remaining}%',
        quotaTipStale: '上次刷新失败，显示缓存值',
        quotaWinWeek: '周',
        quotaWinMonth: '月',
        tabLoop: '循环',
        tabDecision: '决策层',
        tabModels: '模型',
        tabTools: '工具与偏好',
        tabsLabel: '配置页签',
        decisionIntro: '决策模型（Jev / Gemini Decisions）在循环的关键点给出快速判断；每处独立开关，默认全关，失败时自动回退到原有路径。',
        decisionScopeOnly: '决策层是全局配置，工作区作用域下不可编辑。',
        decisionEnabledTitle: '启用决策层',
        decisionEnabledHint: '总开关；关闭时零决策调用。所有调用点仅在本会话开启 orchestrator（模型为 orchestrator 路由）时生效。',
        decisionSitesTitle: '调用点',
        decisionSitesHint: '每个调用点单独开关，可以只开一个来观察效果。',
        decisionClassifyTitle: '输入分类',
        decisionClassifyHint: '判断用户这一轮是需求、变更、状态询问还是取消，作为 planner 分类的输入；仅在本会话开启 orchestrator（模型为 orchestrator 路由）时生效。',
        decisionReviewTitle: '审核判定',
        decisionReviewHint: '在 planner 复核前预筛 executor 的报告（接受 / 打回 / 需要用户）。',
        decisionGoalTitle: 'goal 判定',
        decisionGoalHint: '首轮建议这个任务是否需要 session goal；仅在本会话开启 orchestrator（模型为 orchestrator 路由）时生效。',
        decisionBackendTitle: '后端',
        decisionBackendLabel: '决策后端',
        decisionBackendHint: 'native 是 TypeSafe 官方直连；go 走 OpenCode Go 网关（含 Jev 与 Gemini Decisions）。',
        decisionBackendNative: 'native（TypeSafe 官方）',
        decisionBackendGo: 'go（OpenCode Go）',
        decisionModelLabel: '模型 id',
        decisionModelHint: '钉死版本号；留空则用该后端的默认模型。',
        decisionModelPlaceholder: '留空 = 后端默认',
        decisionTimeoutLabel: '单次超时（毫秒）',
        decisionTimeoutHint: '一次决策调用的总预算；超时按失败处理，循环继续。',
        decisionTimeoutShort: '决策超时',
        decisionRetentionLabel: '埋点保留天数',
        decisionRetentionHint: '本机决策记录保留 1–30 天，默认 7 天；只存标签、置信度和耗时，不存消息原文。',
        decisionRetentionShort: '保留天数',
        decisionStatsTitle: '决策埋点统计',
        decisionStatsHint: '统计来自本机 decisions.jsonl；calls = 调用次数，p50/p95 = 单次耗时分位数，一致率只算已比对事件。',
        decisionStatsEmpty: '暂无数据',
        decisionStatsDisabled: '决策层未开启',
        decisionStatsFailed: '决策统计读取失败。',
        decisionStatsSite: '调用点',
        decisionStatsCalls: '次数',
        decisionStatsP50: 'p50',
        decisionStatsP95: 'p95',
        decisionStatsAgreed: '一致率',
        decisionReviewTitle2: '审核',
        decisionReviewModeLabel: '审核模式',
        decisionReviewModeHint: 'hint 只把判断注入提示词，planner 仍自己决定；gate 在置信度够高时直接结束本轮审核。',
        decisionReviewModeHintOption: 'hint（仅提示）',
        decisionReviewModeGateOption: 'gate（可跳过复核）',
        decisionThresholdLabel: 'gate 置信度阈值',
        decisionThresholdHint: '0–1；只有置信度达到阈值且判定为接受时才跳过复核。',
        errThreshold: '必须是 0 到 1 之间的小数',
        'toggle.label': '启用 Orchestrator',
        'toggle.description': 'planner → executor → review 循环；模型行会变为 Orchestrator。',
        'toggle.failed': '开启失败：{message}',
        'toggle.restoreMissing': '回滚目标已不在可用模型中，请手动选择模型',
        parallelSectionTitle: '并行执行（DAG 规划 + 子代理并发）',
        parallelTitle: '启用并行执行',
        parallelHintOn: '开：Planner 在任务可并行时拆出 DAG 依赖图，Executor 用隔离写入范围并发调度子代理。',
        parallelHintOff: '关：一律按原有单 Executor 串行逐步执行。',
        maxParallelLabel: '最大并发子代理数',
        maxParallelShort: '最大并发数',
        maxParallelHint: '1–8，默认 3（过高可能触发上游速率限制）',
        taskTimeoutLabel: '单子任务超时（毫秒）',
        taskTimeoutShort: '子任务超时',
        taskTimeoutHint: '0（不限时）或 30000–3600000，默认 1200000（20 分钟；超时后发消息通知平滑停止，5 分钟未结束再强制停止）',
        errTaskTimeout: '需要 0 或 30000–3600000 之间的整数',
        failurePolicyLabel: '兄弟任务失败策略',
        failurePolicyHint: 'continue 会跑完无关兄弟任务保留进度；fail-fast 会立即取消在跑的兄弟任务。',
        failurePolicyContinue: 'continue（仅阻塞下游，保留兄弟进度）',
        failurePolicyFailFast: 'fail-fast（立即取消兄弟任务）',
        cardTaskTitle: '并行任务图（Tasks）',
        cardTaskProgress: '{done}/{total} 已完成',
        cardTaskRunning: '{count} 并行',
        cardTaskFailed: '{count} 失败',
        taskPending: '待执行',
        taskRunning: '执行中',
        taskCompleted: '已完成',
        taskFailed: '失败',
        taskBlocked: '已阻塞',
        taskCancelled: '已取消',
        taskInlineBadge: '主会话',
        taskBlockedBy: '受 {id} 阻塞',
        taskSessionChip: '子会话 {id}',
        dockTaskParallel: '任务 {done}/{total} · {running} 并行',
        dockTaskFailed: '任务 {done}/{total} · {failed} 失败',
      },
      en: {
        panelLabel: 'Orchestrator',
        panelTitle: 'Orchestrator',
        panelDesc: 'Changes save automatically and apply at once; no restart needed.',
        summaryUnconfigured: 'planner / executor not configured',
        intro: 'Plan with the strong model, execute with the cheap one. Roles switch per step while the badge stays Orchestrator.',
        plannerTitle: 'Planner (plan + review)',
        plannerDesc: 'Write tools are denied: explore, write the plan, hand off with orchestrator_handoff.',
        executorTitle: 'Executor (carries out the plan)',
        executorDesc: 'Does the work, then hands back to the planner for review.',
        combosTitle: 'Combinations (planner / executor pairs)',
        comboDefault: 'orchestrator (default)',
        comboNew: 'New combination',
        comboNewPlaceholder: 'Name (e.g. glm)',
        comboDelete: 'Delete combination',
        comboDeleteAria: 'Delete combination {name}',
        comboDeleteConfirm: 'Delete the combination orchestrator-{name}? Its planner / executor settings are removed too.',
        comboDeleteYes: 'Delete',
        cancel: 'Cancel',
        comboScopeHint: 'Combinations are edited in the global scope only; workspace overrides affect the default combination.',
        comboCurrent: 'Combo',
        errComboName: 'Use 1–32 lowercase letters, digits or hyphens; "orchestrator" is reserved.',
        errComboExists: 'That combination name already exists.',
        provider: 'Provider',
        model: 'Model',
        effort: 'Reasoning effort',
        effortDefault: 'Model default',
        notConfigured: '(not configured)',
        pickProvider: 'Choose a provider…',
        pickModel: 'Choose a model…',
        unavailableOption: '(current value, not in catalog)',
        catalogLoading: 'Reading the model catalog…',
        catalogError: 'The model catalog failed to load; existing routes can still be configured.',
        manualModel: 'Model id (this provider lists no models)',
        limitsTitle: 'Loop limits',
        quotaTitle: 'Show model quota',
        quotaHintOn: 'On: the dock next to max shows the current model\'s plan usage (opencode go / zai / minimax).',
        quotaHintOff: 'Off: no quota chip, and no usage requests to providers.',
        quotaScopeOnly: '(global scope only)',
        enabledTitle: 'Enable Orchestrator',
        enabledHintOn: 'On: the picker offers Orchestrator, and /orchestrator on enters the loop.',
        enabledHintOff: 'Off: the Orchestrator route is hidden and /orchestrator reports an error.',
        stepCapLabel: 'Progress review every N executor steps',
        stepCapShort: 'progress review interval',
        stepCapHint: '0–500, default 0 (off — only consecutive failures & executor completion return to planner, preserving prompt cache; recommended: 0 or 50–100)',
        failLabel: 'Return to the planner after N consecutive tool failures',
        failShort: 'failure threshold',
        failHint: '1–20, default 2',
        roundsLabel: 'Maximum plan send-backs',
        roundsShort: 'review rounds',
        roundsHint: '1–20, default 10',
        askStyleTitle: 'Decision style (categories needing your sign-off)',
        askStyleHint: 'Empty = not configured: ask once on the first session and save it; none = decide everything without asking; otherwise tick categories or type custom ones (comma-separated). An empty workspace value inherits the global one.',
        askStyleMode: 'Mode',
        askStyleUnset: 'Not configured (ask once and save)',
        askStyleInherit: 'Inherit global',
        askStyleNone: 'Let the agent decide (never ask)',
        askStyleCustom: 'Specific categories',
        askStyleCategories: 'Categories needing sign-off',
        askStyleTech: 'Technical',
        askStyleSecurity: 'Security',
        askStyleScope: 'Scope changes',
        askStyleCustomLabel: 'Custom categories',
        askStyleCustomPlaceholder: 'e.g. release cadence, data migration',
        plannerExtraToolsTitle: 'Extra planner-allowed tools',
        plannerExtraToolsHint: 'Additional tool names allowed for the planner beyond the built-in allowlist (comma-, space-, or newline-separated, case-sensitive). Intended for read-only or context-management tools (e.g. compress, decompress, search_context, acp_status). Security is your responsibility — avoid shell, file-write, or agent-dispatch tools. As you type, suggestions come from the tools actually deployed here; “used recently” counts calls in currently open sessions (any role).',
        plannerExtraToolsLabel: 'Extra tool names',
        plannerExtraToolsPlaceholder: 'e.g. compress, decompress, search_context, acp_status',
        plannerExtraToolsInherited: 'Inheriting the global list (editing overrides this workspace only; clearing to empty explicitly disables global extras here).',
        plannerExtraToolsOverridden: 'Overridden for this workspace.',
        plannerExtraToolsReset: 'Inherit global',
        plannerExtraToolsWarnDangerous: 'Warning: {tools} are high-risk execution, write, or dispatch tools. Allowing them lets the planner bypass the planner/executor boundary.',
        toolsCatalogLoading: 'Loading tool catalog…',
        toolsCatalogDegraded: 'Live tool list unavailable; candidates come from the built-in list and may miss third-party plugin tools.',
        toolsCatalogPtc: 'The PTC tool registry hides real tool names; candidates come from the built-in list.',
        toolsCatalogFailed: 'Tool suggestions unavailable (you can still type names).',
        toolsCatalogBuiltinDesc: 'Already in the built-in planner allowlist — no need to add',
        toolsCatalogDeniedDesc: 'Built-in list: high-risk tool (denied for the planner by default)',
        toolsBadgeBuiltin: 'built-in',
        toolsBadgeUsed: 'used recently',
        toolsBadgeDenied: 'high-risk',
        toolsBadgeAdded: 'added',
        toolsSuggestEmpty: 'No matching tool name (you can still type it)',
        toolsSuggestDidYouMean: 'Did you mean {name}?',
        toolsSuggestAriaLabel: 'Tool name suggestions',
        errExtraToolName: 'Invalid tool name "{name}" (must start with a letter or digit and use only letters, digits, _, ., :, /, -; 1–128 chars).',
        autosaveInvalid: 'Some fields are invalid; not saved.',
        saveSaving: 'Saving…',
        saveSaved: 'Saved',
        retry: 'Retry',
        refused: 'The Host refused the write (the configuration may have changed elsewhere). Retry.',
        failed: 'Write failed: {error}',
        unavailable: 'This Host does not expose a writable configuration for this plugin.',
        loading: 'Reading the configuration…',
        readOnly: 'This profile is not writable; the page is read-only.',
        currentTitle: 'In effect',
        currentOff: 'disabled',
        errRoutes: 'Enable requires a provider and model for both planner and executor.',
        errSelf: 'A provider cannot be the plugin\'s own virtual route, dsh-orchestrator.',
        errSame: 'The planner and executor are the same model with the same effort; Orchestrator will not activate.',
        errRange: 'Needs an integer between {min} and {max}.',
        scopeTitle: 'Configuration scope',
        scopeGlobal: 'Global (all workspaces)',
        scopeHint: 'Per workspace by default: the same plugin can use different planner / executor routes in different folders. Off shares the global configuration.',
        workspaceScopedTitle: 'Separate configuration per workspace',
        workspaceScopedOn: 'On: changes go to the current workspace and leave other workspaces alone.',
        workspaceScopedOff: 'Off: every workspace uses the global configuration below; saved workspace values stay on disk but are ignored.',
        showInSidebarTitle: 'Show in left sidebar',
        showInSidebarHintOn: 'On: show the Orchestrator shortcut in the left sidebar.',
        showInSidebarHintOff: 'Off: hide the sidebar entry; you can still manage and re-enable it here in Plugin Settings.',
        showInSidebarScopeOnly: '(global scope only)',
        timelineReportStyleTitle: 'Optimize Timeline report style',
        timelineReportStyleHintOn: 'On: route timeline-report to Planner with concise unslop / plain-language single-line JSON rules.',
        timelineReportStyleHintOff: 'Off: use only dsh-timeline\'s built-in report prompt.',
        timelineAutoOpenSidebarTitle: 'Auto-open Timeline side panel',
        timelineAutoOpenSidebarHintOn: 'On: automatically open the right Timeline side panel when the first task tree appears while using Orchestrator (wide viewports only). Non-orchestrator sessions are unaffected.',
        timelineAutoOpenSidebarHintOff: 'Off (default): suppress Timeline’s auto-opening right side panel while using Orchestrator (task trees are already embedded in phase cards and the dock; manual open via "Open Timeline ↗" or /timeline still works). Non-orchestrator sessions are unaffected.',
        timelineAutoOpenSidebarScopeOnly: '(global scope only)',
        timelineNoticeOffTitle: '⚠ Want Timeline task trees instead of Todo? Enable Timeline in the host first',
        timelineNoticeOffPill: 'Current: Legacy Todo',
        timelineNoticeOffDesc: 'The official experimental plugin @deepseek-ai/dsh-timeline is OFF by default. dsh-orchestrator does not force-enable it so existing Todo workflows are never altered silently. Once enabled, Timeline mode activates automatically across Web, dsh-opentui, and dsh-tui-pi.',
        timelineNoticeOffFoot: 'No Orchestrator config change required; turning Timeline off falls back to Todo. While using Orchestrator, auto-opening the Timeline side panel defaults to off and can be toggled above ("Auto-open Timeline side panel").',
        timelineNoticeOnTitle: '✓ Host Timeline detected · Timeline task tree mode is active',
        timelineNoticeOnPill: 'Current: Timeline Active',
        timelineNoticeOnDesc: 'Planner and Executor now share Timeline task trees instead of todo_write, embedded directly inside Web, dsh-opentui, and dsh-tui-pi phase cards.',
        timelineNoticeOnFoot: 'dsh-timeline hides todo_write by default (allowTodo: false), so you never maintain two checklists.',
        timelineNoticePathWebLabel: 'Web / Desktop:',
        timelineNoticePathWebSteps: 'Plugins → More → Timeline → Enable',
        timelineNoticePathTuiLabel: 'TUI (opentui / tui-pi):',
        timelineNoticePathTuiSteps: '/plugins → Enable Timeline',
        timelineNoticePathSidebarLabel: 'Auto-open side panel (Orchestrator):',
        timelineNoticePathSidebarSteps: 'Off by default · toggle "Auto-open Timeline side panel" above',
        timelineNoticePathFallbackLabel: 'Fall back to Todo:',
        timelineNoticePathFallbackSteps: 'Plugins → Timeline → Disable',
        noWorkspaces: 'No workspace is registered yet: add one in the sidebar first, or configure the global scope.',
        workspaceOnlyHint: 'This layer stores only values that differ from the global one; matching the global value inherits it again.',
        workspaceFallback: '(workspace)',
        scopeWarning: 'Editing the workspace {path} override: model quota and the decision layer are global settings — switch back to Global to edit them.',
        scopeBack: 'Back to global',
        versionLatest: 'up to date',
        versionUpdate: 'new version {latest}',
        upgrade: 'Upgrade',
        upgrading: 'Upgrading…',
        upgradeConfirm: 'Upgrade to {version}?',
        versionUpgraded: 'Upgraded to {version}; restart the app to load it',
        versionApplied: 'Upgraded to {version}; applied',
        upgradeFailed: 'Upgrade failed',
        dockTitle: 'Orchestrator',
        rolePlanner: 'Plan',
        roleExecutor: 'Execute',
        reviewRound: 'Review {round}',
        steps: '{steps} steps',
        failures: '{count} failed',
        commands: '{count} commands',
        thinkBlocks: '{count} thinking blocks',
        cardSteps: '{steps} steps',
        cardCommands: '{count} commands',
        cardFailures: '{count} failed',
        cardThinkBlocks: '{count} thinking blocks',
        actThink: 'Thinking',
        actTool: 'Tools',
        thinkLabel: 'Think',
        thoughtLabel: 'Thought',
        thoughtRoundsLabel: 'Round thoughts ({count})',
        thinkExpand: 'Expand thinking (12 lines max)',
        thinkCollapse: 'Collapse thinking',
        activityTitle: 'Since your last message',
        activityTotal: '{commands} commands · {failures} failed · {blocks} thinking blocks',
        activityByTool: 'By tool',
        activityEmpty: 'No tool calls since your last message',
        activityMutedTitle: 'Collapsed content',
        activityMutedEmpty: 'Nothing collapsed',
        activityMutedMore: '{count} more not shown',
        consecutive: '{count} in a row failed',
        switches: '{count} switches',
        plan: 'Plan',
        notes: 'Review notes',
        timeline: 'Timeline',
        statusPlanning: 'Planning / auditing',
        statusReviewing: 'Reviewing',
        statusExecuting: 'Executing',
        statusDone: 'Done',
        statusAnswering: 'Answering',
        answerLabel: 'Answer',
        answerLiveLabel: 'Answering',
        internalReportLabel: 'Internal execution report',
        internalReportExpand: 'Expand report',
        current: 'Current model',
        emptyPlan: 'No plan yet',
        emptyTimeline: 'No role switches yet',
        truncated: '(plan truncated at the length limit)',
        doneTitle: 'Completed',
        doneFallbackSummary: 'Orchestration completed.',
        reasonActivate: 'Activated',
        reasonOff: 'Off',
        reasonHandoff: 'Handed to the executor',
        reasonReview: 'Reviewing the executor',
        reasonProgress: 'Progress review',
        reasonFailures: 'Consecutive failures',
        reasonUser: 'New message',
        reasonModel: 'Model switched by hand',
        reasonDone: 'Completed with summary',
        reasonDirect: 'Direct answer',
        badgePlanner: 'Planner',
        badgeExecutor: 'Executor',
        badgeFinal: 'Final reply',
        cardTodoTitle: 'Plan checklist (Todo)',
        cardPlannerTodoTitle: 'Planning checklist (Todo)',
        cardReviewTodoTitle: 'Review checklist (Todo)',
        cardPlannerTodoCollapsed: 'Planning checklist · {done}/{total} completed',
        cardReviewTodoCollapsed: 'Review checklist · {done}/{total} completed',
        cardTodoProgress: '{done}/{total} completed',
        handoffPlanLabel: 'Handoff · Plan',
        handoffNotesLabel: 'Review send-back notes',
        handoffFullPlanLabel: 'Full plan',
        handoffStepsCount: '{count} steps',
        dockPlanTodoProgress: 'Plan {done}/{total}',
        todoDone: 'Done',
        todoLive: 'In progress',
        todoPending: 'Pending',
        timelineOpenSidebar: 'Open Timeline ↗',
        timelinePaused: 'Paused',
        timelineBlocked: 'Blocked',
        timelineRetired: 'Retired',
        timelinePausedCount: '{count} paused',
        timelineBlockedCount: '{count} blocked',
        dockTimelineProgress: 'Timeline {pct}% · {done}/{total}',
        toolRunning: 'Running…',
        toolDone: 'Done',
        toolFailed: 'Failed',
        askTitlePending: 'ask_user_question · Waiting for reply',
        askTitleDone: 'ask_user_question · {count} answered',
        askPending: 'Waiting…',
        askCancelled: 'Skipped',
        replyLabel: 'LLM reply',
        replyRound: 'Round {round}',
        replyLiveLabel: 'Streaming reply',
        replyExpand: 'Expand',
        replyCollapse: 'Collapse',
        cardCopy: 'Copy',
        cardCopied: 'Copied',
        cardCopyFailed: 'Copy failed',
        cardBranch: 'Branch to new session',
        cardBranchLive: 'Unavailable until this phase ends',
        cardCopyTitle: 'Copy this card’s answer and internal report as Markdown',
        cardBranchTitle: 'Create a new session from this card’s end and switch to it',
        cardInspect: 'Details',
        cardInspectReplies: 'Details · {count} replies',
        cardInspectPlan: 'View handoff plan',
        dockInspect: 'Details',
        dockInspectCount: 'Details · {count}',
        inspectorTitle: 'Orchestrator Inspector',
        inspectorClose: 'Close',
        inspectorTabPlan: 'Plan',
        inspectorTabReplies: 'Replies',
        inspectorTabActivity: 'Activity',
        inspectorFilterAll: 'All',
        inspectorFilterPlanner: 'Planner',
        inspectorFilterExecutor: 'Executor',
        inspectorExpandAll: 'Expand all',
        inspectorCollapseAll: 'Collapse all',
        inspectorEmptyReplies: 'No phase replies yet',
        inspectorPhaseNoReplies: 'No text replies in this phase',
        inspectorLiveTag: 'Live',
        inspectorFinalSummary: 'Final summary',
        finalStatus: 'Orchestration completed',
        finalDirectStatus: 'Direct reply',
        finalSummaryMeta: 'Summary: {summary}',
        mdCopy: 'Copy',
        mdCopied: 'Copied',
        mdCode: 'Code',
        mdWrap: 'Wrap',
        mdUnwrap: 'Unwrap',
        mdFootnotes: 'Footnotes',
        dockRolePlan: 'Plan',
        dockRoleExecutor: 'Executor',
        dockRunning: 'Running',
        dockIdle: 'Idle',
        dockDone: 'Done',
        dockTaskProgress: 'Tasks {done}/{total}',
        dockPlanPending: 'No plan',
        dockPlanPlanning: 'Planning',
        dockPlanReady: 'Planned',
        dockPlanReviewing: 'Reviewing',
        dockTotalTools: '{count} tools',
        dockTotalSteps: '{steps} steps',
        dockThinkDefault: 'default',
        dockSessionActivityTitle: 'Session totals',
        dockSessionActivityTotal: '{commands} tools · {failures} failed · {steps} steps · {blocks} thinking blocks',
        quotaTip: '{win} window {remaining}% left · resets in {reset}',
        quotaTipNoReset: '{win} window {remaining}% left',
        quotaTipStale: 'Last refresh failed; showing the cached value',
        quotaWinWeek: 'week',
        quotaWinMonth: 'month',
        tabLoop: 'Loop',
        tabDecision: 'Decision',
        tabModels: 'Models',
        tabTools: 'Tools & prefs',
        tabsLabel: 'Configuration sections',
        decisionIntro: 'A decision model (Jev / Gemini Decisions) answers fast, bounded questions at key points in the loop. Every call site has its own switch, all default off, and any failure falls back to the existing path.',
        decisionScopeOnly: 'The decision layer is global configuration; it cannot be edited under a workspace scope.',
        decisionEnabledTitle: 'Enable the decision layer',
        decisionEnabledHint: 'Master switch; off means zero decision calls. Every call site takes effect only while this session has the orchestrator enabled (the orchestrator route selected as its model).',
        decisionSitesTitle: 'Call sites',
        decisionSitesHint: 'Each call site has its own switch, so one can be evaluated alone.',
        decisionClassifyTitle: 'Input classification',
        decisionClassifyHint: 'Labels the user turn as a request, a change, a status question or a cancellation, as input to the planner\'s own classification; only while this session has the orchestrator enabled (the orchestrator route selected as its model).',
        decisionReviewTitle: 'Review screening',
        decisionReviewHint: 'Screens the executor report before the planner reviews it (accept / send back / needs the user).',
        decisionGoalTitle: 'Goal judgement',
        decisionGoalHint: 'On a first pass, suggests whether the task needs a session goal; only while this session has the orchestrator enabled (the orchestrator route selected as its model).',
        decisionBackendTitle: 'Backend',
        decisionBackendLabel: 'Decision backend',
        decisionBackendHint: 'native talks to TypeSafe directly; go goes through the OpenCode Go gateway (Jev and Gemini Decisions).',
        decisionBackendNative: 'native (TypeSafe)',
        decisionBackendGo: 'go (OpenCode Go)',
        decisionModelLabel: 'Model id',
        decisionModelHint: 'Pin the versioned id; leave empty for the backend\'s own default.',
        decisionModelPlaceholder: 'empty = backend default',
        decisionTimeoutLabel: 'Per-call timeout (ms)',
        decisionTimeoutHint: 'Total budget for one decision call; a timeout counts as a failure and the loop continues.',
        decisionTimeoutShort: 'decision timeout',
        decisionRetentionLabel: 'Telemetry retention (days)',
        decisionRetentionHint: 'Keep local decision events for 1–30 days (default 7). Labels, confidence and timing only — no message text.',
        decisionRetentionShort: 'retention days',
        decisionStatsTitle: 'Decision telemetry',
        decisionStatsHint: 'Read from the local decisions.jsonl. calls = invocations, p50/p95 = per-call latency percentiles, agreement counts compared events only.',
        decisionStatsEmpty: 'No data yet',
        decisionStatsDisabled: 'Decision layer is off',
        decisionStatsFailed: 'Failed to read decision statistics.',
        decisionStatsSite: 'Site',
        decisionStatsCalls: 'Calls',
        decisionStatsP50: 'p50',
        decisionStatsP95: 'p95',
        decisionStatsAgreed: 'Agreement',
        decisionReviewTitle2: 'Review',
        decisionReviewModeLabel: 'Review mode',
        decisionReviewModeHint: 'hint injects the verdict into the prompt and the planner still decides; gate closes the review round when confidence is high enough.',
        decisionReviewModeHintOption: 'hint (advisory)',
        decisionReviewModeGateOption: 'gate (may skip review)',
        decisionThresholdLabel: 'Gate confidence threshold',
        decisionThresholdHint: '0-1; the gate applies only on an accept at or above this confidence.',
        errThreshold: 'must be a decimal between 0 and 1',
        'toggle.label': 'Enable Orchestrator',
        'toggle.description': 'Planner → executor → review loop; the model badge becomes Orchestrator.',
        'toggle.failed': 'Could not enable: {message}',
        'toggle.restoreMissing': 'The previous model is no longer available; pick a model manually.',
        parallelSectionTitle: 'Parallel execution (DAG planning + subagent workers)',
        parallelTitle: 'Enable parallel execution',
        parallelHintOn: 'On: Planner emits a dependency DAG for multi-part work and Executor runs independent subagents concurrently within declared write scopes.',
        parallelHintOff: 'Off: always run serially inside the single Executor session.',
        maxParallelLabel: 'Max concurrent subagents',
        maxParallelShort: 'max concurrency',
        maxParallelHint: '1–8, default 3 (higher values increase provider 429 risk)',
        taskTimeoutLabel: 'Per-task timeout (ms)',
        taskTimeoutShort: 'task timeout',
        taskTimeoutHint: '0 (no limit) or 30000–3600000, default 1200000 (20 min; sends a graceful-stop message on timeout with a 5 min grace period before force-stop)',
        errTaskTimeout: 'Needs 0 or an integer between 30000 and 3600000.',
        failurePolicyLabel: 'Sibling failure policy',
        failurePolicyHint: 'continue finishes unrelated siblings; fail-fast cancels running siblings immediately.',
        failurePolicyContinue: 'continue (block dependents, keep sibling progress)',
        failurePolicyFailFast: 'fail-fast (cancel running siblings)',
        cardTaskTitle: 'Parallel task graph',
        cardTaskProgress: '{done}/{total} completed',
        cardTaskRunning: '{count} parallel',
        cardTaskFailed: '{count} failed',
        taskPending: 'Pending',
        taskRunning: 'Running',
        taskCompleted: 'Done',
        taskFailed: 'Failed',
        taskBlocked: 'Blocked',
        taskCancelled: 'Cancelled',
        taskInlineBadge: 'inline',
        taskBlockedBy: 'Blocked by {id}',
        taskSessionChip: 'session {id}',
        dockTaskParallel: 'Tasks {done}/{total} · {running} parallel',
        dockTaskFailed: 'Tasks {done}/{total} · {failed} failed',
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

    /** A boolean leaf: only a literal `true` counts (schema default: false). */
    function boolOf(values, key) {
      return !!(values !== null && typeof values === 'object' && values[key] === true)
    }

    /** A string leaf, or '' when the wire omits it or sends a non-string. */
    function textOf(values, key) {
      const raw = values !== null && typeof values === 'object' ? values[key] : undefined
      return typeof raw === 'string' ? raw : ''
    }

    /** The decision backend; `zen` is declared on the host but reserved, so it is not selectable here. */
    function backendOf(values) {
      const raw = textOf(values, 'decisionBackend')
      return raw === 'go' ? 'go' : 'native'
    }

    /** The review mode; anything unrecognized falls back to the schema default. */
    function reviewModeOf(values) {
      return textOf(values, 'decisionReviewMode') === 'gate' ? 'gate' : 'hint'
    }

    /** The review confidence threshold: a finite 0-1 ratio, else the schema default. */
    function thresholdOf(values) {
      const raw = values !== null && typeof values === 'object' ? values.decisionReviewThreshold : undefined
      if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 && raw <= 1) return raw
      return 0.7
    }

    /** Whether the plugin applies per-workspace overrides (schema default: on). */
    function scopedOf(values) {
      return !(values !== null && typeof values === 'object' && values.workspaceScoped === false)
    }

    /** Whether the left-sidebar shortcut is visible (schema default: on). */
    function showInSidebarOf(values) {
      return !(values !== null && typeof values === 'object' && values.showInSidebar === false)
    }

    /** Whether `timeline-report` appends concise unslop/plain-language rules (schema default: on). */
    function timelineReportStyleOf(values) {
      return !(values !== null && typeof values === 'object' && values.timelineReportStyle === false)
    }

    /** Whether Timeline's right sidebar auto-opens on first tree while using Orchestrator (schema default: off). */
    function timelineAutoOpenSidebarOf(values) {
      return values !== null && typeof values === 'object' && values.timelineAutoOpenSidebar === true
    }

    /**
     * Detect whether the host currently has `@deepseek-ai/dsh-timeline` enabled
     * from the fetched tool catalog (authoritative) or the right-sidebar tabs
     * registry (fallback while the catalog RPC is in flight).
     */
    function hostTimelineStateOf(toolCatalogReply, host) {
      if (toolCatalogReply && Array.isArray(toolCatalogReply.tools)) {
        const hasTool = toolCatalogReply.tools.some(
          item => item && typeof item === 'object' && item.name === 'timeline_tree',
        )
        if (hasTool) return 'on'
        return 'off'
      }
      try {
        const tabs = host && typeof host.get === 'function' ? host.get('sidebarRightTabs') : undefined
        if (tabs) {
          if (typeof tabs.get === 'function' && tabs.get('timeline')) return 'on'
          if (typeof tabs.list === 'function') {
            const list = tabs.list()
            if (Array.isArray(list) && list.some(item => item && item.id === 'timeline')) return 'on'
          }
        }
      } catch { /* best-effort */ }
      return 'unknown'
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

    /** The stored named combinations, tolerant of a missing or malformed map. */
    function combosOf(values) {
      const raw = values !== null && typeof values === 'object' ? values.combos : undefined
      const out = {}
      if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return out
      for (const [name, combo] of Object.entries(raw)) {
        if (combo === null || typeof combo !== 'object') continue
        out[name] = { planner: routeOf(combo, 'planner'), executor: routeOf(combo, 'executor') }
      }
      return out
    }

    /** Parallel execution flag: defaults to true unless explicitly false. */
    function parallelEnabledOf(values) {
      return !(values !== null && typeof values === 'object' && values.parallelEnabled === false)
    }

    /** Parallel sibling failure policy: defaults to 'continue'. */
    function parallelFailurePolicyOf(values) {
      return textOf(values, 'parallelFailurePolicy') === 'fail-fast' ? 'fail-fast' : 'continue'
    }

    /** The full draft shape; missing wire keys take their schema defaults. */
    function normalize(values) {
      return {
        enabled: values !== null && typeof values === 'object' && values.enabled === true,
        workspaceScoped: scopedOf(values),
        showInSidebar: showInSidebarOf(values),
        timelineReportStyle: timelineReportStyleOf(values),
        timelineAutoOpenSidebar: timelineAutoOpenSidebarOf(values),
        planner: routeOf(values, 'planner'),
        executor: routeOf(values, 'executor'),
        combos: combosOf(values),
        executorStepCap: countOf(values, 'executorStepCap'),
        toolFailThreshold: countOf(values, 'toolFailThreshold'),
        maxReviewRounds: countOf(values, 'maxReviewRounds'),
        parallelEnabled: parallelEnabledOf(values),
        maxParallelTasks: countOf(values, 'maxParallelTasks'),
        taskTimeoutMs: countOf(values, 'taskTimeoutMs'),
        parallelFailurePolicy: parallelFailurePolicyOf(values),
        quotaEnabled: !!(values !== null && typeof values === 'object' && values.quotaEnabled === true),
        decisionEnabled: boolOf(values, 'decisionEnabled'),
        decisionClassify: boolOf(values, 'decisionClassify'),
        decisionReview: boolOf(values, 'decisionReview'),
        decisionGoal: boolOf(values, 'decisionGoal'),
        decisionBackend: backendOf(values),
        decisionModel: textOf(values, 'decisionModel'),
        decisionTimeoutMs: countOf(values, 'decisionTimeoutMs'),
        decisionReviewMode: reviewModeOf(values),
        decisionReviewThreshold: thresholdOf(values),
        decisionLogRetentionDays: countOf(values, 'decisionLogRetentionDays'),
        // '' = not configured (the loop then asks once); any other string is
        // the saved answer. Never defaulted to a value: an empty draft must
        // still write back "not configured".
        askStyle: typeof values?.askStyle === 'string' ? values.askStyle : '',
        plannerExtraTools: extraToolsOf(values),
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

    /** Whether a route has any value at all (an all-empty route is "not configured yet"). */
    function routeTouched(route) {
      return route.provider !== '' || route.model !== '' || route.effort !== ''
    }

    /** Validation messages for a draft, in the shape the page shows. */
    function validate(values, t) {
      const errors = []
      const checkRoutes = (routes, prefix) => {
        let routeErrors = 0
        for (const role of ROLES) {
          const route = routes[role]
          if (!routeReady(route)) {
            routeErrors += 1
            if (route.provider === VIRTUAL) errors.push(`${prefix}${role}: ${t('errSelf')}`)
            else errors.push(`${prefix}${role}: ${t('errRoutes')}`)
          }
        }
        if (routeErrors === 0 && sameRoute(routes.planner, routes.executor)) errors.push(`${prefix}${t('errSame')}`)
      }
      const needsRoutes = values.enabled || ROLES.some(role => routeTouched(values[role]))
      if (needsRoutes) checkRoutes(values, '')
      for (const [name, combo] of Object.entries(combosOf(values))) {
        if (!COMBO_NAME_RE.test(name) || name === 'orchestrator') {
          errors.push(`combos.${name}: ${t('errComboName')}`)
          continue
        }
        // A just-created combo has two empty routes; it is saved as-is and
        // configured afterwards. Only a partly filled combo is an error.
        if (ROLES.some(role => routeTouched(combo[role]))) checkRoutes(combo, `combos.${name}: `)
      }
      for (const [key, limit] of Object.entries(LIMITS)) {
        const value = values[key]
        if (!Number.isInteger(value) || value < limit.min || value > limit.max) {
          errors.push(`${t(limit.label)}: ${t('errRange', { min: limit.min, max: limit.max })}`)
        } else if (key === 'taskTimeoutMs' && value !== 0 && value < 30000) {
          errors.push(`${t(limit.label)}: ${t('errTaskTimeout')}`)
        }
      }
      const threshold = values.decisionReviewThreshold
      if (typeof threshold !== 'number' || !Number.isFinite(threshold) || threshold < 0 || threshold > 1) {
        errors.push(`${t('decisionThresholdLabel')}: ${t('errThreshold')}`)
      }
      const extraTools = Array.isArray(values.plannerExtraTools) ? values.plannerExtraTools : []
      for (const tool of extraTools) {
        const name = typeof tool === 'string' ? tool.trim() : String(tool)
        if (typeof tool !== 'string' || !EXTRA_TOOL_NAME_RE.test(name)) {
          errors.push(`${t('plannerExtraToolsLabel')}: ${t('errExtraToolName', { name })}`)
          break
        }
      }
      return errors
    }

    /** Map validate()'s error strings to the field that produced them. */
    function errorsToFields(errors, t) {
      const out = {}
      for (const error of errors) {
        for (const key of Object.keys(LIMITS)) {
          if (error.startsWith(`${t(LIMITS[key].label)}:`)) out[key] = error.split(': ').slice(1).join(': ')
        }
        if (error.startsWith(`${t('decisionThresholdLabel')}:`)) {
          out.decisionReviewThreshold = error.split(': ').slice(1).join(': ')
        }
        if (error.startsWith(`${t('plannerExtraToolsLabel')}:`)) {
          out.plannerExtraTools = error.split(': ').slice(1).join(': ')
        }
        // Route errors: `planner: msg`, `combos.glm: executor: msg`; a
        // planner/executor collision (`combos.glm: msg`) lands on the executor.
        const routeError = /^((?:combos\.[^.:]+: )?)(?:(planner|executor): )?(.*)$/.exec(error)
        if (routeError !== null && (routeError[1] !== '' || routeError[2] !== undefined)) {
          const scope = routeError[1] !== undefined ? routeError[1].slice(0, -2) : ''
          const role = routeError[2] !== undefined ? routeError[2] : 'executor'
          out[`${scope}${scope === '' ? '' : '.'}${role}`] = routeError[3]
        }
      }
      return out
    }

    /** Only the leaves that differ from the accepted values, as settings path ops. */
    function diffOps(accepted, next) {
      const ops = []
      const put = (path, value, previous, force = false) => {
        if (force || JSON.stringify(value) !== JSON.stringify(previous)) ops.push({ op: 'set', path, value })
      }
      put(['enabled'], next.enabled, accepted.enabled)
      put(['workspaceScoped'], next.workspaceScoped, accepted.workspaceScoped)
      put(['showInSidebar'], next.showInSidebar, accepted.showInSidebar)
      put(['timelineReportStyle'], next.timelineReportStyle, accepted.timelineReportStyle)
      put(['timelineAutoOpenSidebar'], next.timelineAutoOpenSidebar, accepted.timelineAutoOpenSidebar)
      put(['quotaEnabled'], next.quotaEnabled, accepted.quotaEnabled)
      put(['parallelEnabled'], next.parallelEnabled, accepted.parallelEnabled)
      put(['parallelFailurePolicy'], next.parallelFailurePolicy, accepted.parallelFailurePolicy)
      for (const role of ROLES) {
        for (const field of ROUTE_FIELDS) put([role, field], next[role][field], accepted[role][field])
      }
      const before = combosOf(accepted)
      const after = combosOf(next)
      for (const [name, combo] of Object.entries(after)) {
        // A combo the Host does not have yet is written even when every leaf
        // is empty: zero ops would read as "nothing to save" and drop it.
        const isNew = !Object.hasOwn(before, name)
        for (const role of ROLES) {
          for (const field of ROUTE_FIELDS) {
            put(['combos', name, role, field], combo[role][field], before[name]?.[role]?.[field] ?? '', isNew && field !== 'effort')
          }
        }
      }
      for (const name of Object.keys(before)) {
        if (!Object.hasOwn(after, name)) ops.push({ op: 'unset', path: ['combos', name] })
      }
      for (const key of Object.keys(LIMITS)) put([key], next[key], accepted[key])
      // `decisionTimeoutMs` lives in LIMITS too (it is an integer field with a
      // range), so the LIMITS pass above already wrote it — re-writing it here
      // would send the same path twice.
      for (const key of DECISION_KEYS) {
        if (Object.hasOwn(LIMITS, key)) continue
        put([key], next[key], accepted[key])
      }
      // A free string, not an enum: '' is a meaningful value ("not configured",
      // so the loop asks once) and must be written back like any other.
      put(['askStyle'], next.askStyle, accepted.askStyle)
      put(['plannerExtraTools'], next.plannerExtraTools, accepted.plannerExtraTools)
      return ops
    }

    // --- askStyle (decision-style configuration) ---------------------------
    // A single string on the wire: '' = not configured / (workspace) inherit,
    // 'none' = decide everything without asking, otherwise a category list.
    const ASK_STYLE_FIXED = ['技术问题', '安全问题', '需求变化']
    const ASK_STYLE_LABEL_KEYS = { '技术问题': 'askStyleTech', '安全问题': 'askStyleSecurity', '需求变化': 'askStyleScope' }
    const ASK_STYLE_SPLIT = /[、,，;；\n]/

    /** Split a configured askStyle into the three fixed picks and custom text. */
    function askStyleParts(raw) {
      const text = typeof raw === 'string' ? raw.trim() : ''
      if (text === '') return { mode: 'unset', fixed: [], custom: '' }
      if (text.toLowerCase() === 'none') return { mode: 'none', fixed: [], custom: '' }
      const parts = text.split(ASK_STYLE_SPLIT).map(part => part.trim()).filter(part => part !== '')
      return {
        mode: 'custom',
        fixed: ASK_STYLE_FIXED.filter(category => parts.includes(category)),
        custom: parts.filter(part => !ASK_STYLE_FIXED.includes(part)).join('、'),
      }
    }

    /**
     * Encode the editor state back to one askStyle string. An empty custom
     * selection is 'none' (explicit), NEVER '' — '' would mean "not configured"
     * and make the next session ask all over again.
     */
    function encodeAskStyle(mode, fixed, custom) {
      if (mode === 'unset' || mode === 'inherit') return ''
      if (mode === 'none') return 'none'
      const parts = Array.isArray(fixed) ? [...fixed] : []
      const customParts = (typeof custom === 'string' ? custom : '')
        .split(ASK_STYLE_SPLIT).map(part => part.trim()).filter(part => part !== '')
      for (const part of customParts) if (!parts.includes(part)) parts.push(part)
      return parts.length === 0 ? 'none' : parts.join('、')
    }

    // --- plannerExtraTools (extra planner allowlist) -----------------------
    // Case-sensitive tool names matching the server-side validation regex.
    const EXTRA_TOOL_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,127}$/
    const EXTRA_TOOL_SPLIT = /[\s,，、;；\n]+/
    const DANGEROUS_PLANNER_TOOLS = new Set([
      'bash', 'pwsh', 'terminal_open', 'terminal_send', 'terminal_read', 'terminal_close',
      'terminal_signal', 'terminal_list', 'codemode', 'run_code', 'ralph',
      'write', 'edit', 'apply_patch', 'str_replace_editor',
      'office_render', 'office_convert', 'office_recalculate',
      'subagent', 'subagent_fork', 'use_agent', 'ask_agent', 'send_message',
      'interrupt_agent', 'team_task_create', 'team_task_update',
      'plugin_manager', 'cron_create', 'cron_delete', 'cron_report',
      'schedule_create', 'schedule_edit', 'job_kill', 'mcp_call',
    ])

    /** Split free-form tool-name text, trim, drop empties, and dedupe in order (case preserved). */
    function parseExtraToolsText(text) {
      if (typeof text !== 'string' || text === '') return []
      const seen = new Set()
      const out = []
      for (const raw of text.split(EXTRA_TOOL_SPLIT)) {
        const trimmed = raw.trim()
        if (trimmed === '' || seen.has(trimmed)) continue
        seen.add(trimmed)
        out.push(trimmed)
      }
      return out
    }

    /** Read a draft's plannerExtraTools, keeping trimmed, non-empty, unique strings in order. */
    function extraToolsOf(values) {
      const raw = values !== null && typeof values === 'object' ? values.plannerExtraTools : undefined
      if (!Array.isArray(raw)) return []
      const seen = new Set()
      const out = []
      for (const item of raw) {
        if (typeof item !== 'string') continue
        const trimmed = item.trim()
        if (trimmed === '' || seen.has(trimmed)) continue
        seen.add(trimmed)
        out.push(trimmed)
      }
      return out
    }

    /** The text after the last EXTRA_TOOL_SPLIT separator (the token being typed). */
    function trailingTokenOf(text) {
      if (typeof text !== 'string' || text === '') return ''
      const parts = text.split(EXTRA_TOOL_SPLIT)
      return parts[parts.length - 1]
    }

    /** True when `needle` appears in `haystack` in order (case already folded). */
    function isSubsequence(needle, haystack) {
      let at = 0
      for (let i = 0; i < haystack.length && at < needle.length; i++) {
        if (haystack[i] === needle[at]) at += 1
      }
      return at === needle.length
    }

    /**
     * Bounded Damerau-Levenshtein (optimal string alignment) distance. Returns
     * `max + 1` as soon as the distance is known to exceed `max` or once a row
     * minimum passes the bound. Adjacent transpositions cost 1.
     */
    function boundedEditDistance(a, b, max) {
      const left = typeof a === 'string' ? a : String(a ?? '')
      const right = typeof b === 'string' ? b : String(b ?? '')
      const limit = typeof max === 'number' && Number.isFinite(max) ? Math.max(0, Math.floor(max)) : 0
      if (left === right) return 0
      const n = left.length
      const m = right.length
      if (Math.abs(n - m) > limit) return limit + 1
      let prev2 = null
      let prev = new Array(m + 1)
      for (let j = 0; j <= m; j++) prev[j] = j
      for (let i = 1; i <= n; i++) {
        const cur = new Array(m + 1)
        cur[0] = i
        let rowMin = cur[0]
        for (let j = 1; j <= m; j++) {
          const cost = left[i - 1] === right[j - 1] ? 0 : 1
          let value = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost)
          if (i > 1 && j > 1 && left[i - 1] === right[j - 2] && left[i - 2] === right[j - 1]) {
            value = Math.min(value, prev2[j - 2] + 1)
          }
          cur[j] = value
          if (value < rowMin) rowMin = value
        }
        if (rowMin > limit) return limit + 1
        prev2 = prev
        prev = cur
      }
      return prev[m] > limit ? limit + 1 : prev[m]
    }

    /**
     * Rank tool catalog entries for the current query. Tiers (case-insensitive):
     * 0 exact, 1 prefix, 2 substring, 3 subsequence. Within a tier: used count
     * desc, name length asc, code-point order. Already-added names move last.
     * When no tier 0-3 row matches, a single bounded-distance suggestion is
     * offered (<=1, or <=2 for names of 8+ chars).
     */
    function matchToolCandidates(tools, query, opts) {
      const list = Array.isArray(tools) ? tools : []
      const q = typeof query === 'string' ? query.trim().toLowerCase() : ''
      const added = opts && opts.added && typeof opts.added.has === 'function' ? opts.added : new Set()
      const rawLimit = opts && typeof opts.limit === 'number' && Number.isFinite(opts.limit) ? opts.limit : SUGGEST_LIMIT
      const limit = Math.max(0, Math.floor(rawLimit))
      const matched = []
      if (q !== '') {
        for (const tool of list) {
          if (!tool || typeof tool.name !== 'string' || tool.name === '') continue
          const lower = tool.name.toLowerCase()
          let tier = -1
          if (lower === q) tier = 0
          else if (lower.startsWith(q)) tier = 1
          else if (lower.includes(q)) tier = 2
          else if (isSubsequence(q, lower)) tier = 3
          if (tier === -1) continue
          matched.push({ ...tool, added: added.has(tool.name), tier })
        }
        const compare = (a, b) => {
          if (a.added !== b.added) return a.added ? 1 : -1
          if (a.tier !== b.tier) return a.tier - b.tier
          const usedA = typeof a.used === 'number' ? a.used : 0
          const usedB = typeof b.used === 'number' ? b.used : 0
          if (usedA !== usedB) return usedB - usedA
          if (a.name.length !== b.name.length) return a.name.length - b.name.length
          return a.name < b.name ? -1 : a.name > b.name ? 1 : 0
        }
        matched.sort(compare)
      }
      let didYouMean = null
      if (matched.length === 0 && q !== '') {
        let best = null
        for (const tool of list) {
          if (!tool || typeof tool.name !== 'string' || tool.name === '') continue
          const lower = tool.name.toLowerCase()
          const threshold = lower.length >= 8 ? 2 : 1
          const distance = boundedEditDistance(q, lower, threshold)
          if (distance > threshold) continue
          if (
            best === null
            || distance < best.distance
            || (distance === best.distance && lower.length < best.name.length)
            || (distance === best.distance && lower.length === best.name.length && lower < best.name)
          ) {
            best = { name: tool.name, distance }
          }
        }
        if (best !== null) didYouMean = best.name
      }
      return { rows: matched.slice(0, limit), didYouMean }
    }

    /** Replace the trailing token with `name, `, keeping the text and separators before it. */
    function applyToolPick(text, name) {
      const source = typeof text === 'string' ? text : ''
      const trailing = trailingTokenOf(source)
      const prefix = source.slice(0, source.length - trailing.length)
      return `${prefix}${name}, `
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
      ['parallelEnabled'],
      ['maxParallelTasks'],
      ['taskTimeoutMs'],
      ['parallelFailurePolicy'],
      ['askStyle'],
      ['plannerExtraTools'],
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
      // Decision-layer fields have no per-workspace override yet: they always
      // inherit the global values, so a workspace draft stays a complete,
      // valid draft (validate() checks decisionTimeoutMs and the threshold on
      // every autosave — dropping them here made every workspace edit fail
      // with "some fields are invalid"). Iterate DECISION_KEYS itself, not a
      // copied list: a copied list drifted during the 0.8.0 merge (master's
      // fold predated decisionLogRetentionDays) and reintroduced exactly this
      // failure for the retention field.
      const decision = {}
      for (const key of DECISION_KEYS) {
        decision[key] = base[key]
      }
      return {
        enabled: typeof source.enabled === 'boolean' ? source.enabled : base.enabled,
        workspaceScoped: base.workspaceScoped,
        showInSidebar: base.showInSidebar,
        timelineReportStyle: base.timelineReportStyle,
        timelineAutoOpenSidebar: base.timelineAutoOpenSidebar,
        planner: route('planner'),
        executor: route('executor'),
        combos: base.combos,
        executorStepCap: count('executorStepCap'),
        toolFailThreshold: count('toolFailThreshold'),
        maxReviewRounds: count('maxReviewRounds'),
        parallelEnabled: typeof source.parallelEnabled === 'boolean' ? source.parallelEnabled : base.parallelEnabled,
        maxParallelTasks: count('maxParallelTasks'),
        taskTimeoutMs: count('taskTimeoutMs'),
        parallelFailurePolicy: source.parallelFailurePolicy === 'fail-fast' || source.parallelFailurePolicy === 'continue'
          ? source.parallelFailurePolicy
          : base.parallelFailurePolicy,
        quotaEnabled: base.quotaEnabled,
        // Mirrors the host's resolution: an empty override inherits the global
        // value, so the workspace layer can only ADD an answer, never clear it.
        askStyle: typeof source.askStyle === 'string' && source.askStyle !== '' ? source.askStyle : base.askStyle,
        plannerExtraTools: Array.isArray(source.plannerExtraTools)
          ? extraToolsOf(source)
          : base.plannerExtraTools,
        ...decision,
      }
    }

    /**
     * Path ops that store only the leaves a workspace overrides, and unset the
     * ones the user brought back to the global value (so the file stays small
     * and a later global edit reaches this workspace again).
     */
    function workspaceOps(base, path, next, previous, intent) {
      const ops = []
      // Explicit reset-to-global intent: the caller names leaves that must be
      // unset even when the stored override happens to equal the global value
      // (redundant equal overrides otherwise look unchanged and survive). The
      // generic equality rule below stays untouched for every other leaf.
      const forcedUnset = new Set(
        intent && Array.isArray(intent.unset)
          ? intent.unset.map(leaf => leaf.join('.'))
          : [],
      )
      // Leaves that still carry a real override AFTER this edit. An empty
      // askStyle is the "inherit the global" sentinel, never a stored value.
      let remaining = 0
      for (const leaf of LEAF_PATHS) {
        const value = leafAt(next, leaf)
        const before = leafAt(previous, leaf)
        if (forcedUnset.has(leaf.join('.'))) {
          if (before !== undefined) ops.push({ op: 'unset', path: ['workspaces', path, ...leaf] })
          continue
        }
        if (before !== undefined && JSON.stringify(before) === JSON.stringify(value)) {
          // An unchanged leaf may still be a stored override (e.g. `enabled:
          // false` against a global `true`), so count it as retained.
          if (JSON.stringify(value) !== JSON.stringify(leafAt(base, leaf))
            && !(leaf[0] === 'askStyle' && value === '')) remaining += 1
          continue
        }
        // `askStyle: ''` means "inherit the global" — it must UNSET the
        // workspace leaf, not store an empty string that would override a
        // configured global value with "ask every time".
        if (leaf[0] === 'askStyle' && value === '') {
          if (before !== undefined) ops.push({ op: 'unset', path: ['workspaces', path, ...leaf] })
          continue
        }
        if (JSON.stringify(value) === JSON.stringify(leafAt(base, leaf))) {
          if (before !== undefined) ops.push({ op: 'unset', path: ['workspaces', path, ...leaf] })
          continue
        }
        ops.push({ op: 'set', path: ['workspaces', path, ...leaf], value })
        remaining += 1
      }
      // Nothing left overridden in this workspace: drop the empty entry instead
      // of leaving `workspaces: { path: {} }` behind. Counting retained leaves
      // (not "all ops were unsets") keeps sibling overrides — `enabled`, routes,
      // limits — intact when only `askStyle` is cleared.
      if (ops.length > 0 && remaining === 0) ops.push({ op: 'unset', path: ['workspaces', path] })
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

    /**
     * Display name of an exact route, falling back to the raw id. Same口径 as
     * the settings picker (`m.name || m.id`): a model the catalog has not
     * loaded, no longer lists, or never knew still renders as its id, never blank.
     */
    function displayNameOf(groups, provider, model) {
      const entry = modelOf(groups, provider, model)
      return entry && typeof entry.name === 'string' && entry.name !== '' ? entry.name : model
    }

    // ---------------------------------------------------------------- catalog store

    /**
     * The live model catalog, shared by both role pickers. `refresh()` is wired
     * to the Host events that can change routes; a failed read keeps the last
     * good directory so an offline page still edits the stored routes.
     */
    function createCatalog(load) {
      let state = { status: 'idle', groups: [], default: null, error: null }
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
          if (state.status !== 'ready') publish({ status: 'loading', groups: state.groups, default: state.default ?? null, error: null })
          try {
            const response = await load()
            if (current !== generation) return
            if (response && response.ok && response.value) {
              const def = response.value.default && typeof response.value.default === 'object'
                ? response.value.default
                : null
              publish({
                status: 'ready',
                groups: Array.isArray(response.value.groups) ? response.value.groups : [],
                default: def,
                error: null,
              })
            } else {
              publish({
                status: state.groups.length === 0 ? 'error' : 'ready',
                groups: state.groups,
                default: state.default ?? null,
                error: 'modelCatalog failed',
              })
            }
          } catch (error) {
            if (current !== generation) return
            publish({
              status: state.groups.length === 0 ? 'error' : 'ready',
              groups: state.groups,
              default: state.default ?? null,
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

    // ---------------------------------------------------------------- quota store

    /** Refresh rate limit for every trigger: one true fetch per route per minute. */
    const QUOTA_MIN_INTERVAL_MS = 60000
    /** Hover dwell before a forced refresh; a glance never fires a request. */
    const QUOTA_HOVER_DELAY_MS = 1000
    /** Periodic refresh interval; provider windows are 5h/week scale. */
    const QUOTA_POLL_INTERVAL_MS = 5 * 60 * 1000
    /** The exact /api route the host registers for quota reads (test-facing export). */
    const QUOTA_API_PATH = '/api/dsh-orchestrator/quota'
    /** The channel-relative RPC method: `connection.rpc.call('/api', <method>)`. */
    const QUOTA_RPC_METHOD = 'dsh-orchestrator/quota'
    /** The exact /api route and RPC method for the read-only decision stats table. */
    const DECISION_STATS_API_PATH = '/api/dsh-orchestrator/decision-stats'
    const DECISION_STATS_RPC_METHOD = 'dsh-orchestrator/decision-stats'
    /** The exact /api route and RPC method behind the version chip (check + run). */
    const UPGRADE_RPC_METHOD = 'dsh-orchestrator/upgrade'
    /** The exact /api route and RPC method for the read-only tool catalog. */
    const TOOL_CATALOG_API_PATH = '/api/dsh-orchestrator/tool-catalog'
    const TOOL_CATALOG_RPC_METHOD = 'dsh-orchestrator/tool-catalog'
    /** Successful replies (live or degraded) stay fresh for a minute; a refocus past this refetches. */
    const TOOL_CATALOG_TTL_MS = 60_000
    /** Most suggestion rows the listbox shows at once. */
    const SUGGEST_LIMIT = 8

    /**
     * Percent remaining → chip level, worst window wins: `err` below 10 (red),
     * `warn` at 10–20 (yellow), else `ok` (green). Mirrors the host parser's quotaLevel.
     */
    function quotaLevelOf(windows) {
      let worst = 'ok'
      for (const window of windows) {
        if (!window || typeof window.remainingPct !== 'number') continue
        if (window.remainingPct < 10) return 'err'
        if (window.remainingPct <= 20) worst = 'warn'
      }
      return worst
    }

    /** Window label + percent remaining as `5h 70%`; malformed windows are skipped. */
    function quotaWindowText(window) {
      const label = window && window.key === '5h' ? '5h' : window && window.key === 'w' ? 'W' : window && window.key === 'm' ? 'M' : ''
      if (label === '' || typeof window.remainingPct !== 'number' || !Number.isFinite(window.remainingPct)) return ''
      const pct = Math.min(100, Math.max(0, Math.round(window.remainingPct)))
      return `${label} ${pct}%`
    }

    /** The chip text `5h 70% | W 9%`; only present windows render. */
    function formatQuota(windows) {
      if (!Array.isArray(windows)) return ''
      return windows.map(quotaWindowText).filter(text => text !== '').join(' | ')
    }

    // ---------------------------------------------------------------- version chip

    /** Numeric-triple semver compare; a prerelease ranks below the equal release. Malformed input is never newer. */
    function isNewerVersion(candidate, installed) {
      const a = versionPartsOf(candidate)
      const b = versionPartsOf(installed)
      if (a === null || b === null) return false
      for (let i = 0; i < 3; i += 1) {
        if (a.nums[i] !== b.nums[i]) return a.nums[i] > b.nums[i]
      }
      if (a.pre === null && b.pre === null) return false
      if (a.pre === null) return true
      if (b.pre === null) return false
      const idsA = a.pre.split('.')
      const idsB = b.pre.split('.')
      for (let i = 0; i < Math.max(idsA.length, idsB.length); i += 1) {
        const x = idsA[i]
        const y = idsB[i]
        if (x === undefined) return true
        if (y === undefined) return false
        const xNumeric = /^\d+$/.test(x)
        const yNumeric = /^\d+$/.test(y)
        if (xNumeric && yNumeric) {
          const delta = Number(x) - Number(y)
          if (delta !== 0) return delta > 0
          continue
        }
        if (xNumeric !== yNumeric) return xNumeric
        if (x !== y) return x > y
      }
      return false
    }

    /** `1.2.3-rc.1` → `{nums:[1,2,3], pre:'rc.1'}`; anything else → null. */
    function versionPartsOf(value) {
      const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z][0-9A-Za-z.-]*))?(?:\+[0-9A-Za-z.-]+)?$/.exec(String(value).trim())
      return match === null ? null : { nums: [Number(match[1]), Number(match[2]), Number(match[3])], pre: match[4] !== undefined ? match[4] : null }
    }

    /**
     * The version chip's render state from one check reply. Everything but
     * `up-to-date` stays hidden: the client bundle can be fresh while the host
     * half is still the restarted-old one, and a missing route must not read
     * as a breakage — the chip simply does not render that session.
     */
    function upgradeChipOf(reply, t) {
      if (typeof t !== 'function') t = (key) => key
      if (reply === null || typeof reply !== 'object' || typeof reply.current !== 'string' || reply.current === '') return null
      if (typeof reply.latest !== 'string' || reply.latest === '') return null
      if (reply.updateAvailable !== true) {
        return { state: 'current', text: `v${reply.current} · ${t('versionLatest')}`, button: false }
      }
      return { state: 'update', text: `v${reply.current} → v${reply.latest}`, button: true, latest: reply.latest }
    }

    /** Soonest reset countdown across the windows, as `2h 15m` / `3d`; '' when none discloses one. */
    function quotaResetIn(windows, now = Date.now()) {
      let soonest
      for (const window of windows) {
        if (!window || typeof window.resetsAt !== 'number' || !Number.isFinite(window.resetsAt)) continue
        // An expired or not-set (0) reset must not swallow another window's countdown.
        if (window.resetsAt <= now) continue
        if (soonest === undefined || window.resetsAt < soonest) soonest = window.resetsAt
      }
      if (soonest === undefined) return ''
      let minutes = (soonest - now) / 60000
      if (minutes < 1) return '<1m'
      minutes = Math.round(minutes)
      const days = Math.floor(minutes / 1440)
      if (days >= 1) return `${days}d`
      const hours = Math.floor(minutes / 60)
      minutes -= hours * 60
      if (hours >= 1) return `${hours}h ${minutes}m`
      return `${minutes}m`
    }

    /**
     * Per-route quota cache shared by every surface. `refresh` is rate-limited
     * (one attempt per route per minute), skipped while the page is hidden,
     * gated by `isEnabled` (the quotaEnabled switch — off means zero outbound
     * calls), and merges concurrent calls; a failed refresh keeps the last
     * value and marks it stale — the chip dims instead of vanishing. Returns
     * `null` until a reply carries windows. `force` (hover, role switch,
     * invalidation) asks the host to skip its 5-minute cache; the host's own
     * 1-minute throttle still bounds real fetches.
     */
    function createQuotaStore(call, now = Date.now, isEnabled = () => true) {
      let snapshotByRoute = new Map()
      const listeners = new Set()
      const lastAttempt = new Map()
      const inflight = new Set()

      const publish = () => {
        for (const listener of [...listeners]) {
          try { listener() } catch (_listenerFailure) { /* a broken subscriber must not stop the dock */ }
        }
      }

      const store = {
        snapshot: (route) => (snapshotByRoute.get(route) ?? null),
        subscribe: (listener) => {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        /** The reply's windows decide; an empty/failed reply without an old value leaves the route `null`. */
        refresh: async (route, { force = false } = {}) => {
          if (!isEnabled()) return
          if (typeof route !== 'string' || route === '') return
          if (typeof document !== 'undefined' && document.hidden === true) return
          const at = now()
          const previousAttempt = lastAttempt.get(route)
          if (previousAttempt !== undefined && at - previousAttempt < QUOTA_MIN_INTERVAL_MS) return
          if (inflight.has(route)) return
          lastAttempt.set(route, at)
          inflight.add(route)
          try {
            const result = await call(route, { force })
            // `connection.rpc.call` answers the RemoteResult envelope
            // `{ok, value|error}`; a plain `{windows}` is accepted for tests.
            const payload = result !== null && typeof result === 'object' && result.ok === true && result.value !== undefined && typeof result.value === 'object'
              ? result.value
              : (result !== null && typeof result === 'object' && result.ok === undefined ? result : null)
            const windows = payload !== null && Array.isArray(payload.windows) ? payload.windows : []
            const stale = payload !== null && payload.stale === true
            const previous = snapshotByRoute.get(route)
            if (windows.length === 0) {
              if (previous !== undefined) {
                snapshotByRoute.set(route, { ...previous, stale: true })
                publish()
              }
              return
            }
            snapshotByRoute.set(route, { text: formatQuota(windows), windows, stale })
            publish()
          } catch (_callFailure) {
            // The host could not answer (network hiccup, 5xx): keep whatever
            // the route had and dim it, like an empty reply above.
            const previous = snapshotByRoute.get(route)
            if (previous !== undefined && previous.stale !== true) {
              snapshotByRoute.set(route, { ...previous, stale: true })
              publish()
            }
          } finally {
            inflight.delete(route)
          }
        },
        /**
         * Drop freshness for every cached route (Host events that can change
         * routes/keys). Old snapshots stay visible and are re-pulled right
         * away, forced: the rate limit is cleared and the host is asked to
         * skip its cache, so a changed key/baseURL takes effect at once;
         * the chip updates in place instead of vanishing.
         */
        invalidateAll: () => {
          lastAttempt.clear()
          for (const route of snapshotByRoute.keys()) void store.refresh(route, { force: true })
          publish()
        },
        /** Periodic tick: refresh routes currently cached (visible, non-stale ones follow their TTL). */
        tick: () => {
          if (!isEnabled()) return
          if (typeof document !== 'undefined' && document.hidden === true) return
          for (const route of snapshotByRoute.keys()) void store.refresh(route)
        },
      }
      return store
    }

    /** Module-level quota store; created in `apply` where `pluginCtx` is live. */
    let quotaStore = null

    // ---------------------------------------------------------------- styles

    const S = {
      intro: { margin: 0, maxWidth: '72ch', color: 'var(--orc-cfg-ink-2, var(--dsw-alias-label-secondary))' },
      section: {
        border: '1px solid var(--orc-cfg-line, var(--dsw-alias-border-l2))',
        borderRadius: '10px',
        padding: '14px 16px',
        display: 'grid',
        gap: '12px',
        background: 'var(--orc-cfg-surface-2, var(--dsw-alias-bg-layer-1))',
      },
      sectionHead: { display: 'flex', alignItems: 'baseline', gap: '8px', flexWrap: 'wrap' },
      sectionTitle: { margin: 0, fontSize: '13px', fontWeight: 600 },
      sectionDesc: { margin: 0, color: 'var(--orc-cfg-ink-2, var(--dsw-alias-label-secondary))', fontSize: '12px' },
      grid: { display: 'grid', gap: '14px 16px', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', alignItems: 'start' },
      label: { fontSize: '13px', fontWeight: 500, color: 'var(--orc-cfg-ink, var(--dsw-alias-label-primary))' },
      hint: { fontSize: '12px', lineHeight: 1.5, color: 'var(--orc-cfg-ink-3, var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary)))', margin: 0 },
      control: {
        width: '100%',
        height: '36px',
        lineHeight: '20px',
        boxSizing: 'border-box',
        padding: '6px 10px',
        borderRadius: '6px',
        border: '1px solid var(--orc-cfg-line, var(--dsw-alias-border-l2))',
        background: 'var(--orc-cfg-surface, var(--dsw-alias-bg-base))',
        color: 'var(--orc-cfg-ink, var(--dsw-alias-label-primary))',
        font: 'inherit',
        fontSize: '13px',
      },
      switchRow: { display: 'flex', alignItems: 'flex-start', gap: '8px' },
      switch: { marginTop: '2px', accentColor: 'var(--orc-cfg-accent, var(--dsw-alias-state-business-primary))' },
      footer: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' },
      status: { margin: 0, fontSize: '12px', color: 'var(--orc-cfg-ink-2, var(--dsw-alias-label-secondary))', flex: '1 1 220px' },
      error: { margin: 0, fontSize: '12px', color: 'var(--orc-cfg-danger, var(--dsw-alias-state-error-primary))' },
      feedback: { margin: 0, fontSize: '12px', color: 'var(--orc-cfg-ink-2, var(--dsw-alias-label-secondary))', minWidth: 0 },
      feedbackOk: { margin: 0, fontSize: '12px', fontWeight: 550, color: 'var(--orc-cfg-ok, var(--dsw-alias-state-success-primary))', minWidth: 0 },
      feedbackWarn: { margin: 0, fontSize: '12px', color: 'var(--orc-cfg-warn, var(--dsw-alias-state-warn-primary))', minWidth: 0 },
      warn: {
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        flexWrap: 'wrap',
        margin: 0,
        padding: '8px 12px',
        borderRadius: '6px',
        fontSize: '12px',
        color: 'var(--orc-cfg-danger, var(--dsw-alias-state-error-primary))',
        background: 'color-mix(in srgb, var(--orc-cfg-danger, var(--dsw-alias-state-error-primary)) 10%, transparent)',
        border: '1px solid color-mix(in srgb, var(--orc-cfg-danger, var(--dsw-alias-state-error-primary)) 30%, transparent)',
      },
      warnText: { margin: 0, flex: '1 1 240px' },
      suggest: {
        display: 'grid',
        gap: '2px',
        margin: 0,
        padding: '4px',
        listStyle: 'none',
        border: '1px solid var(--orc-cfg-line, var(--dsw-alias-border-l2))',
        borderRadius: '8px',
        background: 'var(--orc-cfg-surface-2, var(--dsw-alias-bg-layer-1))',
      },
      suggestRow: {
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        padding: '4px 8px',
        borderRadius: '6px',
        cursor: 'pointer',
        fontSize: '12px',
        color: 'var(--orc-cfg-ink, var(--dsw-alias-label-primary))',
      },
      suggestRowActive: { background: 'var(--orc-cfg-bg, var(--dsw-alias-bg-module-platform))' },
      suggestName: {
        fontFamily: 'var(--orc-cfg-font-mono, var(--dsw-alias-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace))',
        whiteSpace: 'nowrap',
      },
      suggestDesc: {
        flex: '1 1 auto',
        minWidth: 0,
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
        color: 'var(--orc-cfg-ink-2, var(--dsw-alias-label-secondary))',
      },
      badge: {
        fontSize: '11px',
        padding: '1px 6px',
        borderRadius: '999px',
        border: '1px solid var(--orc-cfg-line, var(--dsw-alias-border-l2))',
        color: 'var(--orc-cfg-ink-2, var(--dsw-alias-label-secondary))',
        whiteSpace: 'nowrap',
      },
      badgeUsed: {
        fontSize: '11px',
        padding: '1px 6px',
        borderRadius: '999px',
        color: 'var(--orc-cfg-ok, var(--dsw-alias-state-success-primary))',
        border: '1px solid color-mix(in srgb, var(--orc-cfg-ok, var(--dsw-alias-state-success-primary)) 30%, transparent)',
        whiteSpace: 'nowrap',
      },
      badgeMuted: {
        fontSize: '11px',
        padding: '1px 6px',
        borderRadius: '999px',
        border: '1px solid var(--orc-cfg-line, var(--dsw-alias-border-l2))',
        color: 'var(--orc-cfg-ink-2, var(--dsw-alias-label-secondary))',
        opacity: 0.7,
        whiteSpace: 'nowrap',
      },
      // `fontFamily` longhand, NOT the `font` shorthand: the selected tab
      // merges `S.scopeActive` (fontWeight 600) over this object, and a
      // shorthand here reset the weight to 400 (10-host-render-verification
      // defect 5). Font inheritance itself stays covered by the PANEL_CSS
      // `:where(button,input,select,textarea){font:inherit}` reset.
      button: {
        padding: '5px 12px',
        borderRadius: '6px',
        border: '1px solid var(--orc-cfg-line, var(--dsw-alias-border-l2))',
        background: 'transparent',
        color: 'var(--orc-cfg-ink, var(--dsw-alias-label-primary))',
        fontFamily: 'inherit',
        fontSize: '12px',
        cursor: 'pointer',
      },
      primary: {
        padding: '5px 12px',
        borderRadius: '6px',
        border: '1px solid var(--orc-cfg-accent, var(--dsw-alias-brand-primary))',
        background: 'var(--orc-cfg-accent, var(--dsw-alias-brand-primary))',
        color: 'var(--orc-cfg-accent-ink, var(--orc-cfg-ink, var(--dsw-alias-label-primary)-foreground))',
        font: 'inherit',
        fontSize: '12px',
        cursor: 'pointer',
      },
      // Destructive answer button of the delete-combo ask (prototype's
      // btn--danger); colors only, layout keys stay out of inline styles.
      buttonDanger: {
        padding: '5px 12px',
        borderRadius: '6px',
        border: '1px solid var(--orc-cfg-danger, var(--dsw-alias-state-error-primary))',
        background: 'var(--orc-cfg-danger, var(--dsw-alias-state-error-primary))',
        color: 'var(--orc-cfg-bg, #fff)',
        font: 'inherit',
        fontSize: '12px',
        cursor: 'pointer',
      },
      // Inline second-confirmation rows (delete combo, upgrade): question text
      // left, answer buttons right, wrapping under narrow containers.
      confirmRow: {
        display: 'flex',
        alignItems: 'center',
        gap: '10px',
        flexWrap: 'wrap',
        margin: 0,
        padding: '8px 12px',
        borderRadius: '6px',
        border: '1px solid var(--orc-cfg-line, var(--dsw-alias-border-l2))',
        background: 'var(--orc-cfg-bg, var(--dsw-alias-bg-module-platform))',
      },
      confirmText: {
        margin: 0,
        fontSize: '12px',
        lineHeight: 1.5,
        color: 'var(--orc-cfg-ink, var(--dsw-alias-label-primary))',
        flex: '1 1 260px',
        minWidth: 0,
      },
      // Scroll / padding / column width live in PANEL_CSS `.dsh-orc-cfg--panel`
      // now; inline layout keys here would override those class rules.
      panel: { boxSizing: 'border-box' },
      panelHead: { display: 'grid', gap: '6px', maxWidth: '72ch', marginBottom: '2px' },
      panelTitle: { margin: 0, fontSize: '20px', fontWeight: 600, lineHeight: 1.3 },
      panelDesc: { margin: 0, fontSize: '13px', lineHeight: 1.55, color: 'var(--orc-cfg-ink-2, var(--dsw-alias-label-secondary))' },
      scopeGroup: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' },
      scopeLabel: { fontSize: '12px', color: 'var(--orc-cfg-ink-2, var(--dsw-alias-label-secondary))', marginRight: '2px' },
      scopeActive: {
        borderColor: 'var(--orc-cfg-accent, var(--dsw-alias-brand-primary))',
        background: 'var(--orc-cfg-bg, var(--dsw-alias-bg-module-platform))',
        fontWeight: 600,
      },
      tabRow: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' },
      chipIdle: {
        fontSize: '12px',
        color: 'var(--orc-cfg-ink-2, var(--dsw-alias-label-secondary))',
        padding: '4px 10px',
        borderRadius: '999px',
        border: '1px solid var(--orc-cfg-line, var(--dsw-alias-border-l2))',
        whiteSpace: 'nowrap',
        fontVariantNumeric: 'tabular-nums',
      },
      chipUpdate: {
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        fontSize: '12px',
        color: 'var(--orc-cfg-warn, var(--dsw-alias-state-warn-primary))',
        padding: '4px 10px',
        borderRadius: '999px',
        border: '1px solid color-mix(in srgb, var(--orc-cfg-warn, var(--dsw-alias-state-warn-primary)) 35%, transparent)',
        background: 'color-mix(in srgb, var(--orc-cfg-warn, var(--dsw-alias-state-warn-primary)) 10%, transparent)',
        whiteSpace: 'nowrap',
        fontVariantNumeric: 'tabular-nums',
      },
      chipUpgraded: {
        fontSize: '12px',
        color: 'var(--orc-cfg-ok, var(--dsw-alias-state-success-primary))',
        padding: '4px 10px',
        borderRadius: '999px',
        border: '1px solid color-mix(in srgb, var(--orc-cfg-ok, var(--dsw-alias-state-success-primary)) 30%, transparent)',
        background: 'color-mix(in srgb, var(--orc-cfg-ok, var(--dsw-alias-state-success-primary)) 8%, transparent)',
        whiteSpace: 'nowrap',
      },
      chipFailed: {
        fontSize: '12px',
        color: 'var(--orc-cfg-danger, var(--dsw-alias-state-error-primary))',
        padding: '4px 10px',
        borderRadius: '999px',
        border: '1px solid color-mix(in srgb, var(--orc-cfg-danger, var(--dsw-alias-state-error-primary)) 30%, transparent)',
        whiteSpace: 'normal',
        maxWidth: '48ch',
      },
    }

    // ---------------------------------------------------------------- components

    /**
     * One writable field row as the three-column grid of PANEL_CSS
     * (info / control / feedback; 03-ia-design-spec-v2 §6.2, §9.2). Layout
     * lives entirely in the `dsh-orc-cfg__row` classes so the container
     * queries can reflow it (2 columns < 680px, 1 column < 480px); colors may
     * stay inline on the cells.
     *
     * The extra `dsh-orc-cfg__cell` wrapper is the row's own inline-size
     * container: when the Field lands inside an `S.grid` cell (routing,
     * decision backend, loop limits, …) the row measures its cell, not the
     * whole body, and the `dsh-orc-cfg__cell` container query stacks it
     * vertically instead of crushing the three-column grid into ~170px
     * (10-host-render-verification defect 1). A row cannot query itself, so
     * the wrapper is what makes the stacking measurable.
     */
    function Field({ label, hint, children, field, feedback = null }) {
      return h('div', { className: 'dsh-orc-cfg__cell' },
        h('div', { className: 'dsh-orc-cfg__row', 'data-field-row': field },
          h('div', { className: 'dsh-orc-cfg__info' },
            h('label', { className: 'dsh-orc-cfg__label', style: S.label }, label),
            hint ? h('p', { className: 'dsh-orc-cfg__hint', style: S.hint }, hint) : null,
          ),
          h('div', { className: 'dsh-orc-cfg__control' },
            children,
          ),
          feedback,
        ),
      )
    }

    function RoleSection({ role, t, values, groups, catalogStatus, disabled, onRoute, onRouteCommit = null, onRouteType = null, error, errorId, feedback = null }) {
      // A route error marks every control of the route invalid (the failure is
      // about the route as a whole); aria-describedby targets the section's
      // `data-error` node. Cleared together with the error (defect 2).
      const invalidProps = error !== null && errorId !== undefined
        ? { 'aria-invalid': true, 'aria-describedby': errorId }
        : {}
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
        error ? h('p', { style: S.error, 'data-error': `${role}`, id: errorId }, error) : null,
        feedback,
        h('div', { style: S.grid },
          h(Field, { label: t('provider'), field: `${role}.provider` },
            h('select', {
              style: S.control,
              value: route.provider,
              disabled,
              'aria-label': `${role === 'planner' ? 'Planner' : 'Executor'} ${t('provider')}`,
              'data-field': `${role}.provider`,
              ...invalidProps,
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
                ...invalidProps,
                // Free-text model id: typing only updates the draft; the write
                // fires on blur (or when the route changes / the page is left).
                onChange: event => { (onRouteType || onRoute)(role, 'model', event.target.value) },
                onBlur: () => { if (onRouteCommit !== null) onRouteCommit() },
              })
              : h('select', {
                style: S.control,
                value: route.model,
                disabled,
                'aria-label': `${role === 'planner' ? 'Planner' : 'Executor'} ${t('model')}`,
                'data-field': `${role}.model`,
                ...invalidProps,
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
              ...invalidProps,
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
    /** Tab order of the four configuration sections (03-ia-design-spec-v2 §2). */
    const TAB_KEYS = ['models', 'loop', 'decision', 'tools']
    // Inline write feedback (per field row): a write that settles within
    // SAVING_VISIBLE_AFTER_MS never flashes 「保存中」; 「已保存」 stays for
    // SAVED_VISIBLE_MS. Typing in a text/number field writes nothing until
    // the field loses focus, so the typing window stays silent too.
    const SAVING_VISIBLE_AFTER_MS = 150
    const SAVED_VISIBLE_MS = 2500

    /**
     * The shared configuration body of both host slots. `layout` selects the
     * path (03-ia-design-spec-v2 §9.1): `'panel'` (sidebar slot) or `'row'`
     * (plugins row). Exactly one element per path carries the token-scope root
     * class `.dsh-orc-cfg`; the panel path's root is OrchestratorPanel's outer
     * shell, so this body stays neutral (`dsh-orc-cfg__body` only) and no row
     * rule can ever hit it.
     */
    function FormBody({ t, state, mutate, layout }) {
      const snapshot = state
      const [catalog, setCatalog] = useState(() => (catalogStore !== null ? catalogStore.snapshot() : { status: 'idle', groups: [], error: null }))
      const [draft, setDraft] = useState(null)
      const [fieldErrors, setFieldErrors] = useState({})
      // Inline write feedback per field row: 'saving' | 'saved' | 'warn'
      // (blocked by another field's validation error). Success feedback is
      // deliberately NOT a live region: with every field autosaving, per-row
      // announcements would be noise (03-ia-design-spec-v2 §6.2).
      const [fieldFeedback, setFieldFeedback] = useState({})
      const savedTimersRef = useRef({})
      // Sticky tab bar of the panel path; measured live so `--orc-cfg-bar-h`
      // (scroll-padding-top) follows wrapped labels instead of a CSS constant.
      const barRef = useRef(null)
      const [notice, setNotice] = useState(null)
      // Field errors merge per key: a whole-map replace would hide every error
      // but the last one when several fields are invalid at once. `comboNew`
      // (the create-combo input) is managed locally, not by validate(), so it
      // survives both a failed and a successful write.
      const setFieldError = (key, error) => {
        setFieldErrors(prev => {
          const next = { ...prev }
          if (error === null) delete next[key]
          else next[key] = error
          return next
        })
      }
      // Replace all config-field keys with validate()'s result, keeping the
      // local create-combo error untouched.
      const applyValidateErrors = (fields) => {
        setFieldErrors(prev => {
          const next = Object.hasOwn(prev, 'comboNew') ? { comboNew: prev.comboNew } : {}
          return Object.assign(next, fields)
        })
      }
      const clearSavedTimer = (field) => {
        const timer = savedTimersRef.current[field]
        if (timer !== undefined) { clearTimeout(timer); delete savedTimersRef.current[field] }
      }
      const setFieldFeedbackKind = (field, kind) => {
        setFieldFeedback(prev => {
          const next = { ...prev }
          if (kind === null) delete next[field]
          else next[field] = kind
          return next
        })
      }
      // 「已保存」 for 2.5s; re-saving the same field resets its timer.
      const showSavedFeedback = (field) => {
        clearSavedTimer(field)
        setFieldFeedbackKind(field, 'saved')
        savedTimersRef.current[field] = setTimeout(() => {
          delete savedTimersRef.current[field]
          setFieldFeedback(prev => {
            if (prev[field] !== 'saved') return prev
            const next = { ...prev }
            delete next[field]
            return next
          })
        }, SAVED_VISIBLE_MS)
      }
      const clearAllFeedback = () => {
        for (const timer of Object.values(savedTimersRef.current)) clearTimeout(timer)
        savedTimersRef.current = {}
        setFieldFeedback({})
      }
      // Clear stale cross-field validation warnings once a write succeeds (or
      // resolves as a clean no-op), while preserving 'saved'/'saving' on rows.
      const clearWarnFeedback = () => {
        setFieldFeedback(prev => {
          let changed = false
          const next = { ...prev }
          for (const [k, v] of Object.entries(next)) {
            if (v === 'warn') { delete next[k]; changed = true }
          }
          return changed ? next : prev
        })
      }
      // The inline feedback slot of a field row (`data-feedback`). Deliberately
      // no aria-live/role: failures go through the notice bar's role=alert.
      const fbSpan = (key, slotKey = key) => {
        const kind = fieldFeedback[key]
        if (kind === undefined) return null
        return h('span', {
          className: 'dsh-orc-cfg__feedback',
          style: kind === 'saved' ? S.feedbackOk : kind === 'warn' ? S.feedbackWarn : S.feedback,
          'data-feedback': slotKey,
          'data-feedback-state': kind,
        },
        kind === 'saved' ? t('saveSaved') : kind === 'saving' ? t('saveSaving') : t('autosaveInvalid'))
      }
      // DOM id of a field row's inline error node (`data-error='<key>'`). The
      // control's aria-describedby points here so a screen reader announces the
      // failure from the control itself, not only from the inline text
      // (10-host-render-verification defect 2).
      const errorNodeId = (key) => `dsh-orc-cfg-err-${key}`
      // Every writable control with a merged error advertises it:
      // aria-invalid on the control itself + aria-describedby to the row's
      // error node. Both clear with the error; the invalid value still stays
      // in the draft and is never written (the 零写入 contract is unchanged).
      const invalidProps = (key) => (fieldErrors[key] !== undefined
        ? { 'aria-invalid': true, 'aria-describedby': errorNodeId(key) }
        : {})
      const [scope, setScope] = useState(() => readScopeChoice() || GLOBAL_SCOPE)
      const [comboTab, setComboTab] = useState('orchestrator')
      // Four top-level tabs (03-ia-design-spec-v2 §2); `models` is the default
      // because it answers "who is working" (routes first). All four tabpanels
      // stay mounted and inactive ones only flip `hidden`, so the tools-page
      // fields remain in the default render tree (05 §2.2).
      const [pageTab, setPageTab] = useState('models')
      // Decision telemetry: 'loading' until the first Decision-tab read
      // settles, then 'ready' or 'failed'. Failures must not masquerade as
      // “no data” (03-ia-design-spec-v2 §8.2); no old table is kept.
      const [decisionStats, setDecisionStats] = useState({ status: 'loading', value: null })
      // Version chip: one `check` per mount (plus explicit retries via
      // `checkEpoch`), one `run` per click. `check` is only a version string
      // — the chip stays hidden while it is pending or failed, so an old host
      // (route not registered yet) shows nothing.
      const [upgrade, setUpgrade] = useState({ phase: 'idle', reply: null })
      const [checkEpoch, setCheckEpoch] = useState(0)
      // Inline second-confirmation asks (03-ia-design-spec-v2 §6.5): the combo
      // ask holds the name awaiting confirmation, the upgrade ask is open/closed.
      // Both collapse on cancel or once the issued request settles — success and
      // failure alike; failures are owned by the chip failed state (upgrade) or
      // the notice bar (writes), never by the ask block itself.
      const [deleteAsk, setDeleteAsk] = useState(null)
      const [upgradeAsk, setUpgradeAsk] = useState(false)
      // Set between the confirm click and the delete write's settle: guards
      // re-entry, keeps the ask block open with aria-disabled buttons, and arms
      // the settle-and-collapse effect below.
      const deleteSettleRef = useRef(null)
      // Same tick double-click guard for upgrade-confirm (a ref read is the only
      // synchronous guard; state lags one render).
      const upgradeLockRef = useRef(false)
      const [newComboName, setNewComboName] = useState('')
      const [workspaceRows, setWorkspaceRows] = useState(() => (workspaceStore !== null ? workspaceStore.snapshot() : []))
      // Sticky editor mode for askStyle: 'auto' follows the stored value, but
      // once the user picks "specific categories" the row stays visible even
      // while the encoded value is still 'none' (empty selection). Without
      // this, selecting custom mode would immediately hide its own checkboxes.
      const [askMode, setAskMode] = useState('auto')
      // Raw text for the plannerExtraTools input: while non-null it holds the
      // user's exact keystrokes (so a trailing comma isn't swallowed by the
      // controlled round-trip); blur / scope change resets it to null.
      const [extraToolsText, setExtraToolsText] = useState(null)
      // Set while an explicit reset-to-global is pending for plannerExtraTools,
      // so the override badge clears before the Host snapshot catches up.
      const [extraToolsReset, setExtraToolsReset] = useState(false)
      // Tool catalog for the plannerExtraTools input: fetched once on mount,
      // reused while fresh (60s TTL), refetched on tab switch / refocus when
      // stale (03-ia-design-spec-v2 §8.3).
      const [toolCatalog, setToolCatalog] = useState({ status: 'idle', reply: null })
      const [suggestOpen, setSuggestOpen] = useState(false)
      const [suggestIndex, setSuggestIndex] = useState(0)
      // The last successfully written values (keyed by effective scope), the
      // pending write, and a change parked behind an in-flight write.
      const baseRef = useRef(null)
      const pendingRef = useRef(null)
      const queuedRef = useRef(null)
      // Typed-but-uncommitted draft (text/number inputs write on blur, never
      // per keystroke). `dirty` marks a draft that still has to be handed to
      // the write path; `values` is the latest draft, and `field` its
      // row-feedback key. Comparing `values` by reference on a write's success
      // lets it clear only the draft it actually saved — a newer draft typed
      // while that write was in flight survives.
      const dirtyRef = useRef(false)
      const draftValuesRef = useRef(null)
      const draftFieldRef = useRef(null)
      // Latest `flushTyped`, for the unmount cleanup registered once on mount.
      const flushRef = useRef(null)
      const catalogLiveRef = useRef(false)
      const catalogInFlightRef = useRef(false)
      const loadToolCatalog = () => {
        const host = pluginCtx
        if (host === null) {
          if (catalogLiveRef.current) setToolCatalog({ status: 'failed', reply: null })
          return
        }
        const connection = typeof host.get === 'function' ? host.get('connection') : host.connection
        if (!connection || typeof connection.rpc?.call !== 'function') {
          if (catalogLiveRef.current) setToolCatalog({ status: 'failed', reply: null })
          return
        }
        const memo = toolCatalogMemo
        if (memo !== null && Date.now() - memo.at < TOOL_CATALOG_TTL_MS) {
          if (catalogLiveRef.current) setToolCatalog({ status: 'ready', reply: memo.reply })
          return
        }
        if (catalogInFlightRef.current) return
        catalogInFlightRef.current = true
        // Keep the previous reply during the fetch so the list does not blink.
        if (catalogLiveRef.current) setToolCatalog(prev => ({ status: 'loading', reply: prev.reply }))
        connection.rpc.call('/api', TOOL_CATALOG_RPC_METHOD, {})
          .then(result => {
            if (!catalogLiveRef.current) return
            const value = result && typeof result === 'object' && result.ok === true
              ? result.value
              : result && typeof result === 'object' && result.ok === undefined
                ? result
                : null
            if (value && typeof value === 'object' && typeof value.source === 'string' && Array.isArray(value.tools)) {
              toolCatalogMemo = { at: Date.now(), reply: value }
              setToolCatalog({ status: 'ready', reply: value })
            } else {
              setToolCatalog(prev => ({ status: 'failed', reply: prev.reply }))
            }
          })
          .catch(() => { if (catalogLiveRef.current) setToolCatalog(prev => ({ status: 'failed', reply: prev.reply })) })
          .finally(() => { catalogInFlightRef.current = false })
      }
      useEffect(() => (catalogStore === null
        ? undefined
        : catalogStore.subscribe(() => { setCatalog(catalogStore.snapshot()) })), [])
      useEffect(() => (workspaceStore === null
        ? undefined
        : workspaceStore.subscribe(() => { setWorkspaceRows(workspaceStore.snapshot()) })), [])
      // Leaving the page (panel closed, host unmounted the body): commit an
      // uncommitted typed draft instead of dropping it. `flushRef` always
      // points at the latest render's flushTyped.
      useEffect(() => () => {
        if (flushRef.current !== null) flushRef.current()
      }, [])
      // Tool catalog (03-ia-design-spec-v2 §8.3, 05 §2.3): two effects so a
      // response in flight is never dropped by a tab change.
      // - Mount effect: one fetch on mount regardless of the active tab; the
      //   live and in-flight flags only reset when FormBody unmounts.
      // - Tab effect: refetches on every tab switch only after the 60s TTL —
      //   loadToolCatalog reuses the fresh memo (no request) otherwise, and
      //   never touches the live flag.
      useEffect(() => {
        catalogLiveRef.current = true
        loadToolCatalog()
        return () => {
          catalogLiveRef.current = false
          catalogInFlightRef.current = false
        }
      }, [])
      useEffect(() => { loadToolCatalog() }, [pageTab])
      // Read-only stats: one RPC when the Decision tab opens — no polling
      // while the tab stays open (05 §2.5). `ok:false`, a malformed envelope,
      // an exception, or a missing connection service all surface as a
      // distinct failed state; the previous table is never kept.
      useEffect(() => {
        if (pageTab !== 'decision') return
        let live = true
        const host = pluginCtx
        const connection = host === null ? null : typeof host.get === 'function' ? host.get('connection') : host.connection
        if (!connection || typeof connection.rpc?.call !== 'function') {
          if (live) setDecisionStats({ status: 'failed', value: null })
          return
        }
        if (live) setDecisionStats({ status: 'loading', value: null })
        connection.rpc.call('/api', DECISION_STATS_RPC_METHOD, {})
          .then(result => {
            if (!live) return
            if (result && typeof result === 'object' && result.ok === false) {
              setDecisionStats({ status: 'failed', value: null })
              return
            }
            const value = result && typeof result === 'object' && result.ok === true ? result.value : result && result.ok === undefined ? result : null
            if (value && typeof value === 'object') setDecisionStats({ status: 'ready', value })
            else setDecisionStats({ status: 'failed', value: null })
          })
          .catch(() => { if (live) setDecisionStats({ status: 'failed', value: null }) })
        return () => { live = false }
      }, [pageTab])

      // One version check per mount (re-armed only by bumping `checkEpoch` —
      // the retry button — never by phase changes, so settling a check cannot
      // loop into another one). A missing connection, a missing route, or a
      // failed call all leave the chip hidden — never a red error on a
      // cosmetic chip.
      useEffect(() => {
        let live = true
        const host = pluginCtx
        const connection = host !== null && typeof host.get === 'function' ? host.get('connection') : null
        if (!connection || typeof connection.rpc?.call !== 'function') return undefined
        setUpgrade(current => (current.phase === 'checking' ? current : { phase: 'checking', reply: null }))
        connection.rpc.call('/api', UPGRADE_RPC_METHOD, { action: 'check' })
          .then(result => {
            if (!live) return
            const value = result && result.ok === true && result.value && typeof result.value === 'object' ? result.value : null
            setUpgrade({ phase: 'idle', reply: value })
          })
          .catch(() => { if (live) setUpgrade({ phase: 'idle', reply: null }) })
        return () => { live = false }
      }, [checkEpoch])

      // Panel path only: measure the sticky bar's real height into
      // `--orc-cfg-bar-h` on the `.dsh-orc-cfg--panel` scroll root (used by its
      // scroll-padding-top) and flag ≤480px containers via `data-narrow`. A CSS
      // constant cannot track wrapped tabs (03-ia-design-spec-v2 §9.2/§9.4).
      // Everything is guarded: fake-DOM tests and hostile hosts have neither
      // the element nor ResizeObserver, and must not throw.
      useEffect(() => {
        if (layout !== 'panel') return undefined
        const bar = barRef.current
        if (!bar || typeof bar.closest !== 'function') return undefined
        const rootEl = typeof bar.closest === 'function' ? bar.closest('.dsh-orc-cfg--panel') : null
        const bodyEl = bar.parentElement
        if (!rootEl || !bodyEl) return undefined
        const measure = () => {
          try {
            const style = typeof rootEl.style === 'object' && rootEl.style !== null ? rootEl.style : null
            if (style && typeof style.setProperty === 'function') {
              style.setProperty('--orc-cfg-bar-h', `${bar.offsetHeight}px`)
            }
            const width = typeof bodyEl.getBoundingClientRect === 'function' ? bodyEl.getBoundingClientRect().width : 0
            if (typeof rootEl.setAttribute === 'function') {
              rootEl.setAttribute('data-narrow', width > 0 && width < 480 ? '1' : '0')
            }
          } catch {
            // Cosmetic measurement only; never break rendering over it.
          }
        }
        if (typeof ResizeObserver === 'undefined') return undefined
        const observer = new ResizeObserver(() => { measure() })
        try {
          observer.observe(bodyEl)
          observer.observe(bar)
        } catch {
          return undefined
        }
        measure()
        return () => { observer.disconnect() }
      }, [layout])

      /** Run the upgrade, then re-check so the chip reflects the new pin. */
      const runUpgrade = () => {
        if (upgrade.phase === 'running' || upgrade.phase === 'checking') return
        const reply = upgrade.reply
        const chip = upgradeChipOf(reply)
        if (chip === null || !chip.button) return
        setUpgrade(current => ({ ...current, phase: 'running' }))
        const host = pluginCtx
        const connection = host !== null && typeof host.get === 'function' ? host.get('connection') : null
        if (!connection || typeof connection.rpc?.call !== 'function') {
          setUpgrade({ phase: 'failed', reply })
          return
        }
        const localeService = host !== null ? host.locale : undefined
        const localeSnapshot = localeService !== undefined
          ? (typeof localeService.getLocale === 'function'
            ? localeService.getLocale()
            : typeof localeService.getSnapshot === 'function' ? localeService.getSnapshot() : null)
          : null
        const locale = localeSnapshot !== null && localeSnapshot.active === 'zh' ? 'zh' : 'en'
        connection.rpc.call('/api', UPGRADE_RPC_METHOD, { action: 'run', target: chip.latest, locale })
          .then(result => {
            const value = result && result.ok === true && result.value && typeof result.value === 'object' ? result.value : null
            const version = value !== null && typeof value.version === 'string' ? value.version : null
            if (version === null) {
              const message = result && result.error && typeof result.error.message === 'string' && result.error.message !== '' ? result.error.message : undefined
              setUpgrade({ phase: 'failed', reply, error: message })
              return
            }
            setUpgrade({
              phase: 'done',
              upgradedTo: version,
              application: value.application === 'applied' ? 'applied' : 'restart-required',
            })
          })
          .catch(error => {
            const message = error && typeof error.message === 'string' && error.message !== '' ? error.message : undefined
            setUpgrade({ phase: 'failed', reply, error: message })
          })
      }

      /** Re-arm the version check after a failed run (or a later look). */
      const retryUpgrade = () => {
        setUpgrade(current => ({ phase: 'idle', reply: current.reply }))
        setCheckEpoch(epoch => epoch + 1)
      }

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
      const serverAccepted = scopedPath === null ? globalDraft : applied(globalDraft, previousOverride)
      // The base tracks our own successful writes so consecutive autosaves diff
      // against what we last sent, not a stale Host snapshot that has not caught up.
      const accepted = baseRef.current !== null && baseRef.current.scope === effectiveScope
        ? baseRef.current.values : serverAccepted
      const values = draft !== null ? draft.values : accepted
      // Named combos are global-only; the role editors and the footer follow
      // the selected tab, falling back to an empty route for a combo removed
      // by an edit elsewhere.
      const routeErrorPrefix = comboTab === 'orchestrator' ? '' : `combos.${comboTab}.`
      const activeRoutes = comboTab === 'orchestrator'
        ? values
        : (values.combos[comboTab] || { planner: routeOf(null, 'planner'), executor: routeOf(null, 'executor') })
      // Footer "currently effective" line reflects Host-confirmed `accepted`,
      // never unsaved or invalid draft edits.
      const effectiveRoutes = comboTab === 'orchestrator'
        ? accepted
        : (accepted.combos[comboTab] || { planner: routeOf(null, 'planner'), executor: routeOf(null, 'executor') })
      const usable = snapshot !== undefined && snapshot.status === 'ready'
      const writable = usable && snapshot.writable === true
      // Only a write in flight counts as saving; the refused/thrown payload
      // object keeps the notice bar's Retry clickable until a Retry succeeds.
      const saving = pendingRef.current === true
      const disabled = !writable

      // Targeted rollback for a failed combo deletion (09-delete-failure-decision
      // §3): the host still holds the combo (refusal keeps the accepted doc;
      // a thrown write never applied), so the optimistic draft must show the
      // row again. Merge only the deleted combo from `base` back into the
      // current draft — never `setDraft(null)`, which would drop every other
      // field's concurrent edits. `pendingRef.values` stays deletion-shaped so
      // Retry still re-sends exactly the same unset.
      const restoreFailedComboDelete = (draftValue, baseValues, ops) => {
        const deleted = ops.find(op =>
          op !== null && typeof op === 'object'
          && op.op === 'unset' && Array.isArray(op.path)
          && op.path.length === 2 && op.path[0] === 'combos')
        if (deleted === undefined || draftValue === null) return draftValue
        const name = deleted.path[1]
        const draftCombos = draftValue.values.combos
        const baseCombos = baseValues.combos
        if (baseCombos === undefined || !Object.hasOwn(baseCombos, name)) return draftValue
        if (draftCombos !== undefined && Object.hasOwn(draftCombos, name)) return draftValue
        return {
          ...draftValue,
          values: { ...draftValue.values, combos: { ...draftCombos, [name]: baseCombos[name] } },
        }
      }

      // One write of `next`; called by every autosave. `revision` is left to
      // the Host's fence chain (`expectedRevision ?? pendingRevision ??
      // snapshot.revision`) so a Retry after a conflict never re-sends a stale
      // revision. `after` runs once this write settles, so a queued change
      // never overlaps it. `field` is the edited field's key: it routes the
      // inline row feedback (03-ia-design-spec-v2 §6.2, 05 §3.2-2).
      const commit = async (next, scopePath, base, after, unsetLeaves = null, field = null) => {
        if (!mutate || !writable) { if (after) after(); return }
        const errors = validate(next, t)

        if (errors.length > 0) {
          // Validation feedback lives on the field rows only: the notice bar
          // is reserved for writes that were sent and refused/threw.
          const invalidFields = errorsToFields(errors, t)
          applyValidateErrors(invalidFields)
          pendingRef.current = null
          // A legal field blocked by another field's error shows the shared
          // warning on its own row; the invalid fields keep their own red text.
          if (field !== null && !Object.hasOwn(invalidFields, field)) {
            clearSavedTimer(field)
            setFieldFeedbackKind(field, 'warn')
          }
          if (after) after()
          return
        }
        applyValidateErrors({})
        const ops = scopePath === null
          ? diffOps(base, next)
          : workspaceOps(globalDraft, scopePath, next, previousOverride, unsetLeaves === null ? undefined : { unset: unsetLeaves })
        if (ops.length === 0) {
          // Nothing to write: only the draft that produced these ops may be
          // dropped; a newer draft typed meanwhile stays on screen.
          clearDraftIfSaved(next)
          clearWarnFeedback()
          setNotice(null)
          pendingRef.current = null
          if (after) after()
          return
        }
        // 「保存中」 only once the write is actually in flight and still
        // unsettled after SAVING_VISIBLE_AFTER_MS — fast writes skip it.
        let savingTimer = null
        if (field !== null) {
          savingTimer = setTimeout(() => { savingTimer = null; setFieldFeedbackKind(field, 'saving') }, SAVING_VISIBLE_AFTER_MS)
        }
        pendingRef.current = true
        try {
          const ok = await mutate(ops)
          if (ok) {
            baseRef.current = { values: next, scope: effectiveScope }
            // Clear the draft only when it is still exactly what was saved.
            // A newer draft (typed while this write was in flight, or parked
            // behind it) survives so in-progress input is never wiped.
            clearDraftIfSaved(next)
            setNotice(null)
            pendingRef.current = null
            // Success lands on the edited field's row; the notice stays gone.
            if (savingTimer !== null) { clearTimeout(savingTimer); savingTimer = null }
            clearWarnFeedback()
            if (field !== null) showSavedFeedback(field)
          } else {
            // Host refused (e.g. a concurrent edit): keep the latest values so
            // Retry re-commits them; the revision is resolved by the Host.
            if (savingTimer !== null) { clearTimeout(savingTimer); savingTimer = null }
            if (field !== null) setFieldFeedbackKind(field, null)
            // A refused combo deletion un-hides the row again (batched with
            // the notice, so the settle effect refocuses the restored entry).
            if (field === 'combos') setDraft(prev => restoreFailedComboDelete(prev, base, ops))
            pendingRef.current = { values: next, scope: effectiveScope, unsetLeaves, field }
            setNotice({ text: t('refused') })
          }
        } catch (error) {
          if (savingTimer !== null) { clearTimeout(savingTimer); savingTimer = null }
          if (field !== null) setFieldFeedbackKind(field, null)
          if (field === 'combos') setDraft(prev => restoreFailedComboDelete(prev, base, ops))
          pendingRef.current = { values: next, scope: effectiveScope, unsetLeaves, field }
          setNotice({ text: t('failed', { error: String(error && error.message ? error.message : error) }) })
        } finally {
          if (savingTimer !== null) clearTimeout(savingTimer)
          if (after) after()
        }
      }

      // A successful (or no-op) write drops the draft only when it is still
      // exactly what was saved: `next === draftValuesRef.current` is the saved
      // draft itself. An immediate control change made while this write was in
      // flight supersedes the draft with its own `next` (dirtyRef false, change
      // parked in queuedRef); an uncommitted typed draft keeps dirtyRef true
      // and is flushed by the settle path instead.
      const clearDraftIfSaved = (next) => {
        const sameDraft = draftValuesRef.current === next
        const superseded = !dirtyRef.current && queuedRef.current === null && draftValuesRef.current !== null
        if (!sameDraft && !superseded) return
        draftValuesRef.current = null
        draftFieldRef.current = null
        setDraft(null)
      }

      // One write pass. `after` runs once the write settles, so a queued
      // immediate change never overlaps it; then a draft that is still dirty
      // (typed, not yet handed to a write — e.g. its blur arrived while this
      // write was in flight) is flushed next.
      const run = (next, baseValues, unsetLeaves, field) => {
        void commit(next, scopedPath, baseValues, () => {
          const queued = queuedRef.current
          if (queued !== null) {
            queuedRef.current = null
            // Re-run the parked immediate change against the state the settled write left.
            const latest = baseRef.current !== null && baseRef.current.scope === effectiveScope ? baseRef.current.values : serverAccepted
            run(queued.transform(latest), latest, queued.unsetLeaves, queued.field)
            return
          }
          flushTyped()
        }, unsetLeaves, field)
      }

      // Hand the latest typed draft to the write path, at most once. Called on
      // blur and as a fallback when navigation or unmount would drop the
      // draft. An invalid draft never reaches mutate (commit validates and
      // flags the field rows); an unchanged draft yields zero ops and no
      // write. While any write is unsettled (in flight, or refused awaiting
      // Retry) the draft stays dirty and the settle path flushes it later.
      // Returns 'clean' (nothing pending), 'pending' (a write is in flight;
      // still dirty), 'invalid' (validation failed; nothing was sent) or
      // 'flushed' (handed to the write path).
      const flushTyped = () => {
        if (!dirtyRef.current) return 'clean'
        const draftValues = draftValuesRef.current
        if (draftValues === null) { dirtyRef.current = false; return 'clean' }
        // A write is in flight: stay dirty; its settle path flushes us next.
        if (pendingRef.current === true) return 'pending'
        // A previously refused write no longer offers Retry once a newer edit
        // happened (the notice was cleared); this newer draft supersedes it.
        pendingRef.current = null
        dirtyRef.current = false
        if (!mutate || !writable) return 'clean'
        const invalid = validate(draftValues, t).length > 0
        const base = baseRef.current !== null && baseRef.current.scope === effectiveScope
          ? baseRef.current.values : accepted
        run(draftValues, base, null, draftFieldRef.current)
        return invalid ? 'invalid' : 'flushed'
      }
      flushRef.current = flushTyped

      // Apply an immediate control change (checkbox, select, button) and
      // autosave it at once. `field` is the edited field's key — it rides
      // through the queue and the pending write so the row feedback always
      // lands on the edited row.
      const change = (transform, { field = null, unsetLeaves = null } = {}) => {
        const base = baseRef.current !== null && baseRef.current.scope === effectiveScope
          ? baseRef.current : { values: accepted }
        const next = transform(values)
        draftValuesRef.current = next
        draftFieldRef.current = field
        setDraft({ values: next })
        setNotice(null)
        // A write is in flight: park this change and commit it once the
        // previous one settles, so two writes never share a revision window.
        // A typed draft that is still uncommitted stays dirty and is flushed
        // after the parked change lands (the parked transform only carries
        // the immediate delta, not the typed text).
        if (pendingRef.current === true) {
          queuedRef.current = { transform, unsetLeaves, field }
          return
        }
        // Written now: `next` was built from the on-screen draft, so it
        // already carries any uncommitted typed edits.
        dirtyRef.current = false
        run(next, base.values, unsetLeaves, field)
      }

      // Typing in a text/number field: update only the local draft. No write
      // fires and no timer is armed — the single write happens on blur
      // (`flushTyped`), or on a navigation/unmount fallback.
      const typeChange = (transform, { field = null, unsetLeaves = null } = {}) => {
        const next = transform(values)
        draftValuesRef.current = next
        draftFieldRef.current = field
        dirtyRef.current = true
        setDraft({ values: next })
        setNotice(null)
      }

      const retry = () => {
        const pending = pendingRef.current
        if (pending === null || typeof pending !== 'object') return
        const base = baseRef.current !== null && baseRef.current.scope === pending.scope ? baseRef.current.values : serverAccepted
        pendingRef.current = null
        void commit(pending.values, scopedPath, base, () => { flushTyped() }, pending.unsetLeaves ?? null, pending.field ?? null)
      }

      const selectScope = (next) => {
        // Leaving this scope: commit an uncommitted typed draft (for the
        // scope being left) instead of silently dropping it.
        flushTyped()
        setDraft(null)
        setNotice(null)
        clearAllFeedback()
        setComboTab('orchestrator')
        setAskMode('auto')
        setExtraToolsText(null)
        setExtraToolsReset(false)
        setScope(next)
        writeScopeChoice(next)
      }

      const toggleScoped = (checked) => {
        setScope(GLOBAL_SCOPE)
        writeScopeChoice(GLOBAL_SCOPE)
        change(current => ({ ...current, workspaceScoped: checked }), { field: 'workspaceScoped' })
      }

      // Tab switching is local navigation only (03-ia-design-spec-v2 §5): the
      // tool-candidate popover collapses, everything else (notice, row
      // feedback, drafts) persists across tabs because all panels stay mounted.
      const selectTab = (key) => {
        // Switching tabs unmounts/hides the edited input; commit any pending
        // typed draft first so nothing is lost.
        flushTyped()
        setSuggestOpen(false)
        setPageTab(key)
      }
      // Move DOM focus to the selected tab. Fake-DOM tests and hostile hosts
      // have neither `document` nor focusable nodes; focus movement is cosmetic.
      const focusTabId = (key) => {
        try {
          const el = typeof document !== 'undefined' && typeof document.getElementById === 'function'
            ? document.getElementById(`dsh-orc-cfg-tab-${key}`)
            : null
          if (el && typeof el.focus === 'function') el.focus()
        } catch {
          // Focus is a nicety; never break rendering over it.
        }
      }
      // Roving tabindex keyboard model of the tablist: Left/Up and Right/Down
      // cycle, Home jumps to the first and End to the last tab (§2.2).
      const onTabKeyDown = (event) => {
        const key = event && event.key
        const idx = TAB_KEYS.indexOf(pageTab)
        let next = null
        if (key === 'ArrowRight' || key === 'ArrowDown') next = TAB_KEYS[(idx + 1) % TAB_KEYS.length]
        else if (key === 'ArrowLeft' || key === 'ArrowUp') next = TAB_KEYS[(idx - 1 + TAB_KEYS.length) % TAB_KEYS.length]
        else if (key === 'Home') next = TAB_KEYS[0]
        else if (key === 'End') next = TAB_KEYS[TAB_KEYS.length - 1]
        if (next === null) return
        if (event && typeof event.preventDefault === 'function') event.preventDefault()
        selectTab(next)
        focusTabId(next)
      }

      const routeTransform = (role, field, value) => (current) => {
        if (comboTab === 'orchestrator') {
          const next = { ...current, [role]: { ...current[role], [field]: value } }
          if (field === 'provider') next[role].model = ''
          if (field === 'provider' || field === 'model') next[role].effort = ''
          return next
        }
        const combo = current.combos[comboTab] || { planner: routeOf(null, 'planner'), executor: routeOf(null, 'executor') }
        const updated = { ...combo[role], [field]: value }
        if (field === 'provider') updated.model = ''
        if (field === 'provider' || field === 'model') updated.effort = ''
        return { ...current, combos: { ...current.combos, [comboTab]: { ...combo, [role]: updated } } }
      }
      // Route controls: selects write immediately; the free-text manual model
      // input only drafts while typing (`onRouteType`) and writes on blur.
      const onRoute = (role, field, value) => {
        change(routeTransform(role, field, value), { field: `${routeErrorPrefix}${role}` })
      }
      const onRouteType = (role, field, value) => {
        typeChange(routeTransform(role, field, value), { field: `${routeErrorPrefix}${role}` })
      }

      const addCombo = () => {
        const name = newComboName.trim()
        // Name problems are local input errors: they show under the input and
        // never reach the notice bar or the store.
        if (!COMBO_NAME_RE.test(name) || name === 'orchestrator') {
          setFieldError('comboNew', t('errComboName'))
          return
        }
        if (Object.hasOwn(combosOf(values), name)) {
          setFieldError('comboNew', t('errComboExists'))
          return
        }
        setFieldError('comboNew', null)
        change(current => ({
          ...current,
          combos: { ...current.combos, [name]: { planner: routeOf(null, 'planner'), executor: routeOf(null, 'executor') } },
        }), { field: 'comboNew' })
        setComboTab(name)
        setNewComboName('')
      }

      const deleteCombo = (name) => {
        change(current => {
          const combos = { ...current.combos }
          delete combos[name]
          return { ...current, combos }
        }, { field: 'combos' })
        if (comboTab === name) setComboTab('orchestrator')
      }

      // Move DOM focus to the first candidate that exists; no-op without a
      // document (fake-DOM tests, hostile hosts). Cosmetic, like focusTabId.
      const focusFirst = (selectors) => {
        for (const selector of selectors) {
          try {
            const el = typeof document !== 'undefined' && typeof document.querySelector === 'function'
              ? document.querySelector(selector)
              : null
            if (el && typeof el.focus === 'function') { el.focus(); return }
          } catch { /* cosmetic only; never break rendering over focus */ }
        }
      }

      // --- inline second confirmations (03-ia-design-spec-v2 §6.5) -----------
      // Collapse rule (uniform): cancel, or the issued request settles — the
      // ask block never renders the outcome itself (chip failed state / notice
      // bar own failures).
      const askDeleteCombo = (name) => {
        if (deleteSettleRef.current !== null) return
        setDeleteAsk(name)
      }
      const cancelDeleteCombo = () => {
        if (deleteSettleRef.current !== null) return
        const name = deleteAsk
        setDeleteAsk(null)
        if (name !== null) focusFirst([`[data-combo-delete="${name}"]`])
      }
      const confirmDeleteCombo = () => {
        const name = deleteAsk
        if (name === null || deleteSettleRef.current !== null) return
        if (!Object.hasOwn(values.combos, name)) { setDeleteAsk(null); return }
        deleteSettleRef.current = name
        deleteCombo(name)
      }
      // The delete write settles when its outcome lands in state: success
      // feedback on `combos`, or a refusal/failure notice. That render
      // collapses the ask and restores focus (entry → the combo's tab → the
      // default tab; absent candidates are skipped, never stolen from body).
      useEffect(() => {
        const name = deleteSettleRef.current
        if (name === null) return
        if (notice === null && fieldFeedback.combos === undefined) return
        deleteSettleRef.current = null
        setDeleteAsk(null)
        focusFirst([`[data-combo-delete="${name}"]`, `[data-combo="${name}"]`, '[data-combo="orchestrator"]'])
      }, [notice, fieldFeedback])
      // Focus lands inside the ask when it expands (user action only).
      useEffect(() => {
        if (deleteAsk !== null) focusFirst(['[data-action="combo-delete-confirm"]'])
      }, [deleteAsk])

      const openUpgradeAsk = () => {
        if (upgrade.phase === 'running' || upgrade.phase === 'checking' || upgradeLockRef.current) return
        // Clicking the entry again collapses the ask without issuing a run.
        setUpgradeAsk(!upgradeAsk)
      }
      const cancelUpgradeAsk = () => {
        // Once the run is out the ask is not cancellable any more.
        if (upgrade.phase === 'running' || upgrade.phase === 'checking' || upgradeLockRef.current) return
        setUpgradeAsk(false)
        focusFirst(['[data-action="upgrade-run"]'])
      }
      const confirmUpgrade = () => {
        if (upgradeLockRef.current || upgrade.phase === 'running' || upgrade.phase === 'checking') return
        const chip = upgradeChipOf(upgrade.reply)
        if (chip === null || !chip.button) { setUpgradeAsk(false); return }
        upgradeLockRef.current = true
        runUpgrade()
      }
      // The run settles (done or failed) → collapse the ask and restore focus:
      // the entry first, else the retry control; when neither exists (upgraded
      // chip) focus is not stolen.
      useEffect(() => {
        if (upgrade.phase !== 'done' && upgrade.phase !== 'failed') return
        upgradeLockRef.current = false
        setUpgradeAsk(false)
        focusFirst(['[data-action="upgrade-run"]', '[data-action="upgrade-retry"]'])
      }, [upgrade.phase])
      useEffect(() => {
        if (upgradeAsk) focusFirst(['[data-action="upgrade-confirm"]'])
      }, [upgradeAsk])

      const onCount = (key, text) => {
        // Invalid numbers are kept in the draft and flagged but NOT written.
        // Typing only updates the draft; the write happens on blur.
        const value = text === '' ? '' : Number(text)
        typeChange(current => ({ ...current, [key]: value }), { field: key })
        const limit = LIMITS[key]
        if (value === '' || !Number.isInteger(value) || value < limit.min || value > limit.max) {
          setFieldError(key, t('errRange', { min: limit.min, max: limit.max }))
        } else {
          setFieldError(key, null)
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

      // Decision-layer settings are global (no workspace override), so the whole
      // tab is disabled while a workspace scope is selected.
      const decisionDisabled = disabled || scopedPath !== null
      const decisionCheck = (key, label, hint) => h('div', { style: S.switchRow },
        h('input', {
          id: `dsh-orchestrator-${key}`,
          type: 'checkbox',
          className: 'dsh-orc-cfg__switch',
          style: S.switch,
          checked: values[key] === true,
          disabled: decisionDisabled,
          'data-field': key,
          onChange: event => { change(current => ({ ...current, [key]: event.target.checked }), { field: key }) },
        }),
        h('div', {},
          h('label', { htmlFor: `dsh-orchestrator-${key}`, style: S.label }, t(label)),
          h('p', { style: S.hint }, t(hint)),
          fbSpan(key),
        ),
      )
      const decisionBody = h('div', {},
        h('p', { style: S.intro }, t('decisionIntro')),
        scopedPath !== null ? h('p', { style: S.hint }, t('decisionScopeOnly')) : null,
        h('section', { style: S.section, 'data-role': 'decision-master' },
          decisionCheck('decisionEnabled', 'decisionEnabledTitle', 'decisionEnabledHint'),
        ),
        h('section', { style: S.section, 'data-role': 'decision-sites' },
          h('div', { style: S.sectionHead }, h('h4', { style: S.sectionTitle }, t('decisionSitesTitle'))),
          h('p', { style: S.hint }, t('decisionSitesHint')),
          decisionCheck('decisionClassify', 'decisionClassifyTitle', 'decisionClassifyHint'),
          decisionCheck('decisionReview', 'decisionReviewTitle', 'decisionReviewHint'),
          decisionCheck('decisionGoal', 'decisionGoalTitle', 'decisionGoalHint'),
        ),
        h('section', { style: S.section, 'data-role': 'decision-backend' },
          h('div', { style: S.sectionHead }, h('h4', { style: S.sectionTitle }, t('decisionBackendTitle'))),
          h('div', { style: S.grid },
            h(Field, { label: t('decisionBackendLabel'), hint: t('decisionBackendHint'), field: 'decisionBackend', feedback: fbSpan('decisionBackend') },
              h('select', {
                style: S.control,
                value: values.decisionBackend,
                disabled: decisionDisabled,
                'aria-label': t('decisionBackendLabel'),
                'data-field': 'decisionBackend',
                onChange: event => { change(current => ({ ...current, decisionBackend: event.target.value }), { field: 'decisionBackend' }) },
              },
              h('option', { value: 'native' }, t('decisionBackendNative')),
              h('option', { value: 'go' }, t('decisionBackendGo'))),
            ),
            h(Field, { label: t('decisionModelLabel'), hint: t('decisionModelHint'), field: 'decisionModel', feedback: fbSpan('decisionModel') },
              h('input', {
                style: S.control,
                type: 'text',
                value: values.decisionModel,
                disabled: decisionDisabled,
                placeholder: t('decisionModelPlaceholder'),
                'aria-label': t('decisionModelLabel'),
                'data-field': 'decisionModel',
                onChange: event => { typeChange(current => ({ ...current, decisionModel: event.target.value }), { field: 'decisionModel' }) },
                onBlur: () => { flushTyped() },
              }),
            ),
            h(Field, { label: t('decisionTimeoutLabel'), hint: t('decisionTimeoutHint'), field: 'decisionTimeoutMs', feedback: fbSpan('decisionTimeoutMs') },
              h('input', {
                style: S.control,
                type: 'number',
                min: LIMITS.decisionTimeoutMs.min,
                max: LIMITS.decisionTimeoutMs.max,
                step: 100,
                value: values.decisionTimeoutMs,
                disabled: decisionDisabled,
                'aria-label': t('decisionTimeoutLabel'),
                'data-field': 'decisionTimeoutMs',
                ...invalidProps('decisionTimeoutMs'),
                onChange: event => { onCount('decisionTimeoutMs', event.target.value) },
                onBlur: () => { flushTyped() },
              }),
              fieldErrors.decisionTimeoutMs ? h('span', { style: S.error, 'data-error': 'decisionTimeoutMs', id: errorNodeId('decisionTimeoutMs') }, fieldErrors.decisionTimeoutMs) : null,
            ),
            h(Field, { label: t('decisionRetentionLabel'), hint: t('decisionRetentionHint'), field: 'decisionLogRetentionDays', feedback: fbSpan('decisionLogRetentionDays') },
              h('input', {
                style: S.control,
                type: 'number',
                min: LIMITS.decisionLogRetentionDays.min,
                max: LIMITS.decisionLogRetentionDays.max,
                step: 1,
                value: values.decisionLogRetentionDays,
                disabled: decisionDisabled,
                'aria-label': t('decisionRetentionLabel'),
                'data-field': 'decisionLogRetentionDays',
                ...invalidProps('decisionLogRetentionDays'),
                onChange: event => { onCount('decisionLogRetentionDays', event.target.value) },
                onBlur: () => { flushTyped() },
              }),
              fieldErrors.decisionLogRetentionDays ? h('span', { style: S.error, 'data-error': 'decisionLogRetentionDays', id: errorNodeId('decisionLogRetentionDays') }, fieldErrors.decisionLogRetentionDays) : null,
            ),
          ),
        ),
        h('section', { style: S.section, 'data-role': 'decision-review' },
          h('div', { style: S.sectionHead }, h('h4', { style: S.sectionTitle }, t('decisionReviewTitle2'))),
          h('div', { style: S.grid },
            h(Field, { label: t('decisionReviewModeLabel'), hint: t('decisionReviewModeHint'), field: 'decisionReviewMode', feedback: fbSpan('decisionReviewMode') },
              h('select', {
                style: S.control,
                value: values.decisionReviewMode,
                disabled: decisionDisabled,
                'aria-label': t('decisionReviewModeLabel'),
                'data-field': 'decisionReviewMode',
                onChange: event => { change(current => ({ ...current, decisionReviewMode: event.target.value }), { field: 'decisionReviewMode' }) },
              },
              h('option', { value: 'hint' }, t('decisionReviewModeHintOption')),
              h('option', { value: 'gate' }, t('decisionReviewModeGateOption'))),
            ),
            h(Field, { label: t('decisionThresholdLabel'), hint: t('decisionThresholdHint'), field: 'decisionReviewThreshold', feedback: fbSpan('decisionReviewThreshold') },
              h('input', {
                style: S.control,
                type: 'number',
                min: 0,
                max: 1,
                step: 0.05,
                value: values.decisionReviewThreshold,
                disabled: decisionDisabled,
                'aria-label': t('decisionThresholdLabel'),
                'data-field': 'decisionReviewThreshold',
                ...invalidProps('decisionReviewThreshold'),
                onChange: event => {
                  const raw = event.target.value
                  const next = raw === '' ? '' : Number(raw)
                  // An out-of-range ratio stays in the draft so the field shows
                  // what was typed; it is simply not written until it is valid.
                  typeChange(current => ({ ...current, decisionReviewThreshold: next }), { field: 'decisionReviewThreshold' })
                  if (next === '' || !Number.isFinite(next) || next < 0 || next > 1) {
                    setFieldError('decisionReviewThreshold', t('errThreshold'))
                  } else {
                    setFieldError('decisionReviewThreshold', null)
                  }
                },
                onBlur: () => { flushTyped() },
              }),
              fieldErrors.decisionReviewThreshold
                ? h('span', { style: S.error, 'data-error': 'decisionReviewThreshold', id: errorNodeId('decisionReviewThreshold') }, fieldErrors.decisionReviewThreshold)
                : null,
            ),
          ),
        ),
        // Read-only telemetry closes the tab (03-ia-design-spec-v2 §2.4).
        h('section', { style: S.section, 'data-role': 'decision-stats' },
          h('div', { style: S.sectionHead }, h('h4', { style: S.sectionTitle }, t('decisionStatsTitle'))),
          h('p', { style: S.hint }, t('decisionStatsHint')),
          (() => {
            if (decisionStats.status === 'loading') return null
            if (decisionStats.status === 'failed') return h('p', { style: S.hint, 'data-role': 'decision-stats-failed' }, t('decisionStatsFailed'))
            const stats = decisionStats.value
            const sites = stats && stats.sites && typeof stats.sites === 'object' ? stats.sites : null
            const rows = sites === null ? [] : ['classify', 'review', 'goal']
            const hasData = rows.some(site => {
              const row = sites && sites[site]
              return row && (row.calls > 0 || row.compared > 0)
            })
            if (stats && stats.enabled === false) return h('p', { style: S.hint, 'data-role': 'decision-stats-disabled' }, t('decisionStatsDisabled'))
            if (!hasData) return h('p', { style: S.hint, 'data-role': 'decision-stats-empty' }, t('decisionStatsEmpty'))
            // Layout lives in PANEL_CSS `.dsh-orc-cfg__table` (classes, so the
            // container queries can retighten it at 400/480/640); the wrap is
            // the overflow guard (§9.5).
            const cell = (key, value, numeric) => h('td', {
              className: numeric ? 'num' : 'site',
              'data-field': key,
            }, value)
            const pct = row => row.compared > 0 ? `${Math.round(row.agreed / row.compared * 100)}%` : '—'
            return h('div', { className: 'dsh-orc-cfg__table-wrap' },
              h('table', { className: 'dsh-orc-cfg__table', 'data-role': 'decision-stats-table' },
              h('thead', {}, h('tr', {},
                h('th', { className: 'site' }, t('decisionStatsSite')),
                h('th', { className: 'num' }, t('decisionStatsCalls')),
                h('th', { className: 'num' }, t('decisionStatsP50')),
                h('th', { className: 'num' }, t('decisionStatsP95')),
                h('th', { className: 'num' }, t('decisionStatsAgreed')),
              )),
              h('tbody', {}, rows.map(site => {
                const row = (sites && sites[site]) || {}
                const calls = Number.isFinite(row.calls) ? row.calls : 0
                const p50 = Number.isFinite(row.p50) ? Math.round(row.p50) : '—'
                const p95 = Number.isFinite(row.p95) ? Math.round(row.p95) : '—'
                return h('tr', { 'data-site': site },
                  cell('site', site), cell('calls', calls, true), cell('p50', p50, true), cell('p95', p95, true), cell('agreed', pct(row), true),
                )
              })),
              ),
            )
          })(),
        ),
      )
      // Persistent scope bar, rendered below the tabpanels/footer and above the
      // Timeline notice banner: the workspaceScoped switch plus the workspace
      // navigation buttons. Purely local navigation, no config value.
      const scopeBar = h('section', { style: S.section, 'data-scope-bar': '' },
        h('div', { style: S.switchRow },
          h('input', {
            id: 'dsh-orchestrator-workspace-scoped',
            type: 'checkbox',
            className: 'dsh-orc-cfg__switch',
            style: S.switch,
            checked: scoped,
            disabled,
            'data-field': 'workspaceScoped',
            onChange: event => { toggleScoped(event.target.checked) },
          }),
          h('div', {},
            h('label', { htmlFor: 'dsh-orchestrator-workspace-scoped', style: S.label }, t('workspaceScopedTitle')),
            h('p', { style: S.hint }, t(scoped ? 'workspaceScopedOn' : 'workspaceScopedOff')),
            fbSpan('workspaceScoped'),
          ),
        ),
        h('div', { style: S.switchRow },
          h('input', {
            id: 'dsh-orchestrator-show-in-sidebar',
            type: 'checkbox',
            className: 'dsh-orc-cfg__switch',
            style: S.switch,
            checked: values.showInSidebar !== false,
            disabled: disabled || scopedPath !== null,
            'data-field': 'showInSidebar',
            onChange: event => { change(current => ({ ...current, showInSidebar: event.target.checked }), { field: 'showInSidebar' }) },
          }),
          h('div', {},
            h('label', { htmlFor: 'dsh-orchestrator-show-in-sidebar', style: S.label }, t('showInSidebarTitle')),
            h('p', { style: S.hint },
              t(values.showInSidebar !== false ? 'showInSidebarHintOn' : 'showInSidebarHintOff'),
              scopedPath !== null ? ` ${t('showInSidebarScopeOnly')}` : ''),
            fbSpan('showInSidebar'),
          ),
        ),
        h('div', { style: S.switchRow },
          h('input', {
            id: 'dsh-orchestrator-timeline-report-style',
            type: 'checkbox',
            className: 'dsh-orc-cfg__switch',
            style: S.switch,
            checked: values.timelineReportStyle !== false,
            disabled: disabled || scopedPath !== null,
            'data-field': 'timelineReportStyle',
            onChange: event => { change(current => ({ ...current, timelineReportStyle: event.target.checked }), { field: 'timelineReportStyle' }) },
          }),
          h('div', {},
            h('label', { htmlFor: 'dsh-orchestrator-timeline-report-style', style: S.label }, t('timelineReportStyleTitle')),
            h('p', { style: S.hint }, t(values.timelineReportStyle !== false ? 'timelineReportStyleHintOn' : 'timelineReportStyleHintOff')),
            fbSpan('timelineReportStyle'),
          ),
        ),
        h('div', { style: S.switchRow },
          h('input', {
            id: 'dsh-orchestrator-timeline-auto-open-sidebar',
            type: 'checkbox',
            className: 'dsh-orc-cfg__switch',
            style: S.switch,
            checked: values.timelineAutoOpenSidebar === true,
            disabled: disabled || scopedPath !== null,
            'data-field': 'timelineAutoOpenSidebar',
            onChange: event => { change(current => ({ ...current, timelineAutoOpenSidebar: event.target.checked }), { field: 'timelineAutoOpenSidebar' }) },
          }),
          h('div', {},
            h('label', { htmlFor: 'dsh-orchestrator-timeline-auto-open-sidebar', style: S.label }, t('timelineAutoOpenSidebarTitle')),
            h('p', { style: S.hint },
              t(values.timelineAutoOpenSidebar === true ? 'timelineAutoOpenSidebarHintOn' : 'timelineAutoOpenSidebarHintOff'),
              scopedPath !== null ? ` ${t('timelineAutoOpenSidebarScopeOnly')}` : ''),
            fbSpan('timelineAutoOpenSidebar'),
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
      )
      // ---- models tab (03-ia-design-spec-v2 §2.4): intro → 「启用」 (#10) →
      // 「组合」 (#3) → model-catalog hints → Planner (#4–6) → Executor (#7–9).
      const modelsBody = h('div', {},
        h('p', { style: S.intro }, t('intro')),
        h('section', { style: S.section, 'data-role': 'models-enabled' },
          h('div', { style: S.switchRow },
            h('input', {
              id: 'dsh-orchestrator-enabled',
              type: 'checkbox',
              className: 'dsh-orc-cfg__switch',
              style: S.switch,
              checked: values.enabled,
              disabled,
              'data-field': 'enabled',
              onChange: event => { change(current => ({ ...current, enabled: event.target.checked }), { field: 'enabled' }) },
            }),
            h('div', {},
              h('label', { htmlFor: 'dsh-orchestrator-enabled', style: S.label }, t('enabledTitle')),
              h('p', { style: S.hint }, t(values.enabled ? 'enabledHintOn' : 'enabledHintOff')),
              fbSpan('enabled'),
            ),
          ),
        ),
        scopedPath !== null
          ? h('section', { style: S.section, 'data-role': 'combos' },
            h('div', { style: S.sectionHead }, h('h4', { style: S.sectionTitle }, t('combosTitle'))),
            h('p', { style: S.hint }, t('comboScopeHint')))
          : h('section', { style: S.section, 'data-role': 'combos' },
            h('div', { style: S.sectionHead }, h('h4', { style: S.sectionTitle }, t('combosTitle')), fbSpan('combos')),
            h('div', { style: S.scopeGroup },
              h('button', {
                key: 'orchestrator',
                type: 'button',
                style: comboTab === 'orchestrator' ? Object.assign({}, S.button, S.scopeActive) : S.button,
                disabled,
                'data-combo': 'orchestrator',
                onClick: () => { flushTyped(); setComboTab('orchestrator') },
              }, t('comboDefault')),
              Object.keys(values.combos).map(name => h('div', { key: name },
                h('button', {
                  type: 'button',
                  style: comboTab === name ? Object.assign({}, S.button, S.scopeActive) : S.button,
                  disabled,
                  'data-combo': name,
                  onClick: () => { flushTyped(); setComboTab(name) },
                }, `orchestrator-${name}`),
                h('button', {
                  type: 'button',
                  style: S.button,
                  disabled,
                  'data-combo-delete': name,
                  title: t('comboDelete'),
                  'aria-label': t('comboDeleteAria', { name }),
                  onClick: (event) => { event.stopPropagation(); askDeleteCombo(name) },
                }, '×'))),
            ),
            h('div', { style: S.scopeGroup },
              h('input', {
                style: Object.assign({}, S.control, { maxWidth: '220px' }),
                type: 'text',
                value: newComboName,
                disabled,
                placeholder: t('comboNewPlaceholder'),
                'aria-label': t('comboNewPlaceholder'),
                'data-field': 'comboNew',
                'aria-invalid': fieldErrors.comboNew !== undefined ? true : undefined,
                'aria-describedby': fieldErrors.comboNew !== undefined ? 'dsh-orc-cfg-combo-new-error' : undefined,
                onChange: event => { setNewComboName(event.target.value); setFieldError('comboNew', null) },
              }),
              h('button', {
                type: 'button',
                style: S.button,
                disabled,
                'data-action': 'comboNew',
                onClick: addCombo,
              }, t('comboNew'))),
              fieldErrors.comboNew !== undefined
                ? h('p', { style: S.error, id: 'dsh-orc-cfg-combo-new-error', 'data-error': 'comboNew' }, fieldErrors.comboNew)
                : null,
              fbSpan('comboNew'),
              // Inline delete confirmation: question + answer buttons expanded
              // under the combo rows (03-ia-design-spec-v2 §6.5). It collapses
              // on cancel or once the delete write settles; a failed write is
              // reported by the notice bar, never here.
              deleteAsk !== null
                ? h('div', { style: S.confirmRow, 'data-role': 'combo-delete-ask' },
                  h('span', { style: S.confirmText }, t('comboDeleteConfirm', { name: deleteAsk })),
                  h('button', {
                    type: 'button',
                    style: S.buttonDanger,
                    'data-action': 'combo-delete-confirm',
                    'aria-disabled': deleteSettleRef.current !== null ? 'true' : undefined,
                    onClick: confirmDeleteCombo,
                  }, t('comboDeleteYes')),
                  h('button', {
                    type: 'button',
                    style: S.button,
                    'data-action': 'combo-delete-cancel',
                    'aria-disabled': deleteSettleRef.current !== null ? 'true' : undefined,
                    onClick: cancelDeleteCombo,
                  }, t('cancel')))
                : null),
        catalog.status === 'loading' ? h('p', { style: S.hint }, t('catalogLoading')) : null,
        catalog.status === 'error' ? h('p', { style: S.hint }, t('catalogError')) : null,
        h(RoleSection, {
          role: 'planner',
          t,
          values: activeRoutes,
          groups: catalog.groups,
          catalogStatus: catalog.status,
          disabled,
          onRoute,
          onRouteType,
          onRouteCommit: flushTyped,
          error: fieldErrors[`${routeErrorPrefix}planner`] ?? null,
          errorId: errorNodeId(`${routeErrorPrefix}planner`),
          feedback: fbSpan(`${routeErrorPrefix}planner`, 'planner'),
        }),
        h(RoleSection, {
          role: 'executor',
          t,
          values: activeRoutes,
          groups: catalog.groups,
          catalogStatus: catalog.status,
          disabled,
          onRoute,
          onRouteType,
          onRouteCommit: flushTyped,
          error: fieldErrors[`${routeErrorPrefix}executor`] ?? null,
          errorId: errorNodeId(`${routeErrorPrefix}executor`),
          feedback: fbSpan(`${routeErrorPrefix}executor`, 'executor'),
        }),
      )
      // ---- loop tab (03-ia-design-spec-v2 §2.4): 「循环阈值」 (#12–14) →
      // 「并行执行」 (#15–18). The thresholds section renames its data-role from
      // 'loop' to 'loop-thresholds' so it cannot collide with the loop tabpanel
      // root (05 §2.2); no test references the section-level value. The
      // enabled / quota switches moved to the models / tools tabs.
      const loopBody = h('div', {},
        h('section', { style: S.section, 'data-role': 'loop-thresholds' },
          h('div', { style: S.sectionHead },
            h('h4', { style: S.sectionTitle }, t('limitsTitle')),
          ),
          h('div', { style: S.grid },
            h(Field, { label: t('stepCapLabel'), hint: t('stepCapHint'), field: 'executorStepCap', feedback: fbSpan('executorStepCap') },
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
                ...invalidProps('executorStepCap'),
                onChange: event => { onCount('executorStepCap', event.target.value) },
                onBlur: () => { flushTyped() },
              }),
              fieldErrors.executorStepCap ? h('span', { style: S.error, 'data-error': 'executorStepCap', id: errorNodeId('executorStepCap') }, fieldErrors.executorStepCap) : null,
            ),
            h(Field, { label: t('failLabel'), hint: t('failHint'), field: 'toolFailThreshold', feedback: fbSpan('toolFailThreshold') },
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
                ...invalidProps('toolFailThreshold'),
                onChange: event => { onCount('toolFailThreshold', event.target.value) },
                onBlur: () => { flushTyped() },
              }),
              fieldErrors.toolFailThreshold ? h('span', { style: S.error, 'data-error': 'toolFailThreshold', id: errorNodeId('toolFailThreshold') }, fieldErrors.toolFailThreshold) : null,
            ),
            h(Field, { label: t('roundsLabel'), hint: t('roundsHint'), field: 'maxReviewRounds', feedback: fbSpan('maxReviewRounds') },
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
                ...invalidProps('maxReviewRounds'),
                onChange: event => { onCount('maxReviewRounds', event.target.value) },
                onBlur: () => { flushTyped() },
              }),
              fieldErrors.maxReviewRounds ? h('span', { style: S.error, 'data-error': 'maxReviewRounds', id: errorNodeId('maxReviewRounds') }, fieldErrors.maxReviewRounds) : null,
            ),
          ),
        ),
        h('section', { style: S.section, 'data-role': 'parallel' },
          h('div', { style: S.sectionHead },
            h('h4', { style: S.sectionTitle }, t('parallelSectionTitle')),
          ),
          h('div', { style: S.switchRow },
            h('input', {
              id: 'dsh-orchestrator-parallel',
              type: 'checkbox',
              className: 'dsh-orc-cfg__switch',
              style: S.switch,
              checked: values.parallelEnabled,
              disabled,
              'data-field': 'parallelEnabled',
              onChange: event => { change(current => ({ ...current, parallelEnabled: event.target.checked }), { field: 'parallelEnabled' }) },
            }),
            h('div', {},
              h('label', { htmlFor: 'dsh-orchestrator-parallel', style: S.label }, t('parallelTitle')),
              h('p', { style: S.hint }, t(values.parallelEnabled ? 'parallelHintOn' : 'parallelHintOff')),
              fbSpan('parallelEnabled'),
            ),
          ),
          h('div', { style: S.grid },
            h(Field, { label: t('maxParallelLabel'), hint: t('maxParallelHint'), field: 'maxParallelTasks', feedback: fbSpan('maxParallelTasks') },
              h('input', {
                style: S.control,
                type: 'number',
                min: LIMITS.maxParallelTasks.min,
                max: LIMITS.maxParallelTasks.max,
                step: 1,
                value: values.maxParallelTasks,
                disabled: disabled || !values.parallelEnabled,
                'aria-label': t('maxParallelLabel'),
                'data-field': 'maxParallelTasks',
                ...invalidProps('maxParallelTasks'),
                onChange: event => { onCount('maxParallelTasks', event.target.value) },
                onBlur: () => { flushTyped() },
              }),
              fieldErrors.maxParallelTasks ? h('span', { style: S.error, 'data-error': 'maxParallelTasks', id: errorNodeId('maxParallelTasks') }, fieldErrors.maxParallelTasks) : null,
            ),
            h(Field, { label: t('taskTimeoutLabel'), hint: t('taskTimeoutHint'), field: 'taskTimeoutMs', feedback: fbSpan('taskTimeoutMs') },
              h('input', {
                style: S.control,
                type: 'number',
                min: LIMITS.taskTimeoutMs.min,
                max: LIMITS.taskTimeoutMs.max,
                step: 1000,
                value: values.taskTimeoutMs,
                disabled: disabled || !values.parallelEnabled,
                'aria-label': t('taskTimeoutLabel'),
                'data-field': 'taskTimeoutMs',
                ...invalidProps('taskTimeoutMs'),
                onChange: event => { onCount('taskTimeoutMs', event.target.value) },
                onBlur: () => { flushTyped() },
              }),
              fieldErrors.taskTimeoutMs ? h('span', { style: S.error, 'data-error': 'taskTimeoutMs', id: errorNodeId('taskTimeoutMs') }, fieldErrors.taskTimeoutMs) : null,
            ),
            h(Field, { label: t('failurePolicyLabel'), hint: t('failurePolicyHint'), field: 'parallelFailurePolicy', feedback: fbSpan('parallelFailurePolicy') },
              h('select', {
                style: S.control,
                value: values.parallelFailurePolicy,
                disabled: disabled || !values.parallelEnabled,
                'aria-label': t('failurePolicyLabel'),
                'data-field': 'parallelFailurePolicy',
                onChange: event => {
                  const next = event.target.value === 'fail-fast' ? 'fail-fast' : 'continue'
                  change(current => ({ ...current, parallelFailurePolicy: next }), { field: 'parallelFailurePolicy' })
                },
              },
              h('option', { value: 'continue' }, t('failurePolicyContinue')),
              h('option', { value: 'fail-fast' }, t('failurePolicyFailFast'))),
            ),
          ),
        ),
      )
      // ---- tools tab (03-ia-design-spec-v2 §2.4): 「显示模型额度」 (#11) →
      // 「决策风格」 (#19) → 「Planner 额外允许的工具」 (#20).
      const toolsBody = h('div', {},
        h('section', { style: S.section, 'data-role': 'quota' },
          h('div', { style: S.switchRow },
            h('input', {
              id: 'dsh-orchestrator-quota',
              type: 'checkbox',
              className: 'dsh-orc-cfg__switch',
              style: S.switch,
              checked: values.quotaEnabled,
              disabled: disabled || scopedPath !== null,
              'data-field': 'quotaEnabled',
              onChange: event => { change(current => ({ ...current, quotaEnabled: event.target.checked }), { field: 'quotaEnabled' }) },
            }),
            h('div', {},
              h('label', { htmlFor: 'dsh-orchestrator-quota', style: S.label }, t('quotaTitle')),
              h('p', { style: S.hint },
                t(values.quotaEnabled ? 'quotaHintOn' : 'quotaHintOff'),
                scopedPath !== null ? ` ${t('quotaScopeOnly')}` : ''),
              fbSpan('quotaEnabled'),
            ),
          ),
        ),
        h('section', { style: S.section, 'data-role': 'ask-style' },
          h('div', { style: S.sectionHead }, h('h4', { style: S.sectionTitle }, t('askStyleTitle'))),
          h('p', { style: S.hint }, t('askStyleHint')),
          (() => {
            const parts = askStyleParts(values.askStyle)
            // The merged draft carries the global value even when a workspace
            // has no override, so read the RAW override to tell "inherit" apart
            // from "custom". `''` (stored or absent) is inherit.
            const rawOverride = scopedPath === null ? undefined : previousOverride.askStyle
            const storedMode = scopedPath !== null && (rawOverride === undefined || rawOverride === '')
              ? 'inherit'
              : parts.mode
            const mode = askMode === 'auto' ? storedMode : askMode
            const setMode = (next) => {
              setAskMode(next)
              change(current => ({
                ...current,
                askStyle: encodeAskStyle(next, parts.fixed, parts.custom),
              }), { field: 'askStyle' })
            }
            const toggleFixed = (category, checked) => {
              const fixed = checked
                ? [...new Set([...parts.fixed, category])]
                : parts.fixed.filter(item => item !== category)
              change(current => ({
                ...current,
                askStyle: encodeAskStyle('custom', fixed, parts.custom),
              }), { field: 'askStyle' })
            }
            const modeRow = h('div', { className: 'dsh-orc-cfg__row', 'data-field-row': 'askStyle' },
              h('div', { className: 'dsh-orc-cfg__info' },
                h('label', { className: 'dsh-orc-cfg__label', style: S.label }, t('askStyleMode'))),
              h('div', { className: 'dsh-orc-cfg__control' },
                h('select', {
                  style: S.control,
                  value: mode,
                  disabled,
                  'aria-label': t('askStyleMode'),
                  'data-field': 'askStyleMode',
                  onChange: event => { setMode(event.target.value) },
                },
                h('option', { value: scopedPath !== null ? 'inherit' : 'unset' },
                  t(scopedPath !== null ? 'askStyleInherit' : 'askStyleUnset')),
                h('option', { value: 'none' }, t('askStyleNone')),
                h('option', { value: 'custom' }, t('askStyleCustom')))),
              fbSpan('askStyle'),
            )
            const fixedRows = ASK_STYLE_FIXED.map(category => h('div', { key: category, style: S.switchRow },
              h('input', {
                id: `dsh-orchestrator-ask-${category}`,
                type: 'checkbox',
                className: 'dsh-orc-cfg__check',
                style: S.switch,
                checked: parts.fixed.includes(category),
                disabled,
                'data-field': `askStyle.${category}`,
                onChange: event => { toggleFixed(category, event.target.checked) },
              }),
              h('div', {},
                h('label', { htmlFor: `dsh-orchestrator-ask-${category}`, style: S.label }, t(ASK_STYLE_LABEL_KEYS[category]))),
            ))
            const customRow = h(Field, { label: t('askStyleCustomLabel'), hint: '', field: 'askStyle.custom' },
              h('input', {
                style: S.control,
                type: 'text',
                value: parts.custom,
                disabled,
                placeholder: t('askStyleCustomPlaceholder'),
                'aria-label': t('askStyleCustomLabel'),
                'data-field': 'askStyle.custom',
                onChange: event => {
                  const custom = event.target.value
                  typeChange(current => ({
                    ...current,
                    askStyle: encodeAskStyle('custom', parts.fixed, custom),
                  }), { field: 'askStyle' })
                },
                onBlur: () => { flushTyped() },
              }),
            )
            return h('div', {}, modeRow, mode === 'custom'
              ? h('div', { style: S.grid }, ...fixedRows, customRow)
              : null)
          })(),
        ),
        h('section', { style: S.section, 'data-role': 'planner-extra-tools' },
          h('div', { style: S.sectionHead }, h('h4', { style: S.sectionTitle }, t('plannerExtraToolsTitle'))),
          h('p', { style: S.hint }, t('plannerExtraToolsHint')),
          (() => {
            const tools = extraToolsOf(values)
            const fieldError = fieldErrors.plannerExtraTools ?? null
            const risky = tools.filter(name => DANGEROUS_PLANNER_TOOLS.has(name))
            // The merged draft carries the global list even when the workspace
            // inherits it, so combine the RAW override, draft divergence from
            // the global list, and a pending reset intent.
            const hasOverride = scopedPath !== null && (
              (!extraToolsReset && Object.hasOwn(previousOverride, 'plannerExtraTools'))
              || JSON.stringify(tools) !== JSON.stringify(globalDraft.plannerExtraTools)
            )
            const onTextChange = (raw) => {
              setExtraToolsReset(false)
              setExtraToolsText(raw)
              const nextTools = parseExtraToolsText(raw)
              // Typing only drafts the change; validation feedback still
              // updates live on the row, the write waits for blur.
              const rowError = errorsToFields(validate({ ...values, plannerExtraTools: nextTools }, t), t).plannerExtraTools ?? null
              setFieldError('plannerExtraTools', rowError)
              typeChange(current => ({
                ...current,
                plannerExtraTools: nextTools,
              }), { field: 'plannerExtraTools' })
            }
            const resetToGlobal = () => {
              setExtraToolsText(null)
              setExtraToolsReset(true)
              change(current => ({ ...current, plannerExtraTools: globalDraft.plannerExtraTools }), {
                field: 'plannerExtraTools',
                unsetLeaves: [['plannerExtraTools']],
              })
            }
            const inputText = extraToolsText !== null ? extraToolsText : tools.join(', ')
            const trailing = trailingTokenOf(inputText)
            const query = trailing.trim()
            const addedTools = new Set(parseExtraToolsText(inputText.slice(0, inputText.length - trailing.length)))
            const catalogReply = toolCatalog.reply
            const catalogState = catalogReply !== null
              ? (catalogReply.source === 'ptc-degraded' ? 'ptc-degraded' : catalogReply.source === 'live' ? 'live' : 'static')
              : toolCatalog.status === 'loading' ? 'loading' : toolCatalog.status === 'failed' ? 'failed' : 'idle'
            const showSuggest = !disabled && suggestOpen && query !== '' && catalogReply !== null
            const catalogTools = catalogReply && Array.isArray(catalogReply.tools) ? catalogReply.tools : []
            const matched = showSuggest
              ? matchToolCandidates(catalogTools, query, { added: addedTools, limit: SUGGEST_LIMIT })
              : { rows: [], didYouMean: null }
            const selectableRows = matched.rows.filter(row => row.builtin !== true && row.added !== true)
            const activePosition = selectableRows.length > 0
              ? Math.min(Math.max(suggestIndex, 0), selectableRows.length - 1)
              : -1
            const activeRow = activePosition >= 0 ? selectableRows[activePosition] : null
            const pickTool = name => {
              onTextChange(applyToolPick(inputText, name))
              setSuggestIndex(0)
            }
            const catalogStatusKey = catalogState === 'loading' ? 'toolsCatalogLoading'
              : catalogState === 'static' ? 'toolsCatalogDegraded'
                : catalogState === 'ptc-degraded' ? 'toolsCatalogPtc'
                  : catalogState === 'failed' ? 'toolsCatalogFailed'
                    : null
            const catalogProps = {
              'data-role': 'planner-extra-tools-catalog',
              'data-catalog-state': catalogState,
            }
            if (catalogReply && typeof catalogReply.reason === 'string') catalogProps['data-catalog-reason'] = catalogReply.reason
            // Persistent, copy-free state marker (10-host-render-verification
            // defect 6): an empty span carrying the live/static/ptc-degraded/
            // loading/failed/idle state so tests and verification can query it
            // without opening the suggest dropdown (whose caption node only
            // exists while focused). No text, so no copy changes.
            const catalogStateMarker = h('span', { ...catalogProps, 'data-role': 'tool-catalog-state' })
            const catalogNode = suggestOpen && catalogState !== 'idle'
              ? h('div', catalogProps, catalogStatusKey !== null ? h('p', { style: S.hint }, t(catalogStatusKey)) : null)
              : null
            const suggestNode = showSuggest
              ? h('div', {
                style: S.suggest,
                'data-role': 'planner-extra-tools-suggest',
                role: 'listbox',
                id: 'orc-extra-tools-suggest',
                'aria-label': t('toolsSuggestAriaLabel'),
              },
              ...(matched.rows.length > 0
                ? matched.rows.map(row => {
                  const unselectable = row.builtin === true || row.added === true
                  const active = activeRow !== null && activeRow.name === row.name
                  const badges = []
                  if (row.builtin === true) badges.push(h('span', { key: 'builtin', style: S.badge }, t('toolsBadgeBuiltin')))
                  if (row.denied === true) badges.push(h('span', { key: 'denied', style: S.badge }, t('toolsBadgeDenied')))
                  if (typeof row.used === 'number' && row.used >= 1) badges.push(h('span', { key: 'used', style: S.badgeUsed }, t('toolsBadgeUsed')))
                  if (row.added === true) badges.push(h('span', { key: 'added', style: S.badgeMuted }, t('toolsBadgeAdded')))
                  const fallbackDesc = row.builtin === true
                    ? t('toolsCatalogBuiltinDesc')
                    : row.denied === true ? t('toolsCatalogDeniedDesc') : ''
                  const desc = row.description !== undefined && row.description !== null && String(row.description) !== ''
                    ? String(row.description)
                    : fallbackDesc
                  const rowStyle = Object.assign(
                    {},
                    S.suggestRow,
                    active ? S.suggestRowActive : null,
                    unselectable ? { opacity: 0.6, cursor: 'default' } : null,
                  )
                  return h('div', {
                    key: row.name,
                    role: 'option',
                    id: `orc-extra-tools-opt-${row.name}`,
                    'data-option': row.name,
                    'aria-selected': active ? 'true' : 'false',
                    'aria-disabled': unselectable ? 'true' : undefined,
                    'data-active': active ? 'true' : undefined,
                    style: rowStyle,
                    onMouseDown: event => {
                      if (event && typeof event.preventDefault === 'function') event.preventDefault()
                      if (!unselectable) pickTool(row.name)
                    },
                  },
                  h('span', { style: S.suggestName }, row.name),
                  ...badges,
                  h('span', { key: 'desc', style: S.suggestDesc, title: desc }, desc))
                })
                : [matched.didYouMean !== null
                  ? h('div', {
                    role: 'option',
                    'data-role': 'planner-extra-tools-dym',
                    'data-option': matched.didYouMean,
                    'aria-selected': 'true',
                    style: Object.assign({}, S.suggestRow, S.suggestRowActive),
                    onMouseDown: event => {
                      if (event && typeof event.preventDefault === 'function') event.preventDefault()
                      pickTool(matched.didYouMean)
                    },
                  }, t('toolsSuggestDidYouMean', { name: matched.didYouMean }))
                  : h('div', { style: S.hint, 'data-role': 'planner-extra-tools-suggest-empty' }, t('toolsSuggestEmpty'))]))
              : null
            return h('div', { className: 'dsh-orc-cfg__row', 'data-field-row': 'plannerExtraTools' },
              h('div', { className: 'dsh-orc-cfg__info' },
                h('label', { className: 'dsh-orc-cfg__label', style: S.label }, t('plannerExtraToolsLabel'))),
              h('div', { className: 'dsh-orc-cfg__control' },
              h('input', {
                style: S.control,
                type: 'text',
                value: inputText,
                disabled,
                placeholder: t('plannerExtraToolsPlaceholder'),
                role: 'combobox',
                'aria-autocomplete': 'list',
                'aria-expanded': showSuggest ? 'true' : 'false',
                'aria-controls': showSuggest ? 'orc-extra-tools-suggest' : undefined,
                'aria-activedescendant': activeRow !== null ? `orc-extra-tools-opt-${activeRow.name}` : undefined,
                'aria-label': t('plannerExtraToolsLabel'),
                'data-field': 'plannerExtraTools',
                ...invalidProps('plannerExtraTools'),
                onFocus: () => {
                  setSuggestOpen(true)
                  const memo = toolCatalogMemo
                  const stale = memo === null || Date.now() - memo.at >= TOOL_CATALOG_TTL_MS
                  if ((stale || toolCatalog.status === 'failed') && toolCatalog.status !== 'loading') loadToolCatalog()
                },
                onChange: event => {
                  setSuggestIndex(0)
                  setSuggestOpen(true)
                  onTextChange(event.target.value)
                },
                onBlur: () => {
                  // Commit the typed list; keep the raw keystrokes when the
                  // list is invalid so the user sees exactly what to fix.
                  const outcome = flushTyped()
                  if (outcome !== 'invalid' && outcome !== 'pending') setExtraToolsText(null)
                  setSuggestOpen(false)
                },
                onKeyDown: event => {
                  // IME composition owns Enter/Escape while a candidate window is open.
                  if (event && (event.isComposing || event.keyCode === 229)) return
                  if (disabled) return
                  const key = event && event.key
                  if (key === 'ArrowDown' || key === 'ArrowUp') {
                    if (!showSuggest || selectableRows.length === 0) return
                    if (typeof event.preventDefault === 'function') event.preventDefault()
                    const delta = key === 'ArrowDown' ? 1 : -1
                    setSuggestIndex((activePosition + delta + selectableRows.length) % selectableRows.length)
                    return
                  }
                  if (key === 'Enter') {
                    if (!showSuggest) return
                    if (selectableRows.length > 0) {
                      const row = selectableRows[activePosition]
                      if (row) {
                        if (typeof event.preventDefault === 'function') event.preventDefault()
                        pickTool(row.name)
                      }
                    } else if (matched.didYouMean !== null) {
                      if (typeof event.preventDefault === 'function') event.preventDefault()
                      pickTool(matched.didYouMean)
                    }
                    return
                  }
                  if (key === 'Escape' && showSuggest) {
                    if (typeof event.preventDefault === 'function') event.preventDefault()
                    setSuggestOpen(false)
                  }
                },
              }),
              catalogStateMarker,
              catalogNode,
              suggestNode,
              fieldError !== null
                ? h('span', { style: S.error, 'data-error': 'plannerExtraTools', id: errorNodeId('plannerExtraTools') }, fieldError)
                : null,
              scopedPath !== null
                ? h('div', { style: S.scopeGroup },
                  h('span', { style: S.hint }, t(hasOverride ? 'plannerExtraToolsOverridden' : 'plannerExtraToolsInherited')),
                  hasOverride
                    ? h('button', {
                      type: 'button',
                      style: S.button,
                      disabled,
                      'data-action': 'plannerExtraToolsReset',
                      onClick: () => { resetToGlobal() },
                    }, t('plannerExtraToolsReset'))
                    : null,
                )
                : null,
              tools.length > 0 && fieldError === null
                ? h('div', { style: S.scopeGroup, 'data-role': 'planner-extra-tools-chips' },
                  ...tools.map(name => h('span', { key: name, style: S.chipIdle, 'data-chip': name }, name)))
                : null,
              risky.length > 0
                ? h('p', { style: S.warn, 'data-role': 'planner-extra-tools-warn' },
                  t('plannerExtraToolsWarnDangerous', { tools: risky.join(', ') }))
                : null,
              ),
              fbSpan('plannerExtraTools'),
            )
          })(),
        ),
      )
      const upgradeChip = upgradeChipOf(upgrade.reply, t)
      // A tab of the segmented tab bar (03-ia-design-spec-v2 §2.2): roving
      // tabindex, aria-selected, ids literal-concatenated from the tab key —
      // the two host paths never render on the same page, so ids cannot repeat.
      const tabButton = (key, labelKey) => h('button', {
        key,
        type: 'button',
        role: 'tab',
        id: `dsh-orc-cfg-tab-${key}`,
        'aria-controls': `dsh-orc-cfg-panel-${key}`,
        'aria-selected': pageTab === key ? 'true' : 'false',
        tabIndex: pageTab === key ? 0 : -1,
        style: pageTab === key ? Object.assign({}, S.button, S.scopeActive) : S.button,
        'data-tab': key,
        onKeyDown: onTabKeyDown,
        onClick: () => { selectTab(key) },
      }, t(labelKey))
      // A permanently mounted tabpanel: `hidden` flips with the active tab and
      // PANEL_CSS `.dsh-orc-cfg__panel[hidden]{display:none!important}` does
      // the hiding, because class display rules would beat the bare attribute
      // (05 §2.2). The root deliberately carries no inline display.
      const tabPanel = (key, body) => h('div', {
        role: 'tabpanel',
        id: `dsh-orc-cfg-panel-${key}`,
        'aria-labelledby': `dsh-orc-cfg-tab-${key}`,
        className: 'dsh-orc-cfg__panel',
        'data-role': key,
        hidden: pageTab !== key ? true : undefined,
      }, body)
      // Panel path: the outer `data-orchestrator-panel` shell already carries
      // `dsh-orc-cfg dsh-orc-cfg--panel`, so this inner body stays neutral and
      // the row-path rules (no overflow, 960 cap) cannot reach it. Row path:
      // this element IS the root (token scope + 960 cap, scrolling stays with
      // the host's .pageBody).
      const tlState = hostTimelineStateOf(toolCatalog.reply, pluginCtx)
      const tlIsOn = tlState === 'on'
      const tlBanner = h('div', {
        className: `dsh-orc-cfg__tl-banner${tlIsOn ? ' dsh-orc-cfg__tl-banner--on' : ''}`,
        'data-role': 'timeline-notice',
        'data-timeline-state': tlState,
        role: 'note',
      },
        h('div', { className: 'dsh-orc-cfg__tl-head' },
          h('span', { className: 'dsh-orc-cfg__tl-title' }, t(tlIsOn ? 'timelineNoticeOnTitle' : 'timelineNoticeOffTitle')),
          h('span', { className: 'dsh-orc-cfg__tl-pill' }, t(tlIsOn ? 'timelineNoticeOnPill' : 'timelineNoticeOffPill')),
        ),
        h('p', { className: 'dsh-orc-cfg__tl-desc' }, t(tlIsOn ? 'timelineNoticeOnDesc' : 'timelineNoticeOffDesc')),
        h('div', { className: 'dsh-orc-cfg__tl-paths' },
          h('div', { className: 'dsh-orc-cfg__tl-path' },
            h('span', { className: 'dsh-orc-cfg__tl-path-label' }, t(tlIsOn ? 'timelineNoticePathSidebarLabel' : 'timelineNoticePathWebLabel')),
            h('code', { className: 'dsh-orc-cfg__tl-kbd' }, t(tlIsOn ? 'timelineNoticePathSidebarSteps' : 'timelineNoticePathWebSteps')),
          ),
          h('div', { className: 'dsh-orc-cfg__tl-path' },
            h('span', { className: 'dsh-orc-cfg__tl-path-label' }, t(tlIsOn ? 'timelineNoticePathFallbackLabel' : 'timelineNoticePathTuiLabel')),
            h('code', { className: 'dsh-orc-cfg__tl-kbd' }, t(tlIsOn ? 'timelineNoticePathFallbackSteps' : 'timelineNoticePathTuiSteps')),
          ),
        ),
        h('p', { className: 'dsh-orc-cfg__tl-foot' }, t(tlIsOn ? 'timelineNoticeOnFoot' : 'timelineNoticeOffFoot')),
      )

      return h('div', {
        className: layout === 'panel' ? 'dsh-orc-cfg__body' : 'dsh-orc-cfg dsh-orc-cfg--row dsh-orc-cfg__body',
        'data-orchestrator-config': '',
      },
        // Persistent area of the page, top to bottom:
        // read-only hint → scope warning → tab bar → notice → upgrade-ask →
        // tabpanels → footer → scope bar → Timeline notice banner.
        !writable ? h('p', { style: S.hint }, t('readOnly')) : null,
        scopedPath !== null
          ? h('p', { style: S.warn, 'data-role': 'scope-warning' },
            h('span', { style: S.warnText }, t('scopeWarning', { path: scopedPath })),
            h('button', {
              type: 'button',
              style: S.button,
              disabled,
              'data-action': 'scope-back-global',
              onClick: () => { selectScope(GLOBAL_SCOPE) },
            }, t('scopeBack')),
          )
          : null,
        h('div', { className: 'dsh-orc-cfg__bar', style: S.tabRow, 'data-version-row': '', ref: barRef },
          h('div', { style: S.scopeGroup, 'data-tab-bar': '', role: 'tablist', 'aria-label': t('tabsLabel') },
            tabButton('models', 'tabModels'),
            tabButton('loop', 'tabLoop'),
            tabButton('decision', 'tabDecision'),
            tabButton('tools', 'tabTools'),
          ),
          // Top-right version chip. Hidden while the check is pending/failed
          // (an old host has no upgrade route yet — silence, not an error);
          // grey when current; amber with an Upgrade button when a newer
          // npmjs release exists; green/red result chips after a run.
          upgrade.phase === 'done' && upgrade.upgradedTo !== undefined
            ? h('span', { style: S.chipUpgraded, 'data-role': 'version-chip', 'data-chip-state': 'done' }, t(upgrade.application === 'applied' ? 'versionApplied' : 'versionUpgraded', { version: upgrade.upgradedTo }))
            : upgrade.phase === 'failed'
              ? h('span', { style: S.chipFailed, 'data-role': 'version-chip', 'data-chip-state': 'failed' },
                upgrade.error !== undefined ? upgrade.error : t('upgradeFailed'),
                h('button', {
                  type: 'button',
                  style: S.button,
                  'data-action': 'upgrade-retry',
                  onClick: retryUpgrade,
                }, t('retry')),
              )
              : upgrade.phase === 'running'
                ? h('span', { style: S.chipIdle, 'data-role': 'version-chip', 'data-chip-state': 'running' }, t('upgrading'))
                : upgradeChip !== null
                  ? h('span', { style: upgradeChip.button ? S.chipUpdate : S.chipIdle, 'data-role': 'version-chip', 'data-chip-state': upgradeChip.state },
                    upgradeChip.text,
                    upgradeChip.button
                      ? h('button', {
                        type: 'button',
                        style: S.primary,
                        'data-action': 'upgrade-run',
                        onClick: openUpgradeAsk,
                      }, t('upgrade'))
                      : null,
                  )
                  : null,
        ),
        // The notice bar (03-ia-design-spec-v2 §6.6): the only failure surface
        // for a write that was sent and refused/threw. Full row under the tab
        // bar, role=alert, never auto-dismissed — it stays until Retry
        // succeeds, the user edits any field again, or the scope changes.
        // The Retry button here is the tree's only `data-action="retry"`.
        notice !== null
          ? h('div', { className: 'dsh-orc-cfg__notice', 'data-role': 'notice', role: 'alert' },
            h('span', { className: 'dsh-orc-cfg__notice-text' }, notice.text),
            h('button', {
              type: 'button',
              style: S.primary,
              disabled: disabled || saving,
              'data-action': 'retry',
              onClick: retry,
            }, t('retry')),
          )
          : null,
        // Inline upgrade confirmation on its own full row under the tab bar;
        // it never replaces the chip's entry button. Collapses on cancel or
        // once the run settles; a failed run is owned by the chip's failed
        // state (retry included), not by this block (03 §6.5).
        upgradeAsk
          ? h('div', { style: S.confirmRow, 'data-role': 'upgrade-ask' },
            h('span', { style: S.confirmText }, t('upgradeConfirm', { version: upgradeChip !== null && typeof upgradeChip.latest === 'string' ? upgradeChip.latest : '' })),
            h('button', {
              type: 'button',
              style: S.primary,
              'data-action': 'upgrade-confirm',
              'aria-disabled': upgrade.phase === 'running' ? 'true' : undefined,
              onClick: confirmUpgrade,
            }, t('upgrade')),
            h('button', {
              type: 'button',
              style: S.button,
              'data-action': 'upgrade-cancel',
              'aria-disabled': upgrade.phase === 'running' ? 'true' : undefined,
              onClick: cancelUpgradeAsk,
            }, t('cancel')))
          : null,
        tabPanel('models', modelsBody),
        tabPanel('loop', loopBody),
        tabPanel('decision', decisionBody),
        tabPanel('tools', toolsBody),
        h('div', { style: S.footer, 'data-footer': 'save' },
          // Read-only "currently effective" line (§2.3 #8). role=status with
          // live=off: failures announce through the notice bar, not here.
          h('p', { style: S.status, role: 'status', 'aria-live': 'off' },
            `${t('currentTitle')}: ${accepted.enabled === true ? '' : `${t('currentOff')} · `}${routeText(effectiveRoutes.planner, t)} → ${routeText(effectiveRoutes.executor, t)} · ${t('comboCurrent')}: ${comboTab === 'orchestrator' ? 'orchestrator' : `orchestrator-${comboTab}`}${scopedPath === null ? '' : ` · ${scopedPath}`}`),
        ),
        scopeBar,
        tlBanner,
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
      // Row path: the host's .pageBody scrolls, so this root never overflows
      // itself (no nested scrollbar); PANEL_CSS `.dsh-orc-cfg--row`.
      return h(FormBody, { t, state: form.state, mutate: form.mutate, layout: 'row' })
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
      const providedForm = props.form !== undefined ? props.form : undefined
      const liveForm = props.orchestratorForm
      const [liveState, setLiveState] = useState(() => (liveForm && typeof liveForm.getSnapshot === 'function' ? liveForm.getSnapshot() : undefined))
      useEffect(() => {
        if (providedForm !== undefined || !liveForm || typeof liveForm.subscribe !== 'function') return undefined
        setLiveState(liveForm.getSnapshot())
        return liveForm.subscribe(() => { setLiveState(liveForm.getSnapshot()) })
      }, [providedForm, liveForm])

      const state = providedForm !== undefined
        ? providedForm.state
        : (liveForm && typeof liveForm.getSnapshot === 'function' ? liveState : (liveForm ? liveForm.state : undefined))
      const mutate = providedForm !== undefined
        ? providedForm.mutate
        : (liveForm && typeof liveForm.mutate === 'function' ? (ops, revision) => liveForm.mutate(ops, revision) : undefined)

      if (props.embedded === true) {
        if (!state) return h('p', { style: S.status }, t('unavailable'))
        return h(FormBody, { t, state, mutate, layout: 'row' })
      }

      // The panel root is the token-scope root AND the scroll root of the
      // sidebar slot (bounded flex, PANEL_CSS `.dsh-orc-cfg--panel`); the
      // inline height/overflow/padding of the old S.panel moved there.
      return h('div', { className: 'dsh-orc-cfg dsh-orc-cfg--panel', style: S.panel, 'data-orchestrator-panel': '' },
        // Title block renders here only; the row and bundle paths never produce this DOM.
        h('header', { className: 'dsh-orc-cfg__head', style: S.panelHead },
          h('h1', { style: S.panelTitle }, t('panelTitle')),
          h('p', { style: S.panelDesc }, t('panelDesc')),
        ),
        state
          ? h(FormBody, { t, state, mutate, layout: 'panel' })
          : h('p', { style: S.status }, t('unavailable')),
      )
    }

    // The route page also renders the summary view; both share the module's one
    // catalog store, loaded on apply and refreshed on Host model events.
    let catalogStore = null
    // The last successful tool-catalog reply, shared across mounts. Any source
    // (live or degraded) is reused while within TTL; failures are never cached.
    let toolCatalogMemo = null
    let pluginCtx = null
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
        if (/^#{2,3}\s+(?:steps\b|.*步骤)/i.test(line)) { inSteps = true; continue }
        if (inSteps && /^#{2,3}\s/.test(line)) { inSteps = false; continue }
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

    /** Separate current model id and reasoning effort from a role selection. */
    function selectionPartsOf(selection) {
      if (!selection || typeof selection !== 'object') return { model: '', effort: '' }
      return {
        model: typeof selection.model === 'string' ? selection.model : '',
        effort: typeof selection.reasoningEffort === 'string' ? selection.reasoningEffort : '',
      }
    }

    /** `model · effort`, or '' when the projection carries no route. */
    function modelLabel(selection) {
      const { model, effort } = selectionPartsOf(selection)
      if (model === '') return ''
      return effort === '' ? model : `${model} · ${effort}`
    }

    function normalizeActivity(source) {
      const src = source !== null && typeof source === 'object' ? source : {}
      const count = value => (Number.isInteger(value) && value >= 0 ? value : 0)
      const byTool = {}
      const tools = src.byTool !== null && typeof src.byTool === 'object' ? src.byTool : {}
      for (const [name, calls] of Object.entries(tools)) {
        if (Number.isInteger(calls) && calls > 0) byTool[name] = calls
      }
      return {
        toolCalls: count(src.toolCalls),
        toolFailures: count(src.toolFailures),
        reasoningBlocks: count(src.reasoningBlocks),
        byTool,
      }
    }

    /**
     * The activity counters of a projection view, tolerant of an older payload
     * that predates them (a session restored from a v2 checkpoint).
     */
    function activityOf(raw) {
      return normalizeActivity(raw !== null && typeof raw === 'object' ? raw.activity : {})
    }

    /** Whole-session activity counters (falls back to `activity` on pre-v7 payloads). */
    function sessionActivityOf(raw) {
      const hasSession = raw !== null && typeof raw === 'object'
        && raw.sessionActivity !== null && typeof raw.sessionActivity === 'object'
      return normalizeActivity(hasSession ? raw.sessionActivity : (raw !== null && typeof raw === 'object' ? raw.activity : {}))
    }

    /** Whole-session Todo list (falls back to activeCard todos or parsed plan steps). */
    function sessionTodosOf(raw) {
      if (raw !== null && typeof raw === 'object' && Array.isArray(raw.sessionTodos) && raw.sessionTodos.length > 0) {
        return raw.sessionTodos
          .filter(item => item !== null && typeof item === 'object' && typeof item.text === 'string' && item.text !== '')
          .map((item, idx) => ({
            no: Number.isInteger(item.no) && item.no > 0 ? item.no : idx + 1,
            text: item.text,
            status: item.status === 'completed' || item.status === 'in_progress' ? item.status : 'pending',
          }))
      }
      const active = raw !== null && typeof raw === 'object' ? cardOf(raw.activeCard) : null
      if (active && active.role === 'executor' && active.todos.length > 0) return active.todos
      return planSteps(raw && raw.plan).map(step => ({ no: step.no, text: step.text, status: 'pending' }))
    }

    /** Normalize a `PhaseTimelineSnapshot` payload from projection or card snapshot. */
    function timelineOf(raw) {
      if (raw === null || typeof raw !== 'object' || !Array.isArray(raw.tasks) || raw.tasks.length === 0) return null
      const VALID_ST = new Set(['pending', 'active', 'paused', 'blocked', 'done', 'retired'])
      const VALID_PRIO = new Set(['P0', 'P1', 'P2', 'P3'])
      const countsRaw = raw.counts && typeof raw.counts === 'object' ? raw.counts : {}
      const counts = {
        done: Number.isInteger(countsRaw.done) && countsRaw.done >= 0 ? countsRaw.done : 0,
        active: Number.isInteger(countsRaw.active) && countsRaw.active >= 0 ? countsRaw.active : 0,
        pending: Number.isInteger(countsRaw.pending) && countsRaw.pending >= 0 ? countsRaw.pending : 0,
        blocked: Number.isInteger(countsRaw.blocked) && countsRaw.blocked >= 0 ? countsRaw.blocked : 0,
        paused: Number.isInteger(countsRaw.paused) && countsRaw.paused >= 0 ? countsRaw.paused : 0,
        total: Number.isInteger(countsRaw.total) && countsRaw.total >= 0 ? countsRaw.total : 0,
      }
      const tasks = raw.tasks
        .filter(item => item !== null && typeof item === 'object' && typeof item.id === 'string' && typeof item.title === 'string')
        .map(item => ({
          id: item.id,
          parent: typeof item.parent === 'string' && item.parent !== '' ? item.parent : null,
          title: item.title,
          kind: item.kind === 'group' ? 'group' : 'leaf',
          status: VALID_ST.has(item.status) ? item.status : 'pending',
          progress: typeof item.progress === 'number' && Number.isFinite(item.progress)
            ? Math.max(0, Math.min(1, item.progress))
            : 0,
          weight: typeof item.weight === 'number' && item.weight > 0 ? item.weight : 1,
          priority: typeof item.priority === 'string' && VALID_PRIO.has(item.priority) ? item.priority : null,
          note: typeof item.note === 'string' && item.note !== '' ? item.note : '',
        }))
      if (tasks.length === 0) return null
      return {
        treeId: typeof raw.treeId === 'string' ? raw.treeId : '',
        title: typeof raw.title === 'string' ? raw.title : '',
        progress: typeof raw.progress === 'number' && Number.isFinite(raw.progress)
          ? Math.max(0, Math.min(1, raw.progress))
          : 0,
        status: VALID_ST.has(raw.status) ? raw.status : 'pending',
        counts,
        tasks,
      }
    }

    /** Task progress (`x/x`) when plan steps exist, otherwise current plan status. */
    function dockTaskBadgeOf(raw, todos, isRunning, t) {
      const rawTasks = raw !== null && typeof raw === 'object' && Array.isArray(raw.taskItems) && raw.taskItems.length > 0
        ? raw.taskItems
        : (raw !== null && typeof raw === 'object' && raw.activeCard && Array.isArray(raw.activeCard.tasks) && raw.activeCard.tasks.length > 0
          ? raw.activeCard.tasks
          : null)
      if (rawTasks !== null) {
        const total = rawTasks.length
        const done = rawTasks.filter(item => item && item.status === 'completed').length
        const running = rawTasks.filter(item => item && item.status === 'running').length
        const failed = rawTasks.filter(item => item && item.status === 'failed').length
        if (failed > 0) {
          return {
            kind: 'tasks',
            state: 'error',
            text: t('dockTaskFailed', { done: String(done), total: String(total), failed: String(failed) }),
          }
        }
        if (running > 0) {
          return {
            kind: 'tasks',
            state: 'live',
            text: t('dockTaskParallel', { done: String(done), total: String(total), running: String(running) }),
          }
        }
      }
      const tl = raw !== null && typeof raw === 'object'
        ? (timelineOf(raw.timeline) || timelineOf(raw.activeCard && raw.activeCard.timeline))
        : null
      if (tl !== null && tl.counts.total > 0) {
        const pct = String(Math.round(tl.progress * 100))
        const extras = []
        if (tl.counts.paused > 0) extras.push(t('timelinePausedCount', { count: String(tl.counts.paused) }))
        if (tl.counts.blocked > 0) extras.push(t('timelineBlockedCount', { count: String(tl.counts.blocked) }))
        const base = t('dockTimelineProgress', { pct, done: String(tl.counts.done), total: String(tl.counts.total) })
        return {
          kind: 'tasks',
          state: tl.counts.done === tl.counts.total ? 'done' : tl.counts.active > 0 && isRunning ? 'live' : 'plan',
          text: extras.length > 0 ? `${base} · ${extras.join(' · ')}` : base,
        }
      }
      if (Array.isArray(todos) && todos.length > 0) {
        const done = todos.filter(item => item.status === 'completed').length
        return {
          kind: 'tasks',
          state: done === todos.length ? 'done' : isRunning ? 'live' : 'plan',
          text: t('dockTaskProgress', { done: String(done), total: String(todos.length) }),
        }
      }
      const hasPlan = raw !== null && typeof raw === 'object' && typeof raw.plan === 'string' && raw.plan !== ''
      if (!hasPlan && raw !== null && typeof raw === 'object' && raw.role === 'planner') {
        const active = cardOf(raw.activeCard)
        if (active !== null && active.role === 'planner' && active.todos.length > 0) {
          const done = active.todos.filter(item => item.status === 'completed').length
          return {
            kind: 'plan',
            state: done === active.todos.length ? 'done' : isRunning ? 'live' : 'plan',
            text: t('dockPlanTodoProgress', { done: String(done), total: String(active.todos.length) }),
          }
        }
      }
      if (hasPlan) {
        if (raw.reason === 'review' || raw.reason === 'progress' || raw.reason === 'tool-failures') {
          return { kind: 'plan', state: isRunning ? 'live' : 'plan', text: t('dockPlanReviewing') }
        }
        if (raw.reason === 'done') return { kind: 'plan', state: 'done', text: t('dockDone') }
        return { kind: 'plan', state: isRunning ? 'live' : 'plan', text: t('dockPlanReady') }
      }
      if (isRunning) return { kind: 'plan', state: 'live', text: t('dockPlanPlanning') }
      if (raw !== null && typeof raw === 'object' && raw.reason === 'done') {
        return { kind: 'plan', state: 'done', text: t('dockDone') }
      }
      return { kind: 'plan', state: 'plan', text: t('dockPlanPending') }
    }

    /** `[name, calls]` pairs, busiest tool first, then alphabetical. */
    function toolPairs(activity) {
      return Object.entries(activity.byTool).sort((left, right) => {
        if (right[1] !== left[1]) return right[1] - left[1]
        return left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0
      })
    }

    /**
     * The phase counters of one role-switch record. `null` when the record
     * carries no phase snapshot (pre-v4 logs, or an opening record with no
     * closing phase) or a malformed one — the card then renders no metrics
     * row at all, never a noisy "0 · 0 · 0".
     */
    function phaseOf(data) {
      if (data === null || typeof data !== 'object') return null
      const source = data.phase
      if (source === null || typeof source !== 'object' || Array.isArray(source)) return null
      const count = value => (Number.isInteger(value) && value >= 0 ? value : 0)
      return {
        toolCalls: count(source.toolCalls),
        toolFailures: count(source.toolFailures),
        reasoningBlocks: count(source.reasoningBlocks),
      }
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
      done: 'reasonDone',
      // A plan-less planner phase sealed by a PHASE_RECORD (the direct answer).
      direct: 'reasonDirect',
    }

    /** Clock time (host local) of one event (epoch ms). */
    function clockOf(at) {
      if (typeof at !== 'number' || !Number.isFinite(at)) return ''
      const date = new Date(at)
      const pad = (n) => String(n).padStart(2, '0')
      return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
    }

    /** Short `HH:MM` clock label for compact per-round reply rows. */
    function shortClockOf(at) {
      const full = clockOf(at)
      return full.length >= 5 ? full.slice(0, 5) : full
    }

    /** Normalize optional `time` and 1-based `round` metadata on a reply/thought entry. */
    function normalizeReplyEntry(r, idx) {
      const entry = {
        seq: Number.isInteger(r.seq) ? r.seq : idx,
        text: r.text,
      }
      if (typeof r.time === 'number' && Number.isFinite(r.time) && r.time > 0) entry.time = r.time
      if (Number.isInteger(r.round) && r.round > 0) entry.round = r.round
      return entry
    }

    /** Optional `HH:MM` and `Round N` chip nodes for one reply/thought row (empty for legacy logs). */
    function replyMetaNodes(item, t) {
      const out = []
      if (!item || typeof item !== 'object') return out
      const clock = shortClockOf(item.time)
      if (clock !== '') out.push(h('span', { key: 'tm', className: 'dsh-orc-replyTime' }, clock))
      if (Number.isInteger(item.round) && item.round > 0) {
        out.push(h('span', { key: 'rd', className: 'dsh-orc-replyRound' }, t('replyRound', { round: String(item.round) })))
      }
      return out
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
    /** Flatten markdown into one plain-text line for click-to-expand reply previews. */
    function stripMarkdownLine(text) {
      if (typeof text !== 'string' || text === '') return ''
      return text
        .replace(/```[^\n]*\n?/g, ' ')
        .replace(/`([^`\n]+)`/g, '$1')
        .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/^\s{0,3}(?:#{1,6}\s+|>+\s?|(?:[-*+]|\d+\.)\s+)/gm, '')
        .replace(/^\s*\[[ xX]\]\s+/gm, '')
        .replace(/(\*\*|~~)([\s\S]*?)\1/g, '$2')
        .replace(/(^|\s)__([^_\n]+?)__(?=\s|$|[.,;:!?)])/g, '$1$2')
        .replace(/(^|\s)([*_])([^*\n_]+?)\2(?=\s|$|[.,;:!?)])/g, '$1$3')
        .replace(/\s+/g, ' ')
        .trim()
    }

    /** Normalize one PhaseCardSnapshot from a record or live projection, or null. */
    function cardOf(raw) {
      if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null
      if (raw.role !== 'planner' && raw.role !== 'executor') return null
      const openSeq = Number.isInteger(raw.openSeq) ? raw.openSeq : null
      const rawTool = raw.latestTool
      const latestTool = rawTool !== null && typeof rawTool === 'object' && !Array.isArray(rawTool)
        && typeof rawTool.name === 'string' && rawTool.name !== ''
        ? {
          callId: typeof rawTool.callId === 'string' ? rawTool.callId : '',
          name: rawTool.name,
          content: typeof rawTool.content === 'string' ? rawTool.content : '',
          status: rawTool.status === 'done' || rawTool.status === 'error' ? rawTool.status : 'running',
        }
        : null
      const asks = Array.isArray(raw.asks)
        ? raw.asks
          .filter(b => b !== null && typeof b === 'object' && !Array.isArray(b))
          .map(b => ({
            callId: typeof b.callId === 'string' ? b.callId : '',
            items: Array.isArray(b.items)
              ? b.items
                .filter(item => item !== null && typeof item === 'object' && typeof item.question === 'string')
                .map(item => ({
                  id: typeof item.id === 'string' ? item.id : item.question,
                  question: item.question,
                  answer: typeof item.answer === 'string' ? item.answer : null,
                  status: item.status === 'answered' || item.status === 'cancelled' || item.status === 'error'
                    ? item.status
                    : 'pending',
                }))
              : [],
          }))
          .filter(b => b.items.length > 0)
        : []
      const todos = Array.isArray(raw.todos)
        ? raw.todos
          .filter(item => item !== null && typeof item === 'object' && typeof item.text === 'string' && item.text !== '')
          .map((item, idx) => ({
            no: Number.isInteger(item.no) && item.no > 0 ? item.no : idx + 1,
            text: item.text,
            status: item.status === 'completed' || item.status === 'in_progress' ? item.status : 'pending',
          }))
        : []
      const replies = Array.isArray(raw.replies)
        ? raw.replies
          .filter(r => r !== null && typeof r === 'object' && typeof r.text === 'string' && r.text !== '')
          .map(normalizeReplyEntry)
        : []
      const thoughts = Array.isArray(raw.thoughts)
        ? raw.thoughts
          .filter(r => r !== null && typeof r === 'object' && typeof r.text === 'string' && r.text !== '')
          .map(normalizeReplyEntry)
        : []
      const TASK_STATUSES = new Set(['pending', 'running', 'completed', 'failed', 'blocked', 'cancelled'])
      const tasks = Array.isArray(raw.tasks)
        ? raw.tasks
          .filter(item => item !== null && typeof item === 'object' && typeof item.id === 'string' && item.id !== '' && typeof item.title === 'string')
          .map(item => ({
            id: item.id,
            title: item.title,
            dependsOn: Array.isArray(item.dependsOn) ? item.dependsOn.filter(d => typeof d === 'string') : [],
            mode: item.mode === 'inline' ? 'inline' : 'subagent',
            status: TASK_STATUSES.has(item.status) ? item.status : 'pending',
            childSessionId: typeof item.childSessionId === 'string' && item.childSessionId !== '' ? item.childSessionId : null,
            durationMs: typeof item.durationMs === 'number' && Number.isFinite(item.durationMs) ? item.durationMs : null,
            latestTool: typeof item.latestTool === 'string' && item.latestTool !== '' ? item.latestTool : null,
            toolCalls: Number.isInteger(item.toolCalls) && item.toolCalls >= 0 ? item.toolCalls : 0,
            toolFailures: Number.isInteger(item.toolFailures) && item.toolFailures >= 0 ? item.toolFailures : 0,
            blockedBy: typeof item.blockedBy === 'string' && item.blockedBy !== '' ? item.blockedBy : null,
            error: typeof item.error === 'string' && item.error !== '' ? item.error : null,
          }))
        : []
      const timeline = timelineOf(raw.timeline)
      return {
        openSeq,
        role: raw.role,
        startedAt: typeof raw.startedAt === 'number' ? raw.startedAt : null,
        latestTool,
        asks,
        todos,
        replies,
        thoughts,
        tasks,
        timeline,
      }
    }

    /**
     * Reply-text budget shared with the host projection (REPLY_MAX_CHARS):
     * applied defensively to a backfilled final summary, mirroring the TUI's
     * `capReplyText` at orchestrator-state level.
     */
    const REPLY_MAX_CHARS = 4000
    function capReplyText(raw) {
      const trimmed = typeof raw === 'string' ? raw.trim() : ''
      if (trimmed.length <= REPLY_MAX_CHARS) return trimmed
      return `${trimmed.slice(0, REPLY_MAX_CHARS - 1)}…`
    }

    /**
     * The final card owns the closing summary. A `done` record often carries
     * none (the plugin's summary comes from the last step's text), so — exactly
     * like the TUI — an empty summary is backfilled from the just-sealed card's
     * last reply; without this the turn's conclusion would be visible nowhere,
     * because the planner card drops that same reply from its own display
     * (dropLast below) to avoid showing the paragraph twice.
     */
    function finalSummaryOf(data) {
      const summary = typeof data.summary === 'string' ? data.summary : ''
      if (summary.trim() !== '') return summary
      const sealed = cardOf(data.closedCard)
      const last = sealed !== null && sealed.replies.length > 0 ? sealed.replies[sealed.replies.length - 1] : null
      return last !== null ? capReplyText(last.text) : summary
    }

    function selectionModelOf(data) {
      const selection = data && data.selection !== null && typeof data.selection === 'object' ? data.selection : {}
      return typeof selection.model === 'string' && selection.model !== ''
        ? selection.model + (typeof selection.reasoningEffort === 'string' && selection.reasoningEffort !== '' ? ` · ${selection.reasoningEffort}` : '')
        : ''
    }

    /** The role record's provider id, `''` when the record carries none (older logs). */
    function selectionProviderOf(data) {
      const selection = data && data.selection !== null && typeof data.selection === 'object' ? data.selection : {}
      return typeof selection.provider === 'string' ? selection.provider : ''
    }

    /**
     * Resolve a frozen `id · effort` timeline label into a display name +
     * `provider/id` hover title. The id segment stays raw in the title; only
     * the visible text uses the catalog display name. ` · effort` is preserved.
     */
    function modelLabelOf(groups, provider, label) {
      if (typeof label !== 'string' || label === '') return { label: '', title: '' }
      const separator = label.indexOf(' · ')
      const id = separator === -1 ? label : label.slice(0, separator)
      const suffix = separator === -1 ? '' : label.slice(separator)
      return {
        label: displayNameOf(groups, provider, id) + suffix,
        title: provider === '' ? id : `${provider}/${id}`,
      }
    }

    function markdownLabelsOf(t) {
      return {
        code: {
          copyLabel: t('mdCopy'),
          copiedLabel: t('mdCopied'),
          toolbarLabels: {
            codeLabel: t('mdCode'),
            wrapLabel: t('mdWrap'),
            unwrapLabel: t('mdUnwrap'),
          },
        },
        footnotes: t('mdFootnotes'),
      }
    }

    /** Render full Markdown inside cards via DSH MarkdownText, falling back cleanly in unit tests. */
    function CardMarkdown(props) {
      const source = typeof props.text === 'string' ? props.text : ''
      const t = typeof props.t === 'function' ? props.t : (key) => key
      const variant = props.variant || 'compact'
      const labels = useMemo(() => markdownLabelsOf(t), [t])
      if (source === '') return null
      if (MarkdownText !== null) {
        return h('div', { className: 'dsh-orc-md' },
          h(MarkdownText, { text: source, streaming: false, variant, labels }))
      }
      return h('div', { className: 'dsh-orc-mdFallback' }, source)
    }

    /**
     * Markdown to copy from one card. Only the card's own prose is included:
     * an answer phase / direct final uses its reply body, an executor card uses
     * its internal-report replies, a review planner uses its LLM replies, and
     * a planned final uses `summary`. Model / clock / metrics / operation row
     * are never included. Values are whatever the projection holds — an older
     * demoted reply may already carry a truncation marker, and that is copied
     * as-is rather than re-fetched from the session log.
     */
    function cardCopyText(data) {
      const d = data !== null && typeof data === 'object' ? data : {}
      const isFinal = d.kind === 'final' || d.role === 'final'
      // The final card owns the answer in `summary`; the phase cards keep it
      // in `replies` (answer phase / internal report / review replies).
      if (isFinal) return typeof d.summary === 'string' ? d.summary.trim() : ''
      if (Array.isArray(d.replies)) {
        const parts = d.replies
          .filter(r => r && typeof r.text === 'string' && r.text !== '')
          .map(r => r.text)
        if (parts.length > 0) return parts.join('\n\n')
      }
      const handoffParts = []
      if (typeof d.handoffNotes === 'string' && d.handoffNotes.trim() !== '') handoffParts.push(d.handoffNotes.trim())
      if (typeof d.handoffPlan === 'string' && d.handoffPlan.trim() !== '') handoffParts.push(d.handoffPlan.trim())
      if (handoffParts.length > 0) return handoffParts.join('\n\n')
      return ''
    }

    /** Write plain text to the browser clipboard; resolves true only on a confirmed write. */
    async function copyToClipboard(text) {
      if (typeof text !== 'string' || text === '') return false
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText(text)
          return true
        }
      } catch (_copyFailure) { /* fall through: clipboard may be denied by policy */ }
      return false
    }

    /** Shared open/tab state for the slide-over Orchestrator Inspector drawer. */
    function createInspectorStore() {
      let state = { open: false, tab: 'replies' }
      const listeners = new Set()
      const emit = () => { for (const fn of listeners) fn() }
      const validTab = (tab) => (tab === 'plan' || tab === 'replies' || tab === 'activity' ? tab : 'replies')
      return {
        snapshot: () => state,
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        open(tab) {
          state = { open: true, tab: validTab(tab) }
          emit()
        },
        close() {
          if (!state.open) return
          state = { ...state, open: false }
          emit()
        },
        setTab(tab) {
          const next = validTab(tab)
          if (state.tab === next) return
          state = { ...state, tab: next }
          emit()
        },
        reset() {
          state = { open: false, tab: 'replies' }
          emit()
        },
      }
    }

    const inspectorStore = createInspectorStore()

    function readCardFoldPrefs() {
      try {
        const raw = window.localStorage.getItem(CARD_FOLD_KEY)
        if (typeof raw !== 'string' || raw === '') return {}
        const parsed = JSON.parse(raw)
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
        const out = {}
        for (const [k, v] of Object.entries(parsed)) {
          if (CARD_FOLD_KEYS.has(k) && typeof v === 'boolean') out[k] = v
        }
        return out
      } catch (_storageFailure) {
        return {}
      }
    }

    function writeCardFoldPrefs(prefs) {
      try {
        if (Object.keys(prefs).length === 0) window.localStorage.removeItem(CARD_FOLD_KEY)
        else window.localStorage.setItem(CARD_FOLD_KEY, JSON.stringify(prefs))
      } catch (_storageFailure) { /* private mode or no storage */ }
    }

    /** Shared phase-card fold preference store (localStorage-backed + live downward sync). */
    function createCardFoldStore() {
      let prefs = readCardFoldPrefs()
      const listeners = new Set()
      const emit = (change) => { for (const fn of listeners) fn(change) }
      return {
        get(key) {
          return CARD_FOLD_KEYS.has(key) && typeof prefs[key] === 'boolean' ? prefs[key] : undefined
        },
        snapshot: () => ({ ...prefs }),
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        set(key, open, fromSeq) {
          if (!CARD_FOLD_KEYS.has(key) || typeof open !== 'boolean') return
          prefs = { ...prefs, [key]: open }
          writeCardFoldPrefs(prefs)
          const seq = typeof fromSeq === 'number' && Number.isFinite(fromSeq) ? fromSeq : null
          emit({ key, open, fromSeq: seq })
        },
        reset() {
          prefs = {}
          writeCardFoldPrefs(prefs)
        },
      }
    }

    const cardFoldStore = createCardFoldStore()

    /** Copy / branch / inspect action row rendered at the foot of phase and final cards. */
    function CardActions(props) {
      const t = typeof props.t === 'function' ? props.t : (key) => key
      const [copied, setCopied] = useState('idle') // idle | ok | fail
      const timerRef = useRef(null)
      const clearTimer = () => {
        if (timerRef.current !== null) {
          clearTimeout(timerRef.current)
          timerRef.current = null
        }
      }
      useEffect(() => clearTimer, [])
      const flash = (state) => {
        setCopied(state)
        clearTimer()
        timerRef.current = setTimeout(() => { setCopied('idle'); timerRef.current = null }, 1600)
      }
      const copyText = cardCopyText(props.data)
      const copyDisabled = copyText === ''
      const onCopy = async () => {
        if (copyDisabled) return
        const ok = await copyToClipboard(copyText)
        flash(ok ? 'ok' : 'fail')
      }
      const hasFork = typeof props.forkAt === 'function'
      // A live card keeps the branch button visible but disabled: the cut
      // point (closing record seq) does not exist until the phase ends.
      const canBranch = props.closed === true && hasFork && Number.isInteger(props.branchSeq)
      const branchTitle = canBranch ? t('cardBranchTitle') : t('cardBranchLive')
      const copyLabel = copied === 'ok' ? t('cardCopied') : copied === 'fail' ? t('cardCopyFailed') : t('cardCopy')
      const hasInspect = typeof props.onInspect === 'function'
      return h('div', { className: 'dsh-orc-cardActions', 'data-orchestrator-card-actions': '' },
        h('button', {
          type: 'button',
          className: 'dsh-orc-cardAction',
          'data-action': 'copy',
          'data-state': copied,
          disabled: copyDisabled,
          title: t('cardCopyTitle'),
          'aria-label': copyLabel,
          onClick: () => { void onCopy() },
        }, copyLabel),
        hasFork
          ? h('button', {
            type: 'button',
            className: 'dsh-orc-cardAction',
            'data-action': 'branch',
            disabled: !canBranch,
            'aria-disabled': canBranch ? undefined : 'true',
            title: branchTitle,
            'aria-label': t('cardBranch'),
            onClick: canBranch ? () => { props.forkAt(props.branchSeq) } : undefined,
          }, t('cardBranch'))
          : null,
        hasInspect
          ? h('button', {
            type: 'button',
            className: 'dsh-orc-cardAction',
            'data-action': 'inspect',
            onClick: () => { props.onInspect() },
          }, props.inspectLabel || t('cardInspect'))
          : null)
    }

    /** Tool / ask / todo / reply activity of a closed card: what still deserves its own row. */
    function hasPhaseWork(data) {
      const card = cardOf(data && data.closedCard)
      if (card && (card.latestTool !== null || card.asks.length > 0 || card.todos.length > 0 || card.tasks.length > 0 || card.timeline !== null || card.replies.length > 0)) return true
      const phase = phaseOf(data)
      if (phase && (phase.toolCalls > 0 || phase.toolFailures > 0 || phase.reasoningBlocks > 0)) return true
      if (Number.isInteger(data && data.phaseSteps) && data.phaseSteps > 0) return true
      return false
    }

    /**
     * Build a timeline definition for one phase card role (`planner` or `executor`).
     * Each phase opens at `ROLE_RECORD` (`data.role === phaseRole`) and closes
     * in place when a subsequent `ROLE_RECORD` (carrying `closedCard`) or
     * direct-answer `PHASE_RECORD` freezes it. A `direct` `'done'` record
     * (planner answered without a plan) also closes it; the replies stay on the
     * card as previews and the final card repeats only the last one as its
     * summary — the display-level `dropLast` below removes that duplicate.
     * `groupTree: 'turn'` keeps every card outside the Turn's folded process
     * disclosure.
     */
    function makePhaseTimelineDefinition(phaseRole, kind) {
      return {
        kind,
        target: 'chat',
        match(event) {
          const data = event && event.data
          if (data === null || typeof data !== 'object') return null
          if (event.type === ROLE_RECORD) {
            if (data.role === phaseRole && data.reason !== 'done') {
              return { id: String(event.seq), role: 'start' }
            }
            if (data.closedCard !== null && typeof data.closedCard === 'object'
              && data.closedCard.role === phaseRole
              && Number.isInteger(data.closedCard.openSeq)) {
              return { id: String(data.closedCard.openSeq), role: 'end' }
            }
            return null
          }
          if (event.type === PHASE_RECORD) {
            const card = data.card
            if (card !== null && typeof card === 'object'
              && card.role === phaseRole
              && Number.isInteger(data.openSeq)) {
              return { id: String(data.openSeq), role: 'end' }
            }
          }
          return null
        },
        start(context, match) {
          const data = match.event.data
          return {
            seq: Number(match.event.seq),
            time: match.event.time,
            closeTime: null,
            closeSeq: null,
            role: phaseRole,
            prev: data.prev === null ? 'off' : data.prev,
            reason: typeof data.reason === 'string' ? data.reason : 'user',
            reviewRound: Number.isInteger(data.reviewRound) ? data.reviewRound : 0,
            plan: typeof data.plan === 'string' ? data.plan : '',
            model: selectionModelOf(data),
            provider: selectionProviderOf(data),
            closed: false,
            closedReason: '',
            closedDirect: false,
            closedCard: null,
            phase: null,
            phaseSteps: null,
            handoffPlan: '',
            handoffNotes: '',
            handoffTruncated: false,
          }
        },
        update(context, match) {
          if (context.state === undefined) return undefined
          if (match.role !== 'end') return context.state
          const data = match.event.data || {}
          const closedCard = cardOf(data.closedCard) ?? null
          if (data.direct === true) {
            // Direct answer: the replies stay on the card as previews (TUI keeps
            // them); the final card that follows repeats only the LAST one as its
            // summary, and the display-level dropLast hides that duplicate here.
            return {
              ...context.state,
              closed: true,
              closeTime: match.event.time,
              closeSeq: Number(match.event.seq),
              closedReason: typeof data.reason === 'string' ? data.reason : '',
              closedDirect: true,
              closedCard: closedCard ?? context.state.closedCard,
              phase: phaseOf(data) ?? context.state.phase,
              phaseSteps: Number.isInteger(data.phaseSteps) && data.phaseSteps >= 0 ? data.phaseSteps : context.state.phaseSteps,
            }
          }
          if (match.event.type === PHASE_RECORD) {
            return {
              ...context.state,
              closed: true,
              closeTime: match.event.time,
              closeSeq: Number(match.event.seq),
              closedReason: 'direct',
              closedCard: cardOf(data.card) ?? context.state.closedCard,
            }
          }
          const isHandoffClose = phaseRole === 'planner' && data.reason === 'handoff'
          return {
            ...context.state,
            closed: true,
            closeTime: match.event.time,
            closeSeq: Number(match.event.seq),
            closedReason: typeof data.reason === 'string' ? data.reason : '',
            closedCard: closedCard ?? context.state.closedCard,
            phase: phaseOf(data) ?? context.state.phase,
            phaseSteps: Number.isInteger(data.phaseSteps) && data.phaseSteps >= 0 ? data.phaseSteps : context.state.phaseSteps,
            ...(isHandoffClose ? {
              handoffPlan: typeof data.plan === 'string' ? data.plan : context.state.handoffPlan,
              handoffNotes: typeof data.notes === 'string' ? data.notes : context.state.handoffNotes,
              handoffTruncated: data.planTruncated === true,
            } : {}),
          }
        },
        buildViewNode(context) {
          const state = context.state
          if (state === undefined) return null
          // A direct answer leaves its own row whenever the phase did any work
          // at all (tools / asks / todos / replies — TUI keeps the reply
          // previews); a truly empty one stays hidden so the final card alone
          // is the reply.
          if (state.closed === true && state.closedDirect === true && !hasPhaseWork(state)) return null
          // Empty toggle-on/user-reset/off phases with zero agent activity should not leave phantom cards.
          if (state.closed === true
            && state.closedReason !== 'handoff'
            && state.closedReason !== 'done'
            && !hasPhaseWork(state)) {
            return null
          }
          const location = context.matches.length > 0 ? context.matches[0].location : { kind: 'session' }
          let anchorSeq = state.seq
          // Older logs recorded user-turn Planner transitions in pre-step before `user/message`;
          // anchor right before Step 1's first assistant output so it sits below the user bubble.
          if (kind === 'orchestrator-planner' && (state.reason === 'user' || state.reason === 'activate')) {
            const step1Seq = location && location.kind === 'turn' && location.turn && Array.isArray(location.turn.steps)
              ? location.turn.steps[0]?.data?.get?.('assistant-step')?.finalNode?.seq
              : undefined
            if (Number.isInteger(step1Seq) && step1Seq > anchorSeq) {
              anchorSeq = step1Seq - 0.1
            }
          }
          return {
            key: context.key,
            kind,
            id: context.id,
            target: 'chat',
            anchorSeq,
            location,
            visibility: 'visible',
            groupTree: 'turn',
            data: state,
          }
        },
      }
    }

    const plannerTimelineDefinition = makePhaseTimelineDefinition('planner', 'orchestrator-planner')
    const executorTimelineDefinition = makePhaseTimelineDefinition('executor', 'orchestrator-executor')

    /** Final reply card opened when a planner turn closes with `reason: 'done'` (planned loop, or `direct` one-shot reply). */
    const finalTimelineDefinition = {
      kind: 'orchestrator-final',
      target: 'chat',
      match(event) {
        if (event.type !== ROLE_RECORD) return null
        const data = event.data
        if (data === null || typeof data !== 'object' || data.reason !== 'done') return null
        return { id: String(event.seq), role: 'start' }
      },
      start(context, match) {
        const data = match.event.data
        return {
          seq: Number(match.event.seq),
          time: match.event.time,
          role: 'final',
          reason: 'done',
          direct: data.direct === true,
          reviewRound: Number.isInteger(data.reviewRound) ? data.reviewRound : 0,
          model: selectionModelOf(data),
          provider: selectionProviderOf(data),
          // Backfilled from the just-sealed card's last reply when the record
          // carries no summary (see finalSummaryOf).
          summary: finalSummaryOf(data),
          phase: phaseOf(data),
          phaseSteps: Number.isInteger(data.phaseSteps) && data.phaseSteps >= 0 ? data.phaseSteps : null,
        }
      },
      update: (context) => context.state,
      buildViewNode(context) {
        if (context.state === undefined) return null
        return {
          key: context.key,
          kind: 'orchestrator-final',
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

    /** Boundary marker emitted when Orchestrator turns off (`role: null` / `reason: 'off'`). */
    const offTimelineDefinition = {
      kind: 'orchestrator-off',
      target: 'chat',
      match(event) {
        if (event.type !== ROLE_RECORD) return null
        const data = event.data
        if (data === null || typeof data !== 'object') return null
        if (data.role !== null && data.reason !== 'off' && data.reason !== 'model-changed') return null
        return { id: String(event.seq), role: 'start' }
      },
      start(context, match) {
        return {
          seq: Number(match.event.seq),
          time: match.event.time,
        }
      },
      update: (context) => context.state,
      buildViewNode(context) {
        if (context.state === undefined) return null
        return {
          key: context.key,
          kind: 'orchestrator-off',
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

    const OffBoundaryCard = () => null

    function renderCardMetrics(phase, phaseSteps, includeSteps, t, className) {
      if (phase === null) return null
      const metrics = []
      if (includeSteps && Number.isInteger(phaseSteps) && phaseSteps >= 0) {
        metrics.push({ text: t('cardSteps', { steps: String(phaseSteps) }) })
      }
      metrics.push({ text: t('cardCommands', { count: String(phase.toolCalls) }) })
      metrics.push({
        text: t('cardFailures', { count: String(phase.toolFailures) }),
        ...(phase.toolFailures > 0 ? { warn: true } : {}),
      })
      metrics.push({ text: t('cardThinkBlocks', { count: String(phase.reasoningBlocks) }) })
      const children = []
      metrics.forEach((metric, index) => {
        if (index > 0) children.push(' · ')
        children.push(h('span', {
          key: `cm${index}`,
          className: 'dsh-orc-nodeMetric',
          ...(metric.warn === true ? { 'data-warn': '1' } : {}),
        }, metric.text))
      })
      return h('div', { className: className || 'dsh-orc-cardMetrics' }, ...children)
    }

    function todoMarkSvg(status) {
      if (status === 'completed') {
        return h('svg', { width: 12, height: 12, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
          h('path', { d: 'M20 6 9 17l-5-5' }))
      }
      if (status === 'in_progress') {
        return h('svg', { width: 12, height: 12, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, 'aria-hidden': 'true' },
          h('circle', { cx: 12, cy: 12, r: 9 }),
          h('circle', { cx: 12, cy: 12, r: 4, fill: 'currentColor', stroke: 'none' }))
      }
      return h('svg', { width: 12, height: 12, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, 'aria-hidden': 'true' },
        h('circle', { cx: 12, cy: 12, r: 8 }))
    }

    function taskMarkSvg(status) {
      if (status === 'completed') return todoMarkSvg('completed')
      if (status === 'running') return todoMarkSvg('in_progress')
      if (status === 'failed') {
        return h('svg', { width: 12, height: 12, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.3, strokeLinecap: 'round', 'aria-hidden': 'true' },
          h('line', { x1: 18, y1: 6, x2: 6, y2: 18 }),
          h('line', { x1: 6, y1: 6, x2: 18, y2: 18 }))
      }
      if (status === 'blocked') {
        return h('svg', { width: 12, height: 12, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
          h('rect', { x: 5, y: 11, width: 14, height: 10, rx: 2 }),
          h('path', { d: 'M8 11V7a4 4 0 0 1 8 0v4' }))
      }
      if (status === 'cancelled') {
        return h('svg', { width: 12, height: 12, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round', 'aria-hidden': 'true' },
          h('line', { x1: 6, y1: 12, x2: 18, y2: 12 }))
      }
      return todoMarkSvg('pending')
    }

    function formatTaskDuration(ms) {
      if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return ''
      if (ms < 1000) return `${Math.round(ms)}ms`
      return `${(ms / 1000).toFixed(1)}s`
    }

    function phaseStatusText(data, t) {
      if (!data.closed) {
        if (data.role === 'executor') return t('statusExecuting')
        // A plan-less planner phase is a direct answer in progress.
        if (isAnswerPhase(data)) return t('statusAnswering')
        if (data.reason === 'review' || data.reason === 'progress' || data.reason === 'tool-failures') {
          return t('statusReviewing')
        }
        return t('statusPlanning')
      }
      const key = REASON_KEYS[data.closedReason]
      if (key) return t(key)
      return t('doneTitle')
    }

    /**
     * A plan-less planner phase is the planner answering the user directly
     * (reason `user`/`activate`, no handoff): the timeline state carries
     * `plan: ''` for it, so that is the predicate for the answer card.
     * A planner with a plan keeps the old collapsed reply rows.
     */
    function isAnswerPhase(data) {
      return data.role !== 'executor' && data.plan === '' && data.closedReason !== 'handoff'
    }

    const TIMELINE_TAB_KEY = '@deepseek-ai/dsh-timeline'
    const ABSENT_OBSERVABLE = Object.freeze({ getSnapshot: () => undefined, subscribe: () => () => {} })
    const IDENTITY_SELECTOR = (value) => value

    function useObservableSource(source, selector, isEqual) {
      const safeSource = source || ABSENT_OBSERVABLE
      const sel = typeof selector === 'function' ? selector : IDENTITY_SELECTOR
      const cacheRef = useRef({ has: false, snap: undefined, selected: undefined })
      const read = () => {
        const snap = safeSource.getSnapshot()
        const cache = cacheRef.current
        if (cache.has && Object.is(cache.snap, snap)) return cache.selected
        const next = sel(snap)
        if (cache.has && typeof isEqual === 'function' && isEqual(cache.selected, next)) {
          cache.snap = snap
          return cache.selected
        }
        cache.has = true
        cache.snap = snap
        cache.selected = next
        return next
      }
      const subscribe = useMemo(
        () => (listener) => (typeof safeSource.subscribe === 'function' ? safeSource.subscribe(listener) : () => {}),
        [safeSource],
      )
      if (useSyncExternalStore !== null) {
        return useSyncExternalStore(subscribe, read, read)
      }
      const [val, setVal] = useState(() => read())
      useEffect(() => {
        if (typeof safeSource.subscribe !== 'function') return undefined
        setVal(read())
        return safeSource.subscribe(() => { setVal(read()) })
      }, [safeSource])
      return val
    }

    function makeObservableHook(source) {
      return (selector, isEqual) => useObservableSource(source, selector, isEqual)
    }

    /** Resolve `@deepseek-ai/dsh-timeline`'s registered `sidebar.right.pane.tab` entry, if mounted. */
    function resolveTimelinePanelEntry(host) {
      try {
        const slots = host && (host.slots || (typeof host.get === 'function' ? host.get('slots') : undefined))
        if (!slots || typeof slots.entriesOfSlot !== 'function') return null
        const entries = slots.entriesOfSlot('sidebar.right.pane.tab')
        if (!Array.isArray(entries)) return null
        const found = entries.find(entry => (
          entry
          && entry.options
          && entry.options.key === TIMELINE_TAB_KEY
          && typeof entry.component === 'function'
        ))
        return found || null
      } catch {
        return null
      }
    }

    const TimelinePanelErrorBoundary = typeof React.Component === 'function'
      ? class TimelinePanelErrorBoundary extends React.Component {
        constructor(props) {
          super(props)
          this.state = { failed: false }
        }
        static getDerivedStateFromError() {
          return { failed: true }
        }
        render() {
          return this.state.failed ? this.props.fallback : this.props.children
        }
      }
      : function TimelinePanelErrorBoundary(props) { return props.children }

    /**
     * Mount the official `@deepseek-ai/dsh-timeline` right-sidebar `Panel`
     * directly inside an open Orchestrator phase card with its own isolated
     * view store and a noop `selection` hook so it never steals the sidebar's
     * `/timeline` selection signal. Falls back to `fallback` whenever the
     * native entry is absent or throws.
     */
    function EmbeddedTimelinePanel({ sessionId, role, useProjection, useSession, onOpenSidebar, fallback, t }) {
      const [, setTick] = useState(0)
      useEffect(() => {
        const unsubs = []
        try {
          const slots = pluginCtx && (pluginCtx.slots || (typeof pluginCtx.get === 'function' ? pluginCtx.get('slots') : undefined))
          if (slots && typeof slots.subscribe === 'function') {
            const u = slots.subscribe('sidebar.right.pane.tab', () => { setTick(n => n + 1) })
            if (typeof u === 'function') unsubs.push(u)
          }
          const loc = pluginCtx && (pluginCtx.locale || (typeof pluginCtx.get === 'function' ? pluginCtx.get('locale') : undefined))
          if (loc && typeof loc.subscribe === 'function') {
            const u = loc.subscribe(() => { setTick(n => n + 1) })
            if (typeof u === 'function') unsubs.push(u)
          }
        } catch { /* optional subscriptions */ }
        return () => {
          for (const u of unsubs) {
            try { u() } catch { /* ignore */ }
          }
        }
      }, [])

      const entry = resolveTimelinePanelEntry(pluginCtx)
      const storeInstance = useMemo(() => {
        if (!entry || !entry.store || typeof entry.store.create !== 'function' || !sessionId) return null
        try {
          return entry.store.create(sessionId)
        } catch {
          return null
        }
      }, [entry, sessionId])
      const injected = useMemo(() => {
        if (!entry || typeof entry.inject !== 'function' || !sessionId) return null
        try {
          return entry.inject(sessionId)
        } catch {
          return null
        }
      }, [entry, sessionId])
      const useStore = useMemo(() => makeObservableHook(storeInstance), [storeInstance])
      const boundHooks = useMemo(() => {
        const out = {}
        const hooks = injected && injected.hooks && typeof injected.hooks === 'object' ? injected.hooks : null
        if (!hooks) return out
        for (const [name, source] of Object.entries(hooks)) {
          if (name === 'selection' || !name) continue
          const hookName = `use${name[0].toUpperCase()}${name.slice(1)}`
          out[hookName] = makeObservableHook(source)
        }
        return out
      }, [injected])
      const useTabInfo = useMemo(() => () => ({ sidebar: { expanded: true }, tab: { visible: true } }), [])
      const useSelection = useMemo(() => () => null, [])
      const consumeSelection = useMemo(() => () => {}, [])

      if (!entry || !sessionId || !storeInstance || typeof useProjection !== 'function' || typeof useSession !== 'function') {
        return fallback
      }

      const tlLocale = (() => {
        try {
          const loc = pluginCtx && (pluginCtx.locale || (typeof pluginCtx.get === 'function' ? pluginCtx.get('locale') : undefined))
          if (loc && typeof loc.bind === 'function') return loc.bind(entry.locale || 'timeline')
        } catch { /* fallback below */ }
        return (key) => key
      })()

      const injectedObj = injected && typeof injected === 'object' ? injected : {}
      const { hooks: _hooks, consumeSelection: _consumeSelection, ...injectedActions } = injectedObj
      const panelProps = {
        sessionId,
        useProjection,
        useSession,
        useStore,
        actions: storeInstance.actions,
        useTabInfo,
        useSelection,
        consumeSelection,
        ...boundHooks,
        ...injectedActions,
        t: tlLocale,
      }

      return h('div', { className: 'dsh-orc-tlEmbed', 'data-role': role, 'data-timeline-embed': 'native' },
        typeof onOpenSidebar === 'function'
          ? h('div', { className: 'dsh-orc-tlEmbedBar' },
            h('button', { type: 'button', className: 'dsh-orc-tlJump', onClick: onOpenSidebar }, t('timelineOpenSidebar')))
          : null,
        h(TimelinePanelErrorBoundary, { fallback },
          h(entry.component, panelProps)))
    }

    /**
     * Transcript card for one Planner or Executor phase (tool latest, ask/todo,
     * replies). Reply display follows the TUI rules: every reply is shown —
     * earlier ones as one-line previews (click to expand), and on a SEALED card
     * the last one auto-expands as full Markdown. A planner card closed by
     * `done` drops its last reply: the final card shows that same text as its
     * summary, so expanding it twice would duplicate a whole paragraph.
     */
    function OrchestratorPhaseCard(props) {
      const t = typeof props.t === 'function' ? props.t : (key) => key
      const liveView = typeof props.useProjection === 'function' ? props.useProjection('orchestrator') : undefined
      const hasSessionHook = typeof props.useSession === 'function'
      const sessionRunning = hasSessionHook ? props.useSession(s => Boolean(s && s.running)) : undefined
      const hookedSessionId = hasSessionHook
        ? props.useSession(s => (s && typeof s.sessionId === 'string' ? s.sessionId : undefined))
        : undefined
      const cardSessionId = typeof props.sessionId === 'string' && props.sessionId !== '' ? props.sessionId : hookedSessionId
      const [openReplies, setOpenReplies] = useState({})
      const [showReport, setShowReport] = useState(() => cardFoldStore.get('executorReport') ?? true)
      // Last rendered live counter values, so a changed number can flash once.
      const lastActivity = useRef({ think: 0, tool: 0 })
      // Same catalog as the settings picker; the model name is resolved at
      // render time so a catalog that loads after the timeline state froze
      // still upgrades the card text. `catalogStore` may be null (tests,
      // surfaces without `apply`), in which case the raw id shows through.
      const [catalog, setCatalog] = useState(() => (catalogStore !== null ? catalogStore.snapshot() : { status: 'idle', groups: [], default: null, error: null }))
      useEffect(() => (catalogStore === null
        ? undefined
        : catalogStore.subscribe(() => { setCatalog(catalogStore.snapshot()) })), [])
      const node = props.node
      const data = node && node.data ? node.data : {}
      const role = data.role === 'executor' ? 'executor' : 'planner'
      const closed = data.closed === true
      // Live phase cards (both Planner and Executor) mirror the host's
      // streaming reasoning row and streaming response row. The projection
      // carries no reasoning text and only settles replies after each step
      // completes, so the card reads the muted transcript rows it already owns.
      // Closed cards keep no live mirror rows so history stays calm.
      const wantThink = !closed
      const [thinkText, setThinkText] = useState('')
      const [thinkOpen, setThinkOpen] = useState(() => cardFoldStore.get('thinkRow') ?? false)
      // State-backed callback ref (passed straight to `ref`): an `activate`
      // card returns null on its first frame and only mounts a row later, so a
      // plain `useRef` read inside the effect would still be null on the last
      // `[wantThink]` run and the observer would never attach. Settling the
      // node into state re-runs the effect when it actually lands. Declared
      // AFTER the two think states so their hook slots stay stable.
      const [cardEl, setCardEl] = useState(null)
      // Hook slot 6 (after cardEl) so existing test fixtures seeding slots 0..5 stay aligned.
      const [streamReplyText, setStreamReplyText] = useState('')
      // Hook slot 7: collapsible per-round thought summaries for reasoning-only rounds.
      const [showThoughts, setShowThoughts] = useState(() => cardFoldStore.get('thoughts') ?? false)
      // Hook slots 8..11: closed planner todos (expanded by default) + embedded handoff payload toggles.
      const [showClosedTodos, setShowClosedTodos] = useState(() => cardFoldStore.get('plannerTodos') ?? true)
      const [handoffPlanOpen, setHandoffPlanOpen] = useState(null)
      const [handoffNotesOpen, setHandoffNotesOpen] = useState(() => cardFoldStore.get('handoffNotes') ?? true)
      const [handoffCopied, setHandoffCopied] = useState('')
      useEffect(() => {
        if (!wantThink) {
          setThinkText('')
          setStreamReplyText('')
          return undefined
        }
        const root = cardEl
        const scope = root && typeof root.closest === 'function' ? (root.closest('[data-chat-flow-kind]') || {}).parentNode : null
        if (!scope || typeof MutationObserver === 'undefined') return undefined
        let scheduled = false
        const recompute = () => {
          scheduled = false
          const nextThink = liveThinkTextOf(cardEl)
          const nextReply = liveResponseTextOf(cardEl)
          // Only commit on a real change: streaming deltas fire this far more
          // often than the text changes.
          setThinkText(previous => (previous === nextThink ? previous : nextThink))
          setStreamReplyText(previous => (previous === nextReply ? previous : nextReply))
        }
        const schedule = () => {
          if (scheduled) return
          scheduled = true
          if (typeof requestAnimationFrame === 'function') requestAnimationFrame(recompute)
          else queueMicrotask(recompute)
        }
        recompute()
        const observer = new MutationObserver(schedule)
        observer.observe(scope, { childList: true, subtree: true, characterData: true })
        return () => { observer.disconnect() }
      }, [wantThink, cardEl])
      const liveCard = !closed && liveView ? cardOf(liveView.activeCard) : null
      const ownsLive = !closed
        && liveCard !== null
        && liveView.role !== null
        && (liveCard.openSeq === null || liveCard.openSeq === data.seq)
      const isRunning = ownsLive && (hasSessionHook ? Boolean(sessionRunning) : liveView.running === true)
      const card = closed
        ? cardOf(data.closedCard)
        : (liveCard && (liveCard.openSeq === null || liveCard.openSeq === data.seq) ? liveCard : cardOf(data.closedCard))

      const metaParts = []
      const modelLabel = modelLabelOf(catalog && catalog.groups, typeof data.provider === 'string' ? data.provider : '', data.model)
      const modelTitle = modelLabel.title
      if (modelLabel.label !== '') metaParts.push(modelLabel.label)
      if ((data.reviewRound ?? 0) > 0 || role === 'executor') {
        metaParts.push(t('reviewRound', { round: String(data.reviewRound ?? 0) }))
      }
      const clock = clockOf(closed && data.closeTime !== null ? data.closeTime : data.time)
      if (clock !== '') metaParts.push(clock)

      const todos = card ? card.todos : []
      const timeline = card && card.timeline ? card.timeline : null
      const timelineActive = timeline !== null
      const tasks = role === 'executor' && card ? card.tasks : []
      const doneTodoCount = todos.filter(item => item.status === 'completed').length
      const doneTaskCount = tasks.filter(item => item.status === 'completed').length
      const runningTaskCount = tasks.filter(item => item.status === 'running').length
      const failedTaskCount = tasks.filter(item => item.status === 'failed').length
      const latestTool = card ? card.latestTool : null
      const asks = card ? card.asks : []
      const replies = card ? card.replies : []
      const thoughts = card ? card.thoughts : []
      const handoffPlan = role === 'planner' && closed && data.closedReason === 'handoff' && typeof data.handoffPlan === 'string'
        ? data.handoffPlan.trim()
        : ''
      const handoffNotes = role === 'planner' && closed && data.closedReason === 'handoff' && typeof data.handoffNotes === 'string'
        ? data.handoffNotes.trim()
        : ''
      const hasHandoff = handoffPlan !== '' || handoffNotes !== ''
      const cardSeq = typeof data.seq === 'number' && Number.isFinite(data.seq) ? data.seq : null
      const handoffPlanPrefKey = handoffNotes !== '' ? 'handoffFullPlan' : 'handoffPlan'
      const hasHandoffPlan = handoffPlan !== ''
      useEffect(() => cardFoldStore.subscribe((change) => {
        if (!change || typeof change.open !== 'boolean') return
        if (cardSeq === null || change.fromSeq === null || cardSeq <= change.fromSeq) return
        if (change.key === 'executorReport') setShowReport(change.open)
        else if (change.key === 'thinkRow') setThinkOpen(change.open)
        else if (change.key === 'thoughts') setShowThoughts(change.open)
        else if (change.key === 'plannerTodos') setShowClosedTodos(change.open)
        else if (change.key === 'handoffNotes') setHandoffNotesOpen(change.open)
        else if (change.key === handoffPlanPrefKey && hasHandoffPlan) setHandoffPlanOpen(change.open)
      }), [cardSeq, handoffPlanPrefKey, hasHandoffPlan])
      // Markdown copied from this card is assembled from the card's own prose
      // (answer body / internal report / review replies), falling back to handoff
      // plan/notes for plan-only handoff cards.
      const copyData = hasHandoff ? { replies, handoffPlan, handoffNotes } : (card ? { replies } : {})
      const isExecutor = role === 'executor'
      const isPlanningWork = !isExecutor && (
        data.closedReason === 'handoff'
        || todos.length > 0
        || timelineActive
        || latestTool !== null
        || asks.length > 0
        || thoughts.length > 0
      )
      const isAnswer = isAnswerPhase(data) && !isPlanningWork
      // TUI-aligned reply display (orchestrator-cards.ts expandLast/dropLast):
      // a planner card sealed by `done` drops its LAST reply only — the final
      // card that immediately follows renders that same text as its summary,
      // so expanding it twice would duplicate a whole paragraph. Every sealed
      // card auto-expands its last remaining reply as full Markdown; earlier
      // replies stay one-line previews (they are usually passing remarks).
      // An OPEN card keeps all replies as previews.
      // Protocol premise: a `done` record always seals the PLANNER card. The
      // host emits `done` only as `transition(session, 'planner', 'done', …)`
      // (src/index.ts:1501 abort path, :1567 decision-gate accept, :1676
      // completion — all reached with `state.role === 'planner'`), and the
      // record's `closedCard` is `state.activeCard`, the planner card still
      // open at that moment (src/projection.ts roleEvent :958-962). An
      // executor card closes via review/progress/tool-failures records only,
      // so `role === 'planner'` below can never double-drop an executor
      // report whose final reply IS its own conclusion.
      const dropLast = closed && data.closedReason === 'done' && role === 'planner'
      const shownReplies = dropLast ? replies.slice(0, -1) : replies
      const expandLast = (closed || isExecutor) && !dropLast && shownReplies.length > 0
      const previewReplies = expandLast ? shownReplies.slice(0, -1) : shownReplies
      const expandedReply = expandLast ? shownReplies[shownReplies.length - 1] : null
      const showStreamReply = isRunning && streamReplyText !== ''
        && !(replies.length > 0 && sameReplyPreview(streamReplyText, replies[replies.length - 1].text))
      // Live cards read the current phase counters straight from the wired
      // projection (folded on every tool/call and assistant/message), while a
      // closed card keeps the frozen snapshot in its role record. Without
      // this, the card showed no counters at all until it closed — the user
      // saw a frozen card during long planner turns.
      // A live card must only show counters for ITS OWN open phase. The
      // projection is one shared view; after a handoff its `activeCard.openSeq`
      // moves to the next phase. Without this guard this card would keep
      // reading the new phase's numbers (cross-phase串号) until it seals.
      const livePhaseRaw = closed || (liveCard !== null && liveCard.openSeq !== data.seq)
        ? undefined
        : liveView && liveView.phase
      const livePhase = livePhaseRaw !== null && typeof livePhaseRaw === 'object'
        ? normalizeActivity(livePhaseRaw)
        : null
      const phase = closed ? phaseOf(data) : livePhase
      // A live card's mirrored think or streaming response row counts as body:
      // while the model is still streaming there may be no tool, ask, todo or
      // settled reply yet, and without this the card would render no body.
      const hasBody = todos.length > 0 || tasks.length > 0 || timeline !== null || latestTool !== null || asks.length > 0 || replies.length > 0 || thoughts.length > 0 || hasHandoff || phase !== null
        || (wantThink && thinkText !== '')
        || showStreamReply
      // Hide idle pre-prompt activation cards until a turn actually starts or produces work.
      if (!closed && data.reason === 'activate' && !hasBody && !(liveView && liveView.running === true)) {
        return null
      }

      // Reply region, by role (handoff §2: only the planner talks to the user):
      //  - plan-less planner → the ANSWER, one expanded body per reply, zero
      //    clicks (live and sealed look the same, so reload changes nothing);
      //  - executor → the internal report, expanded by default (TUI parity),
      //    never styled or labelled as a user-facing reply;
      //  - planner with a plan → one-line preview rows plus the sealed card's
      //    auto-expanded last reply (TUI expandLast), omitted on the card when
      //    `timelineActive` (still available in the Inspector drawer).
      let repliesNode = null
      if (isAnswer) {
        // One wrapper element: array children would be invisible to the fake
        // DOM helpers and complicate keyed reconciliation downstream.
        repliesNode = shownReplies.length > 0
          ? h('div', { className: 'dsh-orc-answers' },
            ...shownReplies.map(reply => h('div', {
              key: String(reply.seq),
              className: 'dsh-orc-finalBody',
              'data-kind': 'answer',
            },
            h('div', { className: 'dsh-orc-answerTag' },
              t(closed ? 'answerLabel' : 'answerLiveLabel'),
              ...(shownReplies.length > 1 ? replyMetaNodes(reply, t) : [])),
            h(CardMarkdown, { text: reply.text, variant: 'body', t }))))
          : null
      } else if (isExecutor && replies.length > 0) {
        const latestExecReply = expandedReply ?? replies[replies.length - 1]
        repliesNode = h('div', { className: 'dsh-orc-internalReport', 'data-open': showReport ? '1' : '0' },
          h('button', {
            type: 'button',
            className: 'dsh-orc-reportBtn',
            'aria-expanded': showReport ? 'true' : 'false',
            onClick: () => {
              const next = !showReport
              setShowReport(next)
              cardFoldStore.set('executorReport', next, cardSeq)
            },
          },
          h('span', { className: 'dsh-orc-replyChev', 'aria-hidden': 'true' },
            h('svg', { width: 11, height: 11, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round' },
              h('path', { d: 'm9 18 6-6-6-6' }))),
          h('span', { className: 'dsh-orc-replyTag' }, t('internalReportLabel')),
          ...replyMetaNodes(latestExecReply, t),
          h('span', { className: 'dsh-orc-replyHint' }, showReport ? t('replyCollapse') : t('internalReportExpand'))),
          showReport
            ? h('div', { className: 'dsh-orc-reportBody' },
              ...previewReplies.map((reply) => {
                const prefixParts = []
                const clk = shortClockOf(reply.time)
                if (clk !== '') prefixParts.push(clk)
                if (Number.isInteger(reply.round) && reply.round > 0) prefixParts.push(t('replyRound', { round: String(reply.round) }))
                const prefix = prefixParts.length > 0 ? `${prefixParts.join(' · ')} · ` : ''
                return h('div', {
                  key: String(reply.seq),
                  className: 'dsh-orc-reportPreview',
                  title: reply.text,
                }, `${prefix}${stripMarkdownLine(reply.text) || reply.text.trim()}`)
              }),
              expandedReply !== null
                ? h(CardMarkdown, { key: String(expandedReply.seq), text: expandedReply.text, variant: 'compact', t })
                : null)
            : null)
      } else if (!isExecutor && !timelineActive && (previewReplies.length > 0 || expandedReply !== null)) {
        repliesNode = h('div', { className: 'dsh-orc-replies' },
          ...previewReplies.map((reply) => {
            const key = String(reply.seq)
            const open = openReplies[key] === true
            const preview = stripMarkdownLine(reply.text) || reply.text.trim()
            return h('div', { key, className: 'dsh-orc-reply', 'data-open': open ? '1' : '0' },
              h('button', {
                type: 'button',
                className: 'dsh-orc-replyBtn',
                'aria-expanded': open ? 'true' : 'false',
                onClick: () => setOpenReplies(prev => ({ ...prev, [key]: !prev[key] })),
              },
              h('span', { className: 'dsh-orc-replyChev', 'aria-hidden': 'true' },
                h('svg', { width: 11, height: 11, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round' },
                  h('path', { d: 'm9 18 6-6-6-6' }))),
              ...replyMetaNodes(reply, t),
              h('span', { className: 'dsh-orc-replyTag' }, t('replyLabel')),
              h('span', { className: 'dsh-orc-replyPreview' }, preview),
              h('span', { className: 'dsh-orc-replyHint' }, t(open ? 'replyCollapse' : 'replyExpand'))),
              open
                ? h('div', { className: 'dsh-orc-replyBody' },
                  h(CardMarkdown, { text: reply.text, variant: 'compact', t }))
                : null)
          }),
          expandedReply !== null
            ? h('div', { key: String(expandedReply.seq), className: 'dsh-orc-reply', 'data-open': '1', 'data-auto': '1' },
              h('div', { className: 'dsh-orc-replyAuto' },
                h('span', { className: 'dsh-orc-replyChev', 'aria-hidden': 'true' },
                  h('svg', { width: 11, height: 11, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round' },
                    h('path', { d: 'm9 18 6-6-6-6' }))),
                ...replyMetaNodes(expandedReply, t),
                h('span', { className: 'dsh-orc-replyTag' }, t('replyLabel'))),
              h('div', { className: 'dsh-orc-replyBody' },
                h(CardMarkdown, { text: expandedReply.text, variant: 'compact', t })))
            : null)
      }

      // Live activity row: two coloured, animated counters (think / tool).
      // Closed or stopped cards keep the quiet metrics row instead, so stopped/history cards look calm.
      let activityNode = null
      if (isRunning && phase !== null) {
        const bumpOf = (kind, value) => {
          const previous = lastActivity.current[kind]
          lastActivity.current[kind] = value
          return value !== previous && previous !== 0 ? ' dsh-orc-actBump' : ''
        }
        const cell = (kind, labelKey, value, tone) => h('span', {
          className: 'dsh-orc-actCell',
          'data-kind': kind,
          'data-tone': tone,
        },
        h('span', { className: 'dsh-orc-actTrack', 'aria-hidden': 'true' }),
        h('span', { className: 'dsh-orc-actSpark', 'aria-hidden': 'true' }),
        h('span', { className: 'dsh-orc-actLabel' }, t(labelKey)),
        h('b', { className: `dsh-orc-actNum${bumpOf(kind, value)}` }, String(value)))
        activityNode = h('div', { className: 'dsh-orc-activity', 'data-running': '1' },
          cell('think', 'actThink', phase.reasoningBlocks, 'accent'),
          cell('tool', 'actTool', phase.toolCalls, isExecutor ? 'ok' : 'accent'))
      }

      const thinkRowNode = wantThink && thinkText !== ''
        ? h('button', {
          type: 'button',
          className: 'dsh-orc-thinkRow',
          'data-open': thinkOpen ? '1' : '0',
          'aria-expanded': thinkOpen ? 'true' : 'false',
          title: t(thinkOpen ? 'thinkCollapse' : 'thinkExpand'),
          onClick: () => {
            const next = !thinkOpen
            setThinkOpen(next)
            cardFoldStore.set('thinkRow', next, cardSeq)
          },
        },
        h('span', { className: 'dsh-orc-thinkTag' }, t('thinkLabel')),
        h('span', { className: 'dsh-orc-thinkText' }, thinkText))
        : null
      const renderTimelineBox = (tl) => {
        const byParent = new Map()
        for (const item of tl.tasks) {
          const list = byParent.get(item.parent)
          if (list === undefined) byParent.set(item.parent, [item])
          else list.push(item)
        }
        const totalLeaves = Math.max(1, tl.counts.total)
        const segPct = (n) => `${((n / totalLeaves) * 100).toFixed(2)}%`
        const glyphOf = st => st === 'done' ? '✓' : st === 'active' ? '●' : st === 'paused' ? '⏸' : st === 'blocked' ? '⊘' : st === 'retired' ? '−' : '○'
        const tagKeyOf = st => st === 'done' ? 'todoDone' : st === 'active' ? 'todoLive' : st === 'paused' ? 'timelinePaused' : st === 'blocked' ? 'timelineBlocked' : st === 'retired' ? 'timelineRetired' : 'todoPending'
        const renderBranch = (parent) => {
          const items = byParent.get(parent)
          if (!items || items.length === 0) return null
          return h('ul', { className: parent === null ? 'dsh-orc-tlList' : 'dsh-orc-tlSub' },
            ...items.map(item => h('li', { key: `tl-${item.id}`, className: 'dsh-orc-tlLi' },
              h('div', { className: 'dsh-orc-tlItemRow', 'data-state': item.status, 'data-kind': item.kind },
                h('span', { className: 'dsh-orc-tlMark' }, glyphOf(item.status)),
                item.kind === 'leaf' ? h('span', { className: 'dsh-orc-tlId' }, `[${item.id}]`) : null,
                h('span', { className: 'dsh-orc-tlTitle', title: item.title }, item.title),
                item.priority ? h('span', { className: 'dsh-orc-tlPrio', 'data-priority': item.priority }, item.priority) : null,
                h('span', { className: 'dsh-orc-tlPct' }, `${Math.round(item.progress * 100)}%`),
                h('span', { className: 'dsh-orc-tlTag', 'data-state': item.status }, t(tagKeyOf(item.status)))),
              item.kind === 'leaf' && item.note !== ''
                ? h('div', { className: 'dsh-orc-tlNote', title: item.note }, item.note)
                : null,
              item.kind === 'group' ? renderBranch(item.id) : null)))
        }
        const extras = []
        if (tl.counts.paused > 0) extras.push(t('timelinePausedCount', { count: String(tl.counts.paused) }))
        if (tl.counts.blocked > 0) extras.push(t('timelineBlockedCount', { count: String(tl.counts.blocked) }))
        const sr = pluginCtx
          ? (typeof pluginCtx.get === 'function' ? pluginCtx.get('sidebarRight') : pluginCtx.sidebarRight)
          : null
        const openSidebar = () => {
          try {
            if (sr && typeof sr.openTabIn === 'function' && cardSessionId) sr.openTabIn(cardSessionId, 'timeline')
          } catch { /* optional sidebar */ }
        }
        return h('div', { className: 'dsh-orc-tlBox', 'data-role': role },
          h('div', { className: 'dsh-orc-tlHead' },
            h('span', { className: 'dsh-orc-tlHeadTitle', title: tl.title }, `🌳 ${tl.title}`),
            h('span', { className: 'dsh-orc-tlHeadPct' }, `${Math.round(tl.progress * 100)}%`),
            h('span', { className: 'dsh-orc-todoProgress' },
              `${tl.counts.done}/${tl.counts.total}${extras.length > 0 ? ` · ${extras.join(' · ')}` : ''}`),
            sr && typeof sr.openTabIn === 'function'
              ? h('button', { type: 'button', className: 'dsh-orc-tlJump', onClick: openSidebar }, t('timelineOpenSidebar'))
              : null),
          h('div', { className: 'dsh-orc-tlBar', role: 'progressbar', 'aria-valuenow': Math.round(tl.progress * 100), 'aria-valuemin': 0, 'aria-valuemax': 100 },
            h('span', { className: 'dsh-orc-tlSeg', 'data-seg': 'done', style: { width: segPct(tl.counts.done) } }),
            h('span', { className: 'dsh-orc-tlSeg', 'data-seg': 'active', style: { width: segPct(tl.counts.active) } }),
            h('span', { className: 'dsh-orc-tlSeg', 'data-seg': 'blocked', style: { width: segPct(tl.counts.blocked) } }),
            h('span', { className: 'dsh-orc-tlSeg', 'data-seg': 'paused', style: { width: segPct(tl.counts.paused) } }),
            h('span', { className: 'dsh-orc-tlSeg', 'data-seg': 'pending', style: { width: segPct(tl.counts.pending) } })),
          renderBranch(null))
      }
      const tasksOrTodosNode = tasks.length > 0
        ? h('div', { className: 'dsh-orc-taskBox' },
          h('div', { className: 'dsh-orc-todoHead' },
            h('span', null, t('cardTaskTitle')),
            h('span', { className: 'dsh-orc-todoProgress' },
              t('cardTaskProgress', { done: String(doneTaskCount), total: String(tasks.length) }),
              runningTaskCount > 0 ? ` · ${t('cardTaskRunning', { count: String(runningTaskCount) })}` : '',
              failedTaskCount > 0
                ? h('span', { className: 'dsh-orc-taskFailHead' }, ` · ${t('cardTaskFailed', { count: String(failedTaskCount) })}`)
                : null)),
          h('ul', { className: 'dsh-orc-taskList' },
            ...tasks.map(item => {
              const tagKey = item.status === 'completed'
                ? 'taskCompleted'
                : item.status === 'running'
                  ? 'taskRunning'
                  : item.status === 'failed'
                    ? 'taskFailed'
                    : item.status === 'blocked'
                      ? 'taskBlocked'
                      : item.status === 'cancelled'
                        ? 'taskCancelled'
                        : 'taskPending'
              const dur = formatTaskDuration(item.durationMs)
              return h('li', {
                key: `task-${item.id}`,
                className: 'dsh-orc-taskItem',
                'data-state': item.status,
              },
              h('div', { className: 'dsh-orc-taskMain' },
                h('span', { className: 'dsh-orc-todoMark' }, taskMarkSvg(item.status)),
                h('span', { className: 'dsh-orc-taskId' }, item.id),
                h('span', { className: 'dsh-orc-todoText', title: item.title }, item.title),
                item.mode === 'inline' ? h('span', { className: 'dsh-orc-taskInline' }, t('taskInlineBadge')) : null,
                item.dependsOn.length > 0
                  ? h('span', { className: 'dsh-orc-taskDep', title: item.dependsOn.join(', ') }, `← ${item.dependsOn.join(', ')}`)
                  : null,
                dur !== '' ? h('span', { className: 'dsh-orc-taskDur' }, dur) : null,
                item.childSessionId !== null
                  ? h('button', {
                    type: 'button',
                    className: 'dsh-orc-taskSess',
                    title: t('taskSessionChip', { id: item.childSessionId }),
                    onClick: () => { void copyToClipboard(item.childSessionId) },
                  }, item.childSessionId.slice(0, 10))
                  : null,
                h('span', { className: 'dsh-orc-todoTag' }, t(tagKey))),
              item.status === 'running' && item.latestTool !== null
                ? h('div', { className: 'dsh-orc-taskSub', 'data-kind': 'tool', title: item.latestTool }, item.latestTool)
                : item.status === 'failed' && item.error !== null
                  ? h('div', { className: 'dsh-orc-taskSub', 'data-kind': 'error', title: item.error }, item.error)
                  : item.status === 'blocked' && item.blockedBy !== null
                    ? h('div', { className: 'dsh-orc-taskSub', 'data-kind': 'blocked' }, t('taskBlockedBy', { id: item.blockedBy }))
                    : null)
            })))
        : timeline !== null
          ? (() => {
            const fallbackBox = renderTimelineBox(timeline)
            const sr = pluginCtx
              ? (typeof pluginCtx.get === 'function' ? pluginCtx.get('sidebarRight') : pluginCtx.sidebarRight)
              : null
            const canOpenSidebar = Boolean(sr && typeof sr.openTabIn === 'function' && cardSessionId)
            const openSidebar = canOpenSidebar
              ? () => {
                try { sr.openTabIn(cardSessionId, 'timeline') } catch { /* optional sidebar */ }
              }
              : null
            if (
              !closed
              && cardSessionId
              && typeof props.useProjection === 'function'
              && typeof props.useSession === 'function'
              && resolveTimelinePanelEntry(pluginCtx) !== null
            ) {
              return h(EmbeddedTimelinePanel, {
                sessionId: cardSessionId,
                role,
                useProjection: props.useProjection,
                useSession: props.useSession,
                onOpenSidebar: openSidebar,
                fallback: fallbackBox,
                t,
              })
            }
            return fallbackBox
          })()
          : todos.length > 0
          ? (() => {
            const isReviewPhase = !isExecutor && (data.reason === 'review' || data.reason === 'progress' || data.reason === 'tool-failures')
            const todoListEl = h('ul', { className: 'dsh-orc-todoList' },
              ...todos.map(item => {
                const stateAttr = item.status === 'completed' ? 'done' : item.status === 'in_progress' ? 'live' : 'pending'
                const tagKey = stateAttr === 'done' ? 'todoDone' : stateAttr === 'live' ? 'todoLive' : 'todoPending'
                return h('li', {
                  key: `todo-${item.no}`,
                  className: 'dsh-orc-todoItem',
                  'data-state': stateAttr,
                },
                h('span', { className: 'dsh-orc-todoMark' }, todoMarkSvg(item.status)),
                h('span', { className: 'dsh-orc-todoNo' }, `${item.no}.`),
                h('span', { className: 'dsh-orc-todoText' }, item.text),
                h('span', { className: 'dsh-orc-todoTag' }, t(tagKey)))
              }))
            if (!isExecutor && closed) {
              const collapsedKey = isReviewPhase ? 'cardReviewTodoCollapsed' : 'cardPlannerTodoCollapsed'
              return h('div', { className: 'dsh-orc-todoCollapse', 'data-open': showClosedTodos ? '1' : '0' },
                h('button', {
                  type: 'button',
                  className: 'dsh-orc-todoCollapseBtn',
                  'data-action': 'toggle-planner-todos',
                  'aria-expanded': showClosedTodos ? 'true' : 'false',
                  onClick: () => {
                    const next = !showClosedTodos
                    setShowClosedTodos(next)
                    cardFoldStore.set('plannerTodos', next, cardSeq)
                  },
                },
                h('span', { className: 'dsh-orc-replyChev', 'aria-hidden': 'true' },
                  h('svg', { width: 11, height: 11, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round' },
                    h('path', { d: 'm9 18 6-6-6-6' }))),
                h('span', { className: 'dsh-orc-todoCollapseTitle' },
                  t(collapsedKey, { done: String(doneTodoCount), total: String(todos.length) })),
                h('span', { className: 'dsh-orc-replyHint' }, t(showClosedTodos ? 'replyCollapse' : 'replyExpand'))),
                showClosedTodos
                  ? h('div', { className: 'dsh-orc-todoCollapseBody' },
                    h('div', { className: 'dsh-orc-todoBox', 'data-role': 'planner' }, todoListEl))
                  : null)
            }
            const todoTitleKey = isExecutor ? 'cardTodoTitle' : (isReviewPhase ? 'cardReviewTodoTitle' : 'cardPlannerTodoTitle')
            return h('div', { className: 'dsh-orc-todoBox', 'data-role': role },
              h('div', { className: 'dsh-orc-todoHead' },
                h('span', { className: 'dsh-orc-todoHeadTitle' }, t(todoTitleKey)),
                h('span', { className: 'dsh-orc-todoProgress' },
                  t('cardTodoProgress', { done: String(doneTodoCount), total: String(todos.length) }))),
              todoListEl)
          })()
          : null
      const latestToolNode = latestTool !== null
        ? h('div', {
          className: 'dsh-orc-tool',
          'data-status': latestTool.status,
        },
        h('span', { className: 'dsh-orc-toolIcon', 'aria-hidden': 'true' },
          h('svg', { width: 12, height: 12, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' },
            h('polyline', { points: '4 17 10 11 4 5' }),
            h('line', { x1: 12, y1: 19, x2: 20, y2: 19 }))),
        h('span', { className: 'dsh-orc-toolName' }, latestTool.name),
        h('span', { className: 'dsh-orc-toolContent', title: latestTool.content }, latestTool.content),
        h('span', { className: 'dsh-orc-toolState' },
          t(latestTool.status === 'error' ? 'toolFailed' : latestTool.status === 'done' ? 'toolDone' : 'toolRunning')))
        : null
      const streamReplyNode = showStreamReply
        ? h('div', { className: 'dsh-orc-streamRow', 'data-role': role },
          h('span', { className: 'dsh-orc-streamTag' }, `▸ ${t('replyLiveLabel')}`),
          h('span', { className: 'dsh-orc-streamText' },
            streamReplyText,
            h('span', { className: 'dsh-orc-streamCaret', 'aria-hidden': 'true' })))
        : null
      const thoughtListNode = !timelineActive && thoughts.length > 0
        ? h('div', { className: 'dsh-orc-thoughtList', 'data-open': showThoughts ? '1' : '0' },
          h('button', {
            type: 'button',
            className: 'dsh-orc-replyBtn',
            'data-action': 'toggle-thoughts',
            'aria-expanded': showThoughts ? 'true' : 'false',
            onClick: () => {
              const next = !showThoughts
              setShowThoughts(next)
              cardFoldStore.set('thoughts', next, cardSeq)
            },
          },
          h('span', { className: 'dsh-orc-replyChev', 'aria-hidden': 'true' },
            h('svg', { width: 11, height: 11, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round' },
              h('path', { d: 'm9 18 6-6-6-6' }))),
          h('span', { className: 'dsh-orc-replyTag' }, t('thoughtRoundsLabel', { count: String(thoughts.length) })),
          h('span', { className: 'dsh-orc-replyPreview' }, stripMarkdownLine(thoughts[thoughts.length - 1].text) || thoughts[thoughts.length - 1].text.trim()),
          h('span', { className: 'dsh-orc-replyHint' }, t(showThoughts ? 'replyCollapse' : 'replyExpand'))),
          showThoughts
            ? h('div', { className: 'dsh-orc-thoughtItems' },
              ...thoughts.map((item, idx) => h('div', { key: `th-${item.seq}`, className: 'dsh-orc-thoughtItem' },
                h('span', { className: 'dsh-orc-replyTag' }, `${t('thoughtLabel')} #${idx + 1}`),
                ...replyMetaNodes(item, t),
                h('div', { className: 'dsh-orc-thoughtItemText' }, item.text))))
            : null)
        : null
      const rememberedPlanOpen = cardFoldStore.get(handoffPlanPrefKey)
      const isPlanOpen = handoffPlanOpen !== null
        ? handoffPlanOpen
        : (rememberedPlanOpen !== undefined ? rememberedPlanOpen : (handoffNotes === ''))
      const copyHandoff = (kind, text) => {
        void copyToClipboard(text).then(ok => {
          if (!ok) return
          setHandoffCopied(kind)
          setTimeout(() => setHandoffCopied(prev => (prev === kind ? '' : prev)), 1400)
        })
      }
      const handoffPlanHeading = handoffPlan !== ''
        ? (handoffPlan.split('\n').find(line => /^#\s+\S/.test(line)) || handoffPlan.split('\n')[0] || '').trim()
        : ''
      const handoffPlanStepCount = handoffPlan !== '' ? planSteps(handoffPlan).length : 0
      const handoffPlanSubParts = []
      if (handoffPlanHeading !== '') handoffPlanSubParts.push(handoffPlanHeading)
      if (handoffPlanStepCount > 0) handoffPlanSubParts.push(t('handoffStepsCount', { count: String(handoffPlanStepCount) }))
      const handoffNode = hasHandoff
        ? h('div', { className: 'dsh-orc-handoff' },
          handoffNotes !== ''
            ? h('div', { className: 'dsh-orc-handoffBlock', 'data-kind': 'notes', 'data-open': handoffNotesOpen ? '1' : '0' },
              h('div', { className: 'dsh-orc-handoffHead' },
                h('button', {
                  type: 'button',
                  className: 'dsh-orc-handoffToggle',
                  'data-action': 'toggle-handoff-notes',
                  'aria-expanded': handoffNotesOpen ? 'true' : 'false',
                  onClick: () => {
                    const next = !handoffNotesOpen
                    setHandoffNotesOpen(next)
                    cardFoldStore.set('handoffNotes', next, cardSeq)
                  },
                },
                h('span', { className: 'dsh-orc-replyChev', 'aria-hidden': 'true' },
                  h('svg', { width: 11, height: 11, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round' },
                    h('path', { d: 'm9 18 6-6-6-6' }))),
                h('span', { className: 'dsh-orc-handoffTitle' }, t('handoffNotesLabel'))),
                h('button', {
                  type: 'button',
                  className: 'dsh-orc-handoffCopy',
                  'data-action': 'copy-handoff-notes',
                  onClick: () => copyHandoff('notes', handoffNotes),
                }, t(handoffCopied === 'notes' ? 'cardCopied' : 'cardCopy'))),
              handoffNotesOpen
                ? h('div', { className: 'dsh-orc-handoffBody' },
                  h(CardMarkdown, { text: handoffNotes, variant: 'compact', t }))
                : null)
            : null,
          handoffPlan !== ''
            ? h('div', { className: 'dsh-orc-handoffBlock', 'data-kind': 'plan', 'data-open': isPlanOpen ? '1' : '0' },
              h('div', { className: 'dsh-orc-handoffHead' },
                h('button', {
                  type: 'button',
                  className: 'dsh-orc-handoffToggle',
                  'data-action': 'toggle-handoff-plan',
                  'aria-expanded': isPlanOpen ? 'true' : 'false',
                  onClick: () => {
                    const next = !isPlanOpen
                    setHandoffPlanOpen(next)
                    cardFoldStore.set(handoffPlanPrefKey, next, cardSeq)
                  },
                },
                h('span', { className: 'dsh-orc-replyChev', 'aria-hidden': 'true' },
                  h('svg', { width: 11, height: 11, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round' },
                    h('path', { d: 'm9 18 6-6-6-6' }))),
                h('span', { className: 'dsh-orc-handoffTitle' }, t(handoffNotes !== '' ? 'handoffFullPlanLabel' : 'handoffPlanLabel')),
                handoffPlanSubParts.length > 0
                  ? h('span', { className: 'dsh-orc-handoffSub', title: handoffPlanHeading }, handoffPlanSubParts.join(' · '))
                  : null,
                data.handoffTruncated === true
                  ? h('span', { className: 'dsh-orc-handoffSub' }, t('truncated'))
                  : null),
                h('button', {
                  type: 'button',
                  className: 'dsh-orc-handoffCopy',
                  'data-action': 'copy-handoff-plan',
                  onClick: () => copyHandoff('plan', handoffPlan),
                }, t(handoffCopied === 'plan' ? 'cardCopied' : 'cardCopy'))),
              isPlanOpen
                ? h('div', { className: 'dsh-orc-handoffBody' },
                  h(CardMarkdown, { text: handoffPlan, variant: 'compact', t }))
                : null)
            : null)
        : null
      const totalInspectItems = replies.length + thoughts.length
      const isPlanOnlyHandoff = role === 'planner' && closed && data.closedReason === 'handoff' && replies.length === 0
      const inspectTab = isPlanOnlyHandoff ? 'plan' : 'replies'
      const inspectLabel = isPlanOnlyHandoff
        ? t('cardInspectPlan')
        : totalInspectItems > 0
          ? t('cardInspectReplies', { count: String(totalInspectItems) })
          : t('cardInspect')

      return h('div', {
        className: 'dsh-orc-card',
        'data-role': role,
        'data-closed': closed ? '1' : '0',
        'data-orchestrator-node': '',
        ref: setCardEl,
      },
      h('div', { className: 'dsh-orc-cardHead' },
        h('span', { className: 'dsh-orc-badge', 'data-role': role },
          isRunning ? h('span', { className: 'dsh-orc-pulse', 'aria-hidden': 'true' }) : null,
          t(role === 'executor' ? 'badgeExecutor' : 'badgePlanner')),
        h('span', { className: 'dsh-orc-cardStatus' }, phaseStatusText(data, t)),
        h('div', { className: 'dsh-orc-cardMeta' },
          ...metaParts.map((part, idx) => h('span', {
            key: `m${idx}`,
            className: idx === 0 && modelLabel.label ? 'dsh-orc-cardModel' : undefined,
            title: idx === 0 ? modelTitle : undefined,
          }, part)))),
      hasBody
        ? h('div', { className: 'dsh-orc-cardBody' },
          activityNode,
          tasksOrTodosNode,
          thinkRowNode,
          latestToolNode,
          ...asks.map((batch, batchIdx) => {
            const answeredCount = batch.items.filter(item => item.status === 'answered').length
            const allResolved = batch.items.every(item => item.status !== 'pending')
            return h('div', { key: batch.callId || `ask-${batchIdx}`, className: 'dsh-orc-ask' },
              h('div', { className: 'dsh-orc-askTitle' },
                allResolved ? t('askTitleDone', { count: String(answeredCount) }) : t('askTitlePending')),
              ...batch.items.map((item, itemIdx) => h('div', {
                key: item.id || `ai-${itemIdx}`,
                className: 'dsh-orc-askRow',
                'data-status': item.status,
              },
              h('span', { className: 'dsh-orc-askQ', title: item.question }, item.question),
              h('span', { className: 'dsh-orc-askArrow' }, '→'),
              h('span', { className: 'dsh-orc-askA' },
                item.answer !== null && item.answer !== ''
                  ? item.answer
                  : item.status === 'cancelled' || item.status === 'error'
                    ? t('askCancelled')
                    : t('askPending')))))
          }),
          thoughtListNode,
          repliesNode,
          handoffNode,
          streamReplyNode,
          renderCardMetrics(phase, data.phaseSteps, role === 'executor', t, 'dsh-orc-cardMetrics'),
          h(CardActions, {
            t,
            data: copyData,
            closed,
            branchSeq: Number.isInteger(data.closeSeq) ? data.closeSeq : undefined,
            forkAt: typeof props.forkAt === 'function' ? props.forkAt : undefined,
            onInspect: () => inspectorStore.open(inspectTab),
            inspectLabel,
          }))
        : null)
    }

    /** Transcript card for the final completion summary rendered in Markdown. */
    function FinalReplyCard(props) {
      const t = typeof props.t === 'function' ? props.t : (key) => key
      const node = props.node
      const data = node && node.data ? node.data : {}
      const summaryText = typeof data.summary === 'string' && data.summary.trim() !== ''
        ? data.summary.trim()
        : t('doneFallbackSummary')
      const phase = phaseOf(data)
      const direct = data.direct === true
      const metaParts = []
      const finalCatalog = catalogStore !== null ? catalogStore.snapshot() : null
      const modelLabel = modelLabelOf(finalCatalog && finalCatalog.groups, typeof data.provider === 'string' ? data.provider : '', data.model)
      const modelTitle = modelLabel.title
      if (modelLabel.label !== '') metaParts.push(modelLabel.label)
      if (!direct && Number.isInteger(data.reviewRound)) metaParts.push(t('reviewRound', { round: String(data.reviewRound) }))
      const clock = clockOf(data.time)
      if (clock !== '') metaParts.push(clock)
      // A one-shot reply with no tool use needs no "0 commands" metrics row.
      const showMetrics = !direct || (phase !== null && (phase.toolCalls > 0 || phase.toolFailures > 0))

      return h('div', {
        className: 'dsh-orc-card',
        'data-role': 'final',
        'data-kind': direct ? 'direct' : 'done',
        'data-orchestrator-node': '',
      },
      h('div', { className: 'dsh-orc-cardHead' },
        h('span', { className: 'dsh-orc-badge', 'data-role': 'final' },
          h('svg', { width: 11, height: 11, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
            h('path', { d: 'M20 6 9 17l-5-5' })),
          t('badgeFinal')),
        h('span', { className: 'dsh-orc-cardStatus' }, t(direct ? 'finalDirectStatus' : 'finalStatus')),
        h('div', { className: 'dsh-orc-cardMeta' },
          ...metaParts.map((part, idx) => h('span', {
            key: `fm${idx}`,
            className: idx === 0 && modelLabel.label ? 'dsh-orc-cardModel' : undefined,
            title: idx === 0 ? modelTitle : undefined,
          }, part)))),
      h('div', { className: 'dsh-orc-finalBody' },
        h(CardMarkdown, { text: summaryText, variant: 'body', t }),
        showMetrics ? renderCardMetrics(phase, data.phaseSteps, true, t, 'dsh-orc-finalMetrics') : null,
        h(CardActions, {
          t,
          data,
          closed: true,
          branchSeq: Number.isInteger(data.seq) ? data.seq : undefined,
          forkAt: typeof props.forkAt === 'function' ? props.forkAt : undefined,
          onInspect: () => inspectorStore.open('replies'),
          inspectLabel: t('cardInspect'),
        })))
    }

    const DOCK_CSS = `
body{--orc-surface:var(--dsw-alias-bg-layer-1);--orc-surface-sub:var(--dsw-alias-bg-module-platform);--orc-surface-inset:var(--dsw-alias-markdown-code-block);--orc-border:var(--dsw-alias-border-l2);--orc-border-soft:rgba(15,17,21,.08);--orc-shadow:0 1px 2px rgba(15,17,21,.04),0 4px 12px rgba(15,17,21,.03);--orc-accent:var(--dsw-alias-state-business-primary);--orc-accent-soft:color-mix(in srgb,var(--dsw-alias-state-business-primary) 11%,transparent);--orc-accent-line:color-mix(in srgb,var(--dsw-alias-state-business-primary) 24%,transparent);--orc-ok:color-mix(in srgb,var(--dsw-alias-state-success-primary) 72%,var(--dsw-alias-label-primary));--orc-ok-soft:color-mix(in srgb,var(--dsw-alias-state-success-primary) 13%,transparent);--orc-ok-line:color-mix(in srgb,var(--dsw-alias-state-success-primary) 28%,transparent);--orc-warn:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 72%,var(--dsw-alias-label-primary));--orc-warn-soft:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 14%,transparent);--orc-warn-line:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 30%,transparent);--orc-err:var(--dsw-alias-state-error-primary);--orc-chip-bg:color-mix(in srgb,var(--dsw-alias-label-primary) 6%,transparent);--orc-final-top:var(--dsw-alias-state-success-tertiary)}
body[data-ds-dark-theme]{--orc-surface:var(--dsw-alias-bg-layer-1);--orc-surface-sub:var(--dsw-alias-bg-layer-2);--orc-surface-inset:var(--dsw-alias-markdown-code-block);--orc-border:var(--dsw-alias-border-l2);--orc-border-soft:rgba(255,255,255,.08);--orc-shadow:0 1px 3px rgba(0,0,0,.34),0 6px 18px rgba(0,0,0,.24);--orc-accent:var(--dsw-alias-state-business-primary);--orc-accent-soft:color-mix(in srgb,var(--dsw-alias-state-business-primary) 18%,transparent);--orc-accent-line:color-mix(in srgb,var(--dsw-alias-state-business-primary) 34%,transparent);--orc-ok:var(--dsw-alias-state-success-secondary);--orc-ok-soft:color-mix(in srgb,var(--dsw-alias-state-success-secondary) 17%,transparent);--orc-ok-line:color-mix(in srgb,var(--dsw-alias-state-success-secondary) 34%,transparent);--orc-warn:var(--dsw-alias-state-warn-secondary);--orc-warn-soft:color-mix(in srgb,var(--dsw-alias-state-warn-secondary) 18%,transparent);--orc-warn-line:color-mix(in srgb,var(--dsw-alias-state-warn-secondary) 36%,transparent);--orc-err:var(--dsw-alias-state-error-primary);--orc-chip-bg:rgba(255,255,255,.08);--orc-final-top:color-mix(in srgb,var(--dsw-alias-state-success-secondary) 13%,var(--dsw-alias-bg-layer-1))}
.dsh-orc-card{display:flex;flex-direction:column;gap:0;margin:2px 0;max-width:96%;min-width:0;overflow:hidden;border-radius:11px;border:1px solid var(--orc-border);background:var(--orc-surface);box-shadow:var(--orc-shadow);color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px;box-sizing:border-box}
.dsh-orc-card[data-role="planner"]{border-left:3px solid var(--orc-accent)}
.dsh-orc-card[data-role="executor"]{border-left:3px solid var(--orc-ok)}
.dsh-orc-card[data-role="final"]{border-left:3px solid var(--orc-ok);background:linear-gradient(180deg,var(--orc-final-top) 0%,var(--orc-surface) 54px)}
/* Closed phase cards get a soft role tint (never grey): planner blue, executor green. */
.dsh-orc-card[data-closed="1"][data-role="planner"]{background:color-mix(in srgb,var(--orc-accent-soft) 55%,var(--orc-surface))}
.dsh-orc-card[data-closed="1"][data-role="executor"]{background:color-mix(in srgb,var(--orc-ok-soft) 55%,var(--orc-surface))}
.dsh-orc-card[data-closed="1"] .dsh-orc-cardHead{background:transparent}
.dsh-orc-cardHead{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 12px;border-bottom:1px solid var(--orc-border-soft);background:var(--orc-surface-sub)}
.dsh-orc-badge{display:inline-flex;align-items:center;gap:5px;padding:1px 8px;border-radius:999px;font-size:11px;font-weight:600;line-height:18px;flex:none;border:1px solid transparent}
.dsh-orc-badge[data-role="planner"]{background:var(--orc-accent-soft);border-color:var(--orc-accent-line);color:var(--orc-accent)}
.dsh-orc-badge[data-role="executor"]{background:var(--orc-ok-soft);border-color:var(--orc-ok-line);color:var(--orc-ok)}
.dsh-orc-badge[data-role="final"]{background:var(--orc-ok-soft);border-color:var(--orc-ok-line);color:var(--orc-ok)}
.dsh-orc-pulse{width:6px;height:6px;border-radius:50%;background:currentColor;animation:dsh-orc-pulse 1.3s ease-in-out infinite}
@keyframes dsh-orc-pulse{50%{opacity:.3;transform:scale(.8)}}
.dsh-orc-cardStatus{font-size:12px;font-weight:500;color:var(--dsw-alias-label-secondary)}
.dsh-orc-cardMeta{margin-left:auto;display:flex;align-items:center;gap:8px;font-size:11.5px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums;min-width:0}
.dsh-orc-cardModel{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;padding:0 6px;border-radius:5px;background:var(--orc-chip-bg);border:1px solid var(--orc-border-soft);color:var(--dsw-alias-label-secondary);line-height:18px;max-width:220px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsh-orc-cardBody{padding:9px 12px;display:flex;flex-direction:column;gap:8px;min-width:0}
.dsh-orc-todoBox{display:flex;flex-direction:column;gap:4px;min-width:0}
.dsh-orc-todoHead{display:flex;align-items:center;gap:6px;font-size:11.5px;font-weight:600;color:var(--dsw-alias-label-secondary)}
.dsh-orc-todoProgress{margin-left:auto;font-weight:500;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}
.dsh-orc-todoList{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:3px;min-width:0}
.dsh-orc-todoItem{display:flex;align-items:center;gap:7px;padding:3px 7px;border-radius:6px;font-size:12.5px;line-height:18px;min-width:0}
.dsh-orc-todoItem[data-state="live"]{background:var(--orc-ok-soft)}
.dsh-orc-todoMark{flex:none;width:15px;height:15px;display:grid;place-items:center}
.dsh-orc-todoItem[data-state="done"] .dsh-orc-todoMark{color:var(--orc-ok)}
.dsh-orc-todoItem[data-state="done"] .dsh-orc-todoText{color:var(--dsw-alias-label-tertiary);text-decoration:line-through;text-decoration-color:var(--orc-border)}
.dsh-orc-todoItem[data-state="live"] .dsh-orc-todoMark{color:var(--orc-ok)}
.dsh-orc-todoItem[data-state="live"] .dsh-orc-todoText{color:var(--dsw-alias-label-primary);font-weight:600}
.dsh-orc-todoItem[data-state="pending"] .dsh-orc-todoMark{color:var(--dsw-alias-label-tertiary)}
.dsh-orc-todoItem[data-state="pending"] .dsh-orc-todoText{color:var(--dsw-alias-label-secondary)}
.dsh-orc-todoNo{flex:none;font-size:11px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums;width:16px}
.dsh-orc-todoText{flex:1 1 0%;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsh-orc-todoTag{flex:none;font-size:10.5px;padding:0 6px;border-radius:999px;line-height:16px}
.dsh-orc-todoItem[data-state="done"] .dsh-orc-todoTag{color:var(--orc-ok);background:var(--orc-ok-soft)}
.dsh-orc-todoItem[data-state="live"] .dsh-orc-todoTag{color:var(--orc-accent);background:var(--orc-accent-soft);font-weight:600}
.dsh-orc-todoItem[data-state="pending"] .dsh-orc-todoTag{color:var(--dsw-alias-label-tertiary);background:var(--orc-chip-bg)}
.dsh-orc-todoBox[data-role="planner"]{padding:6px 8px;border-radius:8px;border:1px solid var(--orc-accent-line);background:color-mix(in srgb,var(--orc-accent-soft) 32%,var(--orc-surface))}
.dsh-orc-todoBox[data-role="planner"] .dsh-orc-todoHeadTitle{color:var(--orc-accent)}
.dsh-orc-todoBox[data-role="planner"] .dsh-orc-todoItem[data-state="live"]{background:var(--orc-accent-soft)}
.dsh-orc-todoBox[data-role="planner"] .dsh-orc-todoItem[data-state="live"] .dsh-orc-todoMark{color:var(--orc-accent)}
.dsh-orc-tlBox{display:flex;flex-direction:column;gap:6px;padding:7px 9px;border-radius:8px;border:1px solid var(--orc-border);background:var(--orc-surface);min-width:0}
.dsh-orc-tlBox[data-role="planner"]{border-color:var(--orc-accent-line);background:color-mix(in srgb,var(--orc-accent-soft) 18%,var(--orc-surface))}
.dsh-orc-tlBox[data-role="executor"]{border-color:var(--orc-ok-line);background:color-mix(in srgb,var(--orc-ok-soft) 16%,var(--orc-surface))}
.dsh-orc-tlHead{display:flex;align-items:center;gap:7px;flex-wrap:wrap;font-size:12px}
.dsh-orc-tlHeadTitle{font-weight:650;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsh-orc-tlHeadPct{font-weight:700;font-variant-numeric:tabular-nums}
.dsh-orc-tlJump{margin-left:auto;border:1px solid var(--orc-accent-line);background:var(--orc-accent-soft);color:var(--orc-accent);border-radius:6px;padding:1px 7px;font-size:11px;font-weight:600;cursor:pointer}
.dsh-orc-tlBar{display:flex;height:6px;border-radius:999px;overflow:hidden;background:var(--orc-chip-bg);width:100%}
.dsh-orc-tlSeg{display:block;height:100%}
.dsh-orc-tlSeg[data-seg="done"]{background:var(--orc-ok)}
.dsh-orc-tlSeg[data-seg="active"]{background:var(--orc-accent)}
.dsh-orc-tlSeg[data-seg="blocked"]{background:repeating-linear-gradient(135deg,color-mix(in srgb,var(--orc-warn) 45%,transparent) 0 3px,transparent 3px 6px)}
.dsh-orc-tlSeg[data-seg="paused"]{background:var(--orc-warn)}
.dsh-orc-tlSeg[data-seg="pending"]{background:transparent}
.dsh-orc-tlList,.dsh-orc-tlSub{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px}
.dsh-orc-tlSub{margin-left:9px;padding-left:10px;border-left:1px solid var(--orc-border)}
.dsh-orc-tlItemRow{display:flex;align-items:center;gap:5px;padding:2px 5px;border-radius:5px;font-size:12px;min-width:0}
.dsh-orc-tlItemRow[data-kind="group"]{font-weight:650}
.dsh-orc-tlItemRow[data-state="active"]{background:var(--orc-accent-soft)}
.dsh-orc-tlMark{flex:none;width:13px;text-align:center;font-weight:700}
.dsh-orc-tlItemRow[data-state="done"] .dsh-orc-tlMark{color:var(--orc-ok)}
.dsh-orc-tlItemRow[data-state="active"] .dsh-orc-tlMark{color:var(--orc-accent)}
.dsh-orc-tlItemRow[data-state="paused"] .dsh-orc-tlMark,.dsh-orc-tlItemRow[data-state="blocked"] .dsh-orc-tlMark{color:var(--orc-warn)}
.dsh-orc-tlId{flex:none;font-family:ui-monospace,Menlo,monospace;font-size:10.5px;color:var(--dsw-alias-label-secondary);background:var(--orc-chip-bg);padding:0 4px;border-radius:4px}
.dsh-orc-tlTitle{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsh-orc-tlItemRow[data-state="done"] .dsh-orc-tlTitle{color:var(--dsw-alias-label-secondary);text-decoration:line-through}
.dsh-orc-tlPrio{flex:none;font-size:10px;font-weight:700;padding:0 4px;border-radius:4px;background:var(--orc-chip-bg)}
.dsh-orc-tlPrio[data-priority="P0"]{color:var(--orc-err);background:color-mix(in srgb,var(--orc-err) 14%,transparent)}
.dsh-orc-tlPrio[data-priority="P1"]{color:var(--orc-warn);background:var(--orc-warn-soft)}
.dsh-orc-tlPct{flex:none;font-size:10.5px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.dsh-orc-tlTag{flex:none;font-size:10px;padding:0 5px;border-radius:999px;background:var(--orc-chip-bg);color:var(--dsw-alias-label-secondary)}
.dsh-orc-tlTag[data-state="done"]{color:var(--orc-ok);background:var(--orc-ok-soft)}
.dsh-orc-tlTag[data-state="active"]{color:var(--orc-accent);background:var(--orc-accent-soft)}
.dsh-orc-tlTag[data-state="paused"],.dsh-orc-tlTag[data-state="blocked"]{color:var(--orc-warn);background:var(--orc-warn-soft)}
.dsh-orc-tlNote{margin-left:18px;font-size:10.5px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsh-orc-tlEmbed{position:relative;border:1px solid var(--orc-border);border-radius:9px;background:var(--orc-surface);overflow:hidden;min-width:0}
.dsh-orc-tlEmbed[data-role="planner"]{border-color:var(--orc-accent-line)}
.dsh-orc-tlEmbed[data-role="executor"]{border-color:var(--orc-ok-line)}
.dsh-orc-tlEmbedBar{display:flex;justify-content:flex-end;padding:6px 10px 0}
.dsh-orc-tlEmbed .dsh-timeline{height:auto;max-height:460px;overflow:auto;padding:10px 12px}
.dsh-orc-tlEmbed .timeline-panel-header{display:none}
.dsh-orc-tlEmbed .timeline-tabs{margin-bottom:12px}
.dsh-orc-tlEmbed .timeline-tabs>button{padding:6px 0 8px}
.dsh-orc-tlEmbed .timeline-tree-navigation{margin-bottom:10px;min-height:36px}
.dsh-orc-todoCollapse{border:1px solid var(--orc-border-soft);border-radius:8px;background:var(--orc-surface);min-width:0;overflow:hidden}
body[data-ds-dark-theme] .dsh-orc-todoCollapse{background:var(--orc-surface-sub)}
.dsh-orc-todoCollapseBtn{width:100%;display:flex;align-items:center;gap:7px;padding:5px 9px;border:0;background:transparent;cursor:pointer;text-align:left;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:18px;min-width:0}
.dsh-orc-todoCollapseBtn:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsh-orc-todoCollapse[data-open="1"] .dsh-orc-replyChev{transform:rotate(90deg);color:var(--orc-accent)}
.dsh-orc-todoCollapseTitle{font-weight:600;color:var(--orc-accent);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1 1 0%;min-width:0}
.dsh-orc-todoCollapseBody{padding:6px 8px 8px;border-top:1px solid var(--orc-border-soft);background:var(--orc-surface-inset)}
.dsh-orc-handoff{display:flex;flex-direction:column;gap:6px;min-width:0}
.dsh-orc-handoffBlock{border:1px solid var(--orc-accent-line);border-radius:9px;background:var(--orc-surface);min-width:0;overflow:hidden}
body[data-ds-dark-theme] .dsh-orc-handoffBlock{background:var(--orc-surface-sub)}
.dsh-orc-handoffBlock[data-kind="notes"]{border-color:var(--orc-warn-line);background:color-mix(in srgb,var(--orc-warn-soft) 35%,var(--orc-surface))}
.dsh-orc-handoffHead{display:flex;align-items:center;gap:7px;padding:5px 9px;background:var(--orc-accent-soft);min-width:0}
.dsh-orc-handoffBlock[data-open="1"] .dsh-orc-handoffHead{border-bottom:1px solid var(--orc-border-soft)}
.dsh-orc-handoffBlock[data-kind="notes"] .dsh-orc-handoffHead{background:var(--orc-warn-soft)}
.dsh-orc-handoffToggle{flex:1 1 0%;min-width:0;display:flex;align-items:center;gap:6px;border:0;background:transparent;padding:0;cursor:pointer;text-align:left;color:var(--orc-accent);font:inherit;font-size:12px;font-weight:600;line-height:18px}
.dsh-orc-handoffBlock[data-kind="notes"] .dsh-orc-handoffToggle{color:var(--orc-warn)}
.dsh-orc-handoffBlock[data-open="1"] .dsh-orc-replyChev{transform:rotate(90deg);color:currentColor}
.dsh-orc-handoffTitle{flex:none;white-space:nowrap}
.dsh-orc-handoffSub{flex:1 1 0%;min-width:0;font-size:11.5px;font-weight:400;color:var(--dsw-alias-label-tertiary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsh-orc-handoffCopy{flex:none;padding:1px 7px;border-radius:6px;border:1px solid var(--orc-border-soft);background:var(--orc-surface);color:var(--dsw-alias-label-secondary);font:inherit;font-size:11px;line-height:17px;cursor:pointer;white-space:nowrap}
.dsh-orc-handoffCopy:hover{color:var(--orc-accent);border-color:var(--orc-accent-line);background:var(--orc-accent-soft)}
.dsh-orc-handoffBody{padding:9px 12px;background:var(--orc-surface-inset);min-width:0;overflow-wrap:anywhere}
.dsh-orc-handoffBlock[data-kind="notes"] .dsh-orc-handoffBody{background:color-mix(in srgb,var(--orc-warn-soft) 18%,var(--orc-surface-inset))}
.dsh-orc-taskBox{display:flex;flex-direction:column;gap:4px;min-width:0}
.dsh-orc-taskFailHead{color:var(--orc-err);font-weight:600}
.dsh-orc-taskList{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px;min-width:0}
.dsh-orc-taskItem{display:flex;flex-direction:column;gap:2px;padding:4px 7px;border-radius:7px;font-size:12.5px;line-height:18px;min-width:0;border:1px solid transparent}
.dsh-orc-taskMain{display:flex;align-items:center;gap:6px;min-width:0}
.dsh-orc-taskId{flex:none;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;font-weight:600;padding:0 5px;border-radius:4px;background:var(--orc-chip-bg);color:var(--dsw-alias-label-secondary)}
.dsh-orc-taskDep,.dsh-orc-taskInline,.dsh-orc-taskDur,.dsh-orc-taskSess{flex:none;font-size:10.5px;line-height:16px;padding:0 5px;border-radius:4px;background:var(--orc-chip-bg);color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}
.dsh-orc-taskSess{border:1px solid var(--orc-border-soft);cursor:pointer;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
.dsh-orc-taskSess:hover{color:var(--dsw-alias-label-primary);border-color:var(--orc-accent-line)}
.dsh-orc-taskSub{padding-left:22px;font-size:11.5px;line-height:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--dsw-alias-label-secondary);font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
.dsh-orc-taskSub[data-kind="error"]{color:var(--orc-err);font-family:inherit}
.dsh-orc-taskSub[data-kind="blocked"]{color:var(--dsw-alias-label-tertiary);font-family:inherit}
.dsh-orc-taskItem[data-state="running"]{background:var(--orc-ok-soft);border-color:var(--orc-ok-line)}
.dsh-orc-taskItem[data-state="running"] .dsh-orc-todoMark{color:var(--orc-ok)}
.dsh-orc-taskItem[data-state="running"] .dsh-orc-todoText{color:var(--dsw-alias-label-primary);font-weight:600}
.dsh-orc-taskItem[data-state="running"] .dsh-orc-todoTag{color:var(--orc-accent);background:var(--orc-accent-soft);font-weight:600}
.dsh-orc-taskItem[data-state="completed"] .dsh-orc-todoMark{color:var(--orc-ok)}
.dsh-orc-taskItem[data-state="completed"] .dsh-orc-todoText{color:var(--dsw-alias-label-tertiary);text-decoration:line-through;text-decoration-color:var(--orc-border)}
.dsh-orc-taskItem[data-state="completed"] .dsh-orc-todoTag{color:var(--orc-ok);background:var(--orc-ok-soft)}
.dsh-orc-taskItem[data-state="failed"]{background:color-mix(in srgb,var(--orc-err) 10%,transparent);border-color:color-mix(in srgb,var(--orc-err) 25%,transparent)}
.dsh-orc-taskItem[data-state="failed"] .dsh-orc-todoMark,.dsh-orc-taskItem[data-state="failed"] .dsh-orc-todoTag{color:var(--orc-err)}
.dsh-orc-taskItem[data-state="failed"] .dsh-orc-todoTag{background:color-mix(in srgb,var(--orc-err) 15%,transparent);font-weight:600}
.dsh-orc-taskItem[data-state="blocked"] .dsh-orc-todoMark,.dsh-orc-taskItem[data-state="blocked"] .dsh-orc-todoText,.dsh-orc-taskItem[data-state="blocked"] .dsh-orc-todoTag{color:var(--dsw-alias-label-tertiary)}
.dsh-orc-taskItem[data-state="cancelled"] .dsh-orc-todoMark,.dsh-orc-taskItem[data-state="cancelled"] .dsh-orc-todoText,.dsh-orc-taskItem[data-state="cancelled"] .dsh-orc-todoTag{color:var(--dsw-alias-label-tertiary)}
.dsh-orc-taskItem[data-state="pending"] .dsh-orc-todoMark{color:var(--dsw-alias-label-tertiary)}
.dsh-orc-taskItem[data-state="pending"] .dsh-orc-todoText{color:var(--dsw-alias-label-secondary)}
.dsh-orc-taskItem[data-state="pending"] .dsh-orc-todoTag{color:var(--dsw-alias-label-tertiary);background:var(--orc-chip-bg)}
/* Live planner think mirror: one line by default, expandable to at most 12 lines. */
.dsh-orc-thinkRow{width:100%;display:flex;align-items:flex-start;gap:7px;padding:5px 9px;border:1px solid var(--orc-border-soft);border-radius:8px;background:var(--orc-surface-sub);cursor:pointer;text-align:left;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:18px;min-width:0}
.dsh-orc-thinkRow:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsh-orc-thinkRow:focus-visible{outline:2px solid var(--dsw-alias-state-focus-border);outline-offset:-2px}
.dsh-orc-thinkTag{flex:none;font-size:10.5px;padding:0 6px;border-radius:999px;line-height:16px;color:var(--orc-accent);background:var(--orc-accent-soft);font-weight:600}
/* Collapsed: a single line. Expanded: 12 lines, then scroll — never taller. */
.dsh-orc-thinkText{flex:1 1 0%;min-width:0;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:1;line-clamp:1;overflow:hidden;white-space:normal;overflow-wrap:anywhere}
.dsh-orc-thinkRow[data-open="1"] .dsh-orc-thinkText{-webkit-line-clamp:12;line-clamp:12;max-height:216px;overflow-y:auto}
/* Live activity row: two coloured counters with the A sweep animation. */
.dsh-orc-activity{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dsh-orc-actCell{position:relative;display:inline-flex;align-items:center;gap:6px;padding:3px 9px;border-radius:999px;border:1px solid var(--orc-border-soft);background:var(--orc-surface-sub);min-width:0;font-size:11.5px;line-height:18px;white-space:nowrap;overflow:hidden}
.dsh-orc-actCell[data-tone="accent"]{color:var(--orc-accent)}
.dsh-orc-actCell[data-tone="ok"]{color:var(--orc-ok)}
.dsh-orc-actLabel{opacity:.85}
.dsh-orc-actNum{font-variant-numeric:tabular-nums;font-weight:700;font-size:12.5px;display:inline-block}
.dsh-orc-actNum.dsh-orc-actBump{animation:dsh-orc-actBump .35s ease-out}
@keyframes dsh-orc-actBump{0%{transform:scale(1)}35%{transform:scale(1.4);filter:brightness(1.35)}100%{transform:scale(1)}}
.dsh-orc-actTrack{position:absolute;left:7px;right:7px;bottom:3px;height:2px;border-radius:2px;background:currentColor;opacity:.16}
.dsh-orc-actSpark{position:absolute;left:7px;bottom:3px;width:20px;height:2px;border-radius:2px;background:currentColor;animation:dsh-orc-actSweep 1.8s cubic-bezier(.4,0,.2,1) infinite}
@keyframes dsh-orc-actSweep{0%{transform:translateX(0)}75%,100%{transform:translateX(64px)}}
.dsh-orc-tool{display:flex;align-items:center;gap:7px;padding:5px 9px;border-radius:8px;background:var(--orc-surface-sub);border:1px solid var(--orc-border-soft);min-width:0;font-size:12px;line-height:18px}
.dsh-orc-toolIcon{flex:none;display:inline-flex;align-items:center;color:var(--orc-accent)}
.dsh-orc-card[data-role="executor"] .dsh-orc-toolIcon{color:var(--orc-ok)}
.dsh-orc-tool[data-status="error"] .dsh-orc-toolIcon{color:var(--orc-err)}
.dsh-orc-toolName{flex:none;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11.5px;font-weight:600;color:var(--dsw-alias-label-primary);background:var(--orc-chip-bg);padding:0 6px;border-radius:5px;line-height:18px}
.dsh-orc-toolContent{flex:1 1 0%;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--dsw-alias-label-secondary);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11.5px}
.dsh-orc-toolState{flex:none;font-size:11px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}
.dsh-orc-tool[data-status="running"] .dsh-orc-toolState{color:var(--orc-accent);font-weight:500}
.dsh-orc-tool[data-status="error"] .dsh-orc-toolState{color:var(--orc-err);font-weight:500}
.dsh-orc-ask{display:flex;flex-direction:column;gap:4px;padding:7px 10px;border-radius:8px;background:var(--orc-accent-soft);border:1px solid var(--orc-accent-line);min-width:0}
.dsh-orc-askTitle{font-size:11.5px;font-weight:600;color:var(--orc-accent)}
.dsh-orc-askRow{display:flex;align-items:baseline;gap:6px;font-size:12px;line-height:18px;min-width:0}
.dsh-orc-askQ{color:var(--dsw-alias-label-secondary);flex:0 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsh-orc-askArrow{color:var(--dsw-alias-label-tertiary);flex:none}
.dsh-orc-askA{color:var(--dsw-alias-label-primary);font-weight:500;flex:1 1 0%;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsh-orc-askRow[data-status="pending"] .dsh-orc-askA{color:var(--orc-warn)}
.dsh-orc-askRow[data-status="cancelled"] .dsh-orc-askA,.dsh-orc-askRow[data-status="error"] .dsh-orc-askA{color:var(--dsw-alias-label-tertiary)}
.dsh-orc-replies{display:flex;flex-direction:column;gap:5px;min-width:0}
.dsh-orc-reply{border:1px solid var(--orc-border-soft);border-radius:8px;background:var(--orc-surface);min-width:0;overflow:hidden}
body[data-ds-dark-theme] .dsh-orc-reply{background:var(--orc-surface-sub)}
.dsh-orc-replyBtn{width:100%;display:flex;align-items:center;gap:7px;padding:6px 9px;border:0;background:transparent;cursor:pointer;text-align:left;color:inherit;font:inherit;min-width:0}
.dsh-orc-replyBtn:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsh-orc-replyBtn:focus-visible{outline:2px solid var(--dsw-alias-state-focus-border);outline-offset:-2px}
.dsh-orc-replyChev{flex:none;display:inline-flex;align-items:center;color:var(--dsw-alias-label-tertiary);transition:transform .15s ease;white-space:nowrap}
.dsh-orc-reply[data-open="1"] .dsh-orc-replyChev{transform:rotate(90deg);color:var(--orc-accent)}
.dsh-orc-replyTag{flex:none;font-size:11px;font-weight:600;color:var(--dsw-alias-label-tertiary);white-space:nowrap}
.dsh-orc-replyTime{flex:none;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums;white-space:nowrap}
.dsh-orc-replyRound{flex:none;font-size:10.5px;font-weight:600;line-height:16px;padding:0 5px;border-radius:4px;background:var(--orc-chip-bg);border:1px solid var(--orc-border-soft);color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;white-space:nowrap}
.dsh-orc-replyPreview{flex:1 1 0%;min-width:0;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;white-space:normal;overflow:hidden;font-size:12.5px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.dsh-orc-reply[data-open="1"] .dsh-orc-replyPreview{color:var(--dsw-alias-label-primary);font-weight:500}
.dsh-orc-replyHint{flex:none;font-size:11px;color:var(--dsw-alias-label-tertiary);white-space:nowrap}
.dsh-orc-replyBody{padding:9px 12px 11px 26px;border-top:1px solid var(--orc-border-soft);background:var(--orc-surface-inset);min-width:0;overflow-wrap:anywhere}
.dsh-orc-streamRow{display:flex;align-items:flex-start;gap:7px;padding:6px 9px;border-radius:8px;border:1px solid var(--orc-accent-line);background:var(--orc-accent-soft);font-size:12.5px;line-height:18px;min-width:0}
.dsh-orc-streamRow[data-role="executor"]{border-color:var(--orc-ok-line);background:var(--orc-ok-soft)}
.dsh-orc-streamTag{flex:none;font-size:11px;font-weight:600;color:var(--orc-accent);white-space:nowrap}
.dsh-orc-streamRow[data-role="executor"] .dsh-orc-streamTag{color:var(--orc-ok)}
.dsh-orc-streamText{flex:1 1 0%;min-width:0;color:var(--dsw-alias-label-primary);white-space:pre-wrap;word-break:break-word;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:6;line-clamp:6;overflow:hidden}
.dsh-orc-streamCaret{display:inline-block;width:6px;height:13px;background:currentColor;vertical-align:text-bottom;margin-left:2px;opacity:.7;animation:dsh-orc-pulse 1s steps(1) infinite}
.dsh-orc-replyAuto{width:100%;display:flex;align-items:center;gap:7px;padding:6px 9px;min-width:0}
.dsh-orc-reportPreview{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:12.5px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.dsh-orc-answerTag{flex:none;display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:11px;font-weight:600;color:var(--dsw-alias-label-tertiary);margin-bottom:4px}
.dsh-orc-answers{display:flex;flex-direction:column;gap:8px;min-width:0}
.dsh-orc-internalReport{border:1px solid var(--orc-border-soft);border-radius:8px;background:var(--orc-surface-sub);min-width:0;overflow:hidden}
.dsh-orc-reportBtn{width:100%;display:flex;align-items:center;gap:7px;padding:6px 9px;border:0;background:transparent;cursor:pointer;text-align:left;color:inherit;font:inherit;min-width:0}
.dsh-orc-reportBtn:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsh-orc-reportBtn:focus-visible{outline:2px solid var(--dsw-alias-state-focus-border);outline-offset:-2px}
.dsh-orc-reportBody{padding:9px 12px 11px 26px;border-top:1px solid var(--orc-border-soft);background:var(--orc-surface-inset);min-width:0;overflow-wrap:anywhere;display:flex;flex-direction:column;gap:8px}
.dsh-orc-internalReport[data-open="1"] .dsh-orc-replyChev{transform:rotate(90deg);color:var(--orc-accent)}
.dsh-orc-cardActions{display:flex;align-items:center;justify-content:flex-end;gap:6px;flex-wrap:wrap;padding:5px 12px 7px;margin-top:2px;border-top:1px solid var(--orc-border-soft);background:var(--orc-surface-sub)}
.dsh-orc-cardAction{display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:6px;border:1px solid var(--orc-border-soft);background:var(--orc-chip-bg);color:var(--dsw-alias-label-secondary);font:inherit;font-size:11.5px;line-height:18px;cursor:pointer;white-space:nowrap}
.dsh-orc-cardAction:hover{color:var(--dsw-alias-label-primary);background:var(--orc-accent-soft);border-color:var(--orc-accent-line)}
.dsh-orc-cardAction:focus-visible{outline:2px solid var(--dsw-alias-state-focus-border);outline-offset:1px}
.dsh-orc-cardAction[disabled]{cursor:default;opacity:.42}
@media (hover:hover){.dsh-orc-cardAction[disabled]:hover{background:var(--orc-chip-bg);color:var(--dsw-alias-label-secondary);border-color:var(--orc-border-soft)}}
.dsh-orc-cardAction[data-action="copy"][data-state="ok"]{color:var(--orc-ok);border-color:var(--orc-ok-line);background:var(--orc-ok-soft)}
.dsh-orc-cardAction[data-action="copy"][data-state="fail"]{color:var(--orc-err)}
.dsh-orc-finalBody{padding:11px 14px 13px;min-width:0;overflow-wrap:anywhere}
.dsh-orc-md,.dsh-orc-mdFallback{min-width:0;font-size:13px;line-height:1.6;color:var(--dsw-alias-label-primary)}
.dsh-orc-mdFallback{white-space:pre-wrap;word-break:break-word}
.dsh-orc-md>:first-child{margin-top:0}
.dsh-orc-md>:last-child{margin-bottom:0}
.dsh-orc-cardMetrics,.dsh-orc-finalMetrics{display:flex;align-items:center;gap:8px;flex-wrap:wrap;color:var(--dsw-alias-label-tertiary);font-size:11.5px;line-height:18px;font-variant-numeric:tabular-nums}
.dsh-orc-finalMetrics{margin-top:10px;padding-top:8px;border-top:1px solid var(--orc-border-soft)}
.dsh-orc-nodeMetric[data-warn="1"]{color:var(--orc-err)}
[data-orchestrator-muted][data-chat-group-part="response"],[data-orchestrator-muted][data-chat-group-part="reasoning"],[data-orchestrator-muted][data-chat-flow-kind="tool-call"],[data-orchestrator-muted][data-step-process]{display:none!important}
.dsh-orc-dock{container-type:inline-size;container-name:orc-dock;box-sizing:border-box;width:calc(100% - var(--dsh-composer-side-clearance) - var(--dsh-composer-side-clearance) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset));margin:0 auto;display:flex;flex-direction:column;font-size:12px}
.dsh-orc-bar{isolation:isolate;box-sizing:border-box;width:100%;max-width:calc(var(--dsh-composer-card-max-width) - 4 * var(--dsh-composer-dock-inset));--dsw-elevation-stroke-color:var(--orc-border);border-radius:var(--dsw-radius-md);height:32px;box-shadow:var(--dsw-elevation-panel),0 0 0 1px var(--orc-border-soft);border:0;align-items:center;gap:6px;margin:0 auto;padding:3px 9px;display:flex;position:relative;background:0 0;color:var(--dsw-alias-label-primary);font:inherit;text-align:left;min-width:0;overflow:visible}
.dsh-orc-bar:before{z-index:-1;border-radius:inherit;background:var(--dsw-specific-menu);backdrop-filter:var(--dsw-menu-backdrop-filter);content:"";pointer-events:none;position:absolute;inset:0}
.dsh-orc-bar[data-running="1"]:after{content:"";position:absolute;left:6px;right:6px;bottom:0;height:2px;border-radius:2px;pointer-events:none;background:linear-gradient(90deg,transparent,var(--orc-accent),var(--orc-ok),transparent);background-size:200% 100%;animation:dsh-orc-barSweep 1.8s linear infinite}
@keyframes dsh-orc-barSweep{0%{background-position:0% 50%}100%{background-position:200% 50%}}
@keyframes dsh-orc-spin{to{transform:rotate(360deg)}}
.dsh-orc-ico{flex:none;display:inline-flex;align-items:center;justify-content:center}
.dsh-orc-brand{flex:none;display:inline-flex;align-items:center;gap:5px;color:var(--dsw-alias-label-primary)}
.dsh-orc-glyph{flex:none;display:inline-flex;color:var(--orc-accent)}
.dsh-orc-title{flex:none;font-size:12.5px;font-weight:700;line-height:20px;color:var(--dsw-alias-label-primary);letter-spacing:.01em}
.dsh-orc-chip{flex:none;display:inline-flex;align-items:center;gap:4px;border-radius:999px;padding:1px 7px;font-size:11px;line-height:16px;font-weight:600;border:1px solid transparent}
.dsh-orc-chip[data-role="planner"]{background:var(--orc-accent-soft);border-color:var(--orc-accent-line);color:var(--orc-accent)}
.dsh-orc-chip[data-role="executor"]{background:var(--orc-ok-soft);border-color:var(--orc-ok-line);color:var(--orc-ok)}
.dsh-orc-chip[data-role="off"]{background:var(--orc-chip-bg);opacity:.72}
.dsh-orc-run{flex:none;display:inline-flex;align-items:center;gap:4px;border-radius:999px;padding:1px 7px;font-size:11px;line-height:16px;font-weight:500;background:var(--orc-chip-bg);border:1px solid transparent;color:var(--dsw-alias-label-secondary)}
.dsh-orc-run[data-running="1"]{background:var(--orc-accent-soft);border-color:var(--orc-accent-line);color:var(--orc-accent);font-weight:600}
.dsh-orc-run[data-done="1"]{background:var(--orc-ok-soft);border-color:var(--orc-ok-line);color:var(--orc-ok)}
.dsh-orc-spinner{flex:none;display:inline-flex;align-items:center;animation:dsh-orc-spin .9s linear infinite}
.dsh-orc-runDot{flex:none;width:6px;height:6px;border-radius:50%;background:currentColor}
.dsh-orc-run[data-running="1"] .dsh-orc-runDot{animation:dsh-orc-pulse 1.1s ease-in-out infinite}
.dsh-orc-task{flex:none;display:inline-flex;align-items:center;gap:4px;border-radius:999px;padding:1px 7px;font-size:11px;line-height:16px;font-weight:500;font-variant-numeric:tabular-nums;background:var(--orc-chip-bg);border:1px solid transparent;color:var(--dsw-alias-label-secondary)}
.dsh-orc-task[data-state="live"]{background:var(--orc-warn-soft);border-color:var(--orc-warn-line);color:var(--orc-warn)}
.dsh-orc-task[data-state="done"]{background:var(--orc-ok-soft);border-color:var(--orc-ok-line);color:var(--orc-ok)}
.dsh-orc-task[data-state="error"]{background:color-mix(in srgb,var(--orc-err) 14%,transparent);border-color:color-mix(in srgb,var(--orc-err) 32%,transparent);color:var(--orc-err)}
.dsh-orc-metric{flex:none;display:inline-flex;align-items:center;gap:3px;color:var(--dsw-alias-label-secondary);font-size:11.5px;font-variant-numeric:tabular-nums;line-height:20px;white-space:nowrap}
.dsh-orc-metric .dsh-orc-ico{color:var(--dsw-alias-label-tertiary)}
.dsh-orc-metric[data-warn="1"],.dsh-orc-metric[data-warn="1"] .dsh-orc-ico{color:var(--orc-err);font-weight:500}
.dsh-orc-right{flex:0 1 auto;margin-left:auto;min-width:0;display:flex;align-items:center;justify-content:flex-end;gap:6px}
.dsh-orc-modelWrap{position:relative;flex:0 1 auto;min-width:0;max-width:100%;display:inline-flex;align-items:center;gap:4px;color:var(--dsw-alias-label-secondary);cursor:default;outline:none}
.dsh-orc-modelWrap:focus-visible{outline:2px solid var(--dsw-alias-state-focus-border);outline-offset:2px;border-radius:4px}
.dsh-orc-modelWrap .dsh-orc-ico{color:var(--dsw-alias-label-tertiary)}
.dsh-orc-model{flex:0 1 auto;min-width:0;max-width:220px;color:var(--dsw-alias-label-secondary);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;text-overflow:ellipsis;white-space:nowrap;overflow:hidden;line-height:20px}
.dsh-orc-modelTip{position:absolute;right:0;bottom:calc(100% + 7px);z-index:40;pointer-events:none;white-space:nowrap;max-width:460px;overflow:hidden;text-overflow:ellipsis;padding:4px 8px;border-radius:6px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;line-height:16px;background:var(--dsw-alias-hovercard-bg);color:var(--dsw-alias-hovercard-label-primary);box-shadow:0 4px 14px rgba(0,0,0,.24);border:1px solid var(--orc-border);opacity:0;transform:translateY(2px);transition:opacity .12s ease,transform .12s ease}
.dsh-orc-modelWrap:hover .dsh-orc-modelTip,.dsh-orc-modelWrap:focus-visible .dsh-orc-modelTip{opacity:1;transform:translateY(0)}
.dsh-orc-think{flex:none;display:inline-flex;align-items:center;gap:3px;border-radius:999px;padding:1px 7px;font-size:11px;line-height:16px;font-weight:500;background:var(--orc-chip-bg);border:1px solid transparent;color:var(--dsw-alias-label-secondary);white-space:nowrap}
.dsh-orc-think[data-level="high"],.dsh-orc-think[data-level="xhigh"]{background:var(--orc-accent-soft);border-color:var(--orc-accent-line);color:var(--orc-accent)}
.dsh-orc-quota{flex:none;display:inline-flex;align-items:center;gap:3px;border-radius:999px;padding:1px 7px;font-size:11px;line-height:16px;font-weight:500;background:var(--orc-chip-bg);border:1px solid transparent;color:var(--dsw-alias-label-secondary);white-space:nowrap;font-variant-numeric:tabular-nums;cursor:default}
/* Three windows (opencode: 5h 100% | W 83% | M 22%) need ~130px at 11px
   tabular numerals; the old 110px cap clipped them. 230px leaves headroom
   while the ellipsis still guards against a malformed long string. */
.dsh-orc-quota .dsh-orc-quotaText{overflow:hidden;text-overflow:ellipsis;max-width:230px}
.dsh-orc-quota[data-level="ok"]{background:var(--orc-ok-soft);border-color:var(--orc-ok-line);color:var(--orc-ok)}
.dsh-orc-quota[data-level="warn"]{background:var(--orc-warn-soft);border-color:var(--orc-warn-line);color:var(--orc-warn)}
.dsh-orc-quota[data-level="err"]{background:color-mix(in srgb,var(--orc-err) 12%,transparent);border-color:color-mix(in srgb,var(--orc-err) 30%,transparent);color:var(--orc-err)}
.dsh-orc-quota[data-stale="1"]{opacity:.55}
.dsh-orc-inspectBtn{flex:none;display:inline-flex;align-items:center;gap:4px;border-radius:999px;padding:1px 8px;font-size:11px;line-height:16px;font-weight:600;border:1px solid var(--orc-accent-line);background:var(--orc-accent-soft);color:var(--orc-accent);cursor:pointer;white-space:nowrap;font-variant-numeric:tabular-nums}
.dsh-orc-inspectBtn:hover{filter:brightness(1.06)}
.dsh-orc-inspectBtn:focus-visible{outline:2px solid var(--dsw-alias-state-focus-border);outline-offset:1px}
.dsh-orc-drawerBackdrop{position:fixed;inset:var(--dsh-frame-chrome-top,0px) 0 0 0;z-index:1000;background:var(--dsw-alias-bg-mask-1,rgba(0,0,0,.32));pointer-events:auto}
.dsh-orc-drawer{position:fixed;top:var(--dsh-frame-chrome-top,0px);right:0;bottom:0;z-index:1001;width:min(560px,calc(100vw - 24px));max-width:100vw;box-sizing:border-box;display:flex;flex-direction:column;background:var(--orc-surface);color:var(--dsw-alias-label-primary);border-left:1px solid var(--orc-border);box-shadow:-12px 0 36px rgba(0,0,0,.22);font-size:13px;line-height:20px;pointer-events:auto;overflow:hidden}
.dsh-orc-drawerHead{flex:none;display:flex;align-items:center;gap:10px;padding:12px 16px;border-bottom:1px solid var(--orc-border-soft);background:var(--orc-surface-sub)}
.dsh-orc-drawerTitle{margin:0;font-size:14.5px;font-weight:700;flex:1 1 auto;min-width:0}
.dsh-orc-drawerClose{flex:none;padding:3px 10px;border-radius:7px;border:1px solid var(--orc-border);background:var(--orc-surface);color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;cursor:pointer}
.dsh-orc-drawerClose:hover{color:var(--dsw-alias-label-primary);border-color:var(--orc-accent-line)}
.dsh-orc-drawerTabs{flex:none;display:flex;gap:5px;padding:8px 14px;border-bottom:1px solid var(--orc-border-soft);background:var(--orc-surface-sub);flex-wrap:wrap}
.dsh-orc-drawerTab{padding:4px 10px;border-radius:7px;border:1px solid transparent;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;font-weight:500;cursor:pointer}
.dsh-orc-drawerTab[aria-selected="true"]{background:var(--orc-surface);border-color:var(--orc-border);color:var(--orc-accent);font-weight:600}
.dsh-orc-drawerBody{flex:1 1 auto;min-height:0;overflow-y:auto;padding:14px 16px;display:flex;flex-direction:column;gap:10px}
.dsh-orc-drawerFilters{flex:none;display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.dsh-orc-drawerPill{flex:none;padding:2px 9px;border-radius:999px;border:1px solid var(--orc-border);background:var(--orc-surface);color:var(--dsw-alias-label-secondary);font:inherit;font-size:11.5px;cursor:pointer}
.dsh-orc-drawerPill[data-active="1"]{background:var(--orc-accent-soft);border-color:var(--orc-accent-line);color:var(--orc-accent);font-weight:600}
.dsh-orc-drawerList{flex:none;display:flex;flex-direction:column;gap:10px;min-width:0}
.dsh-orc-phaseGroup{flex:none;border:1px solid var(--orc-border-soft);border-radius:10px;overflow:hidden;background:var(--orc-surface-sub)}
.dsh-orc-phaseGroupHead{flex:none;display:flex;align-items:center;gap:7px;padding:7px 10px;font-size:12px;font-weight:600;border-bottom:1px solid var(--orc-border-soft);flex-wrap:wrap}
.dsh-orc-phaseGroupMeta{margin-left:auto;font-size:11px;font-weight:400;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}
.dsh-orc-phaseGroupBody{flex:none;padding:8px 10px;display:flex;flex-direction:column;gap:6px;background:var(--orc-surface)}
.dsh-orc-drawer .dsh-orc-reply{flex:none}
.dsh-orc-drawer .dsh-orc-replyBody{padding:8px 10px}
.dsh-orc-thoughtList{border:1px solid var(--orc-border-soft);border-radius:8px;background:var(--orc-surface-sub);overflow:hidden;min-width:0}
.dsh-orc-thoughtItems{padding:6px 10px 8px;border-top:1px solid var(--orc-border-soft);display:flex;flex-direction:column;gap:6px;max-height:260px;overflow-y:auto}
.dsh-orc-thoughtItem{border-left:2px solid var(--orc-accent-line);padding:2px 0 2px 8px;display:flex;flex-direction:column;gap:2px;min-width:0}
.dsh-orc-thoughtItemText{font-size:12px;line-height:17px;color:var(--dsw-alias-label-secondary);white-space:pre-wrap;word-break:break-word}
.dsh-orc-phaseEmpty{flex:none;font-size:12px;color:var(--dsw-alias-label-tertiary);padding:4px 2px}
.dsh-orc-tlRow{flex:none;display:flex;align-items:center;gap:8px;padding:6px 10px;border-radius:8px;border:1px solid var(--orc-border-soft);background:var(--orc-surface-sub);font-size:12px;flex-wrap:wrap}
.dsh-orc-tlTime{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;color:var(--dsw-alias-label-tertiary);flex:none}
@container orc-dock (max-width:640px){.dsh-orc-metric{display:none}}
@container orc-dock (max-width:500px){.dsh-orc-think{display:none}.dsh-orc-model{max-width:110px}}
@container orc-dock (max-width:390px){.dsh-orc-modelWrap{display:none}}
@media (prefers-reduced-motion:reduce){.dsh-orc-replyChev,.dsh-orc-pulse,.dsh-orc-spinner,.dsh-orc-runDot,.dsh-orc-bar::after,.dsh-orc-modelTip,.dsh-orc-actSpark,.dsh-orc-actNum.dsh-orc-actBump,.dsh-orc-streamCaret{transition:none;animation:none}}
`

    /** Inject or refresh the dock stylesheet. */
    function ensureDockCss() {
      if (typeof document === 'undefined') return
      const existing = document.querySelector('style[data-dsh-orchestrator-dock]')
      if (existing !== null) {
        if (existing.textContent !== DOCK_CSS) existing.textContent = DOCK_CSS
        return
      }
      const tag = document.createElement('style')
      tag.setAttribute('data-dsh-orchestrator-dock', '')
      tag.textContent = DOCK_CSS
      document.head.appendChild(tag)
    }

    /** Stylesheet of the model-menu toggle row (only host alias/radius tokens). */
    const TOGGLE_CSS = `
[data-model-menu]:has(.dsh-orc-toggleRow){width:fit-content;min-width:min(360px,calc(100vw - 24px))}
.dsh-orc-toggleRow{display:flex;align-items:center;min-height:34px;padding:0 8px;gap:10px;border-radius:var(--dsw-radius-md);font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary)}
.dsh-orc-toggleLabel{flex:1 1 auto;min-width:0;display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
.dsh-orc-toggleText{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsh-orc-toggleHint{flex:none;color:var(--dsw-alias-label-secondary);cursor:help}
.dsh-orc-toggleSwitch{position:relative;width:36px;height:20px;border-radius:999px;border:none;background:var(--dsw-alias-fill-secondary);cursor:pointer;padding:0;transition:background .15s ease;flex:none}
.dsh-orc-toggleSwitch[aria-checked="true"]{background:var(--dsw-alias-brand-primary)}
.dsh-orc-toggleSwitch::after{content:"";position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:var(--dsw-alias-label-primary-foreground);transition:transform .15s ease}
.dsh-orc-toggleSwitch[aria-checked="true"]::after{transform:translateX(16px)}
.dsh-orc-toggleSwitch:disabled{cursor:default;opacity:.5}
.dsh-orc-toggleCombo{flex:0 1 auto;min-width:0;max-width:176px;padding:2px 6px;border-radius:var(--dsw-radius-md);border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-base);color:inherit;font:inherit;font-size:12px;cursor:pointer}
.dsh-orc-toggleCombo:disabled{cursor:default;opacity:.5}
@media (prefers-reduced-motion:reduce){.dsh-orc-toggleSwitch,.dsh-orc-toggleSwitch::after{transition:none}}
`

    /** Inject or refresh the toggle stylesheet. */
    function ensureToggleCss() {
      if (typeof document === 'undefined') return
      const existing = document.querySelector('style[data-dsh-orchestrator-toggle]')
      if (existing !== null) {
        if (existing.textContent !== TOGGLE_CSS) existing.textContent = TOGGLE_CSS
        return
      }
      const tag = document.createElement('style')
      tag.setAttribute('data-dsh-orchestrator-toggle', '')
      tag.textContent = TOGGLE_CSS
      document.head.appendChild(tag)
    }

    /**
     * Stylesheet of the configuration panel (03-ia-design-spec-v2 §9).
     *
     * Own token namespace `--orc-cfg-*` scoped on the `.dsh-orc-cfg` root so
     * the panel no longer leans on DOCK_CSS's body-level `--orc-*` variables.
     * Light values follow the design digest §2.1 verbatim; dark follows §2.2
     * and is keyed off the host's `body[data-ds-dark-theme]` only — no
     * `prefers-color-scheme`, no self-made theme attribute, no host colors.
     * Breakpoints are container queries on `.dsh-orc-cfg__body`, never viewport
     * media queries (a 1440 viewport with a 480 center column is a normal host
     * state); the only media query kept is `prefers-reduced-motion`, scoped to
     * the panel so it cannot touch host-owned DOM.
     */
    const PANEL_CSS = `
      .dsh-orc-cfg__tl-banner {
        border-radius: 10px;
        padding: 14px 16px;
        display: grid;
        gap: 10px;
        border: 1px solid color-mix(in srgb, var(--orc-cfg-warn, #d97706) 55%, var(--orc-cfg-line, var(--dsw-alias-border-l2)));
        border-left: 4px solid var(--orc-cfg-warn, #d97706);
        background: color-mix(in srgb, var(--orc-cfg-warn, #f59e0b) 10%, var(--orc-cfg-surface, var(--dsw-alias-bg-base)));
      }
      .dsh-orc-cfg__tl-banner--on {
        border-color: color-mix(in srgb, var(--orc-cfg-ok, #10b981) 50%, var(--orc-cfg-line, var(--dsw-alias-border-l2)));
        border-left-color: var(--orc-cfg-ok, #10b981);
        background: color-mix(in srgb, var(--orc-cfg-ok, #10b981) 10%, var(--orc-cfg-surface, var(--dsw-alias-bg-base)));
      }
      .dsh-orc-cfg__tl-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
      .dsh-orc-cfg__tl-title { font-size: 13.5px; font-weight: 700; color: var(--orc-cfg-warn, #b45309); }
      .dsh-orc-cfg__tl-banner--on .dsh-orc-cfg__tl-title { color: var(--orc-cfg-ok, #047857); }
      .dsh-orc-cfg__tl-pill {
        font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 999px; white-space: nowrap;
        background: color-mix(in srgb, var(--orc-cfg-warn, #f59e0b) 18%, transparent);
        color: var(--orc-cfg-warn, #92400e);
      }
      .dsh-orc-cfg__tl-banner--on .dsh-orc-cfg__tl-pill {
        background: color-mix(in srgb, var(--orc-cfg-ok, #10b981) 18%, transparent);
        color: var(--orc-cfg-ok, #065f46);
      }
      .dsh-orc-cfg__tl-desc { margin: 0; font-size: 12.5px; line-height: 1.5; color: var(--orc-cfg-ink, var(--dsw-alias-label-primary)); }
      .dsh-orc-cfg__tl-paths { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 8px; }
      .dsh-orc-cfg__tl-path {
        display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 7px 10px; border-radius: 8px;
        background: color-mix(in srgb, var(--orc-cfg-surface, var(--dsw-alias-bg-base)) 80%, transparent);
        border: 1px solid color-mix(in srgb, var(--orc-cfg-line, var(--dsw-alias-border-l2)) 80%, transparent);
        font-size: 12px;
      }
      .dsh-orc-cfg__tl-path-label { font-size: 11px; font-weight: 600; color: var(--orc-cfg-ink-2, var(--dsw-alias-label-secondary)); white-space: nowrap; }
      .dsh-orc-cfg__tl-kbd {
        font-family: var(--orc-cfg-font-mono, var(--dsw-alias-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace));
        font-size: 11.5px; padding: 1px 6px; border-radius: 5px;
        background: var(--orc-cfg-surface, var(--dsw-alias-bg-base));
        border: 1px solid var(--orc-cfg-line, var(--dsw-alias-border-l2));
        color: var(--orc-cfg-ink, var(--dsw-alias-label-primary));
      }
      .dsh-orc-cfg__tl-foot { margin: 0; font-size: 12px; line-height: 1.45; color: var(--orc-cfg-ink-2, var(--dsw-alias-label-secondary)); }
.dsh-orc-cfg{
  --orc-cfg-bg:#F4F6F8; --orc-cfg-surface:#FFFFFF; --orc-cfg-surface-2:#EAEFF3;
  --orc-cfg-ink:#14212B; --orc-cfg-ink-2:#3E4E5B; --orc-cfg-ink-3:#566673;
  --orc-cfg-line:#D5DDE4; --orc-cfg-line-strong:#7F8F9C;
  --orc-cfg-accent:#0C5B66; --orc-cfg-accent-hover:#094A53; --orc-cfg-accent-ink:#FFFFFF; --orc-cfg-accent-soft:#DDEEF0;
  --orc-cfg-ok:#196A43; --orc-cfg-ok-bg:#E2F1E9; --orc-cfg-warn:#7E4A0D; --orc-cfg-warn-bg:#FBF0DC;
  --orc-cfg-danger:#A1242E; --orc-cfg-danger-bg:#F8E5E7; --orc-cfg-focus:#0C5B66;
  --orc-cfg-font-sans:"SF Pro Text",-apple-system,BlinkMacSystemFont,"PingFang SC","Hiragino Sans GB","Noto Sans SC","Microsoft YaHei","Segoe UI",sans-serif;
  --orc-cfg-font-mono:"SF Mono",ui-monospace,"JetBrains Mono",Menlo,Consolas,"Liberation Mono",monospace;
  --orc-cfg-fs-xs:12px; --orc-cfg-fs-sm:13px; --orc-cfg-fs-md:14px; --orc-cfg-fs-lg:15px; --orc-cfg-fs-xl:18px;
  --orc-cfg-r-sm:4px; --orc-cfg-r-md:6px; --orc-cfg-r-lg:8px;
  --orc-cfg-motion:150ms; --orc-cfg-ease:cubic-bezier(0.2,0,0,1);
  --orc-cfg-bar-h:56px; /* fallback; measured live by ResizeObserver, never a fixed constant */
  font-family:var(--orc-cfg-font-sans); font-size:var(--orc-cfg-fs-md); line-height:1.6; letter-spacing:0.01em;
  color:var(--orc-cfg-ink); background:var(--orc-cfg-bg); -webkit-font-smoothing:antialiased;
}
body[data-ds-dark-theme] .dsh-orc-cfg{
  --orc-cfg-bg:#121417; --orc-cfg-surface:#181C20; --orc-cfg-surface-2:#1E2429;
  --orc-cfg-ink:#E8EEF2; --orc-cfg-ink-2:#B7C3CB; --orc-cfg-ink-3:#93A2AD;
  --orc-cfg-line:#2A3238; --orc-cfg-line-strong:#5F6E79;
  --orc-cfg-accent:#74C7D0; --orc-cfg-accent-hover:#8ED4DB; --orc-cfg-accent-ink:#0A1B1E; --orc-cfg-accent-soft:#1B2E33;
  --orc-cfg-ok:#6FCB95; --orc-cfg-ok-bg:#14261C; --orc-cfg-warn:#E3AD63; --orc-cfg-warn-bg:#2A2115;
  --orc-cfg-danger:#F08A92; --orc-cfg-danger-bg:#2F1A1E; --orc-cfg-focus:#74C7D0;
}
/* Low-specificity reset (lessons: element selectors must stay inside :where()). */
.dsh-orc-cfg :where(button,input,select,textarea){font:inherit;color:inherit}
.dsh-orc-cfg :focus-visible{outline:2px solid var(--orc-cfg-focus);outline-offset:2px}
/* ---- the two host paths (main slot vs plugins row) ---- */
.dsh-orc-cfg--panel{display:flex;flex-direction:column;flex:1 1 0%;min-height:0;
  overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;
  padding:calc(20px + min(var(--dsh-frame-top-clearance,0px), var(--dsh-frame-leading-clearance,0px))) 24px 40px;
  scroll-padding-top:calc(var(--orc-cfg-bar-h) + 8px)}
.dsh-orc-cfg--panel > *{flex-shrink:0}
.dsh-orc-cfg--panel .dsh-orc-cfg__body{max-width:1040px;margin-inline:auto;width:100%}
.dsh-orc-cfg--panel[data-narrow="1"]{padding:calc(14px + min(var(--dsh-frame-top-clearance,0px), var(--dsh-frame-leading-clearance,0px))) 16px 32px}
.dsh-orc-cfg--row{max-width:960px;margin-inline:auto;width:100%;box-sizing:border-box;min-width:0}
/* Both paths query this box; the row root carries it directly. */
.dsh-orc-cfg__body{container-type:inline-size;container-name:dsh-orc-cfg;display:grid;gap:12px;min-width:0}
/* ---- sticky tab bar (panel path only; row path never sticks) ---- */
.dsh-orc-cfg__bar{background:var(--orc-cfg-bg);padding-bottom:10px;z-index:10;min-width:0}
.dsh-orc-cfg--panel .dsh-orc-cfg__bar{position:sticky;
  top:0;
  padding-top:max(12px, min(var(--dsh-frame-top-clearance,0px), var(--dsh-frame-leading-clearance,0px)));
  border-bottom:1px solid var(--orc-cfg-line);
  z-index:10}
.dsh-orc-cfg--row .dsh-orc-cfg__bar{position:static}
/* hidden must win over class-declared display */
.dsh-orc-cfg [hidden]{display:none!important}
.dsh-orc-cfg__panel[hidden]{display:none!important}
/* ---- three-column field row (info / control / feedback) ---- */
.dsh-orc-cfg__row{display:grid;grid-template-columns:minmax(0,1fr) minmax(180px,250px) minmax(130px,170px);
  gap:4px 16px;padding:12px 0;min-width:0;align-items:start}
.dsh-orc-cfg__row + .dsh-orc-cfg__row{border-top:1px solid var(--orc-cfg-line)}
.dsh-orc-cfg__row:first-of-type{padding-top:4px}
.dsh-orc-cfg__info{min-width:0}
.dsh-orc-cfg__label{font-size:var(--orc-cfg-fs-sm);font-weight:600;display:block}
.dsh-orc-cfg__hint{font-size:var(--orc-cfg-fs-xs);color:var(--orc-cfg-ink-3);margin:2px 0 0}
.dsh-orc-cfg__control{min-width:0;display:flex;flex-direction:column;gap:6px}
.dsh-orc-cfg__feedback{font-size:var(--orc-cfg-fs-xs);min-height:20px;min-width:0;overflow-wrap:break-word}
/* ---- notice bar + Retry (03-ia-design-spec-v2 §6.6: full row under the tab
   bar, role=alert, no auto-dismiss; the Retry button renders inline) ---- */
.dsh-orc-cfg__notice{display:flex;flex-wrap:wrap;align-items:center;gap:8px;
  background:var(--orc-cfg-danger-bg);color:var(--orc-cfg-danger);border-radius:var(--orc-cfg-r-md);
  padding:10px 12px;font-size:var(--orc-cfg-fs-sm);min-width:0}
.dsh-orc-cfg__notice-text{min-width:0;overflow-wrap:break-word}
/* ---- decision telemetry table (03-ia-design-spec-v2 §9.5): the wrap keeps
   any extreme content inside the card; container queries retighten padding
   so the five columns fit 400px without scrolling or one-char-per-line ---- */
.dsh-orc-cfg__table-wrap{overflow-x:auto;min-width:0}
.dsh-orc-cfg__table{width:100%;border-collapse:separate;border-spacing:0;min-width:0;
  border:1px solid var(--orc-cfg-line);border-radius:var(--orc-cfg-r-lg);overflow:hidden;font-size:12.5px}
.dsh-orc-cfg__table th,.dsh-orc-cfg__table td{padding:6px 10px;border-bottom:1px solid var(--orc-cfg-line);
  text-align:left;white-space:nowrap}
.dsh-orc-cfg__table th{font-weight:600;color:var(--orc-cfg-ink-2);font-size:var(--orc-cfg-fs-xs)}
.dsh-orc-cfg__table .num{text-align:right;font-variant-numeric:tabular-nums}
/* ---- checkbox switches redrawn (input[type=checkbox] stays; user decision) ---- */
.dsh-orc-cfg__switch{appearance:none;-webkit-appearance:none;flex:none;width:44px;height:24px;margin:0;
  border-radius:999px;border:1px solid var(--orc-cfg-line-strong);background:var(--orc-cfg-surface-2);
  position:relative;cursor:pointer;
  transition:background-color var(--orc-cfg-motion) var(--orc-cfg-ease),border-color var(--orc-cfg-motion) var(--orc-cfg-ease)}
.dsh-orc-cfg__switch::after{content:"";position:absolute;top:3px;left:3px;width:16px;height:16px;border-radius:999px;
  background:var(--orc-cfg-surface);border:1px solid var(--orc-cfg-line-strong);
  transition:transform var(--orc-cfg-motion) var(--orc-cfg-ease)}
.dsh-orc-cfg__switch:checked{background:var(--orc-cfg-accent);border-color:var(--orc-cfg-accent)}
.dsh-orc-cfg__switch:checked::after{transform:translateX(20px);background:var(--orc-cfg-accent-ink);border-color:var(--orc-cfg-accent-ink)}
.dsh-orc-cfg__switch:disabled{opacity:.45;cursor:not-allowed}
/* native multi-select checkboxes (askStyle) are not switches */
.dsh-orc-cfg__check{accent-color:var(--orc-cfg-accent);width:24px;height:24px;margin:0;flex:none}
/* ---- container-query breakpoints (no viewport media queries) ---- */
@container dsh-orc-cfg (width < 680px){
  .dsh-orc-cfg__row{grid-template-columns:minmax(0,1fr) minmax(120px,40%)}
  .dsh-orc-cfg__info{grid-column:1 / -1}
  .dsh-orc-cfg__table th,.dsh-orc-cfg__table td{padding:5px 6px}
  .dsh-orc-cfg__table .site{min-width:72px}
}
@container dsh-orc-cfg (width < 480px){
  .dsh-orc-cfg__row{grid-template-columns:minmax(0,1fr)}
}
/* ---- field rows inside S.grid cells (10-host-render-verification defect 1):
   the Field wrapper .dsh-orc-cfg__cell is the row's own inline-size
   container, so a nested row measures its cell instead of the whole body and
   stacks below 560px -- label + hint on top, control full-width, inline
   feedback below. Every existing cell is at most ~515px wide (S.grid is
   repeat(auto-fit,minmax(170px,1fr)) inside a max-1040px body), so cell rows
   always stack and the three-column layout stays reserved for full-width
   rows. Declared after the body rules so the stack wins the cascade when the
   <680px/<480px body queries match the same row. Container queries only, no
   viewport media queries. ---- */
.dsh-orc-cfg__cell{container-type:inline-size;container-name:dsh-orc-cell;min-width:0}
@container dsh-orc-cell (width < 560px){
  .dsh-orc-cfg__row{grid-template-columns:minmax(0,1fr);gap:6px 0;padding-bottom:2px}
  .dsh-orc-cfg__info{display:contents}
  .dsh-orc-cfg__label{order:1}
  .dsh-orc-cfg__control{order:2}
  .dsh-orc-cfg__hint{order:3;margin:0;line-height:1.5}
  .dsh-orc-cfg__feedback{order:4}
}
/* reduced motion: scoped to the panel so host-owned DOM is untouched */
@media (prefers-reduced-motion: reduce){
  .dsh-orc-cfg,.dsh-orc-cfg *,.dsh-orc-cfg *::before,.dsh-orc-cfg *::after{transition-duration:0.01ms!important;animation-duration:0.01ms!important;animation-iteration-count:1!important;scroll-behavior:auto!important}
}
`

    /** Inject or refresh the panel stylesheet. */
    function ensurePanelCss() {
      if (typeof document === 'undefined') return
      const existing = document.querySelector('style[data-dsh-orchestrator-panel]')
      if (existing !== null) {
        if (existing.textContent !== PANEL_CSS) existing.textContent = PANEL_CSS
        return
      }
      const tag = document.createElement('style')
      tag.setAttribute('data-dsh-orchestrator-panel', '')
      tag.textContent = PANEL_CSS
      try {
        document.head.appendChild(tag)
      } catch {
        // Hostile embedding (no real head): rendering still works inline-only.
      }
    }

    /** `data-chat-flow-kind` of a row, or null. */
    function flowKindOf(row) {
      return typeof row.getAttribute === 'function' ? row.getAttribute('data-chat-flow-kind') : null
    }

    /** Row kinds that end the span a card owns: its own card row and any user turn. */
    const THINK_SPAN_BOUNDARY_KINDS = new Set([
      'orchestrator-planner', 'orchestrator-executor', 'orchestrator-final', 'orchestrator-off',
      'user', 'steering',
    ])

    /** Labels the host prefixes to a reasoning row (`Running` badge + `Think` header); stripped from the mirror. */
    const THINK_LABEL_RE = /^\s*(?:(?:Running|运行中)\s*)?(?:Think(?:ing)?|思考中?)\s*[:：]?\s*/i

    /**
     * Text of one reasoning row, without the host's `Running` badge and
     * `Think` header label.
     *
     * `textContent` and not `innerText`: these rows are muted with
     * `display:none` by our own stylesheet, and `innerText` returns '' for a
     * node that is not rendered. When the real container exists, its
     * disclosure header holds exactly `Think<reasoning text>`, so reading it
     * avoids the visually-hidden `Running` status span entirely (a bare
     * textContent read would concatenate "RunningThink...").
     */
    function reasoningTextOf(row) {
      if (!row || typeof row.textContent !== 'string') return ''
      let raw = row.textContent
      if (typeof row.querySelector === 'function') {
        const header = row.querySelector('[data-variant="think"] [data-disclosure-header]')
          || row.querySelector('[data-disclosure-header]')
        if (header && typeof header.textContent === 'string') raw = header.textContent
      }
      return raw.replace(THINK_LABEL_RE, '').replace(/\s+/g, ' ').trim()
    }

    /**
     * The reasoning text a live card should mirror: the LAST reasoning row of
     * the span this card owns.
     *
     * The projection carries no reasoning text (`activeCard` holds replies,
     * todos, asks and the latest tool only), so the card reads the transcript
     * the host already renders. The span runs from this card's own row to the
     * next boundary row (the next card, or a user/steering turn), which is the
     * same range `mutePhaseReplies` collapses — so the mirrored row is exactly
     * the one the user cannot see.
     *
     * Returns '' when the card row cannot be located (unit tests, a surface
     * without the transcript), so the card simply renders no think row.
     */
    function liveThinkTextOf(cardEl) {
      if (!cardEl || typeof cardEl.closest !== 'function') return ''
      const cardRow = cardEl.closest('[data-chat-flow-kind]')
      if (!cardRow || !cardRow.parentNode) return ''
      const rows = typeof cardRow.parentNode.querySelectorAll === 'function'
        ? Array.from(cardRow.parentNode.querySelectorAll('[data-chat-flow-kind]'))
        : []
      const start = rows.indexOf(cardRow)
      if (start === -1) return ''
      let last = ''
      for (let index = start + 1; index < rows.length; index += 1) {
        const row = rows[index]
        const kind = flowKindOf(row)
        if (kind !== null && THINK_SPAN_BOUNDARY_KINDS.has(kind)) break
        if (kind !== 'assistant-step') continue
        const part = typeof row.getAttribute === 'function' ? row.getAttribute('data-chat-group-part') : null
        if (part !== 'reasoning') continue
        const text = reasoningTextOf(row)
        if (text !== '') last = text
      }
      return last
    }

    /** Plain text of one muted `assistant-step` response row. */
    function responseTextOf(row) {
      if (!row || typeof row.textContent !== 'string') return ''
      return row.textContent.replace(/\r\n/g, '\n').trim()
    }

    /**
     * Streaming response text of the LAST `assistant-step` (`response`) row
     * inside the span this live card owns — mirrors the muted host output so
     * users see in-flight text before the step settles into `activeCard.replies`.
     */
    function liveResponseTextOf(cardEl) {
      if (!cardEl || typeof cardEl.closest !== 'function') return ''
      const cardRow = cardEl.closest('[data-chat-flow-kind]')
      if (!cardRow || !cardRow.parentNode) return ''
      const rows = typeof cardRow.parentNode.querySelectorAll === 'function'
        ? Array.from(cardRow.parentNode.querySelectorAll('[data-chat-flow-kind]'))
        : []
      const start = rows.indexOf(cardRow)
      if (start === -1) return ''
      let last = ''
      for (let index = start + 1; index < rows.length; index += 1) {
        const row = rows[index]
        const kind = flowKindOf(row)
        if (kind !== null && THINK_SPAN_BOUNDARY_KINDS.has(kind)) break
        if (kind !== 'assistant-step') continue
        const part = typeof row.getAttribute === 'function' ? row.getAttribute('data-chat-group-part') : null
        if (part !== 'response') continue
        const text = responseTextOf(row)
        if (text !== '') last = text
      }
      return last
    }

    /** Loose equality for suppressing a live mirror once the same text settles into `replies`. */
    function sameReplyPreview(left, right) {
      const norm = (value) => {
        if (typeof value !== 'string') return ''
        return (stripMarkdownLine(value) || value.replace(/\s+/g, ' ').trim())
      }
      const a = norm(left)
      const b = norm(right)
      return a !== '' && a === b
    }

    /**
     * Collapse EVERYTHING a phase produced, so after a user message the only
     * rows left are the user row, the role rows and the status card.
     *
     * The transcript is a flat list of `[data-chat-flow-kind]` rows (the role
     * rows are ours, kind `orchestrator-role`). A PHASE opens at a role row or
     * at a user message row (`user` / `steering`), and closes at the next such
     * row. Inside a phase these rows are muted, whichever phase state it is in:
     *   - `assistant-step` with group part `response`  (the replies, including
     *     the phase's FINAL report: the card is the only thing the user reads)
     *   - `assistant-step` with group part `reasoning` (the thinking blocks)
     *   - `tool-call`                                  (the command rows)
     * `context` / `turn-process` / `turn-tail` are empty or pure metadata and
     * stay untouched, as do the user row and the role rows themselves.
     *
     * A phase that starts at a user row counts only while an orchestrator span
     * is active (opened by a role row and closed by `orchestrator-off`): normal
     * turns before first activation or after switching back to a normal model
     * are never muted.
     * The host folds tool/reasoning rows into a turn's process disclosure
     * (`hidden="until-found"` + `data-turn-process-hidden`) only AFTER the turn
     * ends, so this rule must mark them itself — during a run they are visible.
     * Idempotent: recomputes every range, then only toggles marks that changed.
     */
    function mutePhaseReplies(container) {
      if (!container || typeof container.querySelectorAll !== 'function') return
      const rows = Array.from(container.querySelectorAll('[data-chat-flow-kind]') ?? [])
      const isRoleRow = row => {
        const kind = flowKindOf(row)
        if (kind === 'orchestrator-planner' || kind === 'orchestrator-executor' || kind === 'orchestrator-final' || kind === 'orchestrator-role') return true
        return typeof row.querySelectorAll === 'function'
          && (row.querySelectorAll('.dsh-orc-card').length > 0 || row.querySelectorAll('.dsh-orc-node').length > 0)
      }
      const isOffRow = row => flowKindOf(row) === 'orchestrator-off'
      const isUserRow = row => flowKindOf(row) === 'user' || flowKindOf(row) === 'steering'
      /** Rows the status card replaces: replies, reasoning blocks, tool calls. */
      const isPhaseOutput = row => {
        const kind = flowKindOf(row)
        if (kind === 'tool-call') return true
        if (kind !== 'assistant-step') return false
        if (typeof row.getAttribute !== 'function') return false
        const part = row.getAttribute('data-chat-group-part')
        return part === 'response' || part === 'reasoning'
      }
      const boundaries = []
      rows.forEach((row, index) => { if (isRoleRow(row) || isOffRow(row) || isUserRow(row)) boundaries.push(index) })
      const targets = new Set()
      let orchestratorActive = false
      for (let at = 0; at < boundaries.length; at += 1) {
        const start = boundaries[at]
        const row = rows[start]
        if (isOffRow(row)) {
          orchestratorActive = false
          continue
        }
        if (isRoleRow(row)) {
          orchestratorActive = true
        } else if (!orchestratorActive) {
          continue
        }
        const end = at + 1 < boundaries.length ? boundaries[at + 1] : rows.length
        for (let index = start + 1; index < end; index += 1) {
          const row = rows[index]
          if (isPhaseOutput(row)) {
            targets.add(row)
            const group = typeof row.closest === 'function' ? row.closest('[data-step-process]') : null
            if (group) targets.add(group)
          }
        }
      }
      const marked = Array.from(container.querySelectorAll('[data-orchestrator-muted]') ?? [])
      for (const node of marked) if (!targets.has(node)) node.removeAttribute('data-orchestrator-muted')
      for (const node of targets) {
        if (node.getAttribute('data-orchestrator-muted') !== '') node.setAttribute('data-orchestrator-muted', '')
      }
    }

    /**
     * A mutation can change the mute ranges only when it adds or removes a
     * transcript row. Match stable data attributes: `.flowItem` is a hashed
     * CSS-module class at runtime (0 matches in a real renderer) and only
     * `.dsh-orc-node` would trip the old predicate, before the replies mount.
     */
    function isTranscriptMutation(records) {
      const hasRow = (node) => {
        if (!node || typeof node !== 'object') return false
        if (typeof node.getAttribute === 'function'
          && (node.getAttribute('data-chat-flow-kind') !== null
            || node.getAttribute('data-chat-node-key') !== null)) return true
        if (typeof node.querySelectorAll !== 'function') return false
        return node.querySelectorAll('[data-chat-flow-kind]').length > 0
          || node.querySelectorAll('[data-chat-node-key]').length > 0
      }
      return records.some(record =>
        Array.from(record.addedNodes).some(hasRow) || Array.from(record.removedNodes).some(hasRow))
    }

    /**
     * Locale key of the dock's status word for a role + reason pair.
     *
     * The dock phrase follows what the role is actually doing: a planner that
     * just picked up a user message or activation is planning / auditing, a
     * planner that came back from the executor is reviewing; the executor is
     * always executing the plan.
     */
    function statusKeyOf(role, reason) {
      if (reason === 'done') return 'statusDone'
      if (role === 'executor') return 'statusExecuting'
      if (reason === 'user' || reason === 'activate') return 'statusPlanning'
      return 'statusReviewing'
    }

    /**
     * Up to `limit` collapsed rows, as `{ kind, text }`, read from the live DOM.
     * The dock mounts outside the transcript, so this is a plain query; a
     * deployment without the rows yields an empty list.
     */
    function mutedSummaries(limit) {
      const out = []
      if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return out
      const rows = Array.from(document.querySelectorAll('[data-orchestrator-muted]') ?? [])
      for (const row of rows) {
        if (out.length >= limit) break
        const kind = flowKindOf(row)
        const part = typeof row.getAttribute === 'function' ? row.getAttribute('data-chat-group-part') : null
        const text = typeof row.innerText === 'string' ? row.innerText.replace(/\s+/g, ' ').trim() : ''
        out.push({ kind: part === null || part === undefined ? (kind ?? 'unknown') : `${kind ?? 'unknown'}·${part}`, text })
      }
      return out
    }

    /** Compact 11x11 inline icon per dock category (table-driven, uniform strokes). */
    function dockIcon(kind, size = 11) {
      const paths = {
        orchestrator: [
          h('path', { key: 1, d: 'm17 2 4 4-4 4' }),
          h('path', { key: 2, d: 'M3 11v-1a4 4 0 0 1 4-4h14' }),
          h('path', { key: 3, d: 'm7 22-4-4 4-4' }),
          h('path', { key: 4, d: 'M21 13v1a4 4 0 0 1-4 4H3' }),
        ],
        plan: [
          h('circle', { key: 1, cx: 12, cy: 12, r: 9 }),
          h('polygon', { key: 2, points: '16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76' }),
        ],
        executor: [
          h('polyline', { key: 1, points: '4 17 10 11 4 5' }),
          h('line', { key: 2, x1: 12, y1: 19, x2: 20, y2: 19 }),
        ],
        tasks: [
          h('polyline', { key: 1, points: '9 11 12 14 22 4' }),
          h('path', { key: 2, d: 'M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11' }),
        ],
        planState: [
          h('path', { key: 1, d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' }),
          h('polyline', { key: 2, points: '14 2 14 8 20 8' }),
          h('line', { key: 3, x1: 8, y1: 13, x2: 16, y2: 13 }),
        ],
        tools: [
          h('path', { key: 1, d: 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z' }),
        ],
        steps: [
          h('polygon', { key: 1, points: '12 2 2 7 12 12 22 7 12 2' }),
          h('polyline', { key: 2, points: '2 17 12 22 22 17' }),
          h('polyline', { key: 3, points: '2 12 12 17 22 12' }),
        ],
        model: [
          h('rect', { key: 1, x: 4, y: 4, width: 16, height: 16, rx: 2 }),
          h('rect', { key: 2, x: 9, y: 9, width: 6, height: 6 }),
          h('path', { key: 3, d: 'M9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 14h3M1 9h3M1 14h3' }),
        ],
        think: [
          h('polygon', { key: 1, points: '13 2 3 14 12 14 11 22 21 10 12 10 13 2' }),
        ],
      }[kind]
      if (!paths) return null
      return h('span', { className: 'dsh-orc-ico', 'aria-hidden': 'true' },
        h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.1, strokeLinecap: 'round', strokeLinejoin: 'round' }, ...paths))
    }

    /** Gauge icon: outer ring plus a progress arc; `pct` (0–100, remaining) sets the arc's dash length. */
    function dockGaugeIcon(pct, size = 11) {
      const clamped = Math.min(100, Math.max(0, Number.isFinite(pct) ? pct : 0))
      // Circle r=9 circumference ≈ 56.5; the arc sweeps the remaining fraction from 12 o'clock.
      const circumference = 2 * Math.PI * 9
      return h('span', { className: 'dsh-orc-ico', 'aria-hidden': 'true' },
        h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.1, strokeLinecap: 'round' },
          h('circle', { key: 1, cx: 12, cy: 12, r: 9, opacity: 0.35 }),
          h('path', {
            key: 2,
            d: 'M12 3 a9 9 0 1 1 -0.01 0',
            strokeDasharray: `${(circumference * clamped) / 100} ${circumference}`,
          })))
    }

    /**
     * The quota chip: current role provider's remaining plan as `5h 70% | W 9%`.
     * Renders nothing when the provider is unsupported, has no key, or the
     * first fetch failed — `windows.length === 0` never shows a fake 0%.
     */
    function QuotaChip(props) {
      const t = typeof props.t === 'function' ? props.t : (key) => key
      const provider = typeof props.provider === 'string' ? props.provider : ''
      // The dock passes nothing; tests inject a store directly because the
      // fake React never expands child components (hooks never run).
      const store = props.store !== undefined ? props.store : quotaStore
      const [quota, setQuota] = useState(() => (store !== null && provider !== '' ? store.snapshot(provider) : null))
      const hoverTimerRef = useRef(null)
      const clearHoverTimer = () => {
        if (hoverTimerRef.current !== null) {
          clearTimeout(hoverTimerRef.current)
          hoverTimerRef.current = null
        }
      }
      // Re-sync on every store publish AND on provider switches: the state
      // must never show the previous provider's quota.
      useEffect(() => {
        if (store === null || provider === '') return undefined
        setQuota(store.snapshot(provider))
        return store.subscribe(() => { setQuota(store.snapshot(provider)) })
      }, [store, provider])
      // First fetch for this provider: the store's rate limit dedupes mounts.
      useEffect(() => {
        if (store === null || provider === '') return undefined
        if (store.snapshot(provider) === null) void store.refresh(provider)
        return undefined
      }, [provider])
      // A pending hover timer must not outlive the chip's provider.
      useEffect(() => clearHoverTimer, [provider])
      const windows = quota !== null && Array.isArray(quota.windows) ? quota.windows : []
      if (windows.length === 0) return null
      const stale = quota.stale === true
      const worstPct = windows.reduce((worst, window) => {
        if (typeof window.remainingPct !== 'number') return worst
        // The gauge arc is shortest for the most depleted window.
        return worst === null || window.remainingPct < worst ? window.remainingPct : worst
      }, null)
      const windowName = (key) => (key === '5h' ? '5h' : key === 'w' ? t('quotaWinWeek') : t('quotaWinMonth'))
      // The tooltip names ONE window, so it pairs that window's own reset
      // time — the soonest countdown across windows would mislabel it.
      const first = windows[0] ?? {}
      const firstResetIn = quotaResetIn([first])
      const tipArgs = { win: windowName(first.key), remaining: String(Math.round(typeof first.remainingPct === 'number' ? first.remainingPct : 0)), reset: firstResetIn }
      const title = stale
        ? t('quotaTipStale')
        : firstResetIn === ''
          ? t('quotaTipNoReset', tipArgs)
          : t('quotaTip', tipArgs)
      // Hover ≥1s forces a refresh (the store rate-limits to one per route
      // per minute), so a glance never fires a request but a deliberate
      // pause does. The timer lives in a ref so a re-render cannot orphan
      // it past onMouseLeave.
      return h('span', {
        className: 'dsh-orc-quota',
        'data-level': quotaLevelOf(windows),
        'data-stale': stale ? '1' : '0',
        title,
        onMouseEnter: () => {
          if (store === null) return
          clearHoverTimer()
          hoverTimerRef.current = setTimeout(() => { void store.refresh(provider, { force: true }) }, QUOTA_HOVER_DELAY_MS)
        },
        onMouseLeave: clearHoverTimer,
      },
      dockGaugeIcon(worstPct ?? 0),
      h('span', { className: 'dsh-orc-quotaText' }, quota.text ?? formatQuota(windows)))
    }

    /** Whole-session single-line status dock rendered above the composer. */
    /** Normalize `raw.phaseLog` and merge the live `raw.activeCard` (deduped by `openSeq`). */
    function phaseLogOf(raw) {
      const src = raw !== null && typeof raw === 'object' ? raw : {}
      const out = []
      const seen = new Set()
      if (Array.isArray(src.phaseLog)) {
        for (const item of src.phaseLog) {
          if (!item || typeof item !== 'object') continue
          if (item.role !== 'planner' && item.role !== 'executor') continue
          const openSeq = Number.isInteger(item.openSeq) ? item.openSeq : out.length
          const replies = Array.isArray(item.replies)
            ? item.replies.filter(r => r && typeof r.text === 'string' && r.text !== '').map(normalizeReplyEntry)
            : []
          const thoughts = Array.isArray(item.thoughts)
            ? item.thoughts.filter(r => r && typeof r.text === 'string' && r.text !== '').map(normalizeReplyEntry)
            : []
          const entry = {
            openSeq,
            role: item.role,
            openReason: typeof item.openReason === 'string' ? item.openReason : '',
            closedReason: typeof item.closedReason === 'string' ? item.closedReason : '',
            reviewRound: Number.isInteger(item.reviewRound) ? item.reviewRound : 0,
            startedAt: typeof item.startedAt === 'number' ? item.startedAt : 0,
            closedAt: typeof item.closedAt === 'number' ? item.closedAt : 0,
            model: item.model && typeof item.model === 'object' ? item.model : null,
            phase: item.phase && typeof item.phase === 'object' ? normalizeActivity(item.phase) : null,
            phaseSteps: Number.isInteger(item.phaseSteps) ? item.phaseSteps : null,
            replies,
            thoughts,
            summary: typeof item.summary === 'string' && item.summary.trim() !== '' ? item.summary.trim() : '',
            live: false,
          }
          seen.add(openSeq)
          out.push(entry)
        }
      }
      const liveCard = cardOf(src.activeCard)
      if (liveCard !== null && (liveCard.openSeq === null || !seen.has(liveCard.openSeq))) {
        out.push({
          openSeq: liveCard.openSeq !== null ? liveCard.openSeq : -1,
          role: liveCard.role,
          openReason: typeof src.reason === 'string' ? src.reason : '',
          closedReason: '',
          reviewRound: Number.isInteger(src.reviewRound) ? src.reviewRound : 0,
          startedAt: typeof liveCard.startedAt === 'number' ? liveCard.startedAt : 0,
          closedAt: 0,
          model: src.selection && typeof src.selection === 'object' ? src.selection : null,
          phase: src.phase && typeof src.phase === 'object' ? normalizeActivity(src.phase) : null,
          phaseSteps: Number.isInteger(src.executorSteps) ? src.executorSteps : null,
          replies: liveCard.replies,
          thoughts: liveCard.thoughts,
          summary: '',
          live: true,
        })
      }
      return out
    }

    /** Total reply + reasoning-round count across completed phases and the live phase card. */
    function inspectorReplyCountOf(raw) {
      let total = 0
      for (const entry of phaseLogOf(raw)) {
        total += entry.replies.length + entry.thoughts.length
      }
      return total
    }

    /** Slide-over 3-tab Inspector drawer (`plan` / `replies` / `activity`). */
    function OrchestratorInspector(props) {
      const t = typeof props.t === 'function' ? props.t : (key) => key
      const raw = props.raw && typeof props.raw === 'object' ? props.raw : {}
      const tab = props.tab === 'plan' || props.tab === 'activity' ? props.tab : 'replies'
      const onTab = typeof props.onTab === 'function' ? props.onTab : () => {}
      const onClose = typeof props.onClose === 'function' ? props.onClose : () => {}
      const [roleFilter, setRoleFilter] = useState('all')
      const [expandMode, setExpandMode] = useState('latest') // 'latest' | 'all' | 'none'
      const [openOverrides, setOpenOverrides] = useState({})
      useEffect(() => {
        if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return undefined
        const onKey = (ev) => { if (ev && ev.key === 'Escape') onClose() }
        document.addEventListener('keydown', onKey)
        return () => { document.removeEventListener('keydown', onKey) }
      }, [onClose])

      const allEntries = phaseLogOf(raw).filter(entry => (
        entry.live
        || entry.replies.length > 0
        || entry.thoughts.length > 0
        || entry.summary !== ''
        || (entry.phase !== null && (entry.phase.toolCalls > 0 || entry.phase.reasoningBlocks > 0))
      ))
      const totalItems = allEntries.reduce((sum, entry) => sum + entry.replies.length + entry.thoughts.length, 0)
      const todos = sessionTodosOf(raw)
      const planText = typeof raw.plan === 'string' ? raw.plan.trim() : ''
      const notesText = typeof raw.notes === 'string' ? raw.notes.trim() : ''
      const sessionAct = sessionActivityOf(raw)
      const filtered = allEntries
        .filter(entry => roleFilter === 'all' || entry.role === roleFilter)
        .slice()
        .reverse()

      let bodyNode = null
      if (tab === 'plan') {
        bodyNode = h('div', { className: 'dsh-orc-drawerBody' },
          h('div', { className: 'dsh-orc-phaseGroup' },
            h('div', { className: 'dsh-orc-phaseGroupHead' },
              h('span', null, t('plan')),
              raw.planTruncated === true ? h('span', { className: 'dsh-orc-phaseGroupMeta' }, t('truncated')) : null),
            h('div', { className: 'dsh-orc-phaseGroupBody' },
              planText !== ''
                ? h(CardMarkdown, { text: planText, variant: 'compact', t })
                : h('div', { className: 'dsh-orc-phaseEmpty' }, t('emptyPlan')))),
          notesText !== ''
            ? h('div', { className: 'dsh-orc-phaseGroup' },
              h('div', { className: 'dsh-orc-phaseGroupHead' }, h('span', null, t('notes'))),
              h('div', { className: 'dsh-orc-phaseGroupBody' },
                h(CardMarkdown, { text: notesText, variant: 'compact', t })))
            : null,
          todos.length > 0
            ? h('div', { className: 'dsh-orc-phaseGroup' },
              h('div', { className: 'dsh-orc-phaseGroupHead' },
                h('span', null, t('cardTodoTitle')),
                h('span', { className: 'dsh-orc-phaseGroupMeta' },
                  t('cardTodoProgress', { done: String(todos.filter(x => x.status === 'completed').length), total: String(todos.length) }))),
              h('div', { className: 'dsh-orc-phaseGroupBody' },
                ...todos.map(item => h('div', { key: `it-${item.no}`, className: 'dsh-orc-todoItem', 'data-state': item.status === 'completed' ? 'done' : item.status === 'in_progress' ? 'live' : 'pending' },
                  h('span', { className: 'dsh-orc-todoMark' }, todoMarkSvg(item.status)),
                  h('span', { className: 'dsh-orc-todoNo' }, `${item.no}.`),
                  h('span', { className: 'dsh-orc-todoText' }, item.text)))))
            : null)
      } else if (tab === 'activity') {
        const history = Array.isArray(raw.history) ? raw.history : []
        bodyNode = h('div', { className: 'dsh-orc-drawerBody' },
          h('div', { className: 'dsh-orc-phaseGroup' },
            h('div', { className: 'dsh-orc-phaseGroupHead' },
              h('span', null, t('activityTitle')),
              h('span', { className: 'dsh-orc-phaseGroupMeta' }, t('switches', { count: String(Number.isInteger(raw.switches) ? raw.switches : 0) }))),
            h('div', { className: 'dsh-orc-phaseGroupBody' },
              h('div', { className: 'dsh-orc-cardMetrics' },
                t('activityTotal', {
                  commands: String(sessionAct.toolCalls),
                  failures: String(sessionAct.toolFailures),
                  blocks: String(sessionAct.reasoningBlocks),
                })))),
          history.length > 0
            ? h('div', { className: 'dsh-orc-drawerList' },
              ...history.map((item, idx) => {
                const roleName = item.role === 'executor' ? t('badgeExecutor') : item.role === 'planner' ? t('badgePlanner') : t('reasonOff')
                const reasonKey = REASON_KEYS[item.reason]
                return h('div', { key: `h-${idx}`, className: 'dsh-orc-tlRow' },
                  h('span', { className: 'dsh-orc-tlTime' }, clockOf(item.at)),
                  h('span', { className: 'dsh-orc-badge', 'data-role': item.role || 'final' }, roleName),
                  h('span', null, reasonKey ? t(reasonKey) : String(item.reason || '')))
              }))
            : h('div', { className: 'dsh-orc-phaseEmpty' }, t('emptyTimeline')))
      } else {
        const isAllExpanded = expandMode === 'all'
        const isItemOpen = (itemKey, isNewestPhase) => {
          if (Object.prototype.hasOwnProperty.call(openOverrides, itemKey)) return openOverrides[itemKey] === true
          if (expandMode === 'all') return true
          if (expandMode === 'none') return false
          return isNewestPhase
        }
        const toggleItem = (itemKey, isNewestPhase) => {
          const next = !isItemOpen(itemKey, isNewestPhase)
          setOpenOverrides(prev => ({ ...prev, [itemKey]: next }))
        }
        bodyNode = h('div', { className: 'dsh-orc-drawerBody' },
          h('div', { className: 'dsh-orc-drawerFilters' },
            ...[['all', 'inspectorFilterAll'], ['planner', 'inspectorFilterPlanner'], ['executor', 'inspectorFilterExecutor']].map(([val, key]) =>
              h('button', {
                key: val,
                type: 'button',
                className: 'dsh-orc-drawerPill',
                'data-filter': val,
                'data-active': roleFilter === val ? '1' : '0',
                onClick: () => setRoleFilter(val),
              }, t(key))),
            h('button', {
              type: 'button',
              className: 'dsh-orc-drawerPill',
              'data-action': 'toggle-expand-all',
              style: { marginLeft: 'auto' },
              onClick: () => {
                setOpenOverrides({})
                setExpandMode(isAllExpanded ? 'none' : 'all')
              },
            }, t(isAllExpanded ? 'inspectorCollapseAll' : 'inspectorExpandAll'))),
          filtered.length === 0
            ? h('div', { className: 'dsh-orc-phaseEmpty' }, t('inspectorEmptyReplies'))
            : h('div', { className: 'dsh-orc-drawerList' },
              ...filtered.map((entry, phaseIndex) => {
                const isNewestPhase = phaseIndex === 0
                const roleBadge = entry.role === 'executor' ? t('badgeExecutor') : t('badgePlanner')
                const roundTag = entry.reviewRound > 0 || entry.role === 'executor' ? ` · ${t('reviewRound', { round: String(entry.reviewRound) })}` : ''
                const timeText = clockOf(entry.closedAt > 0 ? entry.closedAt : entry.startedAt)
                const phaseLabel = entry.live ? t('inspectorLiveTag') : (REASON_KEYS[entry.closedReason] ? t(REASON_KEYS[entry.closedReason]) : '')
                const showSummary = entry.summary !== ''
                  && !(entry.replies.length > 0 && sameReplyPreview(entry.summary, entry.replies[entry.replies.length - 1].text))
                let replySeq = 0
                let thoughtSeq = 0
                const mergedItems = [
                  ...entry.replies.map(r => ({ kind: 'reply', seq: r.seq, text: r.text, time: r.time, round: r.round })),
                  ...entry.thoughts.map(th => ({ kind: 'thought', seq: th.seq, text: th.text, time: th.time, round: th.round })),
                ].sort((a, b) => a.seq - b.seq).map((item) => {
                  if (item.kind === 'reply') {
                    replySeq += 1
                    const tag = entry.role === 'executor' ? `${t('internalReportLabel')} #${replySeq}` : `${t('replyLabel')} #${replySeq}`
                    return { ...item, tag, key: `r-${entry.openSeq}-${item.seq}` }
                  }
                  thoughtSeq += 1
                  return { ...item, tag: `${t('thoughtLabel')} #${thoughtSeq}`, key: `t-${entry.openSeq}-${item.seq}` }
                })
                if (showSummary) {
                  mergedItems.push({ kind: 'summary', seq: Number.MAX_SAFE_INTEGER, text: entry.summary, tag: t('inspectorFinalSummary'), key: `s-${entry.openSeq}` })
                }
                return h('div', { key: `pg-${entry.openSeq}`, className: 'dsh-orc-phaseGroup', 'data-role': entry.role },
                  h('div', { className: 'dsh-orc-phaseGroupHead' },
                    h('span', { className: 'dsh-orc-badge', 'data-role': entry.role }, roleBadge),
                    h('span', null, `${phaseLabel}${roundTag}`),
                    h('span', { className: 'dsh-orc-phaseGroupMeta' }, timeText)),
                  h('div', { className: 'dsh-orc-phaseGroupBody' },
                    mergedItems.length === 0
                      ? h('div', { className: 'dsh-orc-phaseEmpty' }, t('inspectorPhaseNoReplies'))
                      : null,
                    ...mergedItems.map((item) => {
                      const open = isItemOpen(item.key, isNewestPhase)
                      const preview = stripMarkdownLine(item.text) || item.text.trim()
                      return h('div', { key: item.key, className: 'dsh-orc-reply', 'data-kind': item.kind, 'data-open': open ? '1' : '0' },
                        h('button', {
                          type: 'button',
                          className: 'dsh-orc-replyBtn',
                          'aria-expanded': open ? 'true' : 'false',
                          onClick: () => toggleItem(item.key, isNewestPhase),
                        },
                        h('span', { className: 'dsh-orc-replyChev', 'aria-hidden': 'true' },
                          h('svg', { width: 11, height: 11, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round' },
                            h('path', { d: 'm9 18 6-6-6-6' }))),
                        ...replyMetaNodes(item, t),
                        h('span', { className: 'dsh-orc-replyTag' }, item.tag),
                        open ? null : h('span', { className: 'dsh-orc-replyPreview' }, preview),
                        h('span', { className: 'dsh-orc-replyHint' }, t(open ? 'replyCollapse' : 'replyExpand'))),
                        open
                          ? h('div', { className: 'dsh-orc-replyBody' },
                            item.kind === 'thought'
                              ? h('div', { className: 'dsh-orc-thoughtItemText' }, item.text)
                              : h(CardMarkdown, { text: item.text, variant: 'compact', t }))
                          : null)
                    }),
                    entry.phase !== null ? renderCardMetrics(entry.phase, entry.phaseSteps, entry.role === 'executor', t, 'dsh-orc-cardMetrics') : null))
              })))
      }

      return h('div', { className: 'dsh-orc-drawerRoot', 'data-orchestrator-inspector': '' },
        h('div', { className: 'dsh-orc-drawerBackdrop', onClick: onClose }),
        h('aside', {
          className: 'dsh-orc-drawer',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': t('inspectorTitle'),
        },
        h('div', { className: 'dsh-orc-drawerHead' },
          h('h3', { className: 'dsh-orc-drawerTitle' }, t('inspectorTitle')),
          h('button', { type: 'button', className: 'dsh-orc-drawerClose', 'data-action': 'close', onClick: onClose }, t('inspectorClose'))),
        h('div', { className: 'dsh-orc-drawerTabs', role: 'tablist' },
          ...[['plan', t('inspectorTabPlan')], ['replies', `${t('inspectorTabReplies')} (${totalItems})`], ['activity', t('inspectorTabActivity')]].map(([id, label]) =>
            h('button', {
              key: id,
              type: 'button',
              role: 'tab',
              className: 'dsh-orc-drawerTab',
              'data-tab': id,
              'aria-selected': tab === id ? 'true' : 'false',
              onClick: () => onTab(id),
            }, label))),
        bodyNode))
    }

    function OrchestratorDock(props) {
      ensureDockCss()
      const t = (typeof props.t === 'function' ? props.t : (key) => key)
      const raw = typeof props.useProjection === 'function' ? props.useProjection('orchestrator') : undefined
      const hasSessionHook = typeof props.useSession === 'function'
      const sessionRunning = hasSessionHook ? props.useSession(s => Boolean(s && s.running)) : undefined
      const hookedSessionId = hasSessionHook
        ? props.useSession(s => (s && typeof s.sessionId === 'string' ? s.sessionId : undefined))
        : undefined
      const cardSessionId = typeof props.sessionId === 'string' && props.sessionId !== '' ? props.sessionId : hookedSessionId
      // The global quota switch, fail-closed: until the live config form is
      // ready and says `quotaEnabled: true`, no chip renders and the store
      // (gated by the same snapshot) sends nothing. The subscription below
      // re-renders the dock when the switch flips, even while idle.
      //
      // Hooks stay above every early return: the dock instance survives
      // role flips (`/orchestrator on|off` folds the projection to role
      // null), and a hook count change across renders crashes real React.
      // The form wrapper is keyed by identity, not cached once: the host
      // replaces the configForms entry on service remounts, and a stale
      // wrapper would freeze the switch while the store gate reads the new
      // one — the two would disagree.
      const form = pluginCtx === null ? undefined : panelFormOf(pluginCtx)
      const cachedFormRef = useRef({ form: null, wrapped: null })
      if (form !== undefined && cachedFormRef.current.form !== form) {
        cachedFormRef.current = { form, wrapped: form }
      }
      const stableForm = cachedFormRef.current.wrapped
      const [formState, forceDockTick] = useState(() => (stableForm && typeof stableForm.getSnapshot === 'function' ? stableForm.getSnapshot() : undefined))
      useEffect(() => {
        if (!stableForm || typeof stableForm.subscribe !== 'function') return undefined
        return stableForm.subscribe(() => { forceDockTick(stableForm.getSnapshot()) })
      }, [stableForm])
      // Model display names come from the live catalog (same store the picker
      // uses), not from the frozen role record. Subscribing here makes the chip
      // name refresh when the catalog loads or the route list changes; the
      // underlying id in `raw.selection` stays untouched.
      const [catalog, setCatalog] = useState(() => (catalogStore !== null ? catalogStore.snapshot() : { status: 'idle', groups: [], default: null, error: null }))
      useEffect(() => (catalogStore === null
        ? undefined
        : catalogStore.subscribe(() => { setCatalog(catalogStore.snapshot()) })), [])
      const [inspector, setInspector] = useState(() => inspectorStore.snapshot())
      useEffect(() => inspectorStore.subscribe(() => { setInspector(inspectorStore.snapshot()) }), [])
      const quotaEnabled = (() => {
        try {
          const snapshot = formState
          if (!snapshot || snapshot.status !== 'ready') return false
          const value = snapshot.value && typeof snapshot.value === 'object' ? snapshot.value.quotaEnabled : undefined
          return value === true
        } catch (_formFailure) {
          return false
        }
      })()
      // Role switch (planner↔executor, on/off): force a quota refresh for
      // the route the new role runs on, even when the provider is unchanged
      // (a key/plan may have been edited meanwhile). Reads the raw
      // projection fields so the effect sits above the early return, and
      // the provider comes from the same render as the role. `mounted`
      // keeps the first render from firing, so off→on (null→planner) still
      // counts as a switch.
      const rawRole = raw === undefined || raw === null || raw.role === undefined ? null : (raw.role === 'executor' ? 'executor' : raw.role === 'planner' ? 'planner' : null)
      const rawProvider = raw && raw.selection && typeof raw.selection.provider === 'string' ? raw.selection.provider : ''
      const mountedRoleRef = useRef({ mounted: false, role: null })
      useEffect(() => {
        const prev = mountedRoleRef.current
        mountedRoleRef.current = { mounted: true, role: rawRole }
        if (!prev.mounted || rawRole === null || rawRole === prev.role) return
        if (quotaStore !== null && rawProvider !== '') void quotaStore.refresh(rawProvider, { force: true })
      }, [rawRole, rawProvider])
      if (!raw || raw.role === null || raw.role === undefined) return null

      const role = raw.role === 'executor' ? 'executor' : 'planner'
      const isRunning = hasSessionHook ? Boolean(sessionRunning) : raw.running === true
      const isDoneIdle = !isRunning && raw.reason === 'done'
      const todos = sessionTodosOf(raw)
      const taskBadge = dockTaskBadgeOf(raw, todos, isRunning, t)
      const sessionAct = sessionActivityOf(raw)
      const totalSteps = Number.isInteger(raw.sessionSteps) && raw.sessionSteps >= 0
        ? raw.sessionSteps
        : (Number.isInteger(raw.turnSteps) && raw.turnSteps >= 0
          ? raw.turnSteps
          : (Number.isInteger(raw.executorSteps) && raw.executorSteps >= 0 ? raw.executorSteps : 0))
      const { model, effort } = selectionPartsOf(raw.selection)
      const thinkText = effort !== '' ? effort : t('dockThinkDefault')
      const providerOfSelection = raw.selection && typeof raw.selection.provider === 'string' ? raw.selection.provider : ''
      const displayName = displayNameOf(catalog && catalog.groups, providerOfSelection, model)
      const chipLabel = displayName === '' ? model : displayName + (effort === '' ? '' : ` · ${effort}`)
      const routeLabel = model === '' ? '' : (providerOfSelection === '' ? model : `${providerOfSelection}/${model}`)

      const runIndicator = isRunning
        ? h('span', { className: 'dsh-orc-spinner', 'aria-hidden': 'true' },
          h('svg', { width: 11, height: 11, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.5, strokeLinecap: 'round' },
            h('path', { d: 'M21 12a9 9 0 1 1-6.219-8.56' })))
        : isDoneIdle
          ? h('span', { className: 'dsh-orc-ico', 'aria-hidden': 'true' },
            h('svg', { width: 11, height: 11, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.5, strokeLinecap: 'round', strokeLinejoin: 'round' },
              h('path', { d: 'M20 6 9 17l-5-5' })))
          : h('span', { className: 'dsh-orc-runDot', 'aria-hidden': 'true' })

      const runLabel = isRunning ? t('dockRunning') : isDoneIdle ? t('dockDone') : t('dockIdle')
      const replyCount = inspectorReplyCountOf(raw)
      const inspectBtnLabel = replyCount > 0
        ? t('dockInspectCount', { count: String(replyCount) })
        : t('dockInspect')

      return h('div', { className: 'dsh-orc-dock', 'data-orchestrator-dock': '' },
        h('div', {
          role: 'status',
          className: 'dsh-orc-bar',
          'data-running': isRunning ? '1' : '0',
          'data-role': role,
          'aria-label': t('dockTitle'),
        },
        h('span', { className: 'dsh-orc-brand' },
          h('span', { className: 'dsh-orc-glyph' }, dockIcon('orchestrator', 12)),
          h('span', { className: 'dsh-orc-title' }, t('dockTitle'))),
        h('span', { className: 'dsh-orc-chip', 'data-role': role },
          dockIcon(role === 'executor' ? 'executor' : 'plan'),
          t(role === 'executor' ? 'dockRoleExecutor' : 'dockRolePlan')),
        h('span', {
          className: 'dsh-orc-run',
          'data-running': isRunning ? '1' : '0',
          'data-done': isDoneIdle ? '1' : '0',
        }, runIndicator, runLabel),
        h('span', { className: 'dsh-orc-task', 'data-state': taskBadge.state },
          dockIcon(taskBadge.kind === 'tasks' ? 'tasks' : 'planState'),
          taskBadge.text),
        h('span', {
          className: 'dsh-orc-metric',
          'data-metric': 'tools',
          ...(sessionAct.toolFailures > 0 ? { 'data-warn': '1' } : {}),
        }, dockIcon('tools'), t('dockTotalTools', { count: String(sessionAct.toolCalls) })),
        h('span', { className: 'dsh-orc-metric', 'data-metric': 'steps' },
          dockIcon('steps'), t('dockTotalSteps', { steps: String(totalSteps) })),
        h('span', { className: 'dsh-orc-right' },
          h('span', {
            className: 'dsh-orc-modelWrap',
            ...(model !== '' ? { tabIndex: 0, title: routeLabel } : {}),
          },
          dockIcon('model'),
          h('span', { className: 'dsh-orc-model' }, model !== '' ? chipLabel : t('notConfigured')),
          model !== '' ? h('span', { className: 'dsh-orc-modelTip', role: 'tooltip' }, routeLabel) : null),
          h('span', { className: 'dsh-orc-think', 'data-level': effort !== '' ? effort : 'default' },
            dockIcon('think', 10),
            thinkText),
          // Quota chip for the current role's provider. `quotaEnabled === false`
          // suppresses both the chip and every outbound usage request. The
          // `key` remounts the chip on provider switches so its state never
          // carries the previous provider's quota.
          quotaEnabled === true && providerOfSelection !== ''
            ? h(QuotaChip, { key: providerOfSelection, t, provider: providerOfSelection })
            : null,
          h('button', {
            type: 'button',
            className: 'dsh-orc-inspectBtn',
            'data-action': 'inspect',
            'aria-expanded': inspector.open ? 'true' : 'false',
            onClick: () => { if (inspector.open) inspectorStore.close(); else inspectorStore.open('replies') },
          }, inspectBtnLabel))),
        inspector.open
          ? (() => {
            const drawerEl = h(OrchestratorInspector, {
              raw,
              t,
              catalog,
              tab: inspector.tab,
              onTab: (next) => inspectorStore.setTab(next),
              onClose: () => inspectorStore.close(),
            })
            return createPortal !== null && typeof document !== 'undefined' && document.body
              ? createPortal(drawerEl, document.body)
              : drawerEl
          })()
          : null)
    }

    // ---------------------------------------------------------------- model-menu toggle

    /**
     * The Host mirror of this entry's writable config, wrapped: the sidebar
     * panel and the model-menu toggle both read the same `configForms` entry
     * the Plugins row page is handed. Module-level because the toggle renders
     * outside `apply`'s scope; `pluginCtx` carries the context in.
     */
    function rawPanelFormOf(ctx) {
      const forms = typeof ctx.get === 'function' ? ctx.get('configForms') : undefined
      return forms && typeof forms.get === 'function' ? forms.get(ENTRY_ID) : undefined
    }

    function panelFormOf(ctx) {
      const form = rawPanelFormOf(ctx)
      if (!form) return undefined
      return {
        getSnapshot: () => form.getSnapshot(),
        subscribe: (listener) => form.subscribe(listener),
        mutate: (ops, revision) => form.mutate(ops, revision),
      }
    }

    /** Fail-open sidebar visibility read: visible unless config is ready with `showInSidebar === false`. */
    function sidebarVisibleFromForm(form) {
      if (!form || typeof form.getSnapshot !== 'function') return true
      try {
        const snapshot = form.getSnapshot()
        if (!snapshot || snapshot.status !== 'ready') return true
        return snapshot.value?.showInSidebar !== false
      } catch (_formFailure) {
        return true
      }
    }

    /**
     * Suppress or allow `@deepseek-ai/dsh-timeline`'s first-tree right-sidebar
     * auto-open strictly for Orchestrator sessions.
     *
     * dsh-timeline observes `session.projections.faceOf('timeline')` and calls
     * `sidebar.openTabIn(sessionId, 'timeline')` (2 args, `options === undefined`)
     * when `trees.length` transitions `0 -> >0` (or after `timeline-experimental`
     * leaves `status === 'loading'` while `firstTreePending` is set) on wide
     * viewports. Mirroring that state machine plus wrapping `sidebar.openTabIn`
     * handles both subscriber orders without affecting manual opens or
     * non-orchestrator sessions.
     */
    function installTimelineSidebarAutoOpenGuard(deps) {
      const {
        sidebar,
        sessions,
        getOrchestratorForm,
        getTimelineForm,
        getCatalogDefault,
        matchMediaFn,
      } = deps || {}
      if (!sidebar || typeof sidebar.openTabIn !== 'function' || !sessions || typeof sessions.binding !== 'function') {
        return { dispose: () => {}, resync: () => {} }
      }

      const hasTreesNow = (source) => {
        try {
          const view = source && typeof source.getSnapshot === 'function' ? source.getSnapshot() : undefined
          return Boolean(view && typeof view === 'object' && Array.isArray(view.trees) && view.trees.length > 0)
        } catch {
          return false
        }
      }

      const isOrchestratorSession = (sessionId) => {
        try {
          const binding = sessions.binding(sessionId)
          const projections = binding && binding.session ? binding.session.projections : undefined
          if (!projections || typeof projections.faceOf !== 'function') return false
          const orc = projections.faceOf('orchestrator')?.getSnapshot?.()
          if (orc && typeof orc === 'object' && orc.role !== null && orc.role !== undefined) return true
          const sel = projections.faceOf('modelSelection')?.getSnapshot?.()
          const fallbackDefault = typeof getCatalogDefault === 'function' ? getCatalogDefault() : null
          const effective = (sel && typeof sel === 'object' && sel.next) ? sel.next : fallbackDefault
          return Boolean(effective && effective.provider === VIRTUAL)
        } catch {
          return false
        }
      }

      const timelineAutoOpenEnabled = () => {
        try {
          const form = typeof getOrchestratorForm === 'function' ? getOrchestratorForm() : undefined
          const snap = form && typeof form.getSnapshot === 'function' ? form.getSnapshot() : undefined
          return Boolean(snap && snap.status === 'ready' && timelineAutoOpenSidebarOf(snap.value))
        } catch {
          return false
        }
      }

      const isTimelineSettingsLoading = () => {
        try {
          const form = typeof getTimelineForm === 'function' ? getTimelineForm() : undefined
          const snap = form && typeof form.getSnapshot === 'function' ? form.getSnapshot() : undefined
          return Boolean(snap && snap.status === 'loading')
        } catch {
          return false
        }
      }

      const isTimelineSidebarOpen = (sessionId) => {
        try {
          return (
            sidebar.mounted?.getSnapshot?.() === sessionId
            && typeof sidebar.isExpanded === 'function'
            && sidebar.isExpanded()
            && sidebar.active?.()?.kind === 'timeline'
          )
        } catch {
          return false
        }
      }

      const isWideViewport = () => {
        try {
          const mm = typeof matchMediaFn === 'function'
            ? matchMediaFn
            : (typeof window !== 'undefined' && typeof window.matchMedia === 'function'
              ? window.matchMedia.bind(window)
              : null)
          if (typeof mm !== 'function') return false
          const res = mm(SIDEBAR_AUTO_OPEN_QUERY)
          return Boolean(res && res.matches)
        } catch {
          return false
        }
      }

      let disposed = false
      let currentSessionId = undefined
      let currentTimelineSource = undefined
      let seenHasTree = undefined
      let firstTreePending = false
      let suppressBurstSessionId = null
      let suppressBurstToken = 0
      let bypassDepth = 0
      let stopTree = null
      let subscribedTlForm = null
      let stopTlSettings = null
      let stopSession = null

      const hadOwnOpenTabIn = Object.prototype.hasOwnProperty.call(sidebar, 'openTabIn')
      const originalOpenTabIn = sidebar.openTabIn

      const isAutoOpenTransitionNow = (sessionId) => {
        if (suppressBurstSessionId === sessionId) return true
        const nowHasTree = hasTreesNow(currentTimelineSource)
        if (seenHasTree === false && nowHasTree) return true
        if (firstTreePending && !isTimelineSettingsLoading() && nowHasTree) return true
        return false
      }

      const wrappedOpenTabIn = function (sessionId, kind, options) {
        if (
          bypassDepth === 0
          && kind === 'timeline'
          && options === undefined
          && sessionId === currentSessionId
          && !timelineAutoOpenEnabled()
          && isOrchestratorSession(sessionId)
          && isAutoOpenTransitionNow(sessionId)
        ) {
          suppressBurstSessionId = null
          if (seenHasTree === false && hasTreesNow(currentTimelineSource)) seenHasTree = true
          firstTreePending = false
          return undefined
        }
        return originalOpenTabIn.call(this, sessionId, kind, options)
      }

      sidebar.openTabIn = wrappedOpenTabIn

      const unsubscribeProjection = () => {
        if (typeof stopTree === 'function') {
          try { stopTree() } catch { /* ignore */ }
        }
        stopTree = null
        if (typeof stopTlSettings === 'function') {
          try { stopTlSettings() } catch { /* ignore */ }
        }
        stopTlSettings = null
        subscribedTlForm = null
      }

      const observeTree = () => {
        if (disposed || currentSessionId === undefined || currentTimelineSource === undefined) return
        const sessionId = currentSessionId
        let view
        try {
          view = currentTimelineSource.getSnapshot?.()
        } catch {
          return
        }
        if (typeof view !== 'object' || view === null || !('trees' in view) || !Array.isArray(view.trees)) return
        if (seenHasTree !== true) {
          firstTreePending = seenHasTree === false && view.trees.length > 0
          seenHasTree = view.trees.length > 0
        }
        if (!firstTreePending) return
        if (isTimelineSettingsLoading()) return
        firstTreePending = false
        if (view.trees.length === 0 || !isOrchestratorSession(sessionId)) return

        if (!timelineAutoOpenEnabled()) {
          suppressBurstSessionId = sessionId
          const token = ++suppressBurstToken
          queueMicrotask(() => {
            if (suppressBurstToken === token) suppressBurstSessionId = null
          })
          return
        }

        queueMicrotask(() => {
          if (
            disposed
            || currentSessionId !== sessionId
            || !timelineAutoOpenEnabled()
            || !isOrchestratorSession(sessionId)
            || !hasTreesNow(currentTimelineSource)
            || isTimelineSidebarOpen(sessionId)
            || !isWideViewport()
          ) {
            return
          }
          bypassDepth += 1
          try {
            originalOpenTabIn.call(sidebar, sessionId, 'timeline')
          } finally {
            bypassDepth -= 1
          }
        })
      }

      const ensureTimelineFormSubscription = () => {
        if (disposed || currentSessionId === undefined || currentTimelineSource === undefined) return
        let tlForm
        try {
          tlForm = typeof getTimelineForm === 'function' ? getTimelineForm() : undefined
        } catch {
          tlForm = undefined
        }
        if (!tlForm || typeof tlForm.subscribe !== 'function' || tlForm === subscribedTlForm) return
        if (typeof stopTlSettings === 'function') {
          try { stopTlSettings() } catch { /* ignore */ }
        }
        subscribedTlForm = tlForm
        stopTlSettings = tlForm.subscribe(observeTree)
      }

      const observeSession = () => {
        unsubscribeProjection()
        seenHasTree = undefined
        firstTreePending = false
        suppressBurstSessionId = null
        currentSessionId = undefined
        currentTimelineSource = undefined
        if (disposed) return

        const sessionId = sidebar.mounted?.getSnapshot?.()
        let source
        try {
          source = sessionId === undefined ? undefined : sessions.binding(sessionId)?.session?.projections?.faceOf?.('timeline')
        } catch {
          source = undefined
        }
        if (sessionId === undefined || source === undefined) return

        currentSessionId = sessionId
        currentTimelineSource = source
        if (typeof source.subscribe === 'function') {
          stopTree = source.subscribe(observeTree)
        }
        ensureTimelineFormSubscription()
        observeTree()
      }

      if (sidebar.mounted && typeof sidebar.mounted.subscribe === 'function') {
        stopSession = sidebar.mounted.subscribe(observeSession)
      }
      observeSession()

      const resync = () => {
        if (disposed) return
        ensureTimelineFormSubscription()
        observeTree()
      }

      const dispose = () => {
        if (disposed) return
        disposed = true
        if (typeof stopSession === 'function') {
          try { stopSession() } catch { /* ignore */ }
        }
        stopSession = null
        unsubscribeProjection()
        suppressBurstSessionId = null
        if (sidebar.openTabIn === wrappedOpenTabIn) {
          if (hadOwnOpenTabIn) sidebar.openTabIn = originalOpenTabIn
          else delete sidebar.openTabIn
        }
      }

      return { dispose, resync }
    }

    /**
     * The route an uncheck hands back: the selection the loop replaced when it
     * took over, or the configured planner route when there is none (older
     * logs, or the loop never replaced a real route). Same shape either way;
     * an empty effort drops the `reasoningEffort` key.
     */
    function toggleTargetOf(orc, plannerRoute) {
      const shape = (route) => {
        const provider = route && typeof route.provider === 'string' ? route.provider : ''
        const model = route && typeof route.model === 'string' ? route.model : ''
        if (provider === '' || provider === VIRTUAL || model === '') return undefined
        const effort = route && typeof route.reasoningEffort === 'string' ? route.reasoningEffort : ''
        return { provider, model, ...(effort === '' ? {} : { reasoningEffort: effort }) }
      }
      const restore = orc && typeof orc === 'object' ? orc.restore : undefined
      return (restore !== null && typeof restore === 'object' && shape(restore) !== undefined)
        ? shape(restore)
        : shape(plannerRoute)
    }

    /** Ready combinations, default first, as the model-menu selector options. */
    function comboOptionsOf(values, catalog) {
      const normalized = normalize(values)
      const options = []
      if (routeReady(normalized.planner) && routeReady(normalized.executor) && !sameRoute(normalized.planner, normalized.executor)) {
        options.push({ name: 'orchestrator', model: 'orchestrator' })
      }
      for (const [name, combo] of Object.entries(normalized.combos)) {
        if (name === 'orchestrator' || !COMBO_NAME_RE.test(name)) continue
        // The host refuses to activate when both roles collapse to one route.
        if (routeReady(combo.planner) && routeReady(combo.executor) && !sameRoute(combo.planner, combo.executor)) {
          options.push({ name, model: `orchestrator-${name}` })
        }
      }
      return options
    }

    /** One model-menu row: the label + hint and the loop switch (or a fallback button). */
    function OrchestratorToggle(props) {
      ensureToggleCss()
      const t = typeof props.t === 'function' ? props.t : (key) => key
      const hasSessionHook = typeof props.useSession === 'function'
      const session = hasSessionHook ? props.useSession(s => s) : undefined
      const hookedSessionId = hasSessionHook
        ? props.useSession(s => (s && typeof s.sessionId === 'string'
          ? s.sessionId
          : (s && typeof s.id === 'string' ? s.id : undefined)))
        : undefined
      const sessionId = typeof props.sessionId === 'string' && props.sessionId !== '' ? props.sessionId : hookedSessionId
      const listedChild = typeof props.useSessions === 'function'
        ? props.useSessions(state => Boolean(sessionId && state && state.byId && state.byId[sessionId] && state.byId[sessionId].origin === 'subagent'))
        : false
      const sel = typeof props.useProjection === 'function' ? props.useProjection('modelSelection') : undefined
      const orc = typeof props.useProjection === 'function' ? props.useProjection('orchestrator') : undefined
      const [catalog, setCatalog] = useState(() => (catalogStore !== null ? catalogStore.snapshot() : { status: 'idle', groups: [], default: null, error: null }))
      useEffect(() => (catalogStore === null
        ? undefined
        : catalogStore.subscribe(() => { setCatalog(catalogStore.snapshot()) })), [])
      const effectiveSelection = (sel && sel.next) ? sel.next : (catalog && catalog.default ? catalog.default : null)
      const checked = Boolean(
        (effectiveSelection && effectiveSelection.provider === VIRTUAL)
        || (orc && orc.role !== null && orc.role !== undefined),
      )
      const configForm = pluginCtx !== null ? panelFormOf(pluginCtx) : undefined
      const comboOptions = comboOptionsOf(
        configForm ? configForm.getSnapshot().value : {},
        catalog,
      )
      const selectedModel = effectiveSelection && effectiveSelection.provider === VIRTUAL
        && comboOptions.some(option => option.model === effectiveSelection.model)
        ? effectiveSelection.model
        : 'orchestrator'
      const [comboChoice, setComboChoice] = useState(selectedModel)
      // External /orchestrator on <combo> and session switches move the select
      // too; a local choice survives re-renders until that value actually changes.
      useEffect(() => { setComboChoice(selectedModel) }, [selectedModel])
      const [busy, setBusy] = useState(false)
      // Subagent sessions never see the switch: the loop is a top-level choice.
      const isSubagent = Boolean(
        listedChild
        || (session && ((session.subagent !== null && session.subagent !== undefined)
          || session.origin === 'subagent'
          || Number(session.delegationDepth) > 0)),
      )
      if (isSubagent) return null
      const locked = Boolean(props.locked)
      const remoteSession = pluginCtx !== null && pluginCtx.remote ? pluginCtx.remote.session : undefined
      const reportFailure = (msg) => {
        if (typeof props.reportFailure === 'function') props.reportFailure(msg)
        else console.warn(msg)
      }
      const applySelection = async (request) => {
        const result = await remoteSession.selectModel(request)
        if (result && typeof result === 'object' && result.ok === false) {
          const err = result.error
          const msg = err && typeof err.message === 'string' && err.message !== ''
            ? err.message
            : (err && typeof err.code === 'string' ? err.code : 'selectModel failed')
          reportFailure(t('toggle.failed', { message: msg }))
          return false
        }
        return true
      }
      const onChange = async (next) => {
        if (busy || locked) return
        setBusy(true)
        try {
          if (!remoteSession || typeof remoteSession.selectModel !== 'function') {
            reportFailure(t('toggle.failed', { message: 'selectModel unavailable' }))
            return
          }
          if (typeof sessionId !== 'string' || sessionId === '') {
            reportFailure(t('toggle.failed', { message: 'sessionId unavailable' }))
            return
          }
          if (next) {
            const model = comboChoice && comboOptions.some(option => option.model === comboChoice)
              ? comboChoice
              : 'orchestrator'
            await applySelection({ sessionId, provider: VIRTUAL, model })
            return
          }
          const form = configForm
          const plannerRoute = form ? normalize(form.getSnapshot().value).planner : { provider: '', model: '', effort: '' }
          const target = toggleTargetOf(orc, plannerRoute)
          const groups = catalog !== null && Array.isArray(catalog.groups) ? catalog.groups : []
          if (target === undefined
            || target.provider === ''
            || target.model === ''
            || modelOf(groups, target.provider, target.model) === undefined) {
            reportFailure(t('toggle.restoreMissing'))
            return
          }
          await applySelection({ sessionId, ...target })
        } catch (error) {
          reportFailure(t('toggle.failed', { message: String(error && error.message ? error.message : error) }))
        } finally {
          setBusy(false)
        }
      }
      const disabled = locked || busy
      const control = Switch !== null
        ? h(Switch, { checked, disabled, label: t('toggle.label'), onChange })
        : h('button', {
          type: 'button',
          role: 'switch',
          className: 'dsh-orc-toggleSwitch',
          'aria-checked': checked ? 'true' : 'false',
          disabled,
          onClick: () => { void onChange(!checked) },
        })
      const changeCombo = async (model) => {
        const previousChoice = comboChoice
        setComboChoice(model)
        // Roll the select back on every failure path so the control never
        // claims a combination the host did not accept.
        const fail = (message) => {
          setComboChoice(previousChoice)
          reportFailure(t('toggle.failed', { message }))
        }
        if (busy || locked) return fail('busy')
        if (!remoteSession || typeof remoteSession.selectModel !== 'function') return fail('selectModel unavailable')
        if (typeof sessionId !== 'string' || sessionId === '') return fail('sessionId unavailable')
        setBusy(true)
        try {
          const applied = await applySelection({ sessionId, provider: VIRTUAL, model })
          if (!applied) setComboChoice(previousChoice)
        } catch (error) {
          fail(String(error && error.message ? error.message : error))
        } finally { setBusy(false) }
      }
      return h('div', { className: 'dsh-orc-toggleRow', role: 'group', 'data-checked': checked ? '1' : '0' },
        h('span', { className: 'dsh-orc-toggleLabel' },
          h('span', { className: 'dsh-orc-toggleText' }, t('toggle.label')),
          h('span', { className: 'dsh-orc-toggleHint', title: t('toggle.description') }, 'ⓘ')),
        control,
        h('select', {
          className: 'dsh-orc-toggleCombo',
          'data-field': 'combo',
          'aria-label': t('comboCurrent'),
          disabled,
          value: comboChoice,
          onChange: event => { void changeCombo(event.target.value) },
        }, comboOptions.map(option => h('option', { key: option.model, value: option.model }, option.name === 'orchestrator' ? t('comboDefault') : option.name))))
    }


    function apply(ctx) {
      pluginCtx = ctx
      ctx.effect(() => ctx.locale.register(NS, dictionaries), 'dsh-orchestrator: dictionaries')

      const loadCatalog = async () => {
        const remote = ctx.remote
        if (remote && remote.models && typeof remote.models.catalog === 'function') {
          return remote.models.catalog()
        }
        if (remote && remote.session && typeof remote.session.modelCatalog === 'function') {
          return remote.session.modelCatalog()
        }
        return { ok: false, error: { message: 'modelCatalog unavailable' } }
      }
      catalogStore = createCatalog(loadCatalog)
      toolCatalogMemo = null
      void catalogStore.refresh()

      // Quota store: one exact-route call per provider route. A context
      // without `connection` yields `null` from the call and the chip then
      // never renders — the degrade path stays silent. `isEnabled` gates
      // every outbound call on the same fail-closed snapshot the dock reads:
      // until the config form says `quotaEnabled: true`, nothing is sent.
      // `connection` is read like the other optional services, not injected:
      // a mount surface without one must still load the rest of the bundle,
      // and the chip then never renders (the degrade path stays silent).
      const quotaCall = async (route, { force = false } = {}) => {
        const connection = typeof ctx.get === 'function' ? ctx.get('connection') : ctx.connection
        if (!connection || typeof connection.rpc?.call !== 'function') return { windows: [] }
        return connection.rpc.call('/api', QUOTA_RPC_METHOD, { route, force })
      }
      const quotaSwitchOn = () => {
        if (pluginCtx === null) return false
        try {
          const form = panelFormOf(pluginCtx)
          const snapshot = form ? form.getSnapshot() : undefined
          if (!snapshot || snapshot.status !== 'ready') return false
          return snapshot.value?.quotaEnabled === true
        } catch (_formFailure) {
          return false
        }
      }
      quotaStore = createQuotaStore(quotaCall, Date.now, quotaSwitchOn)

      const quotaInvalidate = () => { quotaStore.invalidateAll() }
      // Periodic refresh while a cached route exists; the timer skips hidden
      // pages, and visibilitychange catches up on return. `unref` keeps the
      // timer from holding the process open (unit tests, host shutdown).
      ctx.effect(() => {
        if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') {
          return () => {}
        }
        const timer = setInterval(() => { quotaStore.tick() }, QUOTA_POLL_INTERVAL_MS)
        if (typeof timer === 'object' && timer !== null && typeof timer.unref === 'function') timer.unref()
        const onVisible = () => { if (document.visibilityState === 'visible') quotaStore.tick() }
        document.addEventListener('visibilitychange', onVisible)
        return () => {
          clearInterval(timer)
          document.removeEventListener('visibilitychange', onVisible)
        }
      }, 'dsh-orchestrator: quota polling')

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
      ctx.effect(() => ctx.remote.$on('llm/adapters-updated', () => { quotaInvalidate(); void catalogStore.refresh() }), 'dsh-orchestrator: adapter invalidations')
      ctx.effect(() => ctx.remote.$on('llm/models-updated', () => { quotaInvalidate(); void catalogStore.refresh() }), 'dsh-orchestrator: model invalidations')
      ctx.effect(() => ctx.remote.$on('settings/document-updated', () => { quotaInvalidate(); void catalogStore.refresh() }), 'dsh-orchestrator: settings invalidations')
      ctx.effect(() => ctx.remote.$on('credentials/record-updated', () => { quotaInvalidate(); void catalogStore.refresh() }), 'dsh-orchestrator: credential record invalidations')
      ctx.effect(() => ctx.remote.$on('credentials/reference-updated', () => { quotaInvalidate(); void catalogStore.refresh() }), 'dsh-orchestrator: credential reference invalidations')
      ctx.effect(() => ctx.on('connection/reset', () => { quotaInvalidate(); void catalogStore.refresh() }), 'dsh-orchestrator: connection reset')
      // The sidebar panel reads the Host mirror through the settings service
      // instead of the Plugins page shell: the same `configForms` entry the row
      // page is handed (see `panelFormOf` below).

      ctx.effect(() => ctx.slots.inject('plugins.row.config', () => ctx.slots.register({
        name: 'plugins.row.config',
        key: ROW_KEY,
        locale: NS,
      }, RowConfigPage)), 'dsh-orchestrator: row configuration page')

      ctx.effect(() => ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
        name: 'plugins.bundle.config',
        key: BUNDLE_KEY,
        locale: NS,
        inject: () => ({ orchestratorForm: panelFormOf(ctx), embedded: true }),
      }, OrchestratorPanel)), 'dsh-orchestrator: bundle configuration page')

      // The central page behind the sidebar entry. Registered as its own main
      // key, so selecting it never binds a Session and leaving it returns to
      // the conversation untouched.
      ctx.effect(() => ctx.slots.inject('main', function* () {
        yield ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
          locale: NS,
          inject: () => ({ orchestratorForm: panelFormOf(ctx) }),
        }, OrchestratorPanel)
      }), 'dsh-orchestrator: settings panel')

      // One id, two seats: the panel list draws the label and owns selection,
      // this half owns the glyph and the page. Reactively mount/unmount based
      // on `showInSidebar` (fail-open to visible while configForms is absent
      // or loading/error).
      let sidebarDispose = null
      let sidebarFormUnsub = null
      let sidebarForm = null
      let sidebarDisposed = false
      const syncSidebar = (form) => {
        if (sidebarDisposed) return
        const show = sidebarVisibleFromForm(form)
        if (show && sidebarDispose === null) {
          sidebarDispose = ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
            name: 'sidebar.panellist',
            id: PANEL_ID,
            order: 20,
            label: () => ctx.locale.bind(NS)('panelLabel'),
            locale: NS,
          }, OrchestratorPanelIcon))
        } else if (!show && sidebarDispose !== null) {
          const dispose = sidebarDispose
          sidebarDispose = null
          if (typeof dispose === 'function') dispose()
        }
      }
      const bindSidebarForm = (form) => {
        if (sidebarDisposed) return
        if (form === sidebarForm) {
          syncSidebar(form)
          return
        }
        if (typeof sidebarFormUnsub === 'function') {
          sidebarFormUnsub()
          sidebarFormUnsub = null
        }
        sidebarForm = form
        if (form && typeof form.subscribe === 'function') {
          sidebarFormUnsub = form.subscribe(() => { syncSidebar(form) })
        }
        syncSidebar(form)
      }
      ctx.effect(() => {
        sidebarDisposed = false
        bindSidebarForm(rawPanelFormOf(ctx))
        return () => {
          sidebarDisposed = true
          if (typeof sidebarFormUnsub === 'function') {
            sidebarFormUnsub()
            sidebarFormUnsub = null
          }
          sidebarForm = null
          if (typeof sidebarDispose === 'function') {
            const dispose = sidebarDispose
            sidebarDispose = null
            dispose()
          }
        }
      }, 'dsh-orchestrator: sidebar entry')
      let timelineSidebarGuard = null
      const mountTimelineGuard = (sidebar, sessions) => installTimelineSidebarAutoOpenGuard({
        sidebar,
        sessions,
        getOrchestratorForm: () => (pluginCtx === null ? undefined : panelFormOf(pluginCtx)),
        getTimelineForm: () => {
          try {
            const forms = pluginCtx && typeof pluginCtx.get === 'function' ? pluginCtx.get('configForms') : undefined
            return forms && typeof forms.get === 'function' ? forms.get(TIMELINE_CONFIG_ID) : undefined
          } catch {
            return undefined
          }
        },
        getCatalogDefault: () => (catalogStore !== null ? catalogStore.snapshot().default : null),
      })
      if (typeof ctx.inject === 'function') {
        ctx.inject(['configForms'], (scope) => {
          const forms = scope && scope.configForms ? scope.configForms : (typeof ctx.get === 'function' ? ctx.get('configForms') : undefined)
          const form = forms && typeof forms.get === 'function' ? forms.get(ENTRY_ID) : undefined
          if (form) bindSidebarForm(form)
          timelineSidebarGuard?.resync()
        })
        ctx.inject(['sidebarRight', 'sessions'], (scope) => {
          const sr = scope && scope.sidebarRight ? scope.sidebarRight : (typeof ctx.get === 'function' ? ctx.get('sidebarRight') : undefined)
          const sess = scope && scope.sessions ? scope.sessions : (typeof ctx.get === 'function' ? ctx.get('sessions') : undefined)
          const register = scope && typeof scope.effect === 'function' ? scope.effect.bind(scope) : ctx.effect.bind(ctx)
          register(() => {
            const guard = mountTimelineGuard(sr, sess)
            timelineSidebarGuard = guard
            return () => {
              if (timelineSidebarGuard === guard) timelineSidebarGuard = null
              guard.dispose()
            }
          }, 'dsh-orchestrator: timeline sidebar auto-open guard')
        })
      } else {
        const sr = typeof ctx.get === 'function' ? ctx.get('sidebarRight') : undefined
        const sess = typeof ctx.get === 'function' ? ctx.get('sessions') : undefined
        if (sr && sess) {
          ctx.effect(() => {
            const guard = mountTimelineGuard(sr, sess)
            timelineSidebarGuard = guard
            return () => {
              if (timelineSidebarGuard === guard) timelineSidebarGuard = null
              guard.dispose()
            }
          }, 'dsh-orchestrator: timeline sidebar auto-open guard')
        }
      }

      // Role transitions as transcript rows. The engine matches the plugin
      // records by type, so each switch keeps its log position across reloads.
      // Inject the stylesheet even when the dock is inactive: old sessions can
      // still replay switch rows after `/orchestrator off`.
      ensureDockCss()
      // Panel stylesheet lands before any slot renders, same idempotent-once
      // contract as the dock/toggle sheets; not a ctx.effect (none asserted).
      ensurePanelCss()
      if (typeof document !== 'undefined') {
        let scheduled = false
        const recompute = () => mutePhaseReplies(document.body)
        // Row insertion is batched by React; coalesce every mutation in a
        // frame into one recompute so streaming text never triggers work.
        const schedule = () => {
          if (scheduled) return
          scheduled = true
          if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => { scheduled = false; recompute() })
          else queueMicrotask(() => { scheduled = false; recompute() })
        }
        // Replay a session with ⌘R: replayed rows need muting immediately,
        // without waiting for a later role row or another transcript change.
        schedule()
        if (typeof MutationObserver !== 'undefined') {
          const observer = new MutationObserver((records) => { if (isTranscriptMutation(records)) schedule() })
          ctx.effect(() => {
            observer.observe(document.body, { childList: true, subtree: true })
            return () => observer.disconnect()
          }, 'dsh-orchestrator: mute executor replies')
        }
      }
      const conversation = ctx.uiConversation
      if (conversation && conversation.events && typeof conversation.events.register === 'function') {
        const timelineDefinitions = [
          plannerTimelineDefinition,
          executorTimelineDefinition,
          finalTimelineDefinition,
          offTimelineDefinition,
        ]
        timelineDefinitions.forEach((definition) => {
          ctx.effect(() => ctx.uiConversation.events.register(definition), `dsh-orchestrator: timeline ${definition.kind}`)
        })
        const cardRenderers = [
          ['orchestrator-planner', OrchestratorPhaseCard],
          ['orchestrator-executor', OrchestratorPhaseCard],
          ['orchestrator-final', FinalReplyCard],
          ['orchestrator-off', OffBoundaryCard],
        ]
        cardRenderers.forEach(([key, component]) => {
          ctx.effect(() => ctx.slots.inject('conversation.chat.node', () => ctx.slots.register({
            name: 'conversation.chat.node',
            key,
            locale: NS,
          }, component)), `dsh-orchestrator: transcript ${key}`)
        })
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

      // The model-menu toggle row: one switch under the team toggle that flips
      // the session onto the virtual route and back without sending a message.
      ctx.effect(() => ctx.slots.inject('conversation.input.model.options', () => ctx.slots.register({
        name: 'conversation.input.model.options',
        id: 'orchestrator',
        order: 20,
        locale: NS,
      }, OrchestratorToggle)), 'dsh-orchestrator: model-menu toggle')
    }

    return {
      inject: ['slots', 'locale', 'remote', 'remote:models', 'remote:session', 'uiConversation'],
      apply,
      __test: {
        NS, ROW_KEY, BUNDLE_KEY, VIRTUAL, ROLE_RECORD, PHASE_RECORD, LIMITS, DOCK_CSS, TOGGLE_CSS, PANEL_CSS, ensureDockCss, resolveTimelinePanelEntry, EmbeddedTimelinePanel, dictionaries, normalize, showInSidebarOf, sidebarVisibleFromForm, timelineAutoOpenSidebarOf, installTimelineSidebarAutoOpenGuard, hostTimelineStateOf, combosOf, routeText, sameRoute, routeReady, routeTouched, validate, errorsToFields, diffOps, planSteps, stepChips, stripMarkdownLine, cardOf, mutePhaseReplies, isTranscriptMutation, modelLabel, REASON_KEYS, clockOf, plannerTimelineDefinition, executorTimelineDefinition, finalTimelineDefinition, offTimelineDefinition, OffBoundaryCard, statusKeyOf, OrchestratorPhaseCard, FinalReplyCard, CardMarkdown, cardCopyText, copyToClipboard, CardActions,
        flowKindOf, reasoningTextOf, liveThinkTextOf, responseTextOf, liveResponseTextOf, sameReplyPreview, THINK_SPAN_BOUNDARY_KINDS,
        inspectorStore, OrchestratorInspector, phaseLogOf, inspectorReplyCountOf,
        CARD_FOLD_KEY, CARD_FOLD_KEYS, cardFoldStore,
        activityOf, sessionActivityOf, sessionTodosOf, selectionPartsOf, dockTaskBadgeOf, phaseOf, toolPairs, mutedSummaries, MUTED_LIMIT, MUTED_CHARS,
        effortIds, modelOf, displayNameOf, modelLabelOf, createCatalog, scopedOf, overridesOf, applied, workspaceOps, leafAt, LEAF_PATHS, GLOBAL_SCOPE,
        ASK_STYLE_FIXED, askStyleParts, encodeAskStyle,
        EXTRA_TOOL_NAME_RE, EXTRA_TOOL_SPLIT, DANGEROUS_PLANNER_TOOLS, extraToolsOf, parseExtraToolsText,
        TOOL_CATALOG_RPC_METHOD, TOOL_CATALOG_TTL_MS, SUGGEST_LIMIT,
        trailingTokenOf, boundedEditDistance, matchToolCandidates, applyToolPick,
        selectionProviderOf, catalogStoreOf: () => catalogStore,
        OrchestratorToggle, toggleTargetOf, comboOptionsOf, COMBO_NAME_RE, FormBody, RoleSection,
        DECISION_BACKENDS, DECISION_KEYS, isNewerVersion, upgradeChipOf, UPGRADE_RPC_METHOD,
        createQuotaStore, formatQuota, quotaLevelOf, quotaResetIn, QuotaChip, dockGaugeIcon, OrchestratorDock, QUOTA_API_PATH, quotaStoreOf: () => quotaStore,
      },
    }
  },
})
