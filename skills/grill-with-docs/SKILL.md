---
name: grill-with-docs
description: A relentless interview to sharpen a plan or design, which also creates docs (ADR's and glossary) as we go.
disable-model-invocation: true
---
<!-- vendored from mattpocock/skills@58af1d77d729302e277e034758973e42561a63f8 -->

Call the Skill tool twice, for "grilling" and "domain-modeling".

The orchestrator planner receives these bodies injected directly, so the `skill` tool is not needed there. Questions to the user: `ask_user_question` only — never in the reply body.

<!-- modified for dsh-orchestrator 0.5.2 -->
