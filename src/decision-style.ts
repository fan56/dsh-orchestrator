/**
 * Decision style (plan-execution gate): before a session's first plan runs,
 * the loop asks the user once — a multi-select panel — which categories of
 * decisions need their explicit sign-off. Checked categories need the user
 * (the planner must carry such decisions to `ask_user_question`); unchecked
 * categories the planner / plan decides on its own. The answer lasts the
 * whole session and lives in plugin memory only.
 *
 * Pure parts here so the fold from the panel answer to the session style is
 * unit-tested; `index.ts` supplies the live ask service and the per-session
 * storage. The planner re-asks with the SAME question id to overwrite the
 * selection when the user explicitly requests it.
 *
 * @module decision-style
 */
import type { AskUserQuestionItem, AskUserQuestionAnswerItem } from '@deepseek-ai/dsh-user-questions'

/** The panel's question id. The planner's re-ask uses the SAME id to overwrite. */
export const DECISION_STYLE_ID = 'decision-style'

/** The fixed categories offered by the panel; anything else arrives as the answer's free text. */
export const DECISION_STYLE_CATEGORIES = ['技术问题', '安全问题', '需求变化'] as const

/** One session's recorded style. Absent from the store = the ask has not happened yet. */
export interface DecisionStyle {
  /** The first-plan ask already happened — answered, or degraded to unanswered. */
  asked: boolean
  /** A real answer landed (the first-plan panel, or a planner re-ask). */
  answered: boolean
  /** Categories that need the user's sign-off; empty = every category is agent-decided. */
  categories: string[]
}

/** The multi-select panel shown once per session, before the first plan executes. */
export function decisionStyleQuestion(): AskUserQuestionItem {
  return {
    id: DECISION_STYLE_ID,
    header: '决策风格',
    question: '本会话中，哪些类别的决策需要你拍板？（可多选）',
    detail: [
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

/**
 * Fold one answer batch into a style; `undefined` when the batch carries no
 * `decision-style` answer (an unrelated ask must not touch the style).
 * Selected labels and typed free text both become categories, deduplicated.
 */
export function styleFromAnswers(answers: AskUserQuestionAnswerItem[] | undefined): DecisionStyle | undefined {
  const item = (answers ?? []).find(a => a.id === DECISION_STYLE_ID)
  if (item === undefined) return undefined
  const custom = item.custom?.trim() ?? ''
  const categories = [...new Set([...(item.selected ?? []), ...splitCustom(custom)])]
  return { asked: true, answered: true, categories }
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
  return `需要用户拍板的类别：${style.categories.join('、')}。这些类别的决策必须先通过 ask_user_question 问过用户再写进 plan；其余类别由你 / plan 自行决策，不要问用户。`
}
