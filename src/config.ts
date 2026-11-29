/**
 * User-editable configuration for the orchestrator virtual provider.
 *
 * Every leaf field is `.volatile()`: dsh-settings projects the static schema
 * into the entry's settings form, and volatile-only edits swap the live
 * references in place (no plugin remount). Values are read through `.get()`.
 *
 * Empty provider/model/effort strings are sentinels: the actual planner and
 * executor routes are chosen on the settings page before the virtual model is
 * useful. The numeric limits are scaffolding for the future orchestration loop.
 */
import z from '@deepseek-ai/schemastery'
import type { Volatile } from '@deepseek-ai/cordis'

export interface Config {
  planner: {
    provider: Volatile<string>
    model: Volatile<string>
    effort: Volatile<string>
  }
  executor: {
    provider: Volatile<string>
    model: Volatile<string>
    effort: Volatile<string>
  }
  maxPlannerSteps: Volatile<number>
  executorStepCap: Volatile<number>
  toolFailThreshold: Volatile<number>
  maxReviewRounds: Volatile<number>
  /** ⑤ user interjection mid-execution hands control back to the planner. */
  allowInterjection: Volatile<boolean>
}

export const Config = z.object({
  planner: z.object({
    provider: z.string().default('').volatile(),
    model: z.string().default('').volatile(),
    effort: z.string().default('').volatile(),
  }),
  executor: z.object({
    provider: z.string().default('').volatile(),
    model: z.string().default('').volatile(),
    effort: z.string().default('').volatile(),
  }),
  maxPlannerSteps: z.number().default(8).volatile(),
  executorStepCap: z.number().default(30).volatile(),
  toolFailThreshold: z.number().default(2).volatile(),
  maxReviewRounds: z.number().default(2).volatile(),
  allowInterjection: z.boolean().default(true).volatile(),
})
