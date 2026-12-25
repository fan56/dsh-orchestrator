/**
 * Pure helpers for planner skill matching, deduplication, and `<skill_content>`
 * rendering.
 *
 * Runtime imports from `@deepseek-ai/dsh-skill` are deliberately avoided here
 * (type-only imports only) so Desktop's dual-closure guard never breaks on a
 * nested `@deepseek-ai/*` copy.
 */
import type { UserMessage } from '@deepseek-ai/dsh-llm'
import type { Session, SessionSeq } from '@deepseek-ai/dsh-session'
import type { SkillDefinition } from '@deepseek-ai/dsh-skill'
import type { PlanProofMode } from './types.js'

const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export function isSkillName(name: string): boolean {
  return SKILL_NAME.test(name)
}

const PROOF_PLACEHOLDER_RE = /(?:required|full|quick|none)/im
const PROOF_INLINE_RE = /^##\s*Proof\s*[:\u2014-]\s*(.+)$/im
const PROOF_BLOCK_RE = /^##\s*Proof\s*$/im

function isProofPlaceholderLine(line: string): boolean {
  return /^\s*</.test(line) && PROOF_PLACEHOLDER_RE.test(line)
}

function leadingProofToken(line: string): PlanProofMode | undefined {
  const cleaned = line.trim().replace(/^[-*•>\s`"'[\]()]+/, '')
  const match = /^([a-z]+)\b/i.exec(cleaned)
  if (match === null) return undefined
  const token = match[1]!.toLowerCase()
  if (token === 'none') return 'none'
  if (token === 'quick' || token === 'fast' || token === 'light') return 'quick'
  if (token === 'full' || token === 'required') return 'full'
  return undefined
}

/**
 * Parse a plan's `## Proof` declaration into one of three tiers: `full`, `quick`,
 * or `none`. Supports both inline (`## Proof: quick`) and block (`## Proof\nquick`)
 * forms. Template placeholder lines (`<full | quick | none — ...>`) never trigger.
 * The leading token on the first non-empty non-placeholder line wins so prose like
 * `quick — skip full proof-it-works` resolves to `'quick'`.
 */
export function parsePlanProofMode(plan: string): PlanProofMode {
  const inline = PROOF_INLINE_RE.exec(plan)
  let section: string
  if (inline !== null) {
    section = inline[1]!
  } else {
    const heading = PROOF_BLOCK_RE.exec(plan)
    if (heading === null) return 'none'
    const rest = plan.slice(heading.index + heading[0].length)
    const next = /^##\s/im.exec(rest)
    section = next === null ? rest : rest.slice(0, next.index)
  }

  const lines = section.split('\n')
    .map(l => l.trim())
    .filter(l => l !== '' && !isProofPlaceholderLine(l))
  if (lines.length === 0) return 'none'

  const first = leadingProofToken(lines[0]!)
  if (first !== undefined) return first

  const filtered = lines.join('\n')
  if (/(?<![\w<-])(?:required|full)(?![\w-])/im.test(filtered)) return 'full'
  if (/(?<![\w<-])(?:quick|fast)(?![\w-])/im.test(filtered)) return 'quick'
  return 'none'
}

/**
 * Legacy binary parser retained for callers that only ask whether the heavy
 * `proof-it-works` gate is required (`full` / legacy `required`).
 */
export function parsePlanProof(plan: string): 'required' | 'none' {
  return parsePlanProofMode(plan) === 'full' ? 'required' : 'none'
}

const PROOF_HEADING_EXISTS_RE = /^##\s*Proof(?:\s*[:\u2014-]|\s*$)/im
const SINGLE_MODE_TOKEN_RE = /^[-*•>\s`"'[\]()]*\b(?:none|quick|fast|light|full|required)\b\s*[`"'[\]()]*$/i

/**
 * Apply an explicit `proofMode` to a plan's `## Proof` section so the markdown
 * text and the structured handoff parameter always agree.
 */
export function applyPlanProofMode(plan: string, mode: PlanProofMode | undefined): string {
  if (mode === undefined) return plan
  if (PROOF_HEADING_EXISTS_RE.test(plan) && parsePlanProofMode(plan) === mode) {
    return plan
  }
  const inline = PROOF_INLINE_RE.exec(plan)
  if (inline !== null) {
    const body = inline[1]!.trim()
    const sepMatch = /^[^:\u2014-]*?([:\u2014-]\s*.*)$/.exec(body)
    const replaced = sepMatch !== null && !isProofPlaceholderLine(body)
      ? `## Proof: ${mode} ${sepMatch[1]!.trim()}`
      : `## Proof: ${mode}`
    return `${plan.slice(0, inline.index)}${replaced}${plan.slice(inline.index + inline[0].length)}`
  }
  const heading = PROOF_BLOCK_RE.exec(plan)
  if (heading !== null) {
    const afterHeadingIdx = heading.index + heading[0].length
    const rest = plan.slice(afterHeadingIdx)
    const next = /^##\s/im.exec(rest)
    const section = next === null ? rest : rest.slice(0, next.index)
    const afterSection = next === null ? '' : rest.slice(next.index)
    const sectionLines = section.replace(/^\r?\n/, '').split('\n')
    let firstIdx = -1
    for (let i = 0; i < sectionLines.length; i += 1) {
      if (sectionLines[i]!.trim() !== '') {
        firstIdx = i
        break
      }
    }
    if (firstIdx >= 0 && (SINGLE_MODE_TOKEN_RE.test(sectionLines[firstIdx]!) || isProofPlaceholderLine(sectionLines[firstIdx]!))) {
      sectionLines[firstIdx] = mode
    } else if (firstIdx >= 0) {
      sectionLines[firstIdx] = sectionLines[firstIdx]!.replace(
        /^([-*•>\s`"'[\]()]*)(?:none|quick|fast|light|full|required)\b/i,
        `$1${mode}`,
      )
      if (parsePlanProofMode(`## Proof\n${sectionLines.join('\n')}`) !== mode) {
        sectionLines.unshift(mode)
      }
    } else {
      return `${plan.slice(0, afterHeadingIdx)}\n${mode}${section}${afterSection}`
    }
    return `${plan.slice(0, afterHeadingIdx)}\n${sectionLines.join('\n')}${afterSection}`
  }
  return `${plan.trimEnd()}\n\n## Proof\n${mode}`
}

/**
 * Normalize `explicitMode` into the plan and truncate to `maxChars` while
 * guaranteeing the resulting `## Proof` tier is never lost or flipped.
 */
export function truncatePlanPreservingProof(
  plan: string,
  maxChars: number,
  explicitMode?: PlanProofMode,
): { plan: string, truncated: boolean } {
  const normalized = applyPlanProofMode(plan, explicitMode)
  if (normalized.length <= maxChars) {
    return { plan: normalized, truncated: false }
  }
  const mode = explicitMode ?? parsePlanProofMode(normalized)
  let cut = normalized.slice(0, maxChars)
  if (parsePlanProofMode(cut) !== mode) {
    const suffix = `\n\n## Proof\n${mode}`
    cut = `${normalized.slice(0, Math.max(0, maxChars - suffix.length))}${suffix}`
  }
  return { plan: cut, truncated: true }
}

/** Normalize configured skill names: trim, lowercase, drop invalid entries, deduplicate. */
export function normalizeConfiguredSkills(raw: readonly string[] | undefined): string[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const normalized = item.trim().toLowerCase()
    if (!isSkillName(normalized) || seen.has(normalized)) continue
    seen.add(normalized)
    out.push(normalized)
  }
  return out
}

function escapeAttr(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')
}

function escapeText(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function renderResourceHint(
  skill: Pick<SkillDefinition, 'provider' | 'resourceBase'>,
): string[] {
  const base = skill.resourceBase
  if (base === undefined) {
    return [
      `Resources for this skill are managed by provider "${escapeText(skill.provider)}".`,
      'Load referenced resources only as needed.',
    ]
  }
  switch (base.kind) {
    case 'directory':
      return [
        `Base directory for this skill: ${escapeText(base.path)}`,
        'Resolve relative paths mentioned by this skill against the base directory before using them. Load referenced resources only as needed.',
      ]
    case 'url':
      return [
        `Base URL for this skill: ${escapeText(base.url)}`,
        'Resolve relative URLs mentioned by this skill against the base URL before using them. Load referenced resources only as needed.',
      ]
    case 'opaque':
      return [
        `Resources for this skill: ${escapeText(base.description)}`,
        'Load referenced resources only as needed.',
      ]
  }
}

/** Render one loaded skill into the canonical `<skill_content>` wrapper. */
export function renderSkillContent(
  skill: Pick<SkillDefinition, 'name' | 'provider' | 'resourceBase' | 'content'>,
): string {
  const resourceHint = renderResourceHint(skill)
  return [
    `<skill_content name="${escapeAttr(skill.name)}">`,
    '<skill_resources>',
    ...resourceHint,
    '</skill_resources>',
    '',
    '<skill_instructions>',
    skill.content,
    '</skill_instructions>',
    '</skill_content>',
  ].join('\n')
}

function escapeRegex(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function mentionPatternsFor(name: string): RegExp[] {
  if (name.includes('-')) {
    const joined = name.split('-').map(escapeRegex).join('(?:-|\\s+)')
    return [new RegExp(`(?<![a-z0-9_/-])${joined}(?![a-z0-9_-])`, 'i')]
  }
  const escaped = escapeRegex(name)
  return [
    new RegExp(`\`${escaped}\``, 'i'),
    new RegExp(`(?<![a-z0-9_/-])${escaped}\\s*(?:skill|技能)(?![a-z0-9_-])`, 'i'),
    new RegExp(`(?:用|使用|调用|加载|启用|按照?|跑(?:一下|下)?|走(?:一下|下)?)\\s*(?:一下\\s*|下\\s*)?(?:[a-z0-9_\`-]+(?:\\s+[a-z0-9_\`-]+){0,3}\\s*(?:[、,，]|和|与|及|跟)\\s*){0,4}(?:the\\s+)?(?<!/)${escaped}(?![a-z0-9_-])`, 'i'),
    new RegExp(`(?<![a-z0-9_-])(?:use|run|load|invoke|call)\\s+(?:the\\s+)?(?<!/)${escaped}\\s+skill(?![a-z0-9_-])`, 'i'),
  ]
}

/**
 * Match user-only skill mentions in user / steering prose, skipping `/name`
 * slash gestures (which `@deepseek-ai/dsh-tool-skill` already injects).
 */
export function matchMentionedUserOnlySkills(
  messages: readonly UserMessage[],
  userOnlyNames: readonly string[],
): string[] {
  const texts: string[] = []
  for (const message of messages) {
    const kind = message.source?.kind as string | undefined
    if (kind !== 'user' && kind !== 'steering') continue
    for (const block of message.content ?? []) {
      if (block.type === 'text' && typeof block.text === 'string' && block.text !== '') {
        texts.push(block.text)
      }
    }
  }
  if (texts.length === 0) return []
  const combined = texts.join('\n')

  const matched: string[] = []
  const seen = new Set<string>()
  for (const rawName of userOnlyNames) {
    const name = rawName.trim().toLowerCase()
    if (!isSkillName(name) || seen.has(name)) continue
    seen.add(name)
    if (mentionPatternsFor(name).some(re => re.test(combined))) {
      matched.push(name)
    }
  }
  return matched
}

/** Skill names already injected in the current step's message batch. */
export function injectedSkillNamesIn(messages: readonly UserMessage[]): Set<string> {
  const names = new Set<string>()
  for (const message of messages) {
    const source = message.source as { kind?: unknown, name?: unknown } | undefined
    if (source?.kind === 'skill-invocation' && typeof source.name === 'string') {
      names.add(source.name)
    }
  }
  return names
}

const DEPENDENCY_METADATA_KEYS = ['depends', 'dependencies', 'requires', 'skills'] as const
const SKILL_TOOL_CLAUSE = /call(?:s|ing)?\s+the\s+skill\s+tool\b[^.\n;]*/gi
const QUOTED_SKILL_NAME = /["'`]([a-z0-9]+(?:-[a-z0-9]+)*)["'`]/gi

/**
 * Extract dependent skill names from structured frontmatter metadata
 * (`depends` / `dependencies` / `requires` / `skills`) and prose clauses
 * such as `Call the Skill tool with "grilling".`.
 */
export function extractSkillDependencies(
  skill: Pick<SkillDefinition, 'content' | 'metadata'>,
): string[] {
  const deps: string[] = []
  const seen = new Set<string>()
  const add = (raw: string): void => {
    const normalized = raw.trim().toLowerCase()
    if (!isSkillName(normalized) || seen.has(normalized)) return
    seen.add(normalized)
    deps.push(normalized)
  }

  if (typeof skill.metadata === 'object' && skill.metadata !== null) {
    for (const key of DEPENDENCY_METADATA_KEYS) {
      const value = skill.metadata[key]
      if (typeof value === 'string') {
        add(value)
      } else if (Array.isArray(value)) {
        for (const item of value) {
          if (typeof item === 'string') add(item)
        }
      }
    }
  }

  if (typeof skill.content === 'string' && skill.content !== '') {
    for (const clauseMatch of skill.content.matchAll(SKILL_TOOL_CLAUSE)) {
      for (const quotedMatch of clauseMatch[0].matchAll(QUOTED_SKILL_NAME)) {
        const candidate = quotedMatch[1]
        if (candidate !== undefined) add(candidate)
      }
    }
  }

  return deps
}

/** Extract dependent skill names referenced inside already-injected `skill-invocation` messages. */
export function extractDependenciesFromInjectedMessages(
  messages: readonly UserMessage[],
): string[] {
  const deps: string[] = []
  const seen = new Set<string>()
  for (const message of messages) {
    const source = message.source as { kind?: unknown } | undefined
    if (source?.kind !== 'skill-invocation') continue
    for (const block of message.content ?? []) {
      if (block.type !== 'text' || typeof block.text !== 'string') continue
      for (const dep of extractSkillDependencies({ content: block.text })) {
        if (!seen.has(dep)) {
          seen.add(dep)
          deps.push(dep)
        }
      }
    }
  }
  return deps
}

/** Skill names already present in the visible session surface. */
export function visibleSkillInvocationsIn(session: Session): Set<string> {
  const names = new Set<string>()
  const nodes = (session as { surface?: { nodes?: Iterable<unknown> } }).surface?.nodes
  if (nodes === undefined || typeof session.eventAt !== 'function') return names
  for (const seq of nodes) {
    const event = session.eventAt(seq as SessionSeq)
    if (event === undefined || event.type !== 'user/message') continue
    const source = (event.data as { source?: { kind?: unknown, name?: unknown } } | undefined)?.source
    if (source?.kind === 'skill-invocation' && typeof source.name === 'string') {
      names.add(source.name)
    }
  }
  return names
}
