/**
 * Role prompts and tail state notices (cache-invariant system prompt + append-only notices).
 * `staticOrchestratorPrompt()` is rendered as the `orchestrator:role` system-prompt section
 * and remains byte-identical across the entire active session so prefix KV caches never bust.
 * Dynamic state (role switches, plan, review notes, review round, goal status, decision style,
 * decision tool availability, decision-layer review hint) is delivered via tail
 * `<orchestrator-state>` notice messages.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  PLAN_MAX_CHARS,
  TASK_ERROR_MAX_CHARS,
  TASK_PARTIAL_CONTENT_MAX_CHARS,
  TASK_RESULTS_BUDGET_CHARS,
  TASK_SUMMARY_MAX_CHARS,
  TASK_VERIFY_SNIPPET_MAX_CHARS,
} from './types.js'
import type { PlanTaskSpec, TaskResultSummary, TaskTrackerMode } from './types.js'
import { PLANNER_ALLOWED_TOOLS, PLANNER_DENIED_GROUPS } from './policy.js'
import { PACKAGE_ROOT } from './planner-skills.js'
import { parsePlanProofMode } from './skills.js'

const PROMPTS_DIR = join(PACKAGE_ROOT, 'prompts')

/**
 * Load one static markdown prompt template once at module init and substitute
 * `{{KEY}}` placeholders from code-owned policy/limit constants.
 */
function loadPromptTemplate(fileName: string, vars: Readonly<Record<string, string>> = {}): string {
  const raw = readFileSync(join(PROMPTS_DIR, fileName), 'utf8').replace(/\r\n/g, '\n').trimEnd()
  const rendered = raw.replace(/\{\{([A-Z0-9_]+)\}\}/g, (_match, key: string) => {
    if (!Object.prototype.hasOwnProperty.call(vars, key)) {
      throw new Error(`dsh-orchestrator: unresolved prompt placeholder {{${key}}} in prompts/${fileName}`)
    }
    return vars[key]!
  })
  return rendered
}

const COMMON = loadPromptTemplate('common.md')
const PLANNER_TOOLS = loadPromptTemplate('planner-tools.md', {
  PLANNER_ALLOWED: [...PLANNER_ALLOWED_TOOLS].filter(t => t !== 'orchestrator_decide').join(' / '),
  PLANNER_DENIED: PLANNER_DENIED_GROUPS.map(group => `- ${group.tools.join(' / ')} — ${group.why}`).join('\n'),
})
const PLAN_FORMAT = loadPromptTemplate('plan-format.md', {
  PLAN_MAX_CHARS: String(PLAN_MAX_CHARS),
})
const PLANNER_FIRST_PASS_RULES = loadPromptTemplate('planner-first-pass.md', {
  PLAN_FORMAT,
})
const PLANNER_REVIEW_RULES = loadPromptTemplate('planner-review.md')
const EXECUTOR_STATIC_RULES = loadPromptTemplate('executor.md')

/**
 * Byte-invariant system prompt section for `orchestrator:role`.
 * Never varies across turns, roles, plans, or review rounds so provider KV caches stay intact.
 */
const ORCHESTRATOR_STATIC_PROMPT = [
  COMMON,
  '',
  '## Role: PLANNER',
  PLANNER_TOOLS,
  '',
  PLANNER_FIRST_PASS_RULES,
  '',
  PLANNER_REVIEW_RULES,
  '',
  EXECUTOR_STATIC_RULES,
].join('\n')

export function staticOrchestratorPrompt(): string {
  return ORCHESTRATOR_STATIC_PROMPT
}

/** What the planner state notice needs beyond the plan text. */
export interface PlannerView {
  plan: string | null
  reviewRound: number
  maxReviewRounds: number
  /** The user interrupted the executor; the plan was dropped. */
  interrupted: boolean
  planTruncated: boolean
  /**
   * A session goal exists and is not complete. The goal is the loop's
   * completion contract, so the planner may not end the round while it is open.
   */
  goalActive?: boolean
  /**
   * The decision layer's read of the executor's report (hint mode). Advisory
   * only: the planner still decides.
   */
  reviewHint?: string
  /** Resolved decision-model label (e.g. `go/jev-1.14`) when `orchestrator_decide` is active. */
  decisionToolLabel?: string
  /** True when a previously announced `orchestrator_decide` tool was disabled mid-session. */
  decisionToolCleared?: boolean
  /** The session's decision style, injected when present. */
  decisionStyleText?: string
  /** Whether parallel DAG planning/execution is enabled for this session. */
  parallelEnabled?: boolean
  /** Configured maximum parallel subagent concurrency. */
  maxParallelTasks?: number
  /** Authoritative per-task outcomes from the latest executor run. */
  taskResults?: readonly TaskResultSummary[]
  /** Extra planner-allowed tool names beyond built-in PLANNER_ALLOWED_TOOLS. */
  extraTools?: readonly string[]
  /** True when previously notified extraTools were cleared back to empty. */
  extraToolsCleared?: boolean
  /** Active task-tracking backend ('timeline' | 'todo' | 'none'). */
  taskTracker?: TaskTrackerMode
  /** Bound Timeline tree ID for this plan/round, if any. */
  timelineTreeId?: string | null
  /** Bound Timeline tree title for this plan/round, if any. */
  timelineTreeTitle?: string | null
}

function clampStr(value: string | null | undefined, limit: number): string {
  if (typeof value !== 'string') return ''
  const oneLine = value.replace(/\s+/g, ' ').trim()
  if (oneLine.length <= limit) return oneLine
  return `${oneLine.slice(0, Math.max(0, limit - 1))}…`
}

/** Format task results as bounded valid JSON for `<task_results>` injection. */
export function formatTaskResultsForNotice(
  results: readonly TaskResultSummary[],
  budgetChars = TASK_RESULTS_BUDGET_CHARS,
): string {
  const entries = results.map(r => ({
    id: r.id,
    title: clampStr(r.title, 80),
    mode: r.mode,
    status: r.status,
    ...(r.stopReason === undefined ? {} : { stopReason: r.stopReason }),
    ...(r.durationMs === undefined ? {} : { durationMs: r.durationMs }),
    ...(r.childSessionId === undefined ? {} : { childSessionId: r.childSessionId }),
    ...(r.subagentName === undefined ? {} : { subagentName: r.subagentName }),
    ...(r.resumable === undefined ? {} : { resumable: r.resumable }),
    ...(r.timeoutPhase === undefined ? {} : { timeoutPhase: r.timeoutPhase }),
    ...(r.partialContent === undefined ? {} : { partialContent: clampStr(r.partialContent, TASK_PARTIAL_CONTENT_MAX_CHARS) }),
    filesChanged: r.filesChanged.slice(0, 20),
    verify: {
      cmd: clampStr(r.verify.cmd, 120),
      passed: r.verify.passed,
      snippet: clampStr(r.verify.snippet, TASK_VERIFY_SNIPPET_MAX_CHARS),
    },
    summary: clampStr(r.summary, TASK_SUMMARY_MAX_CHARS),
    error: r.error === null ? null : clampStr(r.error, TASK_ERROR_MAX_CHARS),
    replanTrigger: r.replanTrigger === null ? null : clampStr(r.replanTrigger, TASK_ERROR_MAX_CHARS),
    ...(r.structuredFallback ? { structuredFallback: true } : {}),
  }))

  let json = JSON.stringify(entries)
  if (json.length <= budgetChars) return json

  for (const [sumCap, snipCap, partialCap] of [[140, 80, 400], [60, 40, 160], [0, 0, 0]] as const) {
    for (const item of entries) {
      item.summary = sumCap === 0 ? '' : clampStr(item.summary, sumCap)
      item.verify.snippet = snipCap === 0 ? '' : clampStr(item.verify.snippet, snipCap)
      if (item.partialContent !== undefined) {
        if (partialCap === 0) delete item.partialContent
        else item.partialContent = clampStr(item.partialContent, partialCap)
      }
      if (sumCap === 0) item.filesChanged = item.filesChanged.slice(0, 5)
    }
    json = JSON.stringify(entries)
    if (json.length <= budgetChars) return json
  }
  return json
}

/** Tail notice injected when entering or returning to the PLANNER role. */
export function plannerStateNotice(view: PlannerView, lead?: string): string {
  const { plan, reviewRound, maxReviewRounds } = view
  const firstPass = plan === null
  const exhausted = !firstPass && reviewRound >= maxReviewRounds
  const mode = firstPass ? 'first-pass' : 'review'
  const lines: string[] = [`<orchestrator-state role="planner" mode="${mode}">`]
  if (lead !== undefined && lead !== '') lines.push(lead)

  if (firstPass) {
    if (view.taskTracker === 'timeline') {
      lines.push(`Task tracker: Timeline${view.timelineTreeId ? ` (tree: ${view.timelineTreeId}${view.timelineTreeTitle ? ` "${view.timelineTreeTitle}"` : ''})` : ' (start a shared deliverable tree with timeline_tree + timeline_tasks before exploration)'}.`)
      lines.push('Active role: PLANNER (first pass — no active plan). Follow the first-pass rules: call `timeline_tree` / `timeline_tasks` FIRST before any exploration tool, label each `## Steps` item with `[<leaf-id>]`, mark planning-only leaves `done` before handoff, write a mechanical low-think plan with explicit `proofMode` (`full|quick|none`), `## Tests & Verification`, and `## Return contract`, then call `orchestrator_handoff`.')
    } else {
      if (view.taskTracker === 'todo') lines.push('Task tracker: Todo (`todo_write`).')
      lines.push('Active role: PLANNER (first pass — no active plan). Follow the first-pass rules: call `todo_write` FIRST before any exploration tool, write a mechanical low-think plan with explicit `proofMode` (`full|quick|none`), `## Tests & Verification`, and `## Return contract`, then call `orchestrator_handoff`.')
    }
    if (view.parallelEnabled !== undefined) {
      lines.push(view.parallelEnabled
        ? `Parallel mode: on (max ${view.maxParallelTasks ?? 3} concurrent subagents). Provide \`dependencyAnalysis\` and \`tasks[]\` when work has independent parallel units; omit \`tasks\` for simple/serial tasks.`
        : 'Parallel mode: off (serial execution).')
    }
    if (view.decisionToolLabel !== undefined && view.decisionToolLabel !== '') {
      lines.push(`Decision tool available: \`orchestrator_decide\` (${view.decisionToolLabel}) — optional; if a call fails or times out, fall back and decide directly using the prompt rules.`)
    } else if (view.decisionToolCleared === true) {
      lines.push('Decision tool unavailable (decision feature disabled): do NOT call `orchestrator_decide`; make all decisions directly yourself using the prompt rules.')
    }
    if (view.extraTools !== undefined && view.extraTools.length > 0) {
      lines.push(`Extra allowed tools (configured): ${view.extraTools.join(' / ')}.`)
    } else if (view.extraToolsCleared === true) {
      lines.push('Extra allowed tools (configured): none (built-in allowlist only).')
    }
    if (view.interrupted) {
      lines.push('The user interrupted the executor mid-task; the plan was dropped. Check the repository state (the work may be partly done) and answer the user or write a fresh plan.')
    }
    if (view.goalActive === true) {
      lines.push('Session goal is still open: once it is genuinely achieved, call `update_goal complete`; otherwise hand off or ask with `ask_user_question`.')
    }
    if (view.decisionStyleText !== undefined && view.decisionStyleText !== '') {
      lines.push('', '## Session decision style', view.decisionStyleText)
    }
  } else {
    const proofMode = parsePlanProofMode(plan)
    if (exhausted) {
      lines.push(`Active role: PLANNER (review pass — Review round ${reviewRound}/${maxReviewRounds} — rounds exhausted). \`orchestrator_handoff\` is no longer available. Close the round with a reply that has **no tool call at all**: what changed, how it was verified, and precisely what is still unfinished or open.`)
      if (view.goalActive === true) {
        lines.push('- Session goal is still open: if it is genuinely achieved, call `update_goal complete` first; otherwise say plainly that it is unfinished.')
      }
      if (proofMode === 'full') {
        lines.push('- Plan declares proof: full — the executor\'s report must cite evidence files under the proof root ($DSH_PROOF_HOME, default ~/.dsh/proof/<repo>/); with no rounds left, report missing evidence as the open issue.')
      } else if (proofMode === 'quick') {
        lines.push('- Plan declares proof: quick — verify the executor ran the exact check commands and quoted concrete output (do not require proof directory files); with no rounds left, report missing output as open.')
      }
    } else {
      if (view.taskTracker === 'timeline') {
        lines.push(`Task tracker: Timeline${view.timelineTreeId ? ` (tree: ${view.timelineTreeId}${view.timelineTreeTitle ? ` "${view.timelineTreeTitle}"` : ''})` : ''}.`)
        lines.push(`Active role: PLANNER (review pass — Review round ${reviewRound}/${maxReviewRounds}). Use \`timeline_read\` / \`timeline_pull\` to verify progress (do NOT start a throwaway review tree); reply to open discussions via \`timeline_reply\`; respect user-\`paused\` leaves. Two outcomes only: **Continue / send back** via \`orchestrator_handoff(plan, proofMode, notes)\` (do not redo the work yourself), or **End of round** with a reply that has **no tool call at all**.`)
      } else {
        if (view.taskTracker === 'todo') lines.push('Task tracker: Todo (`todo_write`).')
        lines.push(`Active role: PLANNER (review pass — Review round ${reviewRound}/${maxReviewRounds}). If this review inspects diffs/files/logs, call \`todo_write\` first with 2–4 short review items. Two outcomes only: **Continue / send back** via \`orchestrator_handoff(plan, proofMode, notes)\` (do not redo the work yourself), or **End of round** with a reply that has **no tool call at all**.`)
      }
      if (view.parallelEnabled !== undefined) {
        lines.push(view.parallelEnabled
          ? `Parallel mode: on (max ${view.maxParallelTasks ?? 3} concurrent subagents).`
          : 'Parallel mode: off (serial execution).')
      }
      if (view.goalActive === true) {
        lines.push('- Session goal is still open: call `update_goal complete` once it is achieved, otherwise hand off. Do not leave a decision to the user in prose: ask with `ask_user_question`.')
      }
      if (proofMode === 'full') {
        lines.push('- Plan declares proof: full — check the executor\'s report cites evidence files under the proof root ($DSH_PROOF_HOME, default ~/.dsh/proof/<repo>/); no evidence → send back.')
      } else if (proofMode === 'quick') {
        lines.push('- Plan declares proof: quick — verify the executor ran the exact check commands and quoted concrete output (do not require proof directory files).')
      }
    }
    if (view.decisionToolLabel !== undefined && view.decisionToolLabel !== '') {
      lines.push(`Decision tool available: \`orchestrator_decide\` (${view.decisionToolLabel}) — optional; if a call fails or times out, fall back and decide directly using the prompt rules.`)
    } else if (view.decisionToolCleared === true) {
      lines.push('Decision tool unavailable (decision feature disabled): do NOT call `orchestrator_decide`; make all decisions directly yourself using the prompt rules.')
    }
    if (view.extraTools !== undefined && view.extraTools.length > 0) {
      lines.push(`Extra allowed tools (configured): ${view.extraTools.join(' / ')}.`)
    } else if (view.extraToolsCleared === true) {
      lines.push('Extra allowed tools (configured): none (built-in allowlist only).')
    }
    if (view.taskResults !== undefined && view.taskResults.length > 0) {
      lines.push('', '## Parallel task results (authoritative runtime ledger)', '<task_results>', formatTaskResultsForNotice(view.taskResults), '</task_results>')
    }
    if (view.reviewHint !== undefined) {
      lines.push('', '### Decision layer', view.reviewHint)
    }
    if (view.decisionStyleText !== undefined && view.decisionStyleText !== '') {
      lines.push('', '## Session decision style', view.decisionStyleText)
    }
    lines.push('', '## Current plan')
    if (view.planTruncated) lines.push('(truncated to the length limit — the tail is missing)')
    lines.push('<plan>', plan, '</plan>')
  }

  lines.push('</orchestrator-state>')
  return lines.join('\n')
}

export interface ExecutorParallelNotice {
  enabled: boolean
  maxParallelTasks: number
  tasks: readonly PlanTaskSpec[]
  parallelizable: boolean
}

export interface ExecutorTimelineNotice {
  taskTracker: TaskTrackerMode
  treeId?: string | null
  treeTitle?: string | null
}

/** Tail notice injected when handing off or resuming the EXECUTOR role. */
export function executorStateNotice(
  lead: string,
  plan: string,
  notes: string | null,
  planTruncated: boolean,
  parallel?: ExecutorParallelNotice,
  timeline?: ExecutorTimelineNotice,
): string {
  const lines: string[] = ['<orchestrator-state role="executor">']
  if (lead !== '') lines.push(lead)
  lines.push('Active role: EXECUTOR. Execute the plan below mechanically; never re-plan on your own.')
  if (timeline?.taskTracker === 'timeline') {
    lines.push(`- Task tracker: Timeline${timeline.treeId ? ` (tree: ${timeline.treeId}${timeline.treeTitle ? ` "${timeline.treeTitle}"` : ''})` : ''}. Update each leaf with \`timeline_tasks\` (include a brief \`note\`), call \`timeline_pull\` before stopping, respect user-\`paused\` leaves, and NEVER call \`timeline_reply\`.`)
  }
  if (notes !== null) {
    lines.push('- The last review sent the work back; fix exactly those points in `<review_notes>` first, then re-verify everything the acceptance criteria list.')
  }
  const proofMode = parsePlanProofMode(plan)
  if (proofMode === 'full') {
    lines.push('- The plan declares proof: full — the `proof-it-works` skill is injected as a skill-invocation message (model-invocable in this package). Run it before claiming done: evidence files go under the proof root and your final report cites them. Its PASS-BY-USER / USER-JUDGMENT paths need the user: do NOT call `ask_user_question` — stop and report the pending question to the planner.')
  } else if (proofMode === 'quick') {
    lines.push('- Proof mode: quick — fast verification only (do NOT run a heavy proof suite or create proof directories). Run ONLY the exact commands listed in the plan\'s Steps / Tests & Verification / Proof sections and quote key raw output in your final report.')
  } else {
    lines.push('- Proof mode: none — skip proof ceremonies; complete the steps and return the concise report.')
  }
  lines.push('- Return a structured final report matching the plan\'s `## Return contract` (Changed files, Verification results, Proof evidence, Open issues) with no tool call.')
  if (parallel !== undefined && parallel.enabled && parallel.parallelizable && parallel.tasks.length > 0) {
    lines.push(`- Parallel DAG active (${parallel.tasks.length} tasks, max ${parallel.maxParallelTasks} concurrent subagents): call \`orchestrator_run_tasks()\` to run ready \`subagent\` tasks concurrently under their write scopes, then complete any remaining \`inline\` integration/verification tasks.`)
    lines.push('', '## Parallel Task Graph')
    for (const task of parallel.tasks) {
      const deps = task.dependsOn.length === 0 ? 'none' : task.dependsOn.join(', ')
      const writes = task.writes.length === 0 ? 'read-only' : task.writes.join(', ')
      const mode = task.mode ?? 'subagent'
      lines.push(`- ${task.id} [${mode}] (deps: ${deps}; writes: ${writes}): ${task.title}`)
    }
  }
  lines.push('', '## Plan')
  if (planTruncated) lines.push('(truncated to the length limit — the tail is missing)')
  lines.push('<plan>', plan, '</plan>')
  if (notes !== null) {
    lines.push('', '## Review notes from the planner', '<review_notes>', notes, '</review_notes>')
  }
  lines.push('</orchestrator-state>')
  return lines.join('\n')
}

/** Tail notice injected when session decision style is updated while already in PLANNER. */
export function decisionStyleStateNotice(styleText: string): string {
  return `<orchestrator-state role="planner">\n## Session decision style\n${styleText}\n</orchestrator-state>`
}

/** Tail notice injected when open goal status changes while already in PLANNER. */
export function goalStatusStateNotice(goalActive: boolean): string {
  return `<orchestrator-state role="planner">\n${goalActive ? 'Session goal is now active (open): you may not end the round until it is marked \`update_goal complete\` or handed off.' : 'Session goal is no longer open; plan-only completion rules apply.'}\n</orchestrator-state>`
}

/** Tail notice injected when configured planner extra tools appear or change while in PLANNER. */
export function extraToolsStateNotice(extraTools: readonly string[]): string {
  const line = extraTools.length > 0
    ? `Extra allowed tools (configured): ${extraTools.join(' / ')}.`
    : 'Extra allowed tools (configured): none (built-in allowlist only).'
  return `<orchestrator-state role="planner">\n${line}\n</orchestrator-state>`
}

/** Tail notice injected when `orchestrator_decide` availability changes while in PLANNER. */
export function decisionToolStateNotice(label: string | undefined): string {
  const line = label !== undefined && label !== ''
    ? `Decision tool available: \`orchestrator_decide\` (${label}) — optional; if unavailable or a call fails, fall back and decide directly using the prompt rules.`
    : 'Decision tool unavailable (decision feature disabled): do NOT call `orchestrator_decide`; make all decisions directly yourself using the prompt rules.'
  return `<orchestrator-state role="planner">\n${line}\n</orchestrator-state>`
}

/** One-line notices injected as user-role messages with a plugin source. */
export const NOTICES = {
  handoff: 'Handoff accepted — you are the executor now. Carry out the plan above, step by step, and report back with no tool call when it is done. Do not re-summarize the planner\'s steps.',
  review: 'Executor stopped. Review what it did against the plan: hand back with notes (orchestrator_handoff) or report to the user.',
  progress: (steps: number) => `Progress review: the executor has run ${steps} steps. Review, then hand back with notes (orchestrator_handoff) or report to the user.`,
  failures: (count: number) => `The executor hit ${count} consecutive tool failures. Review, then hand back with notes (orchestrator_handoff) or report to the user.`,
  modelChanged: 'Orchestrator off: the model was switched by hand.',
  notConfigured: 'Orchestrator not activated: no executor model is configured (run /orchestrator config). Running as the planner model only.',
  comboNotConfigured: 'Orchestrator not activated: the selected combination has no complete planner and executor routes. Running as the planner model only.',
  sameModel: 'Orchestrator not activated: planner and executor are the same model. Running as the planner model only.',
  unknownCombo: (names: readonly string[]) => `Unknown combination. Available: ${names.join(', ')}.`,
  /** Completion card summary when the planner's final reply was cut off by an abort during review. */
  abortedSummary: '本轮编排已完成：执行者已交付并通过复核，最终答复在整理时被中断。',
  /** Steered back to the executor when a review reply ended with neither a handoff nor a delivery. */
  resume: 'Resume notice: the planner\'s last reply ended without a handoff and without stating a delivery, so the loop is continuing instead of stopping. Continue from the first runnable Timeline leaf (`timeline_pull`) or the first todo that is not `completed`. If the work is now truly finished, report it with explicit delivery wording (what changed, how it was verified) — the planner reviews that report.',
  /** Steered back to the planner when it wrote its questions into the reply body. */
  interceptQuestions: 'Your reply wrote the questions into the body instead of asking them. Re-ask them now with a single `ask_user_question` call carrying the whole batch, then wait for the answers. Do not write them into prose again.',
} as const
