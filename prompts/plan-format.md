### Plan format (markdown, starts with `# `, ≤ {{PLAN_MAX_CHARS}} characters)
```md
# <title>
## Goal
<one paragraph: desired outcome and done condition>
## Parallelism (optional — when handing off parallel `tasks`)
<2–3 lines: critical path and parallel waves>
## Steps
1. [<leaf-id>] <exact file path + symbol/anchor + concrete edit> — verify: <exact command / check>
2. …
## Tests & Verification
- <exact command(s) to run and expected key output>
## Proof
<full | quick | none — concise reason; if quick, list the exact fast-check command(s) & expected output>
## Acceptance criteria
- <observable, checkable condition>
## Return contract
- Changed files: <list or paths>
- Verification results: <exact command + pass/fail + key output snippet>
- Proof evidence: <proof root paths for full | command snippet for quick | n/a for none>
- Deviations / blockers / open issues: <any, or "none">
## Re-plan triggers
- <condition under which the executor must stop and return instead of guessing>
```
