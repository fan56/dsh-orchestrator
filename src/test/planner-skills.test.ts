import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  BUILTIN_PLANNER_CORE_SKILLS,
  BUILTIN_PLANNER_ON_DEMAND_SKILLS,
  PLANNER_INJECTABLE,
  PROOF_SKILL,
  collectBuiltinSkillQueue,
} from '../planner-skills.js'

const msg = (text: string, kind: 'user' | 'steering' = 'user') => ({
  id: 'm1',
  source: { kind },
  content: [{ type: 'text', text }],
}) as never

test('planner-skills: first pass preloads only grilling; on-demand skills load on mention', () => {
  assert.deepEqual([...BUILTIN_PLANNER_CORE_SKILLS], ['grilling'])
  assert.deepEqual(
    [...BUILTIN_PLANNER_ON_DEMAND_SKILLS],
    ['grill-me', 'grill-with-docs', 'domain-modeling', 'wayfinder'],
  )
  assert.equal(PLANNER_INJECTABLE.has('research'), false)
  assert.equal(PLANNER_INJECTABLE.has('prototype'), false)
  assert.equal(PLANNER_INJECTABLE.has(PROOF_SKILL), true)

  const defaultQueue = collectBuiltinSkillQueue({
    role: 'planner',
    plan: null,
    hasUser: true,
    messages: [msg('帮我修一个按钮样式 bug')],
    configuredSkills: [],
    visible: new Set(),
    alreadyInjected: new Set(),
    decisionMessages: [],
    userOnlyNames: [],
  })
  assert.deepEqual(defaultQueue, ['grilling'])

  const mentionQueue = collectBuiltinSkillQueue({
    role: 'planner',
    plan: null,
    hasUser: true,
    messages: [msg('用 wayfinder 拆解一下需求，顺便用 grill-with-docs 过一遍')],
    configuredSkills: [],
    visible: new Set(),
    alreadyInjected: new Set(),
    decisionMessages: [],
    userOnlyNames: [],
  })
  assert.deepEqual(mentionQueue, ['grilling', 'grill-with-docs', 'wayfinder'])
})

test('planner-skills: executor and planner review inject proof-it-works only for Proof: full', () => {
  for (const [plan, expected] of [
    ['# P\n## Proof\nfull', [PROOF_SKILL]],
    ['# P\n## Proof\nrequired', [PROOF_SKILL]],
    ['# P\n## Proof\nquick', []],
    ['# P\n## Proof\nnone', []],
  ] as const) {
    assert.deepEqual(
      collectBuiltinSkillQueue({
        role: 'executor',
        plan,
        hasUser: false,
        messages: [msg('Handoff accepted', 'steering')],
        configuredSkills: [],
        visible: new Set(),
        alreadyInjected: new Set(),
        decisionMessages: [],
        userOnlyNames: [],
      }),
      expected,
      `executor: ${plan}`,
    )
    assert.deepEqual(
      collectBuiltinSkillQueue({
        role: 'planner',
        plan,
        hasUser: false,
        messages: [msg('Executor stopped', 'steering')],
        configuredSkills: [],
        visible: new Set(),
        alreadyInjected: new Set(),
        decisionMessages: [],
        userOnlyNames: [],
      }),
      expected,
      `planner review: ${plan}`,
    )
  }
})
