/**
 * The 0.5.2 stop guards are pure predicates, so they are tested directly:
 * a false positive here either stops a live loop or nags a finished one.
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import { allTodosCompleted, hasInlineQuestions, looksDelivered } from '../guards.js'
import type { PhaseTodoItem } from '../types.js'

const todo = (status: PhaseTodoItem['status']): PhaseTodoItem => ({ no: 1, text: 'x', status })

test('looksDelivered: a delivery report counts, a mid-plan remark does not', () => {
  for (const text of [
    '已完成全部验证，测试全绿。',
    '已交付：三处改动 + 证据文件。',
    '全部通过，可以验收。',
    'Accept — the plan is complete.',
    'Done. Evidence is under the proof root.',
    'The migration is complete.',
  ]) {
    assert.equal(looksDelivered(text), true, `must count as delivered: ${text}`)
  }
  // The exact phrasings that used to end a round mid-plan.
  for (const text of [
    '审查通过，继续执行。',
    'Looks good, review passed.',
    '第 3 步完成，继续下一步。',
    '进度正常。',
    '',
    '   ',
  ]) {
    assert.equal(looksDelivered(text), false, `must NOT count as delivered: ${text}`)
  }
})

test('allTodosCompleted: only a non-empty all-completed list counts', () => {
  assert.equal(allTodosCompleted([todo('completed'), todo('completed')]), true)
  assert.equal(allTodosCompleted([todo('completed'), todo('in_progress')]), false)
  assert.equal(allTodosCompleted([todo('pending')]), false)
  assert.equal(allTodosCompleted([]), false, 'no plan means nothing to call finished')
})

test('hasInlineQuestions: the grilling prose format and bare Qn lines are caught', () => {
  for (const text of [
    '❓ **Q1** - **Scope**: which files?\n\n➡️ all of them',
    '❓**Q2** - do you want tests?',
    'Q1 - Scope: which files?\nQ2 - Tests: yes or no?',
    'Q3: 先做哪个？',
  ]) {
    assert.equal(hasInlineQuestions(text), true, `must catch inline questions: ${text}`)
  }
  for (const text of [
    '审查通过，继续执行。',
    'I asked the user with ask_user_question; waiting.',
    'Q&A section below is part of the docs.',
    '',
  ]) {
    assert.equal(hasInlineQuestions(text), false, `must NOT catch: ${text}`)
  }
})
