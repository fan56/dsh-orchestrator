/**
 * The three decision call sites' *content*: the questions each site asks and
 * the wording each site injects. Pure — no I/O, no config, no session. The
 * runtime wrapper that actually calls a model lives in ./caller.ts; keeping the
 * wording here is what makes "what does the planner get injected?" reviewable
 * and unit-testable without a network or a session.
 *
 * Two design rules run through every question set:
 *
 * - **One narrow thing per question.** A decision model is accurate when each
 *   question is specific ("does a criterion reject this report?"), and it
 *   cannot follow a multi-step chain. So verdicts are split into separate
 *   questions rather than compounding them into one.
 * - **Criteria descriptions carry the boundary**, because the criteria are the
 *   only place the model learns the definition at call time. "change" is not
 *   "any new instruction": it is specifically a change to what "done" looks
 *   like (the 2026-12-04 grilling). Implementation detail inside the current
 *   plan is not a change.
 *
 * The questions are deep-frozen: they are constants, and a caller mutating one
 * would silently change every later session's classification. The wire layer
 * deep-clones before sending (jev-core's `buildRequestBody`), so freezing is
 * free.
 *
 * @module decision/sites
 */
import type { JevQuestions } from '@aiwayds/dsh-jev-core'

/** Deep-freeze a question set (records and arrays, not just the top level). */
function frozen<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const entry of Object.values(value as Record<string, unknown>)) frozen(entry)
    Object.freeze(value)
  }
  return value
}

/** The five kinds of incoming user message (2026-12-04 grilling). */
export const CLASSIFY_KINDS = ['request', 'change', 'unrelated', 'status', 'cancel'] as const
export type ClassifyKind = typeof CLASSIFY_KINDS[number]

/** The review verdicts a report can get. */
export const REVIEW_VERDICTS = ['accept', 'send-back', 'user-needed'] as const
export type ReviewVerdict = typeof REVIEW_VERDICTS[number]

/**
 * Input classification: what kind of turn is this, and does it bundle several
 * unrelated asks? `multi` exists because the kind question is single-choice
 * while one message can carry two jobs ("fix the bug AND also change the goal").
 */
export function classifyQuestions(): JevQuestions {
  return frozen({
    kind: {
      type: 'choice',
      instructions: 'Which single category best describes what this user message asks for?',
      criteria: {
        request: 'Asks for work to be done: a task, a feature, a fix, an investigation, or a question about how to do something. The default for actionable messages.',
        change: 'Changes what "done" looks like for work already agreed: a different outcome, a different acceptance criterion, a reversal of an earlier decision. An implementation detail inside the current plan is NOT a change; it is still a request.',
        unrelated: 'A question or remark that has nothing to do with the work in progress and asks for no change to it: general knowledge, another project, chat.',
        status: 'Asks where things stand right now: progress, what is running, what is left. Wants an answer, not new work.',
        cancel: 'Stops or abandons the work in progress, or withdraws an earlier request.',
      },
    },
    multi: {
      type: 'noul',
      instructions: 'Does this message bundle two or more independent asks that would each deserve their own turn?',
      criteria: {
        true: 'It contains two or more independent asks that would each deserve their own turn.',
        false: 'It is one coherent ask, even if it has several parts that belong together.',
      },
    },
  } satisfies JevQuestions)
}

/**
 * Review screening: is the executor's report good enough to accept, does it
 * need another round, or does it need the user?
 */
export function reviewQuestions(): JevQuestions {
  return frozen({
    verdict: {
      type: 'choice',
      instructions: "The executor's report follows. Does it satisfy the plan and its acceptance criteria?",
      criteria: {
        accept: 'Every step of the plan is done and the stated acceptance criteria are demonstrably met; anything omitted is explicitly reported as out of scope. No further work is needed on this plan.',
        'send-back': 'The plan is not finished, a step failed or was skipped, an acceptance criterion is unmet, or the report claims completion without stating how it was verified.',
        'user-needed': 'The executor is blocked on information or a decision only the user can give: a credential, an access grant, a product choice, a confirmation. More executor rounds cannot unblock it.',
      },
    },
    criteria_met: {
      type: 'noul',
      instructions: 'Does the report state, concretely, how each acceptance criterion was verified (a command, a test, a file, an observation)?',
      criteria: {
        true: 'Every acceptance criterion has a concrete verification statement.',
        false: 'At least one criterion is claimed without stating how it was checked.',
      },
    },
  } satisfies JevQuestions)
}

/**
 * Goal lifecycle: does this session actually need a goal, and does the work
 * look complete enough to consider closing one? The planner still owns both
 * decisions (a goal needs the user's confirmation), so these are hints.
 */
export function goalQuestions(): JevQuestions {
  return frozen({
    needs_goal: {
      type: 'noul',
      instructions: 'Will this task realistically need three or more planner-to-executor handoffs, or continue across separate sessions?',
      criteria: {
        true: 'It is a multi-step build, a migration, or a long investigation that will need several review rounds or a later session.',
        false: 'It is a single focused change or a question that one executor round can finish.',
      },
    },
    looks_complete: {
      type: 'noul',
      instructions: 'Does the work described look fully finished, with nothing obviously left to do?',
      criteria: {
        true: 'The description shows the work finished and verified, with no remaining step.',
        false: 'Work remains, or the description does not show it is finished.',
      },
    },
  } satisfies JevQuestions)
}

/** Format a confidence as two decimals; `n/a` when the model gave none. */
function fmt(confidence: number | undefined): string {
  return confidence === undefined ? 'n/a' : confidence.toFixed(2)
}

/**
 * The notice injected for a classified user turn.
 *
 * The planner still emits its own classification marker line: this is an
 * input to its decision, not a replacement for the machine-checkable output
 * discipline. When the model cannot pick cleanly the notice says so instead of
 * inventing certainty.
 */
export function renderClassifyNotice(
  answers: { kind?: { value: string, confidence?: number }, multi?: { value: number } } | undefined,
): string | undefined {
  const kind = answers?.kind
  if (kind === undefined) return undefined
  const multi = answers?.multi
  const bundled = multi !== undefined && multi.value >= 0.5
  const lines = [
    `Decision layer classified this message: ${kind.value} (confidence ${fmt(kind.confidence)}).`,
  ]
  if (bundled) {
    lines.push('It appears to bundle more than one independent ask: split them, and treat each in its own turn.')
  }
  lines.push('This is an input to your own classification, not a replacement for the marker line you must still emit. Emit that marker line on its own line as exactly: `Classification: request|change|unrelated|status|cancel`')
  return lines.join('\n')
}

/**
 * The review hint injected into the planner's review prompt. `hint` mode only:
 * the planner still decides, this just tells it what the screener saw.
 */
export function renderReviewHint(
  answers: { verdict?: { value: string, confidence?: number }, criteria_met?: { value: number } } | undefined,
): string | undefined {
  const verdict = answers?.verdict
  if (verdict === undefined) return undefined
  const criteria = answers?.criteria_met
  const lines = [
    `Decision layer reviewed the executor's report: ${verdict.value} (confidence ${fmt(verdict.confidence)}).`,
  ]
  if (criteria !== undefined) {
    lines.push(criteria.value >= 0.5
      ? 'It reads the report as stating how each acceptance criterion was verified.'
      : 'It reads the report as claiming at least one criterion without stating how it was checked.')
  }
  lines.push('This is advisory: your review decides.')
  return lines.join('\n')
}

/** The goal hint appended to the planner's `## Session goal` section on a first pass. */
export function renderGoalHint(
  answers: { needs_goal?: { value: number }, looks_complete?: { value: number } } | undefined,
): string | undefined {
  if (answers?.needs_goal === undefined && answers?.looks_complete === undefined) return undefined
  const needs = answers?.needs_goal
  const complete = answers?.looks_complete
  const lines: string[] = []
  if (needs !== undefined) {
    lines.push(needs.value >= 0.5
      ? 'Decision layer suggests this task needs a session goal (it looks like three or more handoffs, or cross-session work). Consider proposing one with `ask_user_question`, then `create_goal` if the user confirms.'
      : 'Decision layer suggests this task does NOT need a session goal (one executor round should finish it).')
  }
  if (complete !== undefined) {
    lines.push(complete.value >= 0.5
      ? 'Decision layer reads the described work as finished.'
      : 'Decision layer reads the described work as having something left to do.')
  }
  return lines.length === 0 ? undefined : lines.join('\n')
}
