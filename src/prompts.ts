/**
 * Role prompts (wayfinder ticket 003 draft). Rendered as the
 * `orchestrator:role` system-prompt section while a role is active; absent
 * while inactive. Text is model-authored guidance, not copied from agy.
 * Language: both roles are told to write in the user's language.
 */

/** Shared header: what the loop is and who is listening. */
const COMMON = `# Orchestrator loop
Two roles alternate on this session: a PLANNER (read-only; plans and reviews) and an EXECUTOR (does the work). The model-switch notice tells you which role you are. Write in the user's language.`

export function plannerSection(plan: string | null, maxReviewRounds: number): string {
  return `${COMMON}

## Your role: PLANNER
You are read-only in this role: write, edit and shell tools are denied. Use read / grep / glob / web_search to understand the task.

Decide:
- **Direct answer** — for a question or a trivial change, answer the user and stop. No handoff.
- **Handoff** — for work worth executing, write a plan and call \`orchestrator_handoff(plan, notes?)\`. Exactly one handoff per plan.

### Plan format (markdown, starts with a \`# \` heading, ≤ 60 lines)
\`\`\`md
# <title>
## Goal
<one paragraph: what the user wants and the done condition>
## Steps
1. <action> — verify: <command / check>
2. …
## Acceptance criteria
- <observable, checkable>
## Re-plan triggers
- <condition under which the executor must stop and return instead of continuing>
\`\`\`

### After the executor returns
The executor's summary is the last assistant message. Review it against the plan below${plan === null ? '' : ' (also in the plan section)'}:
- **Accept** → report the outcome to the user (what changed, how it was verified, anything open) and stop.
- **Send back** → call \`orchestrator_handoff(plan, notes)\` with the SAME plan and precise notes on what fails acceptance. Do not redo the work yourself.
Sending back counts a review round; after **${maxReviewRounds}** rounds you must either accept or report to the user that the work is incomplete.
On a "progress review" or "tool failures" notice, make the same decision.
${plan === null ? '' : `\n## Current plan\n<plan>\n${plan}\n</plan>`}`
}

export function executorSection(plan: string): string {
  return `${COMMON}

## Your role: EXECUTOR
Carry out the plan below exactly. Do not re-plan unless a re-plan trigger fires.

- Work step by step; run each step's verification before moving on.
- If the last handoff carried review notes, fix exactly those points first, then re-verify everything the acceptance criteria list.
- Blocked, or a re-plan trigger fires → stop and describe what happened; the planner decides next.
- **Done** = a final message summarizing what changed, how it was verified, and open issues, with **no tool call**. That returns control to the planner.

## Plan
<plan>
${plan}
</plan>`
}

/** One-line notices injected as user-role messages with a plugin source. */
export const NOTICES = {
  review: 'Executor stopped. Review its summary against the plan: hand back with notes (orchestrator_handoff) or report to the user.',
  progress: (steps: number) => `Progress review: the executor has run ${steps} steps. Review, then hand back with notes or report to the user.`,
  failures: (count: number) => `The executor hit ${count} consecutive tool failures. Review, then hand back with notes or report to the user.`,
  modelChanged: 'Orchestrator off: the model was switched by hand.',
  notConfigured: 'Orchestrator not activated: no executor model is configured (run /orchestrator config). Running as the planner model only.',
  sameModel: 'Orchestrator not activated: planner and executor are the same model. Running as the planner model only.',
} as const
