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

const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export function isSkillName(name: string): boolean {
  return SKILL_NAME.test(name)
}

/**
 * Parse a plan's `## Proof` declaration. `required` counts only as a
 * standalone word inside the section (a template placeholder like
 * `<required | none — …>` does not trigger); the section runs to the next
 * `## ` heading or the end of the plan, never just to the line end.
 */
export function parsePlanProof(plan: string): 'required' | 'none' {
  // A template placeholder line (`<required | none — …>`) never triggers, even
  // though its explanation text contains a standalone `required`.
  const isPlaceholderLine = (text: string): boolean =>
    text.split('\n').some(line => /^\s*</.test(line) && /required/im.test(line))
  // Single-line form first: `## Proof: required` / `## Proof — none`.
  const inline = /^##\s*Proof\s*[:\u2014-]\s*(.+)$/im.exec(plan)
  if (inline !== null) return !isPlaceholderLine(inline[1]) && /(?<![\w<-])required(?![\w-])/im.test(inline[1]) ? 'required' : 'none'
  const heading = /^##\s*Proof\s*$/im.exec(plan)
  if (heading === undefined || heading === null) return 'none'
  const rest = plan.slice(heading.index + heading[0].length)
  const next = /^##\s/im.exec(rest)
  const section = next === null ? rest : rest.slice(0, next.index)
  if (isPlaceholderLine(section)) return 'none'
  return /(?<![\w<-])required(?![\w-])/im.test(section) ? 'required' : 'none'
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
