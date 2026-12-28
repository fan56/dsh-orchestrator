/**
 * What the planner may do while it holds the role (wayfinder ticket 013, after
 * the agy review of 2026-11-30).
 *
 * The boundary is no longer "read-only": the planner reads everything and may
 * write long-term memory, but it must not *run the work*. The rule is a
 * positive allowlist with an optional per-call check — a name that is not
 * listed is denied — because `tools/pre-execute` sees no capability marker,
 * and a name-based blacklist would silently admit the next `run_tests` /
 * `deploy` tool a bundle adds.
 *
 * Every check must stay **pure**: the deny path runs twice per call (the
 * pre-execute listener and the monotonic `tools.guard`), so counters or other
 * state here would double-count.
 */

/**
 * Read-only facts the check needs about the calling session. Assembled in
 * `index.ts` (the only stateful layer) and passed in by value: the check stays
 * pure, and omitting the context keeps every historical two-argument call on
 * the conservative path (denied).
 */
export interface PlannerToolContext {
  /** Session sandbox mode, resolved from the host's sandboxPolicy service. */
  sandboxMode?: 'read-only' | 'workspace-write' | 'danger-full-access'
  /** The exact `cd` target the user already approved through ask_user_question. */
  cdApproved?: string
  /** Extra tool names allowed for this session's planner (workspace → global). */
  extraTools?: ReadonlySet<string>
  /** When true, planner exploration tools require a todo_write checklist first (legacy alias). */
  requireTodoChecklist?: boolean
  /** When set, planner exploration tools require either a Timeline tree or a todo_write checklist first. */
  requireChecklist?: 'todo' | 'timeline'
  /** When true, the decision feature is enabled and properly configured for this session. */
  decisionEnabled?: boolean
}

/** Read/search tools that trigger the planner's pre-exploration todo_write gate. */
export const PLANNER_EXPLORATION_TOOLS: ReadonlySet<string> = new Set([
  'read',
  'grep',
  'glob',
  'read_image',
  'git_inspect',
  'web_search',
  'web_fetch',
  'topic_search',
  'topic_open',
  'topic_history',
  'session_search',
  'session_trace',
  'session_event_read',
  'session_event_search',
  'session_event_trace',
])

/** A pure per-call check: a denial detail, or undefined to allow. */
export type PlannerToolCheck = (args: unknown, context?: PlannerToolContext) => string | undefined

/** Record arguments without trusting their shape (the tool validates its own schema). */
function arg(args: unknown, key: string): unknown {
  if (typeof args !== 'object' || args === null) return undefined
  return (args as Record<string, unknown>)[key]
}

/** Longest memory payload the planner may write in one call. */
const OBSERVE_MAX_CHARS = 1000
const SAVE_MAX_CHARS = 8000
const MAX_TRIGGERS = 12

const OBSERVE_KINDS = new Set(['decision', 'finding', 'constraint', 'question'])
const SAVE_STATUSES = new Set(['draft', 'stable', 'deprecated'])

const workingDirectory: PlannerToolCheck = (args, context) => {
  const cd = arg(args, 'cd')
  if (cd === undefined || cd === null) return undefined
  if (context?.sandboxMode === 'danger-full-access') return undefined
  if (typeof cd === 'string' && context?.cdApproved === cd) return undefined
  const mode = context?.sandboxMode ?? 'unknown'
  return `the session sandbox is ${mode}, and switching the working directory commits a lasting working-directory/change (session state — part of the work). `
    + `Ask first with ask_user_question: one question, id "cd-approval", the question text naming the exact target path, options "允许切换 / 拒绝"; `
    + `then retry working_directory with the SAME cd target, or hand the change to the executor. `
    + `A skipped question (empty selected) is not permission.`
}

const topicObserve: PlannerToolCheck = (args) => {
  const kind = arg(args, 'kind')
  if (typeof kind !== 'string' || !OBSERVE_KINDS.has(kind)) {
    return `kind must be decision, finding, constraint, or question (the tool would otherwise relabel it as finding)`
  }
  const text = arg(args, 'text')
  if (typeof text === 'string' && text.length > OBSERVE_MAX_CHARS) {
    return `text is limited to ${OBSERVE_MAX_CHARS} characters; split it or record the rest after the executor verifies`
  }
  return undefined
}

const topicSave: PlannerToolCheck = (args) => {
  const status = arg(args, 'status')
  if (status !== undefined && (typeof status !== 'string' || !SAVE_STATUSES.has(status))) {
    return 'status must be draft, stable, or deprecated'
  }
  const conclusion = arg(args, 'conclusion')
  if (typeof conclusion === 'string' && conclusion.length > SAVE_MAX_CHARS) {
    return `conclusion is limited to ${SAVE_MAX_CHARS} characters`
  }
  const triggers = arg(args, 'triggers')
  if (Array.isArray(triggers) && triggers.length > MAX_TRIGGERS) {
    return `triggers is limited to ${MAX_TRIGGERS} entries`
  }
  return undefined
}

const orchestratorDecide: PlannerToolCheck = (_args, context) => {
  if (context?.decisionEnabled === true) return undefined
  return 'the decision feature is disabled (decisionEnabled=false); do not call orchestrator_decide — decide directly yourself using the prompt rules'
}

/** Allowed names → per-call check (undefined = allow as-is). */
export const PLANNER_ALLOWED: ReadonlyMap<string, PlannerToolCheck | undefined> = new Map<string, PlannerToolCheck | undefined>([
  // Files and web: reading only.
  ['read', undefined],
  ['grep', undefined],
  ['glob', undefined],
  ['read_image', undefined],
  ['web_search', undefined],
  ['web_fetch', undefined],
  // Asking the user, loading a skill body, inspecting the runtime.
  ['ask_user_question', undefined],
  ['skill', undefined],
  ['cordis_inspect_list', undefined],
  ['cordis_inspect_query', undefined],
  ['load_workspace_dependencies', undefined],
  ['mcp_list', undefined],
  // Long-term memory: full surface, guarded against malformed payloads only.
  ['topic_search', undefined],
  ['topic_open', undefined],
  ['topic_history', undefined],
  ['topic_save', topicSave],
  ['topic_observe', topicObserve],
  // Review material: the session log, other agents, background jobs.
  ['session_search', undefined],
  ['session_trace', undefined],
  ['session_event_read', undefined],
  ['session_event_search', undefined],
  ['session_event_trace', undefined],
  ['list_agents', undefined],
  ['list_subagent_models', undefined],
  // Goal lifecycle: the planner owns the session goal (the loop's completion
  // signal). `create` and `update` are the planner's alone; the executor never
  // touches the goal, it reports and the planner decides.
  ['get_goal', undefined],
  ['create_goal', undefined],
  ['update_goal', undefined],
  ['wait_agent', undefined],
  ['job_list', undefined],
  ['job_output', undefined],
  ['schedule_list', undefined],
  ['schedule_view', undefined],
  ['cron_list', undefined],
  ['team_task_list', undefined],
  ['team_task_get', undefined],
  // Session navigation (read-only) and task checklists (Timeline & Todo).
  ['working_directory', workingDirectory],
  ['todo_write', undefined],
  ['timeline_tree', undefined],
  ['timeline_tasks', undefined],
  ['timeline_pull', undefined],
  ['timeline_read', undefined],
  ['timeline_reply', undefined],
  ['present', undefined],
  // Read-only git inspection, planner decision model calls, and the handoff itself.
  ['git_inspect', undefined],
  ['orchestrator_decide', orchestratorDecide],
  ['orchestrator_handoff', undefined],
])

/** The allowed names as a set (tests, prompt rendering). */
export const PLANNER_ALLOWED_TOOLS: ReadonlySet<string> = new Set(PLANNER_ALLOWED.keys())

/** Valid tool name: alphanumeric start, [A-Za-z0-9_.:/-], 1–128 chars (case-sensitive). */
export const PLANNER_EXTRA_TOOL_RE = /^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,127}$/

/** Trim, filter by valid name pattern (case-sensitive), and deduplicate in order. */
export function normalizePlannerExtraTools(raw: readonly unknown[] | undefined): string[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const trimmed = item.trim()
    if (!PLANNER_EXTRA_TOOL_RE.test(trimmed) || seen.has(trimmed)) continue
    seen.add(trimmed)
    out.push(trimmed)
  }
  return out
}

/** Extra tool names that are not already in the built-in planner allowlist. */
export function effectivePlannerExtraTools(extraTools: readonly string[] | undefined): string[] {
  if (extraTools === undefined || extraTools.length === 0) return []
  return normalizePlannerExtraTools(extraTools).filter(name => !PLANNER_ALLOWED_TOOLS.has(name))
}

/** One reason a tool is denied, with the tool names it covers. */
export interface PlannerDenialGroup {
  readonly why: string
  readonly tools: readonly string[]
}

/** Names grouped by why the planner may not call them. Order is message order. */
export const PLANNER_DENIED_GROUPS: readonly PlannerDenialGroup[] = [
  {
    why: "runs commands or code (the executor's job)",
    tools: ['bash', 'pwsh', 'terminal_open', 'terminal_send', 'terminal_read', 'terminal_close', 'terminal_signal', 'terminal_list', 'codemode', 'run_code', 'ralph'],
  },
  {
    why: "writes or edits files (the executor's job)",
    tools: ['write', 'edit', 'apply_patch', 'str_replace_editor', 'office_render', 'office_convert', 'office_recalculate'],
  },
  {
    why: 'starts other agents or assigns work — a dispatched agent has the full toolset and bypasses this rule',
    tools: ['subagent', 'subagent_fork', 'use_agent', 'ask_agent', 'send_message', 'interrupt_agent', 'team_task_create', 'team_task_update'],
  },
  {
    why: 'schedules later execution or changes settings',
    tools: ['plugin_manager', 'cron_create', 'cron_delete', 'cron_report', 'schedule_create', 'schedule_edit', 'job_kill'],
  },
  {
    why: 'dispatches arbitrary MCP tools (one generic dispatcher cannot be classified as read-only)',
    tools: ['mcp_call'],
  },
]

const WHY_OF = new Map<string, string>(
  PLANNER_DENIED_GROUPS.flatMap(group => group.tools.map(tool => [tool, group.why] as const)),
)

/**
 * Why `name` (called with `args`) is denied for the planner, or undefined.
 *
 * The message stays short: the planner prompt already renders the same
 * allowlist (from this table), so repeating ~50 names on every denial only
 * spends tokens and buries the reason.
 */
export function plannerDenialReason(name: string, args?: unknown, context?: PlannerToolContext): string | undefined {
  if (!PLANNER_ALLOWED.has(name)) {
    if (context?.extraTools?.has(name) === true) return undefined
    const why = WHY_OF.get(name) ?? 'is not on the planner allowlist'
    return `The planner role does not run the work: "${name}" ${why}. `
      + 'Read anything (files, git with git_inspect, web, session log, long-term memory), record memory with topic_save / topic_observe, '
      + 'then hand the work to the executor with orchestrator_handoff(plan).'
  }
  const requiredChecklist = context?.requireChecklist ?? (context?.requireTodoChecklist === true ? 'todo' : undefined)
  if (requiredChecklist === 'timeline' && PLANNER_EXPLORATION_TOOLS.has(name)) {
    return `Timeline task tree required before exploration: call "timeline_tree" (action: "start" or "select") and/or "timeline_tasks" first with concrete planning/delivery steps so the user sees live progress, then retry "${name}" (you may batch "timeline_tree" with your initial read/search calls in one message).`
  }
  if (requiredChecklist === 'todo' && PLANNER_EXPLORATION_TOOLS.has(name)) {
    return `Planner checklist required before exploration: call "todo_write" first with 3–6 concrete planning steps (mark item 1 "in_progress") so the user sees live progress, then retry "${name}" (you may batch "todo_write" first with your initial read/search calls in one message).`
  }
  const check = PLANNER_ALLOWED.get(name)
  const detail = check?.(args, context)
  if (detail === undefined) return undefined
  return `The planner role cannot call "${name}" that way: ${detail}. `
    + 'Adjust the call, or hand the work to the executor with orchestrator_handoff(plan).'
}

/**
 * Tools only the planner may use to reach the user. The executor works for the
 * planner: every question, clarification or report goes into its final message
 * (a no-tool-call stop), never into a direct user-facing channel.
 *
 * `create_goal` / `update_goal` join it for the same reason: the session goal
 * is the loop's completion contract, agreed with the user by the planner. An
 * executor that could mark the goal complete would sign off its own work
 * without a review.
 */
export const EXECUTOR_DENIED: readonly string[] = [
  'ask_user_question',
  'create_goal',
  'update_goal',
  'orchestrator_decide',
  'timeline_reply',
]

/**
 * Why `name` is denied for the executor, or undefined. Pure like
 * `plannerDenialReason` (the deny path runs twice per call). The message must
 * route the executor back to the planner: stop and report.
 */
export function executorDenialReason(name: string): string | undefined {
  if (!EXECUTOR_DENIED.includes(name)) return undefined
  if (name === 'timeline_reply') {
    return '"timeline_reply" is planner-only: saved Timeline replies are visible to the user and cannot be replaced. '
      + 'Update the affected leaf status/note via "timeline_tasks" if needed, then stop with no tool call and report back to the planner to reply.'
  }
  return `"${name}" is planner-only: the executor never addresses the user. `
    + 'Stop with no tool call and report the missing information to the planner.'
}
