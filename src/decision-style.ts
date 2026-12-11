/**
 * Decision style (plan-execution gate): before a session's first plan is
 * written, the loop asks the user once — a multi-select panel — which
 * categories of decisions need their explicit sign-off. Checked categories
 * need the user (the planner must carry such decisions to
 * `ask_user_question`); unchecked categories the planner / plan decides on
 * its own. The ask rides the session's goal-setting moment (the `create_goal`
 * entry, i.e. before the goal is accepted and the planner starts producing
 * the plan); a session that never sets a goal is asked before its first plan
 * commits at the handoff. The answer lasts the whole session and lives in
 * plugin memory only.
 *
 * Pure parts here so the fold from the panel answer to the session style is
 * unit-tested; `index.ts` supplies the live ask service and the per-session
 * storage. The planner re-asks with the SAME question id to overwrite the
 * selection when the user explicitly requests it, and a late answer through
 * the host's `user-question-reply` channel updates the selection too.
 *
 * Since 1.3.0 the style is a CONFIG value first: `askStyle` in the plugin
 * config (workspace override → global) is parsed by {@link styleFromAskStyle}
 * and short-circuits the panel entirely. The panel survives only as the
 * first-time fallback when neither layer is configured, and its answer is
 * written back to the GLOBAL `askStyle`, so later sessions never ask again.
 *
 * @module decision-style
 */
import type { AskUserQuestionItem, AskUserQuestionAnswerItem } from '@deepseek-ai/dsh-user-questions'

/** The panel's question id. The planner's re-ask uses the SAME id to overwrite. */
export const DECISION_STYLE_ID = 'decision-style'

/** The fixed categories offered by the panel; anything else arrives as the answer's free text. */
export const DECISION_STYLE_CATEGORIES = ['技术问题', '安全问题', '需求变化'] as const

/**
 * How long the first-ask panel waits unattended before it gives up and the
 * loop degrades to all-agent decisions (5 minutes). Tests inject a shorter
 * deadline through the orchestrator's `decisionStyleAskDeadlineMs` seam.
 */
export const DECISION_STYLE_ASK_TIMEOUT_MS = 5 * 60 * 1000

/** One session's recorded style. Absent from the store = the ask has not happened yet. */
export interface DecisionStyle {
  /** The first-plan ask already happened — answered, or degraded to unanswered. */
  asked: boolean
  /** A real answer landed (the first-plan panel, or a planner re-ask). */
  answered: boolean
  /** Categories that need the user's sign-off; empty = every category is agent-decided. */
  categories: string[]
}

/** The multi-select panel shown once per session, at goal setting (before the first plan is written). */
export function decisionStyleQuestion(): AskUserQuestionItem {
  return {
    id: DECISION_STYLE_ID,
    header: '决策风格',
    question: '本会话中，哪些类别的决策需要你拍板？（可多选）',
    detail: [
      '在设定会话目标时（planner 动笔写第一个 plan 之前）弹出一次。',
      '勾选 = 该类别的决策需要你确认后才能定；不勾 = agent / plan 自行决策，不再逐项问你。',
      '勾选结果整个会话有效，后续 plan 不再重复问；你也可以随时要求重新确认。',
      '还有其他需要你拍板的类别，用 Other 直接输入。',
    ].join('\n'),
    options: DECISION_STYLE_CATEGORIES.map(category => ({ label: category, description: category })),
    multiSelect: true,
  }
}

/** Split the free-text categories typed into Other on the usual separators. */
function splitCustom(custom: string): string[] {
  return custom.split(/[、,，;；\n]/).map(s => s.trim()).filter(s => s !== '')
}

/** Labels of one answer item: only real strings survive, trimmed, empties dropped, deduplicated. */
function selectedLabels(selected: unknown): string[] {
  if (!Array.isArray(selected)) return []
  const labels = selected
    .filter((label): label is string => typeof label === 'string')
    .map(label => label.trim())
    .filter(label => label !== '')
  return [...new Set(labels)]
}

/**
 * Fold one answer batch into a style; `undefined` when the batch carries no
 * `decision-style` answer (an unrelated ask must not touch the style).
 * Selected labels and typed free text both become categories, deduplicated
 * after trimming; a present item with an empty selection is an EXPLICIT
 * "check nothing" and folds to `answered: true, categories: []`.
 */
export function styleFromAnswers(answers: AskUserQuestionAnswerItem[] | undefined): DecisionStyle | undefined {
  if (!Array.isArray(answers)) return undefined
  const item = answers.find(a => a?.id === DECISION_STYLE_ID)
  if (item === undefined) return undefined
  const custom = typeof item.custom === 'string' ? item.custom.trim() : ''
  const categories = [...new Set([...selectedLabels(item.selected), ...splitCustom(custom)])]
  return { asked: true, answered: true, categories }
}

/**
 * Fold the FIRST-ASK panel's response. Two degrade classes, deliberately kept
 * apart (see decisionStyleText):
 * - The panel was really shown and returned — ANY array response counts as a
 *   real user pass over the panel: a present `decision-style` item folds
 *   through `styleFromAnswers` (an empty selection is an explicit "check
 *   nothing", `answered: true`), and an empty / unrelated batch is the skip
 *   path with the same explicit `answered: true, categories: []`.
 * - The ask threw, timed out, or there is no question UI at all: the panel was
 *   never really answered — that degrade is `decisionStyleUnanswered()`
 *   (`answered: false`), produced by the caller, never here.
 * `undefined` = the ask service returned no answer batch at all (not a real
 * response); the caller records the no-response degrade.
 */
export function styleFromFirstAsk(answers: unknown): DecisionStyle | undefined {
  if (!Array.isArray(answers)) return undefined
  return styleFromAnswers(answers as AskUserQuestionAnswerItem[]) ?? { asked: true, answered: true, categories: [] }
}

/** The no-response degrade: the ask happened, nothing was answered, every category stays agent-decided. */
export function decisionStyleUnanswered(): DecisionStyle {
  return { asked: true, answered: false, categories: [] }
}

/**
 * The planner-visible rendering. `''` before the first-plan ask happened, so
 * the prompt section stays free of the gate until it is in effect.
 */
export function decisionStyleText(style: DecisionStyle | undefined): string {
  if (style === undefined) return ''
  if (!style.answered || style.categories.length === 0) {
    const why = style.answered ? '用户未勾选任何类别' : '会话开始时的确认未得到回应'
    return `${why}：本会话所有类别的决策由你（planner）/ plan 自行决策，不要为它们调用 ask_user_question。`
  }
  return `需要用户拍板的类别：${style.categories.join('、')}。这些类别的决策必须先通过 ask_user_question 问过用户再写进 plan；其余类别由你 / plan 自行决策，不要问用户。这一约束仅限 plan 级决策类别，不覆盖 cd-approval 等强制工具策略，也不覆盖用户的显式要求。`
}

/** The one category list that means "explicitly nothing needs the user". */
export const ASK_STYLE_NONE = 'none'

/** Separators accepted in a configured category list. */
const ASK_STYLE_SPLIT = /[、,，;；\n]/

/**
 * Parse a configured `askStyle` string into a session style.
 *
 * - `''` / whitespace → `undefined`: NOT configured. The caller keeps looking
 *   (workspace → global) and asks the user once when both are empty.
 * - `'none'` → an explicit, answered "check nothing": `categories: []`.
 * - a list → the trimmed, de-duplicated categories.
 *
 * `undefined` is the only "not configured" signal, so an empty selection can
 * never be confused with an absent setting.
 */
export function styleFromAskStyle(raw: string | undefined): DecisionStyle | undefined {
  if (typeof raw !== 'string') return undefined
  const text = raw.trim()
  if (text === '') return undefined
  if (text.toLowerCase() === ASK_STYLE_NONE) return { asked: true, answered: true, categories: [] }
  const categories = [...new Set(
    text.split(ASK_STYLE_SPLIT).map(part => part.trim()).filter(part => part !== ''),
  )]
  return { asked: true, answered: true, categories }
}

/**
 * Encode one answer into the `askStyle` config value written to the GLOBAL
 * layer after the one-time ask. `categories: []` is the explicit "check
 * nothing" and encodes as `'none'` — never as `''`, which would mean "not
 * configured" and make the next session ask all over again.
 */
export function askStyleFromCategories(categories: readonly string[]): string {
  const cleaned = [...new Set(categories.map(category => category.trim()).filter(category => category !== ''))]
  return cleaned.length === 0 ? ASK_STYLE_NONE : cleaned.join('、')
}
