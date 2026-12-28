/**
 * Pure predicates behind the loop's stop guards (0.5.2).
 *
 * Two failure modes motivated them, both observed in real sessions:
 *
 *  - a review-round planner concluding "review passed, continue" and ending
 *    the turn with plain prose. A reply with no tool call is the loop's only
 *    "end of round" signal, so the loop stopped with the plan unfinished;
 *  - a planner following a grilling/wayfinder skill writing its questions
 *    into the reply body (`❓ **Q1** …`) instead of calling
 *    `ask_user_question`, so the user was never actually asked.
 *
 * Everything here is pure and synchronous: the turn-stopping hook calls these
 * once per turn, and the unit tests drive them directly.
 */
import type { PhaseTimelineSnapshot, PhaseTodoItem } from './types.js'

/**
 * Wording a planner uses when it is genuinely reporting a delivery. Deliberately
 * narrow: "review passed" or "looks good" must NOT count, because those are the
 * exact phrasings that used to end a round mid-plan. Both languages are matched
 * because the role prompts tell the planner to write in the user's language.
 */
const DELIVERY_PATTERNS: readonly RegExp[] = [
  /已完成/,
  /已交付/,
  /交付完成/,
  /全部通过/,
  /已验证/,
  /验收通过/,
  /\bAccept(?:ed)?\b/i,
  /\bDone\b/i,
  /\bcomplete(?:d)?\b/i,
  /\bshipped\b/i,
]

/** Does this planner text read as a delivery report rather than a mid-plan remark? */
export function looksDelivered(text: string): boolean {
  if (text.trim() === '') return false
  return DELIVERY_PATTERNS.some(pattern => pattern.test(text))
}

/** Every todo finished — the structured half of "the plan is done". */
export function allTodosCompleted(todos: readonly PhaseTodoItem[]): boolean {
  return todos.length > 0 && todos.every(todo => todo.status === 'completed')
}

/** True when a Timeline snapshot still has runnable leaves (`active` or `pending`). */
export function hasRunnableTimelineWork(tl: PhaseTimelineSnapshot | null | undefined): boolean {
  return tl != null && (tl.counts.active > 0 || tl.counts.pending > 0)
}

/**
 * Whether structured plan work is settled enough to allow closing a round.
 * In Timeline mode, only `active` and `pending` leaves hold Guard 2 open;
 * user-paused (`paused`) and `blocked` leaves do NOT trigger auto-resume.
 */
export function isPlanWorkSettled(state: {
  timeline?: PhaseTimelineSnapshot | null
  timelinePlanTreeId?: string | null
  sessionTodos: readonly PhaseTodoItem[]
}): boolean {
  if (state.timelinePlanTreeId != null && state.timeline != null && state.timeline.counts.total > 0) {
    return !hasRunnableTimelineWork(state.timeline)
  }
  return allTodosCompleted(state.sessionTodos)
}

/**
 * A grilling round written as prose: `❓ **Q1** …` (the skill's own format) or a
 * bare `Q1 - …` / `Q1: …` line. Either shape means the questions never reached
 * `ask_user_question`.
 */
const INLINE_QUESTION_PATTERNS: readonly RegExp[] = [
  /❓\s*\*\*Q\d+/,
  /^\s*Q\d+\s*[-—:]/m,
]

/** Did the planner write questions into its reply body instead of asking them? */
export function hasInlineQuestions(text: string): boolean {
  if (text.trim() === '') return false
  return INLINE_QUESTION_PATTERNS.some(pattern => pattern.test(text))
}
