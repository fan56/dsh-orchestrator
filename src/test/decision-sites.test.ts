import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  CLASSIFY_KINDS,
  REVIEW_VERDICTS,
  classifyQuestions,
  goalQuestions,
  renderClassifyNotice,
  renderGoalHint,
  renderReviewHint,
  reviewQuestions,
} from '../decision/sites.js'
import type { JevQuestions } from '@aiwayds/dsh-jev-core'

/** Structural rules every question set must satisfy before it goes on the wire. */
function assertValidQuestions(questions: JevQuestions): void {
  const ids = Object.keys(questions)
  assert.ok(ids.length > 0, 'a question set is never empty')
  for (const id of ids) {
    const question = questions[id]
    assert.ok(question !== undefined, `${id} exists`)
    assert.ok(['choice', 'score', 'noul'].includes(question.type), `${id}: type is wire-legal`)
    if (question.type === 'noul') {
      // Single-sided instructions measurably degrade calibration, so both sides
      // must be present and both must say something.
      const criteria = question.criteria
      assert.ok(criteria !== null && typeof criteria === 'object' && !Array.isArray(criteria), `${id}: noul criteria is a map`)
      const map = criteria as Record<string, unknown>
      assert.ok(typeof map['true'] === 'string' && (map['true'] as string).length > 0, `${id}: noul has a true side`)
      assert.ok(typeof map['false'] === 'string' && (map['false'] as string).length > 0, `${id}: noul has a false side`)
    } else if (question.type === 'choice') {
      const criteria = question.criteria
      assert.ok(criteria !== null && typeof criteria === 'object' && !Array.isArray(criteria), `${id}: choice criteria is an option map`)
      const options = Object.keys(criteria as Record<string, unknown>)
      assert.ok(options.length >= 2, `${id}: a choice needs at least two options`)
      assert.ok(options.length <= 255, `${id}: choice options must not exceed 255`)
      for (const option of options) {
        const description: unknown = (criteria as Record<string, unknown>)[option]
        assert.ok(typeof description === 'string' && description.length > 0, `${id}.${option}: every option is described`)
      }
    } else {
      const levels = question.criteria
      assert.ok(Array.isArray(levels), `${id}: score criteria is an ordered array`)
      assert.ok((levels as unknown[]).length >= 2 && (levels as unknown[]).length <= 10, `${id}: score has 2-10 levels`)
    }
  }
}

test('the classify question set is wire-legal and offers the five kinds', () => {
  const questions = classifyQuestions()
  assertValidQuestions(questions)
  const kind = questions['kind']
  assert.equal(kind?.type, 'choice')
  assert.deepEqual(Object.keys(kind?.criteria as Record<string, unknown>).sort(), [...CLASSIFY_KINDS].sort())
  assert.equal(questions['multi']?.type, 'noul')
})

test('the review question set is wire-legal and offers the three verdicts', () => {
  const questions = reviewQuestions()
  assertValidQuestions(questions)
  const verdict = questions['verdict']
  assert.equal(verdict?.type, 'choice')
  assert.deepEqual(Object.keys(verdict?.criteria as Record<string, unknown>).sort(), [...REVIEW_VERDICTS].sort())
  assert.equal(questions['criteria_met']?.type, 'noul')
})

test('the goal question set is wire-legal: two nouls', () => {
  const questions = goalQuestions()
  assertValidQuestions(questions)
  assert.equal(questions['needs_goal']?.type, 'noul')
  assert.equal(questions['looks_complete']?.type, 'noul')
})

test('the change criterion names "what done looks like", not just any new instruction', () => {
  const criteria = classifyQuestions()['kind']?.criteria as Record<string, string>
  assert.match(criteria['change'] ?? '', /done/i)
  assert.match(criteria['change'] ?? '', /implementation detail/i)
})

test('every question set is deep-frozen so a caller cannot mutate it for later sessions', () => {
  for (const questions of [classifyQuestions(), reviewQuestions(), goalQuestions()]) {
    assert.ok(Object.isFrozen(questions), 'the set is frozen')
    for (const question of Object.values(questions)) {
      assert.ok(Object.isFrozen(question), 'each question is frozen')
      if (question.criteria !== undefined) assert.ok(Object.isFrozen(question.criteria), 'criteria are frozen')
    }
  }
  // A freeze that only reached the top level would let this through.
  const questions = classifyQuestions()
  assert.throws(() => {
    ;(questions['kind']?.criteria as Record<string, string>)['change'] = 'hijacked'
  }, TypeError)
})

test('renderClassifyNotice states the kind, its confidence, and keeps the marker line', () => {
  const text = renderClassifyNotice({ kind: { value: 'change', confidence: 0.83 }, multi: { value: 0.1 } })
  assert.ok(text !== undefined)
  assert.match(text as string, /classified this message: change \(confidence 0\.83\)/)
  assert.match(text as string, /marker line/)
  assert.doesNotMatch(text as string, /bundle/, 'a low multi probability says nothing about bundling')
})

test('renderClassifyNotice names the bundling when multi is high', () => {
  const text = renderClassifyNotice({ kind: { value: 'request', confidence: 0.7 }, multi: { value: 0.91 } })
  assert.match(text as string, /bundle more than one independent ask/)
})

test('renderClassifyNotice tolerates a missing confidence', () => {
  const text = renderClassifyNotice({ kind: { value: 'status' } })
  assert.match(text as string, /confidence n\/a/)
})

test('renderClassifyNotice returns undefined when the model gave no kind', () => {
  assert.equal(renderClassifyNotice(undefined), undefined)
  assert.equal(renderClassifyNotice({}), undefined)
})

test('renderReviewHint reports the verdict, the criteria reading, and that it is advisory', () => {
  const text = renderReviewHint({ verdict: { value: 'send-back', confidence: 0.76 }, criteria_met: { value: 0.2 } })
  assert.ok(text !== undefined)
  assert.match(text as string, /send-back \(confidence 0\.76\)/)
  assert.match(text as string, /claiming at least one criterion/)
  assert.match(text as string, /advisory/)
})

test('renderReviewHint flips the criteria reading when the model saw verification', () => {
  const text = renderReviewHint({ verdict: { value: 'accept', confidence: 0.9 }, criteria_met: { value: 0.88 } })
  assert.match(text as string, /stating how each acceptance criterion was verified/)
})

test('renderGoalHint suggests a goal only above the midpoint', () => {
  const wants = renderGoalHint({ needs_goal: { value: 0.81 }, looks_complete: { value: 0.2 } })
  assert.match(wants as string, /suggests this task needs a session goal/)
  assert.match(wants as string, /something left to do/)
  const small = renderGoalHint({ needs_goal: { value: 0.19 }, looks_complete: { value: 0.9 } })
  assert.match(small as string, /does NOT need a session goal/)
  assert.match(small as string, /as finished/)
})

test('renderGoalHint returns undefined when the model answered neither question', () => {
  assert.equal(renderGoalHint(undefined), undefined)
  assert.equal(renderGoalHint({}), undefined)
})
