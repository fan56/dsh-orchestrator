/**
 * Lean bundled-skill loading, slash-skill helpers, and skill injection queue
 * computation for the orchestrator planner and executor.
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { UserMessage } from '@deepseek-ai/dsh-llm'
import { BUILTIN_SKILLS } from './builtin-skills.js'
import {
  extractDependenciesFromInjectedMessages,
  matchMentionedUserOnlySkills,
  parsePlanProofMode,
  renderSkillContent,
} from './skills.js'

/** Core planner skill preloaded on every first pass (plan-less). */
export const BUILTIN_PLANNER_CORE_SKILLS = ['grilling'] as const

/** On-demand bundled planner skills loaded only when mentioned or configured. */
export const BUILTIN_PLANNER_ON_DEMAND_SKILLS = ['grill-me', 'grill-with-docs', 'domain-modeling', 'wayfinder'] as const

/** The heavy proof gate skill, injected only when the plan declares `Proof: full` (or legacy `required`). */
export const PROOF_SKILL = 'proof-it-works' as const

/**
 * Bundled skills the loop may inject at all. Every other bundled skill
 * (`research`, `prototype`) tells the reader to dispatch a background agent,
 * which the planner cannot do, so dependency chasing skips them.
 */
export const PLANNER_INJECTABLE: ReadonlySet<string> = new Set([
  ...BUILTIN_PLANNER_CORE_SKILLS,
  ...BUILTIN_PLANNER_ON_DEMAND_SKILLS,
  PROOF_SKILL,
])

/** Upper bound on proxy-injected skills (direct + transitive) per step. */
export const MAX_SKILL_INJECTIONS = 12

/**
 * A whitespace-bounded `/name` token in a direct user message, identical to
 * `dsh-tool-skill`'s `SKILL_GESTURE`: only `source.kind === 'user'` text counts,
 * so no injected/steered source can forge a direct skill invocation.
 */
const SLASH_SKILL_GESTURE = /(^|\s)\/([a-z0-9]+(?:-[a-z0-9]+)*)(?=\s|$)/g

/** `/name` tokens from a step's direct user messages, deduped in first-seen order. */
export function slashSkillNames(messages: readonly UserMessage[]): string[] {
  const names: string[] = []
  for (const message of messages) {
    if ((message.source as { kind?: unknown } | undefined)?.kind !== 'user') continue
    SLASH_SKILL_GESTURE.lastIndex = 0
    for (const block of message.content ?? []) {
      if (block.type !== 'text' || typeof block.text !== 'string') continue
      SLASH_SKILL_GESTURE.lastIndex = 0
      for (const match of block.text.matchAll(SLASH_SKILL_GESTURE)) {
        const skillName = match[2]
        if (skillName !== undefined && !names.includes(skillName)) names.push(skillName)
      }
    }
  }
  return names
}

/** A minimal, schema-conformant plan for a direct skill run (Proof: none, single step). */
export function skillRunPlan(skillName: string): string {
  return [
    `# ${skillName} 直接执行`,
    '',
    '## Goal',
    `按用户以 /${skillName} 直接调用的 user-only 技能指令完成工作，产出技能要求的文件。`,
    '',
    '## Steps',
    `1. 严格按注入的 <skill_content name="${skillName}"> 执行，产出技能要求的文件 — verify: 读回产物文件确认内容非空`,
    '',
    '## Tests & Verification',
    '- 读回产物文件确认内容非空且符合技能要求。',
    '',
    '## Proof',
    'none',
    '',
    '## Acceptance criteria',
    '- 产物文件存在且内容非空；技能指令中的每一条要求都已落实。',
    '',
    '## Return contract',
    '- 变更文件列表、产物核对结果、未决问题（如有）。',
    '',
    '## Re-plan triggers',
    '- 技能正文与用户参数冲突，或产物无法写入目标位置时，停止并报告给 planner。',
  ].join('\n')
}

/** Package root (works from src/ at dev time and lib/ when installed). */
export const PACKAGE_ROOT = (() => {
  const dir = dirname(fileURLToPath(import.meta.url))
  const marker = (base: string): string => join(base, 'package.json')
  for (const candidate of [dir, join(dir, '..')]) {
    if (existsSync(marker(candidate))) return candidate
  }
  return join(dir, '..')
})()

/**
 * Strip a leading YAML frontmatter block (`---` / body / `---`) from a vendored
 * SKILL.md so `content` matches the shape served by filesystem skill providers.
 */
export function stripFrontmatter(raw: string): string {
  const firstLineEnd = raw.indexOf('\n')
  if (firstLineEnd < 0 || raw.slice(0, firstLineEnd).replace(/\r$/, '') !== '---') return raw
  let lineStart = firstLineEnd + 1
  while (lineStart <= raw.length) {
    const nextNewline = raw.indexOf('\n', lineStart)
    const lineEnd = nextNewline < 0 ? raw.length : nextNewline
    if (raw.slice(lineStart, lineEnd).replace(/\r$/, '') === '---') {
      return raw.slice(nextNewline < 0 ? raw.length : nextNewline + 1).trim()
    }
    if (nextNewline < 0) return raw
    lineStart = nextNewline + 1
  }
  return raw
}

/** The body of one bundled skill, or undefined when the package lacks it. */
export interface BuiltinBody {
  readonly name: string
  readonly content: string
  readonly resourceBase: { kind: 'directory', path: string }
}

const BUILTIN_CACHE = new Map<string, BuiltinBody | null>()

/**
 * Read a bundled skill straight from the package's `skills/` tree (cached in memory).
 * Never consults the skills service, so a user's same-named copy cannot shadow it.
 */
export function readBuiltin(skillName: string): BuiltinBody | undefined {
  if (BUILTIN_CACHE.has(skillName)) {
    return BUILTIN_CACHE.get(skillName) ?? undefined
  }
  const skill = BUILTIN_SKILLS.find(entry => entry.name === skillName)
  if (skill === undefined) {
    BUILTIN_CACHE.set(skillName, null)
    return undefined
  }
  try {
    const body: BuiltinBody = {
      name: skill.name,
      content: stripFrontmatter(readFileSync(join(PACKAGE_ROOT, skill.contentPath), 'utf8')),
      resourceBase: { kind: 'directory', path: join(PACKAGE_ROOT, dirname(skill.contentPath)) },
    }
    BUILTIN_CACHE.set(skillName, body)
    return body
  } catch {
    BUILTIN_CACHE.set(skillName, null)
    return undefined
  }
}

/** One skill injection: the canonical `<skill_content>` block as instructions context. */
export function skillInvocationMessage(skill: { name: string, content: string, provider: string, resourceBase?: unknown }): UserMessage {
  return createUserMessage({
    content: [{ type: 'text', text: renderSkillContent(skill as never) }],
    source: { kind: 'skill-invocation', name: skill.name, form: 'instructions' },
  })
}

/** Can this user skill body be injected at all? (Built-ins skip this check.) */
export function isInvocable(skill: unknown): boolean {
  if (typeof skill !== 'object' || skill === null) return false
  const invocation = (skill as { invocation?: { userInvocable?: boolean, modelInvocable?: boolean } }).invocation
  return invocation?.userInvocable === true || invocation?.modelInvocable === true
}

export interface CollectSkillQueueOptions {
  role: 'planner' | 'executor'
  plan: string | null
  hasUser: boolean
  messages: readonly UserMessage[]
  configuredSkills: readonly string[]
  visible: ReadonlySet<string>
  alreadyInjected: ReadonlySet<string>
  decisionMessages: readonly UserMessage[]
  userOnlyNames: readonly string[]
}

/**
 * Compute the ordered, deduplicated skill injection queue for one step.
 * - Planner first pass preloads only the lean core (`grilling`); heavier
 *   bundled skills (`grill-me`, `grill-with-docs`, `domain-modeling`, `wayfinder`)
 *   load on demand when mentioned or configured.
 * - `proof-it-works` injects only when the plan declares `Proof: full` (or legacy `required`).
 */
export function collectBuiltinSkillQueue(options: CollectSkillQueueOptions): string[] {
  const queue: string[] = []
  const queued = new Set<string>()
  const enqueue = (skillName: string): void => {
    if (!queued.has(skillName) && !options.alreadyInjected.has(skillName)) {
      queued.add(skillName)
      queue.push(skillName)
    }
  }

  const proofFull = options.plan !== null && parsePlanProofMode(options.plan) === 'full'

  if (options.role === 'planner') {
    if (options.hasUser) {
      for (const configured of options.configuredSkills) {
        if (!options.visible.has(configured)) enqueue(configured)
      }
      if (options.plan === null) {
        for (const core of BUILTIN_PLANNER_CORE_SKILLS) enqueue(core)
      }
    }
    if (proofFull) enqueue(PROOF_SKILL)
    const mentionCandidates = [...BUILTIN_PLANNER_ON_DEMAND_SKILLS, ...options.userOnlyNames]
    for (const mentioned of matchMentionedUserOnlySkills(options.messages, mentionCandidates)) {
      enqueue(mentioned)
    }
    for (const dep of extractDependenciesFromInjectedMessages(options.decisionMessages)) {
      if (!options.visible.has(dep)) enqueue(dep)
    }
  } else {
    // Executor: only the heavy proof gate when explicitly chosen as `full`.
    if (proofFull) enqueue(PROOF_SKILL)
  }

  return queue
}
