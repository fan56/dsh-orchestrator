/**
 * Pure comparison rules for decision telemetry.
 *
 * These are deliberately free of I/O and session state: the agreement numbers
 * must be unit-testable without booting a loop. `index.ts` only collects the
 * facts (the planner's marker line, whether a handoff/create_goal tool was
 * called) and feeds them to these functions.
 *
 * @module decision/compare
 */
import type { DecisionSite } from './caller.js'

/** The planner's machine-readable classification marker, or 'unparsed'. */
export function plannerKindOf(text: string): string {
  const match = /^\s*classification:\s*(request|change|unrelated|status|cancel)\b/im.exec(text)
  return match === null ? 'unparsed' : match[1].toLowerCase()
}

/** Whether a review verdict agrees with the planner's own conclusion. */
export function reviewAgreement(verdict: string | number | undefined, didHandoff: boolean): boolean | undefined {
  const value = typeof verdict === 'number' ? String(verdict) : verdict
  if (value === undefined || value === 'user-needed' || value === '') return undefined
  return (value === 'accept') === !didHandoff
}

/** Whether a goal suggestion agrees with an actual `create_goal` tool call. */
export function goalAgreement(primary: string | number | undefined, didCreateGoal: boolean): boolean {
  const needsGoal = typeof primary === 'number' ? primary >= 0.5 : String(primary) === 'true'
  return needsGoal === didCreateGoal
}

/**
 * Tool names observed within one planner step. A fresh scope is created at
 * each executor→planner review transition and at each user turn, so a handoff
 * from the first pass cannot leak into the review step's agreement check.
 */
export class PlannerToolScope {
  private readonly names = new Set<string>()

  add(name: string): void { this.names.add(name) }
  has(name: string): boolean { return this.names.has(name) }
  clear(): void { this.names.clear() }
}

/** Whether an outcome kind should be written to the local log at all. */
export function shouldRecord(kind: 'ok' | 'failed' | 'off'): boolean {
  return kind !== 'off'
}

/** Which decision site the comparison belongs to (kept for call-site symmetry). */
export const COMPARABLE_SITES: readonly DecisionSite[] = ['classify', 'review', 'goal']
