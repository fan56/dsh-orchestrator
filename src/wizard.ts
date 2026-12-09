/**
 * `/orchestrator config` wizard (wayfinder ticket 010): two ask_user_question
 * panels (routes → models + limits), then one `settings.mutate` write. The
 * pure parts live here so the fold from catalog/answers to settings ops is
 * unit-tested; `index.ts` supplies the live services.
 *
 * A skipped (empty) item keeps the current value; the whole write happens
 * only after both panels, so quitting midway leaves the config untouched.
 */
import type { AskUserQuestionItem, AskUserQuestionAnswerItem } from '@deepseek-ai/dsh-user-questions'

export interface ModelEntry {
  id: string
  name: string
  efforts: readonly string[]
  defaultEffort: string
}

/** Minimal view over `ctx.llm` the wizard needs. */
export interface LlmCatalog {
  providers(): string[]
  models(provider: string): Promise<ModelEntry[]>
}

export interface RouteValues {
  provider: string
  model: string
  effort: string
}

export interface WizardValues {
  planner: RouteValues
  executor: RouteValues
  executorStepCap: number
  toolFailThreshold: number
  maxReviewRounds: number
}

export type SettingsOp = { op: 'set', path: readonly string[], value: unknown }

const MAX_OPTIONS = 10
const CURRENT = '当前'
const KEEP = '（跳过 = 保持不变）'

function option(label: string, description: string) {
  return { label, description }
}

/** Custom input wins over a selected option; empty = skipped. */
export function pick(answer: AskUserQuestionAnswerItem | undefined): string {
  if (answer === undefined) return ''
  const custom = answer.custom?.trim() ?? ''
  if (custom !== '') return custom
  return answer.selected[0] ?? ''
}

/** A panel-1 pick: a provider id, or `provider/model` typed as custom (the model is then fixed unless panel 2 overrides it). */
export function parseRoutePick(text: string): { provider: string, model?: string } | { error: string } {
  const t = text.trim()
  if (t === '') return { error: 'route is empty' }
  const slash = t.indexOf('/')
  if (slash === -1) return { provider: t }
  if (slash === 0 || slash === t.length - 1) return { error: `格式：provider 或 provider/model，如 zai-coding-cn/glm-5.3-flash（收到「${t}」）` }
  return { provider: t.slice(0, slash), model: t.slice(slash + 1) }
}

function parseCount(text: string, fallback: number, min: number, max: number): number | { error: string } {
  if (text.trim() === '') return fallback
  const n = Number(text.trim())
  if (!Number.isInteger(n) || n < min || n > max) return { error: `需要 ${min}–${max} 之间的整数（收到「${text}」）` }
  return n
}

/** Panel 1: which provider serves each role (options = live provider ids). */
export function routeQuestions(catalog: LlmCatalog, current: WizardValues, header: string): AskUserQuestionItem[] {
  const providers = catalog.providers().filter(id => id !== 'dsh-orchestrator')
  const listed = providers.slice(0, MAX_OPTIONS)
  const options = listed.map(id => option(id, id))
  return [
    {
      id: 'planner-route',
      header,
      question: 'Planner（规划 + 复核）用哪个模型？',
      detail: [
        `${CURRENT}：${routeText(current.planner)}`,
        '选 provider 后下一页选模型；也可 Other 直接输入 provider/model。',
        ...(providers.length > listed.length ? [`共 ${providers.length} 个 provider，只列出前 ${listed.length} 个`] : []),
      ].join('\n'),
      options,
    },
    {
      id: 'executor-route',
      header,
      question: 'Executor（干活）用哪个模型？',
      detail: `${CURRENT}：${routeText(current.executor)}\n与 planner 相同的模型+effort 时 orchestrator 不会激活。`,
      options,
    },
  ]
}

/**
 * Panel 2: model + effort per role (options from the chosen provider's
 * catalog) and the three limits. Providers the catalog cannot list fall
 * back to free text.
 */
export async function modelQuestions(
  catalog: LlmCatalog,
  current: WizardValues,
  routes: { planner: { provider: string, model?: string } | { error: string }, executor: { provider: string, model?: string } | { error: string } },
  header: string,
): Promise<{ questions: AskUserQuestionItem[], models: { planner: ModelEntry[], executor: ModelEntry[] } }> {
  const plannerModels = 'error' in routes.planner ? [] : await catalog.models(routes.planner.provider)
  const executorModels = 'error' in routes.executor ? [] : await catalog.models(routes.executor.provider)
  const modelQuestion = (role: 'planner' | 'executor', models: ModelEntry[], route: { provider: string, model?: string } | { error: string }, cur: RouteValues): AskUserQuestionItem => {
    const listed = models.slice(0, MAX_OPTIONS)
    return {
      id: `${role}-model`,
      header,
      question: `${role} 用哪个模型？`,
      detail: [
        `${CURRENT}：${routeText(cur)}`,
        ...('error' in route ? [`⚠️ ${route.error}`] : [`provider：${route.provider}；模型列表为空时请 Other 手输 model id`]),
      ].join('\n'),
      options: listed.map(m => option(m.id, m.name)),
    }
  }
  const effortQuestion = (role: 'planner' | 'executor', models: ModelEntry[], route: { provider: string, model?: string } | { error: string }, cur: RouteValues): AskUserQuestionItem => {
    const chosen = 'error' in route ? undefined : models.find(m => m.id === (route.model ?? cur.model))
    const efforts = chosen?.efforts ?? []
    return {
      id: `${role}-effort`,
      header,
      question: `${role} 的 reasoning effort？`,
      detail: [
        `${CURRENT}：${cur.effort === '' ? '(模型默认)' : cur.effort}`,
        ...('error' in route ? [] : [`模型：${route.model ?? cur.model}${efforts.length === 0 ? '（未声明 effort 档位，留空 = 默认）' : ''}`]),
      ].join('\n'),
      options: [...efforts.map(e => option(e, e)), ...('error' in route ? [] : [option('(default)', '模型默认 effort')])],
    }
  }
  const count = (id: string, question: string, cur: number, options_: number[], description: (n: number) => string): AskUserQuestionItem => ({
    id,
    header,
    question,
    detail: `${CURRENT}：${cur}。选一个或 Other 输入整数。`,
    options: options_.map(n => option(String(n), description(n))),
  })
  const questions = [
    modelQuestion('planner', plannerModels, routes.planner, current.planner),
    effortQuestion('planner', plannerModels, routes.planner, current.planner),
    modelQuestion('executor', executorModels, routes.executor, current.executor),
    effortQuestion('executor', executorModels, routes.executor, current.executor),
    count('step-cap', '每多少个 executor 步做一次 progress review？（0 = 关闭，建议 0 或 50–100）', current.executorStepCap, [0, 30, 50, 100], n => (n === 0 ? '关闭（默认，推荐：减少打断保缓存）' : n <= 30 ? '频繁复核' : n === 50 ? '建议 50–100' : '几乎不打断（建议 50–100）')),
    count('fail-threshold', 'executor 连续几次工具失败后回到 planner？', current.toolFailThreshold, [1, 2, 3, 5], n => (n === 1 ? '一次失败即回' : n === 2 ? '默认' : '更宽容')),
    count('review-rounds', 'plan 最多 send-back 几轮？', current.maxReviewRounds, [1, 5, 10, 20], n => (n === 1 ? '一轮即止' : n === 5 ? '更严格' : n === 10 ? '默认' : '更宽松')),
  ]
  return { questions, models: { planner: plannerModels, executor: executorModels } }
}

function routeText(route: RouteValues): string {
  if (route.provider === '' || route.model === '') return '(未配置)'
  return `${route.provider}/${route.model}${route.effort === '' ? '' : ` (${route.effort})`}`
}

/** Panel answers → the full set of ops, or the first error. Empty picks keep the current value. */
export function opsFromAnswers(current: WizardValues, routeAnswers: AskUserQuestionAnswerItem[], modelAnswers: AskUserQuestionAnswerItem[]): { ops: SettingsOp[], summary: string[] } | { error: string } {
  const byId = (list: AskUserQuestionAnswerItem[], id: string) => list.find(a => a.id === id)
  const next: WizardValues = {
    planner: { ...current.planner },
    executor: { ...current.executor },
    executorStepCap: current.executorStepCap,
    toolFailThreshold: current.toolFailThreshold,
    maxReviewRounds: current.maxReviewRounds,
  }
  const summary: string[] = []
  for (const role of ['planner', 'executor'] as const) {
    const routePick = pick(byId(routeAnswers, `${role}-route`))
    let provider = next[role].provider
    let model = next[role].model
    if (routePick !== '') {
      const parsed = parseRoutePick(routePick)
      if ('error' in parsed) return { error: `${role} provider：${parsed.error}` }
      if (parsed.provider === 'dsh-orchestrator') return { error: `${role} provider 不能是插件自己的虚拟路由 dsh-orchestrator` }
      if (parsed.model !== undefined) {
        provider = parsed.provider
        model = parsed.model
      } else if (parsed.provider !== provider) {
        // A new provider with the old model id is a combination that does not
        // exist: require the model from panel 2.
        provider = parsed.provider
        model = ''
      }
    }
    const modelPick = pick(byId(modelAnswers, `${role}-model`))
    if (modelPick !== '') model = modelPick
    const effortPick = pick(byId(modelAnswers, `${role}-effort`))
    const effort = effortPick === '' ? next[role].effort : effortPick === '(default)' ? '' : effortPick
    next[role] = { provider, model, effort }
    summary.push(`${role} = ${routeText(next[role])}`)
  }
  for (const [id, key, min, max] of [['step-cap', 'executorStepCap', 0, 500], ['fail-threshold', 'toolFailThreshold', 1, 20], ['review-rounds', 'maxReviewRounds', 1, 20]] as const) {
    const text = pick(byId(modelAnswers, id))
    const n = parseCount(text, next[key], min, max)
    if (typeof n === 'object') return { error: `${id}：${n.error}` }
    next[key] = n
    summary.push(`${key} = ${n}`)
  }
  for (const role of ['planner', 'executor'] as const) {
    if (next[role].provider === '' || next[role].model === '') {
      return { error: `${role} 还需要 provider 和 model（当前 ${routeText(next[role])}）` }
    }
  }
  if (next.planner.provider === next.executor.provider
    && next.planner.model === next.executor.model
    && next.planner.effort === next.executor.effort) {
    return { error: 'planner 与 executor 是同一个模型 + 同一个 effort，orchestrator 不会激活；请给 executor 换一个模型或 effort' }
  }
  const ops: SettingsOp[] = [
    { op: 'set', path: ['planner', 'provider'], value: next.planner.provider },
    { op: 'set', path: ['planner', 'model'], value: next.planner.model },
    { op: 'set', path: ['planner', 'effort'], value: next.planner.effort },
    { op: 'set', path: ['executor', 'provider'], value: next.executor.provider },
    { op: 'set', path: ['executor', 'model'], value: next.executor.model },
    { op: 'set', path: ['executor', 'effort'], value: next.executor.effort },
    { op: 'set', path: ['executorStepCap'], value: next.executorStepCap },
    { op: 'set', path: ['toolFailThreshold'], value: next.toolFailThreshold },
    { op: 'set', path: ['maxReviewRounds'], value: next.maxReviewRounds },
    { op: 'set', path: ['enabled'], value: true },
  ]
  return { ops, summary }
}
