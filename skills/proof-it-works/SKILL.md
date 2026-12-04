---
name: proof-it-works
description: Prove a change actually works before claiming done; drive the real surface, capture reproducible evidence, and fail closed when proof is missing. Use when you are about to say done, fixed, passing, shipped, 完成, or 已实现; when a design, UI layout, interaction, architecture, or API contract must be shown implemented rather than merely proposed; when a feature or bug fix must be shown working; or when the user asks to prove, verify, accept (验收), screenshot, or show logs. Also use on explicit /proof-it-works. Do NOT use for writing unit tests alone, code review, proofreading text, or a proof-of-concept sketch — none of those establish that implemented work actually runs; nor for pure docs, comments, formatting, config-only changes, or data migrations that do not change a runtime code path, unless the user explicitly asks for verification.
---
<!-- vendored from mattpocock/skills@58af1d77d729302e277e034758973e42561a63f8 -->

# Proof It Works

This skill owns one decision: whether work may be called done. It is a hard gate, not advice.

## 1. Core law: Done = Proven

- A claim is not evidence. Only a reproducible artifact a second agent can inspect counts.
- You may not say done, fixed, passing, or shipped while any required gate item in section 6 is missing.
- "Should work", "looks right", "theoretically fine", and "compiles" are not completion states.
- If proof is impossible, declare UNAVAILABLE/BLOCKED (section 7) — never PASS. Any FAIL row left unresolved after 3 rounds may be closed only as FAIL-WAIVED on the user's written acceptance of the risk (section 7); a FAIL row is never PASS and never PASS-BY-USER. A machine-untestable dimension may stay PENDING USER and close as PASS-BY-USER on user approval (section 7). These three — `FAIL-WAIVED`, `PENDING USER`, `PASS-BY-USER` — are the only non-machine-evidence exits; none of them is PASS.
- Evidence must come from the working tree and the change commit named in the report (section 3, `Change ref`); stale artifacts are invalid.
- This skill gates only work with a runtime surface or a design deliverable. For that work its profile minimum set replaces, not stacks on, any lighter check. Work with no runtime surface is out of scope and this skill yields entirely. It does not override a delivery the user has already approved as minimal.

## 1A. Storage policy / 存储策略

All proof artifacts (raw logs, screenshots, baselines, and `report.md`) live in ONE local, off-repo location. Proof is local-only: never `git add`, `git commit`, `git push`, or upload any proof file or `report.md` to any remote, ticket, chat, or shared drive. Never create `.proof/` in a repo root. CI scratch/temp artifacts produced during a run are not proof and never count as evidence; they do not relax the ban on uploading proof or `report.md` anywhere.

- Proof root / 证据根目录: `$DSH_PROOF_HOME/<canonical-repo-name>/proof/ (default ~/.dsh/proof)`
  - `<canonical-repo-name>` (规范仓库名) is derived in this order (first match wins):
    0. Submodule detection: if the ABSOLUTE git common dir matches `<super>/.../.git/modules/<subpath>`, use the FULL subpath after `.git/modules/` (e.g. `.../.git/modules/libs/foo` -> `libs/foo`), not just its last segment, not `modules`, and not the superproject name. Check this before any other rule.
    1. Normal worktree: FIRST run `git rev-parse --path-format=absolute --git-common-dir` to obtain an absolute path, THEN take the basename of its parent directory (e.g. `/work/my-app/.git` -> parent `/work/my-app` -> `my-app`). Never run `dirname` directly on the relative `.git` returned by plain `git rev-parse --git-common-dir` — that yields `.` or a wrong name. Fallback for older git without `--path-format`: run plain `git rev-parse --git-common-dir` from the repo toplevel and resolve the returned path to an absolute path against that toplevel before taking the parent basename.
    2. No git: the basename of the current working directory.
- Task directory, main worktree / 主工作树任务路径: `<proof-root>/<task-name>/` (short kebab-case name).
- Task directory, linked worktree / linked worktree 任务路径: `<proof-root>/_worktrees/<worktree-dirname>/<task-name>/`, where `<worktree-dirname>` is the basename of that worktree's own directory (from `git rev-parse --show-toplevel`). This keeps evidence from separate worktrees distinct.
- Containment rule: resolve the proof root and the target repo's toplevel (`git rev-parse --show-toplevel`) to absolute paths; with no git, use the current working directory (cwd) as the boundary. If the proof root falls INSIDE that boundary, do NOT write anything there — stop and ask the user to choose a path outside it (planner: `ask_user_question`; executor: report the question to the planner instead). Proof is never stored inside the repo it proves.
- Proof is off-tree, so it appears neither as tracked nor as untracked in the target repo's `git status`. Do not edit the user's `.gitignore`.
- Formal reports, changelogs, and PR/ticket descriptions written elsewhere may contain ONLY desensitized conclusions (status, assertion verdicts, redacted commands) — never the raw proof files, screenshots, baselines, or `report.md` itself.
- Pre-release manifest check: before calling work done, inspect the release/staged file list (the manifest) and require ZERO hits for each of: `.proof/`, `proof/`, `scratch/`, any dot-directory (`.<name>/`), and absolute paths. Any hit means proof or scratch leaked into a deliverable — remove it and re-check; never release with a hit.

## 2. Evidence levels

Three levels in strict order: `Claim` (verbal or reasoning, zero evidence) < `Artifact` (a real raw artifact file from this task's surface) < `Artifact + reverse case`. The gate accepts only the last two; which one an item needs is set by the selected profile's gate items, not by a global rule. A `Claim` never supports PASS, and no item may be labeled above what it actually is.

## 3. Binding / 任务绑定

- At the top of `report.md`, quote verbatim the sentence from the user's request that defines the acceptance target — an instruction such as "change X to Y and prove it" counts; it need not state that the work is done. Label it `Acceptance target (user verbatim)`. Only if the request defines no acceptance target at all (it never says what "done" must look like), say so in one line, ask the user to state one, and stop — there is nothing to gate. The evidence level `Claim` in section 2 is a separate concept and keeps its name.
- `Change ref` (report header) = the commit that contains the change under test — not necessarily HEAD. Without git, use `sha256 of changed files + file list` instead of a hash. The verifier judges by `Change ref`, not by HEAD. The proof and `report.md` are never committed (section 1A), so they never advance HEAD.
- `Working tree` (report header) is free text, not a two-value enum, e.g. `tracked clean; proof off-tree, local only` (proof never appears in the repo's git status).
- Declare the files / functions / routes / components this change touched, taken from the current diff.
- Every selected profile must have at least one evidence item that lands on this diff. FEATURE and DATAFLOW must EXECUTE a changed path (a real driven run on changed code), not merely inspect it; DESIGN needs only evidence landing on the diff (inspection of a touched path suffices). Evidence that touches nothing in the diff = FAIL, even if all artifacts exist.
- A DESIGN baseline must have an external source (section 6, proof-profiles.md); an untraceable baseline is a `Claim` and fails its gate item.

## 4. Select proof profile(s)

Pick the profile whose one-line test best fits the user's acceptance-target sentence; a task can be DESIGN and FEATURE at once and must then satisfy both. If no profile matches, say so in one line and stop — do not force a profile onto a change with no runtime surface.

| Profile | One-line test | Detail |
|---------|---------------|--------|
| DESIGN | You produced a spec, layout, interaction, architecture, or contract that must be shown implemented, not just proposed. | references/proof-profiles.md |
| FEATURE | You changed runtime behavior and must show it works and that bad input is rejected. | references/proof-profiles.md |
| DATAFLOW | A value crosses multiple stages (entry, transform, persistence, exit) and each hop must be shown. | references/proof-profiles.md |

- "Did my design get implemented" -> DESIGN. "Does this work" -> FEATURE. "Where did the data go / is it persisted" -> DATAFLOW.

## 5. Execution flow

Run all steps; do not skip any. The only cross-step ordering exception is steps 3 and 4 — they are one collection phase and step 4 runs before step 3 (see step 3). Otherwise keep the listed order.

1. Create the task directory under the proof root (section 1A): main worktree `<proof-root>/<task-name>/`, linked worktree `<proof-root>/_worktrees/<worktree-dirname>/<task-name>/` (short kebab-case task name). It lives outside the target repo, never in a repo root. An artifact is not proof until it is a file here.
2. Write 3-7 acceptance assertions in `report.md` BEFORE collecting evidence. Use the 8 columns `id | assertion | expected | pass criterion (checkable) | changed path (file:function/route) | level required | evidence file | depends on`. Ban "looks correct", "seems fine", "works as expected"; use checkable conditions like "HTTP 200 with body.field X = Y", "rect width = 120px", "invalid token returns 401".
   - `expected` is the predicted result filled BEFORE any evidence (e.g. `401 + BAD_CREDENTIALS`, `rect width 240px`); FEATURE/DATAFLOW must fill it on every row, DESIGN may write `n/a`. Record the registration time in the report header as `Expected registered (UTC): <time>` — preregistration is self-declared; no hash or on-disk ritual.
   - `expected` and `pass criterion` are two expressions of one condition (prediction vs decidable check). They must not conflict; a conflicting row must be corrected BEFORE collection. Status is decided solely by the `pass criterion` against `observed`. If `observed` meets the criterion but deviates from `expected`, fix the implementation to align with `expected` or mark the assertion FAIL — never rewrite `expected` to the observed value (section 8).
   - Fill `changed path` with the file/function/route the assertion exercises. FEATURE/DATAFLOW must EXECUTE a changed path in this diff: every FEATURE/DATAFLOW row needs a filled non-`n/a` `changed path`, and at least one assertion must actually execute that changed path and name it; an assertion on an untouched path does not bind. DESIGN only needs evidence on the diff and may write `n/a` wherever no code path is executed.
   - `depends on` = comma-separated prerequisite ids (empty if none), collected in topological order. A prerequisite counts as satisfied only when its status is `PASS` (a `PASS-BY-USER` row is a `USER-JUDGMENT` leaf and cannot be a prerequisite); if it is anything else, the downstream row is `NOT RUN` (section 7) and any `NOT RUN` makes the gate FAIL. The `depends on` graph must be acyclic — a cycle is FAIL. A `USER-JUDGMENT` row is a leaf: no row may list a `USER-JUDGMENT` id in `depends on`.
3. Drive the real surface with commands actually available on this machine (e.g. `npm run dev` to start, `curl -i -X POST http://localhost:3000/login -d '{"user":"a","pass":"wrong"}'` for API, a real browser + DevTools for UI, `tail -f` for logs). Steps 3 and 4 are ONE collection phase: execute step 4's pre-change baseline and reverse cases BEFORE collecting this positive run — the numbers are labels for reference, not the execution order. Save raw stdout/stderr/response/screenshot to numbered files (section 11). `raw` = the complete output as captured, not summarized, excerpted, or reordered; desensitization is a one-time transform applied at capture time, so it does not break "raw". Replace tokens / passwords / keys with `***` in the saved file, and record in the evidence index and beside each pasted raw block `redacted: <field name> (N occurrence(s))` plus the file's sha256; sha256 only confirms that the pasted block matches the current file — it does NOT prove the file was never tampered with. Never desensitize status codes, error codes, or any value an assertion depends on. Any `<启动命令>` / `<截图工具>`-style placeholder left in the report = FAIL; replace it with the exact command you ran.
4. (Execute this BEFORE step 3 — steps 3 and 4 are the same collection phase; see step 3.) Reverse case FIRST. Define "one changed behavior" as each added or modified branch in the diff (an if/else, guard, validation, or new route); list every one in the report and give each a row in the assertion table. A boundary case is decidable: the same input is accepted (or behaves differently) on the pre-change implementation and rejected (or behaves correctly) after the change. Capture the pre-change baseline by reconstructing the original — `git stash`, a worktree/checkout of the pre-change commit, or a saved copy of the original file — state which in the report, run the exact same command on it, and save the result as `00-pre-change.log` (section 11). This "show it would fail before the change" stage is the reverse-case baseline, never a terminal-FAIL assertion row (section 9). Then, for each changed behavior, run one reverse case (wrong input, missing permission, boundary value, removed precondition) and record that it fails the expected way. A bad case that also failed before the change does not count. If the case is accepted after the change, the test is not on the real path; fix and re-collect.
5. Dataflow: before collecting, write one line of expected transformation in `report.md` (input shape -> output shape) and reference it at every hop. Then capture one real sample per hop — entry -> intermediate -> persistence -> exit — with the same correlating id. For persistence, paste the real read query and its raw return; re-printing the value you wrote is not a snapshot. Also capture the pre-change baseline for the reverse case per step 4 (`00-pre-change.log`): it must show the rejected value reaching exit before the change.
6. DESIGN observed values must come from mechanically captured sources (computed style JSON, `getBoundingClientRect`, DOM `textContent`, CDP output) saved as files; do not read numbers off a screenshot by eye. The baseline must give a numeric tolerance (per side <=2px, per channel <=8); exceeding it = FAIL. A screenshot is human-eye review only, never the numeric source.
7. Write the report from references/report-template.md; copy it, do not invent a format. Keep only the sections relevant to the selected profile(s) and delete inapplicable sections in full — deleting them does not violate "copy it, do not invent a format".
8. Gate judgment (section 6): PASS only if every required item exists at the required level, every machine-judged row is `PASS`, every row that was `USER-JUDGMENT` is `PASS-BY-USER` (approved) or `PASS`, at least one assertion carries a machine verdict, and there is no `depends on` cycle; otherwise apply the Result priority in section 7 (FAIL / BLOCKED / UNAVAILABLE / PENDING USER / FAIL-WAIVED). `Gate` and `Result` use the same enum and must be identical.

## 6. Hard gate (missing any one item = FAIL)

"Done" requires every box ticked. A missing file, missing reverse case, mock on the real path, or evidence off the diff is FAIL regardless of narrative.

- Completeness (no unknown items): the report states the assertion total N and lists a status for each of the N assertions. The only legal statuses are `PASS | FAIL | NOT RUN | UNAVAILABLE | BLOCKED | USER-JUDGMENT | PASS-BY-USER`. An empty status, a status outside this set, or a listed count that differs from N is FAIL. PASS requires every machine-judged row to be `PASS`, every row that was `USER-JUDGMENT` to be either `PASS-BY-USER` (approved) or `PASS`, and no `FAIL`/`NOT RUN`/`UNAVAILABLE`/`BLOCKED`.
- `USER-JUDGMENT` is legal only for a dimension with NO decidable machine criterion. If a machine can judge the row, or has judged it and the condition does not hold, its status is that machine verdict (`PASS`/`FAIL`) — never `USER-JUDGMENT`. Anything a machine can measure must be its own row with a machine verdict. The assertion bound to this diff (section 3) may never be `USER-JUDGMENT`. A report whose every assertion is `USER-JUDGMENT` has a vacuously true PASS condition and is FAIL: at least one row must carry a machine verdict. Machine-tested and not meeting the criterion = FAIL, not `USER-JUDGMENT`.
- `depends on` is a DAG: a cycle is FAIL. A prerequisite is satisfied only by `PASS` (a `PASS-BY-USER` row is a `USER-JUDGMENT` leaf and cannot be a prerequisite); no row may depend on a `USER-JUDGMENT` row, so such rows are leaves.
- Global: binding holds (section 3), at least one assertion binds to the diff (section 5 step 2); FEATURE/DATAFLOW must EXECUTE a changed path, DESIGN only needs evidence on the diff; a `USER-JUDGMENT` row never counts as PASS and never blocks another item's PASS.

| Profile | Profile minimum set — all required |
|---------|-------------------------------------|
| DESIGN | (a) baseline artifact with an external source: pre-existing design file + creating commit, or the user's verbatim message containing/approving it, or a spec table landed as a baseline file before any implementation file existed, with the fixed meta block (source_type, source_quote_or_path, captured_at_utc, sha256, baseline_method) filled at the moment of landing; reverse-engineering values from the implementation into the baseline is banned; (b) real render screenshot at the change commit; (c) comparison of size, color, spacing, text, state for every in-scope element (scope = every element named in the design deliverable; list excluded elements and why), each row citing baseline value and a mechanically-sourced observed value, with numeric tolerance (<=2px per side, <=8 per channel) stated in the baseline; (d) one reverse item with a value 1px OUTSIDE the tolerance boundary (e.g. 243px for a 240px spec at +/-2; the comparison must report a mismatch/FAIL, not a pass), shown absent/mismatching via raw output; (e) spec gaps declared explicitly: Interpretation (baseline reading written before implementation, adds position/mapping only, never contradicts a user value), Excluded (no baseline value exists, written verbatim), UNAVAILABLE (value exists but unmeasurable here) — Excluded and UNAVAILABLE in separate report sections, no silent omission; (f) >=1 evidence item on the diff. |
| FEATURE | (a) one real driven I/O transcript that executes a changed code path at the change commit; (b) one reverse case per changed behavior, its invalid input on the decidable boundary (accepted/different before the change, rejected/correct after), backed by a pre-change baseline `00-pre-change.log` and raw output showing correct rejection — cases that also failed before the change do not count; (c) exact command/action and change ref recorded; (d) every assertion mapped to a file with a filled `changed path`, and >=1 assertion executes the changed path and names the changed file/function/route; (e) no mock/stub substituting for the chain; (f) >=1 evidence item on the diff. |
| DATAFLOW | (0) expected transformation line (input shape -> output shape) written before collection and referenced at each hop; (a) one snapshot per hop (entry, intermediate, persistence, exit) with the same correlation id; (b) persistence snapshot pastes the real read query + raw return from the store, not a re-print of the written value (independent item); (c) values consistent across hops; (d) reverse case showing a rejected value does not reach exit, backed by a pre-change baseline `00-pre-change.log` where the value reached exit before the change; (e) hop-to-file map; (f) >=1 evidence item on the diff. |

## 7. When verification is impossible / waiver

- UNAVAILABLE: the means to verify do not exist here (no browser, credentials, or target service).
- BLOCKED: verification exists but a concrete obstacle prevents it (service down, permission denied, missing dependency).
- NOT RUN: the assertion was not executed because its `depends on` prerequisite was not `PASS` (a `PASS-BY-USER` row is a UJ leaf and cannot be a prerequisite). In the assertion table write exactly `NOT RUN — prerequisite <id> not PASS; not attempted; no evidence file`. Collect in dependency topological order. This is different from UNAVAILABLE (means do not exist) — never record UNAVAILABLE in place of NOT RUN. Any NOT RUN makes the whole gate FAIL.
- Four-line declaration (`Reason: <one concrete sentence>`, `Tried: <tools/commands + raw failure output>`, `Excluded scope: <assertions/profiles not verified>`, `Remaining risk: <what could still be broken>`) applies ONLY to UNAVAILABLE and BLOCKED. NOT RUN gets no four-line declaration. None of these is PASS and none satisfies a gate item.
- USER-JUDGMENT: a dimension with NO decidable machine criterion (intent fit, visual appeal, interaction feel, copy tone). Hard constraints (section 6): machine-judgeable rows are `PASS`/`FAIL`, never `USER-JUDGMENT`; machine-measurable parts are separate machine-judged rows; the diff-binding assertion is never `USER-JUDGMENT`; at least one row must be machine-judged. The row states what to ask the user (one sentence), which parts the machine already measured, and why the machine cannot judge it. It never enters the machine gate: it neither blocks another item's PASS nor counts as PASS. Machine-tested but not meeting the criterion is FAIL, not `USER-JUDGMENT`.
- PASS-BY-USER: after the user reviews and approves, change the row to `PASS-BY-USER` and attach the user's verbatim words + date. If the user rejects, the row turns FAIL and follows section 9 (failure closure) — never FAIL-WAIVED at that point. PASS-BY-USER is not FAIL-WAIVED: the latter accepts a known risk, the former confirms a machine-untestable part; they are not interchangeable.
- Failure / rejection closure: any machine FAIL row, including a rejected user-judgment row that has turned FAIL, follows section 9. If after 3 rounds still unresolved, the only exit is a written waiver: `Result: FAIL-WAIVED` with `waived items: <assertion ids> — that row is a failed or rejected item`. This is risk acceptance and may never be recorded as PASS or PASS-BY-USER.
- Result (identical to `Gate`) takes one of `PASS | FAIL | UNAVAILABLE | BLOCKED | PENDING USER | FAIL-WAIVED`. Priority — evaluate top-down, first match wins (identical in report-template.md and proof-profiles.md):
  1. `FAIL` — any machine `FAIL` row still lacking a written waiver, any `NOT RUN` row, or any undecided `USER-JUDGMENT` row whose machine part has a `FAIL` (a machine FAIL / FAIL-WAIVED condition is a failure, never a success). List the failing / NOT RUN ids. `UNAVAILABLE`/`BLOCKED` rows are NOT handled here — they fall to the next level.
  2. `BLOCKED` — no higher-priority item, but any `BLOCKED` row exists.
  3. `UNAVAILABLE` — no higher-priority item, no `BLOCKED` row, but one or more `UNAVAILABLE` rows exist (UNAVAILABLE only).
  4. `PENDING USER` — no higher-priority item, at least one `USER-JUDGMENT` row is undecided, and the machine part is `PASS`; add a separate line `machine part: PASS` (write the machine verdict; never a compound literal such as "PASS（机器部分）/ PENDING USER"). No nudge or deadline applies.
  5. `FAIL-WAIVED` — no higher-priority item, and every FAIL row carries the user's written risk acceptance after 3 unresolved rounds. The underlying rows remain `FAIL`: never PASS, never PASS-BY-USER.
  6. `PASS` — none of the above.
- `PENDING USER` and `FAIL-WAIVED` are mutually exclusive: undecided USER-JUDGMENT rows keep the Result PENDING USER (or FAIL / BLOCKED / UNAVAILABLE by priority); only after all FAIL rows are resolved by a written waiver may it become FAIL-WAIVED.
- FAIL-WAIVED: only after the user accepts the risk in writing for a FAIL row unresolved after 3 rounds. Set `Result: FAIL-WAIVED` and add three lines: `waived by: <user verbatim + date>`, `waived items: <assertion ids> — failed or rejected item(s)`, `standing risk: <one sentence>`. Without a written waiver the report stays FAIL; this exit exists so the gate cannot deadlock acceptance.

## 8. Anti-cheat red lines

Presence of any one = FAIL. Each detection signal is decidable by a second agent.

| Banned act | Detection signal |
|-----------|------------------|
| "Verified" with no raw output | Report claims pass but the cited file is missing, empty, or prose instead of command/screenshot output. |
| Changed tests to make them green | The round log's `old criterion (verbatim)` column is missing, or a pass criterion was changed without its original text recorded there. |
| `expected` rewritten after seeing results | `expected` contradicts its own `pass criterion`, or some assertion was once FAIL (round log) while the final table shows `expected` == `observed` on every row with no round-log explanation. |
| Mock stands in for the real chain | The transcript shows no sign of a real service or renderer: no listening-port log, no real SQL, no real render process. |
| Screenshot from old commit or other branch | The recorded change ref does not point to the commit containing this change, or the working-tree diff does not match the evidence path. |
| Pasted code instead of run results | Evidence block contains source code, not stdout/stderr/response/screenshot. |
| "Should work / theoretically fine / looks right" | Pass criterion is subjective, has no checkable condition, or has no evidence file. |
| Cherry-picked lucky run | Only success cases exist; no reverse case for a changed behavior. |

## 9. Failure closure

- On FAIL, repair implementation or evidence collection, then re-run from step 3. Maximum 3 rounds.
- Each round must ADD new evidence (a new raw file with a fresh number, listed under the report's `## Re-run evidence` section, and a new assertion result). Relabeling old files or rewriting prose is not a round.
- Round log: `round N | what changed | new evidence file | old criterion (verbatim) | re-gate result`. If no pass criterion changed, write `n/a` in that column. A first-round PASS leaves this table empty.
- The final assertion status table takes the verdict of the LATEST round for each row. Superseded results appear only in `Failure rounds` / `Re-run evidence` as `A2: FAIL -> PASS`, never in the final status table.
- `N` is the number of assertion ids in the final table, not the number of result events across rounds. Do not add or remove assertion rows across rounds; changing a criterion must record its original text verbatim in the round log's `old criterion (verbatim)` column. Exception: a task expansion may add assertions — record `added <id>` in the round log and update N.
- The "prove it would fail now" stage is the reverse-case baseline (`00-pre-change.log`, section 5 step 4), never a terminal-FAIL assertion row.
- After 3 rounds still FAIL: stop and report a blocker with the failing assertion id, last raw output, and what remains unverified. Only the user's written acceptance of the risk may close it, and only as `Result: FAIL-WAIVED` (section 7) — never PASS. This applies to any FAIL row, whether from a machine verdict or a rejected user-judgment row.

## 10. Report and minimal example

Full template: references/report-template.md. Copy it; do not invent a format.

Minimal PASS example (`report.md` body; abridged — a submission must be filled in full per report-template.md):

```
Gate: PASS | Profile: FEATURE | Change ref: 4f1c9a2 (commit containing this change; proof/report.md are local-only, never committed)
Result: PASS
Acceptance target (user verbatim): "change wrong-password login to return 401 and prove it to me"
Expected registered (UTC): 2026-11-16T10:10Z
Assertion total N: 2
Working tree: tracked clean; proof off-tree, local only
Touched: src/routes/login.ts (login handler)
Changed behaviors: src/routes/login.ts login handler — new BAD_CREDENTIALS guard returns 401 (before: 200) | baseline method: git stash

| id | assertion | expected | pass criterion (checkable) | changed path | level required | evidence file | depends on |
|----|-----------|----------|---------------------------|--------------|----------------|---------------|------------|
| A1 | valid creds -> 200 + token | 200 + user="a" | valid POST /login returns 200 and user="a" | src/routes/login.ts (login handler) | Artifact | 02-run.log | |
| A2 | wrong password rejected | 401 + BAD_CREDENTIALS | wrong POST /login returns 401 and code="BAD_CREDENTIALS" | src/routes/login.ts (login handler) | Artifact + reverse | 00-pre-change.log, 03-negative-case.log | |

Assertion status: A1: PASS | A2: PASS
$ npm run dev
$ curl -i -X POST http://localhost:3000/login -d '{"user":"a","pass":"wrong"}'
HTTP/1.1 401 Unauthorized
{"code":"BAD_CREDENTIALS"}
Evidence: ~/.dsh/proof/my-app/login-401/00-pre-change.log, ~/.dsh/proof/my-app/login-401/02-run.log, ~/.dsh/proof/my-app/login-401/03-negative-case.log
```

## 11. Proof directory spec

Location: the task directory under the proof root defined in section 1A — main worktree `<proof-root>/<task-name>/`, linked worktree `<proof-root>/_worktrees/<worktree-dirname>/<task-name>/` (kebab-case task name). Never create `.proof/` in a repo root and never place proof elsewhere. Standard names (omit any that do not apply):

- `00-pre-change.log` — pre-change baseline for the reverse case (FEATURE/DATAFLOW): the same command run on the original implementation.
- `01-design-baseline.<ext>` — DESIGN only.
- `02-run.log` — real positive run raw I/O.
- `03-negative-case.log` — reverse case raw output.
- `04-flow-<stage>.log` — one per DATAFLOW hop.
- `NN-screenshot.<ext>` — screenshots.
- `report.md` — the report.

Numbers follow actual execution order and may skip (FEATURE has no 01, so its first file is 00). A re-run after repair gets a fresh, higher number and a row under the report's `## Re-run evidence` section; never reuse a cited number. Do not rename or overwrite any file already cited in the report — that breaks a second agent's references. Raw artifacts are immutable once cited; desensitize secrets at capture time per step 3. A recorded sha256 proves only that a pasted block matches the current file, not that the file was never tampered with. Proof is local-only (section 1A): never `git add`/`git commit`/`git push` any proof file or `report.md`, and never upload them anywhere. Because proof is off-tree there is nothing to gitignore; do not edit the user's `.gitignore`. Formal reports and changelogs written elsewhere may contain only desensitized conclusions, never the proof files or `report.md`.

<!-- modified for dsh-orchestrator 0.5.2 -->
