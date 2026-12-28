import { test } from 'node:test'
import assert from 'node:assert/strict'
import { modelQuestions, opsFromAnswers, parseRoutePick, pick, routeQuestions } from '../wizard.js'
import type { LlmCatalog, WizardValues } from '../wizard.js'
import { NOTICES, decisionToolStateNotice, executorStateNotice, plannerStateNotice, staticOrchestratorPrompt } from '../prompts.js'

const current: WizardValues = {
  planner: { provider: 'opencode-go', model: 'hy4-flash-free', effort: 'high' },
  executor: { provider: 'zai-coding-cn', model: 'glm-5.3-flash', effort: '' },
  executorStepCap: 30,
  toolFailThreshold: 2,
  maxReviewRounds: 10,
}

const catalog: LlmCatalog = {
  providers: () => ['dsh-orchestrator', 'opencode-go', 'zai-coding-cn'],
  models: async (provider) => provider === 'zai-coding-cn'
    ? [{ id: 'glm-5.3-flash', name: 'GLM 5.3 Flash', efforts: ['low', 'high'], defaultEffort: 'high' }]
    : [],
}

const answer = (id: string, selected: string[] = [], custom?: string) => ({ id, selected, custom })

test('routeQuestions hides the virtual route and lists live providers for both roles', () => {
  const questions = routeQuestions(catalog, current, 'h')
  assert.deepEqual(questions.map(q => q.id), ['planner-route', 'executor-route'])
  assert.deepEqual(questions[0].options?.map(o => o.label), ['opencode-go', 'zai-coding-cn'])
  assert.match(questions[0].detail ?? '', /opencode-go\/hy4-flash-free \(high\)/)
})

test('parseRoutePick: bare provider, provider/model, and rejects malformed', () => {
  assert.deepEqual(parseRoutePick('zai-coding-cn'), { provider: 'zai-coding-cn' })
  assert.deepEqual(parseRoutePick('zai-coding-cn/glm-5.3-flash'), { provider: 'zai-coding-cn', model: 'glm-5.3-flash' })
  assert.ok('error' in parseRoutePick('/x'))
  assert.ok('error' in parseRoutePick('x/'))
  assert.ok('error' in parseRoutePick('  '))
})

test('modelQuestions derives effort options from the chosen model catalog', async () => {
  const { questions } = await modelQuestions(catalog, current, {
    planner: { provider: 'opencode-go', model: 'hy4-flash-free' },
    executor: { provider: 'zai-coding-cn' },
  }, 'h')
  const byId = Object.fromEntries(questions.map(q => [q.id, q]))
  assert.deepEqual(byId['executor-model'].options?.map(o => o.label), ['glm-5.3-flash'])
  assert.deepEqual(byId['executor-effort'].options?.map(o => o.label), ['low', 'high', '(default)'])
  assert.deepEqual(byId['planner-effort'].options?.map(o => o.label), ['(default)'])
  assert.deepEqual(questions.map(q => q.id), ['planner-model', 'planner-effort', 'executor-model', 'executor-effort', 'step-cap', 'fail-threshold', 'review-rounds'])
})

test('opsFromAnswers: picked provider + model + effort + counts → full op set with enabled=true', () => {
  const r = opsFromAnswers(current,
    [answer('planner-route', ['opencode-go']), answer('executor-route', ['zai-coding-cn'])],
    [answer('planner-model', [], 'hy4'), answer('planner-effort', ['(default)']), answer('executor-model', ['glm-5.3-flash']), answer('executor-effort', ['low']), answer('step-cap', ['50']), answer('fail-threshold', [], '3'), answer('review-rounds', ['5'])])
  assert.ok(!('error' in r))
  const ops = Object.fromEntries(r.ops.map(o => [o.path.join('.'), o.value]))
  assert.equal(ops['planner.provider'], 'opencode-go')
  assert.equal(ops['planner.model'], 'hy4')
  assert.equal(ops['planner.effort'], '')
  assert.equal(ops['executor.provider'], 'zai-coding-cn')
  assert.equal(ops['executor.model'], 'glm-5.3-flash')
  assert.equal(ops['executor.effort'], 'low')
  assert.equal(ops['executorStepCap'], 50)
  assert.equal(ops['toolFailThreshold'], 3)
  assert.equal(ops['maxReviewRounds'], 5)
  assert.equal(ops['enabled'], true)
})

test('opsFromAnswers: skipped items keep the current value; custom provider/model wins', () => {
  const r = opsFromAnswers(current,
    [answer('planner-route', [], 'opencode-go/hy4-flash-free'), answer('executor-route')],
    [answer('planner-model'), answer('planner-effort'), answer('executor-model', [], 'glm-5.3-flash'), answer('executor-effort'), answer('step-cap'), answer('fail-threshold'), answer('review-rounds')])
  assert.ok(!('error' in r))
  const ops = Object.fromEntries(r.ops.map(o => [o.path.join('.'), o.value]))
  assert.equal(ops['planner.model'], 'hy4-flash-free')
  assert.equal(ops['executor.provider'], 'zai-coding-cn')
  assert.equal(ops['executor.model'], 'glm-5.3-flash')
  assert.equal(ops['executorStepCap'], 30)
})

test('opsFromAnswers rejects a malformed route and an out-of-range count', () => {
  assert.ok('error' in opsFromAnswers(current, [answer('planner-route', [], '/x'), answer('executor-route')], []))
  assert.ok('error' in opsFromAnswers(current, [answer('planner-route'), answer('executor-route')], [answer('step-cap', [], '-1'), answer('fail-threshold'), answer('review-rounds')]))
  const off = opsFromAnswers(current, [answer('planner-route'), answer('executor-route')], [answer('step-cap', ['0']), answer('fail-threshold'), answer('review-rounds')])
  assert.ok(!('error' in off))
  assert.equal(Object.fromEntries(off.ops.map(o => [o.path.join('.'), o.value]))['executorStepCap'], 0)
})

test('pick: custom wins over selection; empty means skipped', () => {
  assert.equal(pick(answer('x', ['a'], ' b ')), 'b')
  assert.equal(pick(answer('x', ['a'])), 'a')
  assert.equal(pick(answer('x')), '')
  assert.equal(pick(undefined), '')
})

// ---- prompts (ticket 003 after agy review) ----

test('planner first pass has no review instructions; review pass shows the round and forbids handoff when exhausted', () => {
  const sys = staticOrchestratorPrompt()
  assert.match(sys, /orchestrator_handoff\(plan\)/)
  const first = plannerStateNotice({ plan: null, reviewRound: 0, maxReviewRounds: 2, interrupted: false, planTruncated: false })
  assert.match(first, /mode="first-pass"/)
  assert.doesNotMatch(first, /send back|Review round/)
  const review = plannerStateNotice({ plan: '# P', reviewRound: 1, maxReviewRounds: 2, interrupted: false, planTruncated: false })
  assert.match(review, /Review round 1\/2/)
  assert.match(review, /send back/)
  assert.match(review, /<plan>\n# P\n<\/plan>/)
  const done = plannerStateNotice({ plan: '# P', reviewRound: 2, maxReviewRounds: 2, interrupted: false, planTruncated: true })
  assert.match(done, /rounds exhausted/)
  assert.match(done, /truncated/)
  assert.doesNotMatch(done, /send back/i)
})

test('review intro states the silent-stop rule, and goalActive adds the goal line', () => {
  const sys = staticOrchestratorPrompt()
  // The rule the 0.5.2 guard enforces must be visible to the model, not implicit.
  assert.match(sys, /no tool call at all/)
  assert.match(sys, /treats a silent stop as/)
  assert.match(sys, /update_goal complete/)

  const review = plannerStateNotice({ plan: '# P', reviewRound: 1, maxReviewRounds: 3, interrupted: false, planTruncated: false })
  assert.match(review, /no tool call at all/)
  assert.doesNotMatch(review, /Session goal is still open/)

  const withGoal = plannerStateNotice({ plan: '# P', reviewRound: 1, maxReviewRounds: 3, interrupted: false, planTruncated: false, goalActive: true })
  assert.match(withGoal, /Session goal is still open/)
  // The first pass without a goal must not claim a goal is open.
  const first = plannerStateNotice({ plan: null, reviewRound: 0, maxReviewRounds: 3, interrupted: false, planTruncated: false })
  assert.doesNotMatch(first, /Session goal is still open/)
})

test('the static prompt documents the session goal workflow (ask, then create_goal)', () => {
  const sys = staticOrchestratorPrompt()
  assert.match(sys, /## Session goal/)
  assert.match(sys, /create_goal/)
  assert.match(sys, /ask_user_question/)
  // Skipping the confirmation means no goal at all, so the loop still terminates.
  assert.match(sys, /skips the question, do not create a goal/)
})

test('planner prompt lists the full allowlist and never claims trivial changes are done in-role', () => {
  const sys = staticOrchestratorPrompt()
  for (const tool of ['read', 'grep', 'glob', 'read_image', 'web_search', 'web_fetch', 'ask_user_question', 'orchestrator_handoff']) assert.ok(sys.includes(tool), tool)
  assert.match(sys, /however small/)
  assert.doesNotMatch(sys, /model-switch notice/)
})

test('planner search discipline renders regex-safe examples and real tool error text', () => {
  const sys = staticOrchestratorPrompt()
  // Source \\( renders as \( once; a second backslash would break the ripgrep example.
  for (const example of ['plannerSection\\(', 'try \\{', 'catch \\(']) assert.ok(sys.includes(example), example)
  assert.doesNotMatch(sys, /plannerSection\\\\\(/)
  assert.ok(sys.includes('search failed (exit 2): <stderr>'))
  assert.ok(sys.includes('was aborted before completion'))
  assert.ok(sys.includes('No matches found'))
  assert.ok(sys.includes('cwd: "<repo>"'))
  assert.ok(sys.includes('--cached", "--others", "--exclude-standard'))
  assert.doesNotMatch(sys, /SEARCH_FAILED|SEARCH_ABORTED/)
  assert.doesNotMatch(sys, /sampled across top-level entries/)
})

test('the planner first pass audits the requirement with injected skills, translates questions, and avoids subagent', () => {
  const sys = staticOrchestratorPrompt()
  assert.match(sys, /Requirement audit/)
  assert.match(sys, /injected below as skill-invocation messages/)
  assert.doesNotMatch(sys, /load the `grilling` and `domain-modeling` skills with the `skill` tool/)
  assert.match(sys, /MUST call `ask_user_question`/)
  assert.match(sys, /never print questions in your reply body/)
  assert.match(sys, /do not call `subagent`/)
  assert.match(sys, /executor reads it/)
  // The audit belongs to the first pass only: a review notice re-states the plan, not the audit.
  const review = plannerStateNotice({ plan: '# P', reviewRound: 1, maxReviewRounds: 2, interrupted: false, planTruncated: false })
  assert.doesNotMatch(review, /Requirement audit/)
})

test('executorStateNotice renders the proof-it-works gate only when the plan declares proof', () => {
  const withProof = executorStateNotice(NOTICES.handoff, '# P\n## Proof\nrequired', null, false)
  assert.match(withProof, /proof-it-works/)
  assert.match(withProof, /do NOT call `ask_user_question`/)
  const withoutProof = executorStateNotice(NOTICES.handoff, '# P\n## Acceptance criteria\n- works', null, false)
  assert.doesNotMatch(withoutProof, /proof-it-works/)
  // The placeholder plan template (NOTICE-style `<required | none — …>`) must not trigger.
  assert.doesNotMatch(executorStateNotice(NOTICES.handoff, '# P\n## Proof\n<required | none — required when the change has a runtime surface>', null, false), /proof-it-works/)
  const review = plannerStateNotice({ plan: '# P\n## Proof\nrequired', reviewRound: 1, maxReviewRounds: 2, interrupted: false, planTruncated: false })
  assert.match(review, /evidence files under the proof root/)
})

test('interrupted executor leaves a hint; executor notes render outside <plan> with the no-replan rule', () => {
  const p = plannerStateNotice({ plan: null, reviewRound: 0, maxReviewRounds: 2, interrupted: true, planTruncated: false })
  assert.match(p, /interrupted the executor/)
  const sys = staticOrchestratorPrompt()
  assert.match(sys, /Never re-plan on your own/)
  assert.match(sys, /Do not call `orchestrator_handoff`/)
  // The executor never asks the user: missing information goes back to the
  // planner through the final report (dialogue-boundary rule 5).
  assert.match(sys, /ask_user_question/)
  assert.match(sys, /report to the planner/)
  const e = executorStateNotice(NOTICES.handoff, '# P', 'fix the test', false)
  assert.match(e, /<\/plan>\n\n## Review notes from the planner\n<review_notes>\nfix the test\n<\/review_notes>/)
  assert.doesNotMatch(executorStateNotice(NOTICES.handoff, '# P', null, false), /review_notes/)
})

test('a new provider without a model clears the stale model, and a self-reference is rejected', () => {
  const cleared = opsFromAnswers(current,
    [answer('planner-route', [], 'xiaomi-token-plan-cn'), answer('executor-route', ['zai-coding-cn'])],
    [answer('planner-model'), answer('planner-effort'), answer('executor-model'), answer('executor-effort'), answer('step-cap'), answer('fail-threshold'), answer('review-rounds')])
  assert.ok('error' in cleared, 'an empty model after a provider switch must be an error, not a stale pairing')
  assert.ok('error' in opsFromAnswers(current, [answer('planner-route', [], 'dsh-orchestrator/x'), answer('executor-route')], []))
})

test('the same model+effort pair on both roles is rejected (nothing to orchestrate)', () => {
  const r = opsFromAnswers(current,
    [answer('planner-route', ['opencode-go']), answer('executor-route', ['opencode-go'])],
    [answer('planner-model', [], 'hy4-flash-free'), answer('planner-effort', ['high']), answer('executor-model', [], 'hy4-flash-free'), answer('executor-effort', ['high']), answer('step-cap'), answer('fail-threshold'), answer('review-rounds')])
  assert.ok('error' in r)
  // …while the same model with a different effort is fine
  const ok = opsFromAnswers(current,
    [answer('planner-route', ['opencode-go']), answer('executor-route', ['opencode-go'])],
    [answer('planner-model', [], 'hy4-flash-free'), answer('planner-effort', ['high']), answer('executor-model', [], 'hy4-flash-free'), answer('executor-effort', ['low']), answer('step-cap'), answer('fail-threshold'), answer('review-rounds')])
  assert.ok(!('error' in ok))
})

test('planner prompt requires todo_write before exploration and tail notices reinforce it', () => {
  const sys = staticOrchestratorPrompt()
  const checklistIdx = sys.indexOf('## Task tracking (Timeline preferred, Todo fallback) — REQUIRED before exploration')
  const decideIdx = sys.indexOf('Decide:\n- **Direct answer**')
  assert.ok(checklistIdx > -1, 'mandatory checklist heading must exist')
  assert.ok(decideIdx > checklistIdx, 'checklist section must appear before Decide:')
  assert.match(sys, /emit your planning tree \(`timeline_tree`\/`timeline_tasks`\) or checklist \(`todo_write`\) first, then structure \(`ls-files`\)/)
  const first = plannerStateNotice({ plan: null, reviewRound: 0, maxReviewRounds: 2, interrupted: false, planTruncated: false })
  assert.match(first, /call `todo_write` FIRST before any exploration tool/)
  const review = plannerStateNotice({ plan: '# P', reviewRound: 1, maxReviewRounds: 2, interrupted: false, planTruncated: false })
  assert.match(review, /call `todo_write` first with 2–4 short review items/)
  const exhausted = plannerStateNotice({ plan: '# P', reviewRound: 2, maxReviewRounds: 2, interrupted: false, planTruncated: false })
  assert.doesNotMatch(exhausted, /send back/i)
})

test('planner prompt guides brief multi-round progress updates alongside tool calls', () => {
  const sys = staticOrchestratorPrompt()
  assert.match(sys, /Progress updates \(multi-round visibility\)/)
  assert.match(sys, /SAME assistant message alongside your tool calls/)
  assert.match(sys, /NEVER send a standalone text-only message mid-pass/)
})

test('prompts cover 3-tier proof modes, low-think plan contract, decision tool label, and leaner size', () => {
  const sys = staticOrchestratorPrompt()
  assert.ok(sys.length < 15000, `expected leaner static prompt (<15000 chars), got ${sys.length}`)
  assert.match(sys, /## Tests & Verification/)
  assert.match(sys, /## Return contract/)
  assert.match(sys, /orchestrator_decide/)
  assert.match(sys, /fall back immediately and make the decision directly/)

  const first = plannerStateNotice({
    plan: null,
    reviewRound: 0,
    maxReviewRounds: 2,
    interrupted: false,
    planTruncated: false,
    decisionToolLabel: 'go/jev-1.14',
  })
  assert.match(first, /Decision tool available: `orchestrator_decide` \(go\/jev-1\.14\)/)

  const cleared = plannerStateNotice({
    plan: null,
    reviewRound: 0,
    maxReviewRounds: 2,
    interrupted: false,
    planTruncated: false,
    decisionToolCleared: true,
  })
  assert.match(cleared, /Decision tool unavailable \(decision feature disabled\)/)

  assert.match(decisionToolStateNotice('go/jev-1.14'), /Decision tool available: `orchestrator_decide` \(go\/jev-1\.14\)/)
  assert.match(decisionToolStateNotice(undefined), /Decision tool unavailable \(decision feature disabled\)/)

  const execQuick = executorStateNotice(NOTICES.handoff, '# P\n## Proof\nquick\n', null, false)
  assert.match(execQuick, /Proof mode: quick/)
  assert.doesNotMatch(execQuick, /proof-it-works/)
  const execNone = executorStateNotice(NOTICES.handoff, '# P\n## Proof\nnone\n', null, false)
  assert.match(execNone, /Proof mode: none/)
  assert.doesNotMatch(execNone, /proof-it-works/)
  const execFull = executorStateNotice(NOTICES.handoff, '# P\n## Proof\nfull\n', null, false)
  assert.match(execFull, /proof-it-works/)

  const reviewQuick = plannerStateNotice({ plan: '# P\n## Proof\nquick', reviewRound: 1, maxReviewRounds: 2, interrupted: false, planTruncated: false })
  assert.match(reviewQuick, /Plan declares proof: quick/)
  const reviewFull = plannerStateNotice({ plan: '# P\n## Proof\nfull', reviewRound: 1, maxReviewRounds: 2, interrupted: false, planTruncated: false })
  assert.match(reviewFull, /Plan declares proof: full/)
})
