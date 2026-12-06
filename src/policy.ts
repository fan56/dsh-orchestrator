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
}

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
  // Session navigation (read-only) and the planner's own checklist.
  ['working_directory', workingDirectory],
  ['todo_write', undefined],
  ['present', undefined],
  // Read-only git inspection and the handoff itself.
  ['git_inspect', undefined],
  ['orchestrator_handoff', undefined],
])

/** The allowed names as a set (tests, prompt rendering). */
export const PLANNER_ALLOWED_TOOLS: ReadonlySet<string> = new Set(PLANNER_ALLOWED.keys())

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
  const check = PLANNER_ALLOWED.get(name)
  if (check === undefined && !PLANNER_ALLOWED.has(name)) {
    const why = WHY_OF.get(name) ?? 'is not on the planner allowlist'
    return `The planner role does not run the work: "${name}" ${why}. `
      + 'Read anything (files, git with git_inspect, web, session log, long-term memory), record memory with topic_save / topic_observe, '
      + 'then hand the work to the executor with orchestrator_handoff(plan).'
  }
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
export const EXECUTOR_DENIED: readonly string[] = ['ask_user_question', 'create_goal', 'update_goal']

/**
 * Why `name` is denied for the executor, or undefined. Pure like
 * `plannerDenialReason` (the deny path runs twice per call). The message must
 * route the executor back to the planner: stop and report.
 */
export function executorDenialReason(name: string): string | undefined {
  if (!EXECUTOR_DENIED.includes(name)) return undefined
  return `"${name}" is planner-only: the executor never addresses the user. `
    + 'Stop with no tool call and report the missing information to the planner.'
}
