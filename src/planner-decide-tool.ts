/**
 * Planner-callable decision model tool (`orchestrator_decide`).
 *
 * Reuses the plugin's existing `DecisionCaller` (backend/model/key/timeout/stats)
 * so the planner can ask fast, calibrated `choice` / `noul` / `score` questions
 * (proof tier selection, risk/ambiguity triage, option ranking, review criteria checks)
 * with built-in outbound credential gating and fail-open error handling.
 */
import type { Session } from '@deepseek-ai/dsh-session'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { JevAnswers, JevQuestion, JevQuestions } from '@aiwayds/dsh-jev-core'
import type { DecisionCustomResult } from './decision/caller.js'
import type { Role } from './types.js'

export const DECIDE = 'orchestrator_decide'

const QUESTION_KEY_RE = /^[A-Za-z][A-Za-z0-9_-]{0,47}$/
const MAX_DECIDE_QUESTIONS = 8
const MAX_INSTRUCTION_CHARS = 1000
const MIN_OPTIONS = 2
const MAX_OPTIONS = 10

interface SecretRule {
  readonly pattern: string
  readonly re: RegExp
}

/**
 * Outbound credential scan matching `dsh-jev-mcp`. Prefixed token patterns require
 * >= 20 trailing chars so prose mentioning a prefix (e.g. "set an sk-or-v1- key")
 * never false-positives.
 */
const SECRET_RULES: readonly SecretRule[] = [
  { pattern: 'pem_private_key', re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/ },
  { pattern: 'jwt', re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/ },
  { pattern: 'aws_access_key', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { pattern: 'openrouter_key', re: /sk-or-v1-[A-Za-z0-9_-]{20,}/ },
  { pattern: 'anthropic_key', re: /sk-ant-[A-Za-z0-9_-]{20,}/ },
  { pattern: 'openai_project_key', re: /sk-proj-[A-Za-z0-9_-]{20,}/ },
  { pattern: 'openai_key', re: /(?<![A-Za-z0-9_-])sk-[A-Za-z0-9_-]{20,}/ },
  { pattern: 'github_token', re: /ghp_[A-Za-z0-9]{20,}/ },
  { pattern: 'github_pat', re: /github_pat_[A-Za-z0-9_]{20,}/ },
  { pattern: 'gitlab_pat', re: /glpat-[A-Za-z0-9_-]{20,}/ },
  { pattern: 'slack_token', re: /xox[baprs]-[A-Za-z0-9-]{20,}/ },
  { pattern: 'google_api_key', re: /AIza[A-Za-z0-9_-]{20,}/ },
]

/** Scan a serialized outbound payload; returns only the matched pattern name (never the secret). */
export function scanOutboundSecrets(payload: string): { pattern: string } | undefined {
  for (const rule of SECRET_RULES) {
    if (rule.re.test(payload)) return { pattern: rule.pattern }
  }
  return undefined
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Validate and normalize planner-supplied questions (auto-fills bilateral `noul` criteria). */
export function normalizeDecisionQuestions(
  raw: unknown,
): { ok: true, questions: JevQuestions } | { ok: false, error: string } {
  if (!isPlainObject(raw)) {
    return { ok: false, error: 'questions must be a JSON object mapping question keys to question specs' }
  }
  const entries = Object.entries(raw)
  if (entries.length === 0 || entries.length > MAX_DECIDE_QUESTIONS) {
    return { ok: false, error: `questions must contain between 1 and ${MAX_DECIDE_QUESTIONS} entries` }
  }

  const normalized: JevQuestions = {}
  for (const [key, spec] of entries) {
    if (!QUESTION_KEY_RE.test(key)) {
      return { ok: false, error: `invalid question key "${key}" (must match ${QUESTION_KEY_RE.source})` }
    }
    if (!isPlainObject(spec)) {
      return { ok: false, error: `question "${key}" must be an object` }
    }
    const type = spec['type']
    if (type !== 'choice' && type !== 'noul' && type !== 'score') {
      return { ok: false, error: `question "${key}" type must be "choice", "noul", or "score"` }
    }
    const rawInstructions = spec['instructions']
    if (typeof rawInstructions !== 'string' || rawInstructions.trim() === '') {
      return { ok: false, error: `question "${key}" instructions must be a non-empty string` }
    }
    const instructions = rawInstructions.trim()
    if (instructions.length > MAX_INSTRUCTION_CHARS) {
      return { ok: false, error: `question "${key}" instructions exceeds ${MAX_INSTRUCTION_CHARS} characters` }
    }

    const rawCriteria = spec['criteria']
    if (type === 'choice') {
      if (!isPlainObject(rawCriteria)) {
        return { ok: false, error: `choice question "${key}" criteria must be an object of option -> description` }
      }
      const opts = Object.entries(rawCriteria)
      if (opts.length < MIN_OPTIONS || opts.length > MAX_OPTIONS) {
        return { ok: false, error: `choice question "${key}" criteria must have ${MIN_OPTIONS}-${MAX_OPTIONS} options` }
      }
      const criteria: Record<string, string> = {}
      for (const [opt, desc] of opts) {
        if (opt.trim() === '' || typeof desc !== 'string' || desc.trim() === '') {
          return { ok: false, error: `choice question "${key}" option "${opt}" must have a non-empty description` }
        }
        criteria[opt] = desc.trim()
      }
      normalized[key] = { type, instructions, criteria } satisfies JevQuestion
    } else if (type === 'noul') {
      if (rawCriteria === undefined) {
        normalized[key] = {
          type,
          instructions,
          criteria: { true: instructions, false: `NOT: ${instructions}` },
        } satisfies JevQuestion
      } else {
        if (!isPlainObject(rawCriteria)) {
          return { ok: false, error: `noul question "${key}" criteria must be an object with "true" and "false"` }
        }
        const t = rawCriteria['true']
        const f = rawCriteria['false']
        if (typeof t !== 'string' || t.trim() === '' || typeof f !== 'string' || f.trim() === '') {
          return { ok: false, error: `noul question "${key}" criteria must define non-empty "true" and "false" strings` }
        }
        normalized[key] = { type, instructions, criteria: { true: t.trim(), false: f.trim() } } satisfies JevQuestion
      }
    } else {
      if (!Array.isArray(rawCriteria) || rawCriteria.length < MIN_OPTIONS || rawCriteria.length > MAX_OPTIONS) {
        return { ok: false, error: `score question "${key}" criteria must be an array of ${MIN_OPTIONS}-${MAX_OPTIONS} strings` }
      }
      const levels: string[] = []
      for (let i = 0; i < rawCriteria.length; i += 1) {
        const level = rawCriteria[i]
        if (typeof level !== 'string' || level.trim() === '') {
          return { ok: false, error: `score question "${key}" criteria[${i}] must be a non-empty string` }
        }
        levels.push(level.trim())
      }
      normalized[key] = { type, instructions, criteria: levels } satisfies JevQuestion
    }
  }
  return { ok: true, questions: normalized }
}

export interface DecisionToolOutput {
  ok: boolean
  model?: string
  latencyMs?: number
  truncated?: boolean
  answers?: JevAnswers
  code?: string
  message?: string
  fallback?: 'decide_directly'
}

/** Render a concise, scannable multi-line summary of decision answers or error. */
export function formatDecisionToolText(result: DecisionToolOutput): string {
  if (!result.ok) {
    return `orchestrator_decide unavailable (${result.code ?? 'error'}): ${result.message ?? 'no judgement returned'} — Fall back and decide directly yourself using the prompt rules.`
  }
  const header = `Decision (${result.model ?? 'unknown'}, ${result.latencyMs ?? 0}ms${result.truncated ? ', state truncated' : ''}):`
  const lines = [header]
  const answers = result.answers ?? {}
  for (const [key, ans] of Object.entries(answers)) {
    if (ans.kind === 'choice') {
      const conf = ans.confidence === null ? 'n/a' : ans.confidence.toFixed(2)
      const topProbs = ans.probabilities === null
        ? ''
        : ` [${Object.entries(ans.probabilities).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k}=${v.toFixed(2)}`).join(', ')}]`
      lines.push(`- ${key}: choice=${ans.value} (conf=${conf})${topProbs}`)
    } else if (ans.kind === 'noul') {
      lines.push(`- ${key}: noul=${ans.value.toFixed(2)}`)
    } else {
      const conf = ans.confidence === null ? 'n/a' : ans.confidence.toFixed(2)
      const legend = ans.legend === null ? '' : ` (${ans.legend})`
      lines.push(`- ${key}: score=${ans.value.toFixed(2)}${legend} (conf=${conf})`)
    }
  }
  return lines.join('\n')
}

export interface PlannerDecideToolDeps {
  getRole(session: Session): Role | null
  isEnabled(): boolean
  timeoutMs(): number
  decide(state: string, questions: JevQuestions, signal?: AbortSignal): Promise<DecisionCustomResult>
  flushPendingUserRole(session: Session): void
}

function combinedAbortSignal(signal: AbortSignal | undefined, ms: number): AbortSignal | undefined {
  if (signal === undefined) return ms > 0 ? AbortSignal.timeout(ms) : undefined
  return ms > 0 ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : signal
}

type LocalJson = string | number | boolean | null | LocalJson[] | { [key: string]: LocalJson }

export function createPlannerDecideTool(deps: PlannerDecideToolDeps) {
  return defineTool({
    name: DECIDE,
    description: 'Planner only. Ask the configured decision model (Jev / Gemini Decisions) 1-8 fast, calibrated typed questions (`choice`, `noul`, `score`) over a concise `state` — useful for proof tier (`full|quick|none`), risk/ambiguity triage, option ranking, and review criteria checks. Never pass raw secrets or credentials in `state` or `questions`.',
    parameters: {
      state: {
        type: 'string',
        required: true,
        description: 'Concise, secret-free context being judged.',
      },
      questions: {
        type: 'object',
        required: true,
        additionalProperties: true,
        description: 'Map of 1-8 question keys to `{ type: "choice"|"noul"|"score", instructions, criteria? }`. `choice` criteria is `{ option: desc }`; `score` criteria is `string[]` (2-10 levels); `noul` criteria is optional `{ true, false }` (auto-filled bilaterally if omitted).',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: true,
      },
      render: (_args, out) => [{
        type: 'text',
        text: formatDecisionToolText(out as unknown as DecisionToolOutput),
      }],
    },
    execute: async (args, exec): Promise<Record<string, LocalJson>> => {
      const agent = exec.agent
      if (agent === undefined) throw new Error(`${DECIDE} needs an agent`)
      deps.flushPendingUserRole(agent.session)
      if (deps.getRole(agent.session) !== 'planner') {
        throw new Error(`executor cannot call ${DECIDE}`)
      }
      if (!deps.isEnabled()) {
        return {
          ok: false,
          code: 'disabled',
          message: 'Decision layer is disabled (enable decisionEnabled in orchestrator settings).',
          fallback: 'decide_directly',
        }
      }
      const trimmedState = typeof args.state === 'string' ? args.state.trim() : ''
      if (trimmedState === '') {
        return {
          ok: false,
          code: 'invalid_input',
          message: 'state must be a non-empty string',
          fallback: 'decide_directly',
        }
      }
      const normalized = normalizeDecisionQuestions(args.questions)
      if (!normalized.ok) {
        return {
          ok: false,
          code: 'invalid_input',
          message: normalized.error,
          fallback: 'decide_directly',
        }
      }
      const serialized = JSON.stringify({ state: trimmedState, questions: normalized.questions })
      const hit = scanOutboundSecrets(serialized)
      if (hit !== undefined) {
        return {
          ok: false,
          code: 'secret_blocked',
          message: `Outbound payload matched credential pattern (${hit.pattern}); redact secrets and retry.`,
          fallback: 'decide_directly',
        }
      }
      const result = await deps.decide(
        trimmedState,
        normalized.questions,
        combinedAbortSignal(exec.signal, deps.timeoutMs()),
      )
      if (result.kind === 'off') {
        return {
          ok: false,
          code: 'off',
          message: 'Decision call skipped (disabled or cancelled).',
          fallback: 'decide_directly',
        }
      }
      if (result.kind === 'failed') {
        return {
          ok: false,
          code: result.code,
          message: result.message,
          fallback: 'decide_directly',
        }
      }
      return {
        ok: true,
        model: result.model,
        latencyMs: result.latencyMs,
        truncated: result.truncated,
        answers: JSON.parse(JSON.stringify(result.answers)) as never,
      }
    },
  })
}
