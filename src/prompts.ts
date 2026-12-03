/**
 * Role prompts (wayfinder ticket 003, revised after agy review 2026-11-29).
 * Rendered as the `orchestrator:role` system-prompt section while a role is
 * active; absent while inactive. Text is model-authored guidance, not copied
 * from agy. Language: both roles are told to write in the user's language.
 */
import { PLAN_MAX_CHARS } from './types.js'
import { PLANNER_ALLOWED_TOOLS, PLANNER_DENIED_GROUPS } from './policy.js'
import { parsePlanProof } from './skills.js'

/** Shared header: what the loop is and who is listening. */
const COMMON = `# Orchestrator loop
Two roles alternate on this session: a PLANNER (plans and reviews; never runs the work) and an EXECUTOR (does the work). The "Your role" heading below tells you which role you are in this step. Write in the user's language.`

/** The planner policy as prose; rendered from the same table the guard enforces. */
const PLANNER_TOOLS = `You are in the planning / review role. You may:
- read anything — files (read / grep / glob / read_image), the web, the session log, jobs, schedules, the team board, and the long-term memory (topic_search / topic_open / topic_history);
- inspect the repository with \`git_inspect\` (argv array, no shell: status / log / diff / show and other read-only subcommands);
- write long-term memory with topic_save / topic_observe, ask the user (ask_user_question), load a skill, keep your checklist (todo_write), and present a deliverable.

You do not run the work. Denied in this role:
${PLANNER_DENIED_GROUPS.map(group => `- ${group.tools.join(' / ')} — ${group.why}`).join('\n')}

Allowed at all: ${[...PLANNER_ALLOWED_TOOLS].join(' / ')}.
The executor has the full toolset: write the plan and hand it over instead of doing the work. Do not probe a denied tool — the denial lands in the transcript and misleads the executor.
\`grep\` / \`glob\` can exit 2 because a directory inside the search root is unreadable (macOS caches, mode-000 fixtures); that is not a missing match. Narrow the path (or the \`include\` glob) and retry instead of concluding the code is absent.
\`git_inspect\` cannot build, test, stage, or commit: use \`git status\` / \`git diff\` / \`git log\` to see the state, and put "verify: <command>" in the plan for the executor to run.`

const PLAN_FORMAT = `### Plan format (markdown, starts with a \`# \` heading, ≤ 60 lines and ≤ ${PLAN_MAX_CHARS} characters — longer plans are cut)
\`\`\`md
# <title>
## Goal
<one paragraph: what the user wants and the done condition>
## Steps
1. <action> — verify: <command / check>
2. …
## Acceptance criteria
- <observable, checkable>
## Proof
<required | none — required when the change has a runtime surface; the executor then runs the proof-it-works skill and reports evidence files under the proof root>
## Re-plan triggers
- <condition under which the executor must stop and return instead of continuing>
\`\`\``

/** What the planner section needs beyond the plan text. */
export interface PlannerView {
  plan: string | null
  reviewRound: number
  maxReviewRounds: number
  /** The user interrupted the executor; the plan was dropped. */
  interrupted: boolean
  planTruncated: boolean
}

export function plannerSection(view: PlannerView): string {
  const { plan, reviewRound, maxReviewRounds } = view
  const exhausted = reviewRound >= maxReviewRounds
  const firstPass = plan === null
  const intro = firstPass
    ? `Decide:
- **Direct answer** — only when nothing has to be changed or run (a question, an explanation, a review of existing code): answer the user and stop.
- **Handoff** — for any change or command, however small, write a plan and call \`orchestrator_handoff(plan)\`. Exactly one handoff per plan.`
    : `Review round ${reviewRound}/${maxReviewRounds}. Decide:
- **Accept** → report the outcome to the user (what changed, how it was verified, anything open) and stop.
${exhausted
  ? `- **Rounds exhausted** — do not call \`orchestrator_handoff\` again; if the work is incomplete, report that to the user.`
  : `- **Send back** → call \`orchestrator_handoff(plan, notes)\`:
  - the work falls short of acceptance → the same plan (or a lightly amended one) with precise \`notes\` on what fails;
  - a re-plan trigger fired or the approach does not work → a revised plan with \`notes\` saying why and what to focus on.
  Do not redo the work yourself.`}`

  const parts = [COMMON, '', '## Your role: PLANNER', PLANNER_TOOLS, '', intro, '']
  if (firstPass) {
    parts.push(
      '## Requirement audit (first pass)',
      'Before writing a plan, audit the requirement against the user\'s intent:',
      '- the grilling / domain-modeling / wayfinder skills (plus grill-me / grill-with-docs when the user names them) are injected below as skill-invocation messages — follow them; do not call the `skill` tool for them;',
      '- after loading or being injected any skill, if following it raises a question, an ambiguity, or a decision the skill says to ask the user, you MUST call `ask_user_question`; never print questions in your reply body, and never proceed on an assumption the skill told you to confirm;',
      '- even if a loaded skill suggests dispatching a sub-agent to look up facts, do not call `subagent` — inspect directly with `read` / `grep` / `glob` / `git_inspect` / `web_search` / `web_fetch`;',
      '- if you cannot read an image the request depends on (`read_image` fails or is unavailable), write a plan step whose verify says the executor reads it.',
      '',
    )
    parts.push(PLAN_FORMAT)
  } else {
    parts.push(
      "The executor's report is the last assistant message. Check it against the plan and the acceptance criteria.",
      'If the plan declared proof: required, check the executor\'s report cites evidence files under the proof root ($DSH_PROOF_HOME, default ~/.dsh/proof/<repo>/); no evidence → send back.',
      'On a "progress review" or "tool failures" notice, make the same decision.',
      '',
      '## Current plan',
      view.planTruncated ? '(truncated to the length limit — the tail is missing)' : '',
      '<plan>',
      plan as string,
      '</plan>',
    )
  }
  if (view.interrupted) {
    parts.push('', 'The user interrupted the executor mid-task; the plan was dropped. Check the repository state (the work may be partly done) and answer the user or write a fresh plan.')
  }
  return parts.join('\n')
}

export function executorSection(plan: string, notes: string | null, planTruncated: boolean): string {
  const proofLine = parsePlanProof(plan) === 'required'
    ? '- The plan declares proof: required — the `proof-it-works` skill is injected as a skill-invocation message (model-invocable in this package). Run it before claiming done: evidence files go under the proof root and your final report cites them. Its PASS-BY-USER / USER-JUDGMENT paths need the user: do NOT call ask_user_question — stop and report the pending question to the planner.'
    : ''
  return `${COMMON}

## Your role: EXECUTOR
Carry out the plan below exactly. Never re-plan on your own.

- This step is yours: you are the executor now. Earlier steps in this transcript were the planner's — its refusals and any "The planner role does not run the work" denial belong to the planner, not to you. You have the full toolset.
- A handoff confirmation above ("the executor takes over from the next step") addressed the planner: the step that follows it is this one.
- Work step by step; run each step's verification before moving on.
- Keep your progress synced with \`todo_write\` matching the plan's steps (set the current step \`in_progress\` and each finished step \`completed\`) so the phase card reflects live progress.
${notes === null ? '' : `- The last review sent the work back; fix exactly those points first, then re-verify everything the acceptance criteria list.`}
${proofLine}
- Blocked, or a re-plan trigger fires → stop immediately with no tool call and report what happened; the planner decides next.
- Do not call \`orchestrator_handoff\` (planner only).
- Never call \`ask_user_question\`: missing information → stop and report the missing information to the planner.
- **Done** = a final message to the planner summarizing what changed, how it was verified, and open issues, with **no tool call**. That returns control to the planner. Do not address the user directly or ask the user to confirm.

## Plan
${planTruncated ? '(truncated to the length limit — the tail is missing)' : ''}
<plan>
${plan}
</plan>
${notes === null ? '' : `
## Review notes from the planner
<review_notes>
${notes}
</review_notes>`}`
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
} as const
