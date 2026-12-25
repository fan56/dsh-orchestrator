import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  applyPlanProofMode,
  extractDependenciesFromInjectedMessages,
  extractSkillDependencies,
  isSkillName,
  matchMentionedUserOnlySkills,
  normalizeConfiguredSkills,
  parsePlanProof,
  parsePlanProofMode,
  renderSkillContent,
  truncatePlanPreservingProof,
} from '../skills.js'

const msg = (text: string, kind = 'user') => ({
  source: { kind },
  content: [{ type: 'text', text }],
}) as never

test('isSkillName and normalizeConfiguredSkills validate, lowercase, trim, and deduplicate', () => {
  assert.equal(isSkillName('grill-me'), true)
  assert.equal(isSkillName('wayfinder'), true)
  assert.equal(isSkillName('Grill-Me'), false)
  assert.equal(isSkillName(''), false)
  assert.equal(isSkillName('bad/name'), false)

  assert.deepEqual(
    normalizeConfiguredSkills([' Wayfinder ', 'grill-me', 'WAYFINDER', '', 'bad name', 'grill-with-docs']),
    ['wayfinder', 'grill-me', 'grill-with-docs'],
  )
  assert.deepEqual(normalizeConfiguredSkills(undefined), [])
})

test('matchMentionedUserOnlySkills matches hyphenated kebab/space mentions and explicit single-word cues', () => {
  const userOnly = ['grill-me', 'grill-with-docs', 'wayfinder', 'handoff', 'teach']

  assert.deepEqual(
    matchMentionedUserOnlySkills([msg('请用 grill me 审一下这个方案')], userOnly),
    ['grill-me'],
  )
  assert.deepEqual(
    matchMentionedUserOnlySkills([msg('用 grill-with-docs 过一遍')], userOnly),
    ['grill-with-docs'],
  )
  assert.deepEqual(
    matchMentionedUserOnlySkills([msg('please use grill with docs before planning')], userOnly),
    ['grill-with-docs'],
  )
  assert.deepEqual(
    matchMentionedUserOnlySkills([msg('用 wayfinder 拆解一下这个需求')], userOnly),
    ['wayfinder'],
  )
  assert.deepEqual(
    matchMentionedUserOnlySkills([msg('let us run the wayfinder skill')], userOnly),
    ['wayfinder'],
  )
  assert.deepEqual(
    matchMentionedUserOnlySkills([msg('按 `wayfinder` 来推进')], userOnly),
    ['wayfinder'],
  )
  assert.deepEqual(
    matchMentionedUserOnlySkills([msg('跑一下 wayfinder，另外走 wayfinder skill')], userOnly),
    ['wayfinder'],
  )
  assert.deepEqual(
    matchMentionedUserOnlySkills([msg('用 grill me 和 wayfinder 审一下')], userOnly),
    ['grill-me', 'wayfinder'],
  )
})

test('matchMentionedUserOnlySkills skips slash gestures, ambiguous prose words, and non-user sources', () => {
  const userOnly = ['grill-me', 'wayfinder', 'handoff', 'teach']

  assert.deepEqual(
    matchMentionedUserOnlySkills([msg('/grill-me 请开始')], userOnly),
    [],
  )
  assert.deepEqual(
    matchMentionedUserOnlySkills([msg('/wayfinder 开始')], userOnly),
    [],
  )
  assert.deepEqual(
    matchMentionedUserOnlySkills([msg('用 /wayfinder 开始')], userOnly),
    [],
  )
  assert.deepEqual(
    matchMentionedUserOnlySkills([msg('测试 orchestrator handoff 流程，顺便 teach me rust')], userOnly),
    [],
  )
  assert.deepEqual(
    matchMentionedUserOnlySkills([msg('用这个方案来做 handoff')], userOnly),
    [],
  )
  assert.deepEqual(
    matchMentionedUserOnlySkills([msg('用 grill me 审一下', 'assistant')], userOnly),
    [],
  )
  assert.deepEqual(
    matchMentionedUserOnlySkills([msg('用 grill me 审一下', 'steering')], userOnly),
    ['grill-me'],
  )
})

test('renderSkillContent formats directory, url, opaque, and provider-managed resource hints with XML escaping', () => {
  const dirOut = renderSkillContent({
    name: 'grill-me',
    provider: 'filesystem',
    resourceBase: { kind: 'directory', path: '/tmp/a&b<dir>' },
    content: 'Call the Skill tool with "grilling".',
  })
  assert.match(dirOut, /^<skill_content name="grill-me">/)
  assert.match(dirOut, /Base directory for this skill: \/tmp\/a&amp;b&lt;dir&gt;/)
  assert.match(dirOut, /<skill_instructions>\nCall the Skill tool with "grilling"\.\n<\/skill_instructions>/)

  const urlOut = renderSkillContent({
    name: 'wayfinder',
    provider: 'remote',
    resourceBase: { kind: 'url', url: 'https://example.com/?a=1&b=2' },
    content: 'Body',
  })
  assert.match(urlOut, /Base URL for this skill: https:\/\/example\.com\/\?a=1&amp;b=2/)

  const opaqueOut = renderSkillContent({
    name: 'teach',
    provider: 'custom',
    resourceBase: { kind: 'opaque', description: 'bundle <v1>' },
    content: 'Body',
  })
  assert.match(opaqueOut, /Resources for this skill: bundle &lt;v1&gt;/)

  const fallbackOut = renderSkillContent({
    name: 'handoff',
    provider: 'runtime<1>',
    content: 'Body',
  })
  assert.match(fallbackOut, /Resources for this skill are managed by provider "runtime&lt;1&gt;"\./)
})

test('extractSkillDependencies extracts prose Skill tool dependencies and metadata dependencies', () => {
  assert.deepEqual(
    extractSkillDependencies({ content: 'Call the Skill tool with "grilling".' }),
    ['grilling'],
  )
  assert.deepEqual(
    extractSkillDependencies({ content: 'Call the Skill tool twice, for "grilling" and "domain-modeling".' }),
    ['grilling', 'domain-modeling'],
  )
  assert.deepEqual(
    extractSkillDependencies({
      content: [
        'Resolved by a subagent that calls the Skill tool with "research".',
        'by calling the Skill tool with "prototype".',
        'Always call the Skill tool twice, for "grilling" and "domain-modeling".',
        'call the Skill tool for whichever skills the `## Notes` block names. If in doubt, call the Skill tool twice, for "grilling" and "domain-modeling".',
      ].join('\n'),
    }),
    ['research', 'prototype', 'grilling', 'domain-modeling'],
  )
  assert.deepEqual(
    extractSkillDependencies({
      content: 'Include a "suggested skills" section in the document, naming which skills the next agent should call the Skill tool for.',
    }),
    [],
  )
  assert.deepEqual(
    extractSkillDependencies({
      content: 'Plain instructions.',
      metadata: {
        depends: 'Grilling',
        skills: ['domain-modeling', 'grilling', 'bad name'],
      },
    }),
    ['grilling', 'domain-modeling'],
  )
})

test('extractDependenciesFromInjectedMessages scans only skill-invocation messages', () => {
  const injected = {
    source: { kind: 'skill-invocation', name: 'grill-with-docs', form: 'instructions' },
    content: [{ type: 'text', text: '<skill_content name="grill-with-docs">\nCall the Skill tool twice, for "grilling" and "domain-modeling".\n</skill_content>' }],
  } as never
  const regular = msg('Call the Skill tool with "research".')
  assert.deepEqual(
    extractDependenciesFromInjectedMessages([regular, injected]),
    ['grilling', 'domain-modeling'],
  )
})

test('parsePlanProof: only a standalone `required` in the Proof section triggers', () => {
  assert.equal(parsePlanProof('# P\n## Proof\nrequired'), 'required')
  assert.equal(parsePlanProof('# P\n## Proof\nnone'), 'none')
  assert.equal(parsePlanProof('# P\n## Proof\nrequired\n## Re-plan triggers\n- never'), 'required')
  assert.equal(parsePlanProof('# P\n## Goal\nnothing here'), 'none')
  // Template placeholder `<required | none — …>` must NOT trigger.
  assert.equal(parsePlanProof('# P\n## Proof\n<required | none — required when the change has a runtime surface>'), 'none')
  assert.equal(parsePlanProof('# P\n## Proof\n<required | none>\n## Re-plan triggers\n- x'), 'none')
  // Case-insensitive standalone word, but not part of another word.
  assert.equal(parsePlanProof('# P\n## Proof\nProof is REQUIRED here.'), 'required')
  assert.equal(parsePlanProof('# P\n## Proof\nnot-required'), 'none')
  // `## Proof: required` heading variant (single-line form).
  assert.equal(parsePlanProof('# P\n## Proof: required\n'), 'required')
  assert.equal(parsePlanProof('# P\n## Proof: none\n'), 'none')
  assert.equal(parsePlanProof('# P\n## Proof: <required | none>\n'), 'none')
})

test('parsePlanProofMode: handles full, quick, none, legacy required, and quick prose mentioning full', () => {
  assert.equal(parsePlanProofMode('# P\n## Proof\nfull'), 'full')
  assert.equal(parsePlanProofMode('# P\n## Proof\nrequired'), 'full')
  assert.equal(parsePlanProofMode('# P\n## Proof: full — new auth flow'), 'full')
  assert.equal(parsePlanProofMode('# P\n## Proof\nquick'), 'quick')
  assert.equal(parsePlanProofMode('# P\n## Proof: quick — run pnpm test (skip full proof-it-works)'), 'quick')
  assert.equal(parsePlanProofMode('# P\n## Proof\nfast — curl check only'), 'quick')
  assert.equal(parsePlanProofMode('# P\n## Proof\nnone'), 'none')
  assert.equal(parsePlanProofMode('# P\n## Proof\n<full | quick | none — reason>'), 'none')
  assert.equal(parsePlanProofMode('# P\n## Goal\nno proof section'), 'none')
  // Legacy parsePlanProof stays binary: only `full`/`required` returns `required`.
  assert.equal(parsePlanProof('# P\n## Proof\nfull'), 'required')
  assert.equal(parsePlanProof('# P\n## Proof\nquick'), 'none')
})

test('applyPlanProofMode and truncatePlanPreservingProof keep proof tier intact', () => {
  assert.equal(applyPlanProofMode('# P\n## Goal\nx', 'quick'), '# P\n## Goal\nx\n\n## Proof\nquick')
  assert.equal(parsePlanProofMode(applyPlanProofMode('# P\n## Proof\nfull\n## Acceptance\n- ok', 'quick')), 'quick')
  assert.equal(parsePlanProofMode(applyPlanProofMode('# P\n## Proof: none', 'full')), 'full')
  assert.equal(applyPlanProofMode('# P\n## Proof\nquick\n', 'quick'), '# P\n## Proof\nquick\n')

  const long = `# P\n## Steps\n${'a'.repeat(500)}\n## Proof\nfull`
  const cut = truncatePlanPreservingProof(long, 120)
  assert.equal(cut.truncated, true)
  assert.ok(cut.plan.length <= 120)
  assert.equal(parsePlanProofMode(cut.plan), 'full')

  const override = truncatePlanPreservingProof(long, 120, 'quick')
  assert.equal(override.truncated, true)
  assert.ok(override.plan.length <= 120)
  assert.equal(parsePlanProofMode(override.plan), 'quick')
})
