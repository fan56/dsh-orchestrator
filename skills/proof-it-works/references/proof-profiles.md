# Proof Profiles / 三类证明配置

Each profile defines what must be proven, the accepted evidence form, and its own hard-gate items. A single task may use more than one profile; satisfy every selected profile's gate. This file is read on demand from SKILL.md section 4; SKILL.md stays the executable flow, detail stays here.

Assertion-row vocabulary (identical in SKILL.md and report-template.md): columns `id | assertion | expected | pass criterion (checkable) | changed path (file:function/route) | level required | evidence file | depends on`; statuses `PASS | FAIL | NOT RUN | UNAVAILABLE | BLOCKED | USER-JUDGMENT | PASS-BY-USER`; Result/Gate enum `PASS | FAIL | UNAVAILABLE | BLOCKED | PENDING USER | FAIL-WAIVED` (`Gate` and `Result` must be identical). PASS requires every machine-judged row to be `PASS`, every row that was `USER-JUDGMENT` to be either `PASS-BY-USER` (approved) or `PASS`, no `FAIL`/`NOT RUN`/`UNAVAILABLE`/`BLOCKED`, >=1 machine-judged row, and an acyclic `depends on` graph; a FAIL row is never PASS and never PASS-BY-USER. Any FAIL row left unresolved after 3 rounds may be closed only as `Result: FAIL-WAIVED` on the user's written acceptance of the risk (`waived items: <assertion ids> — failed or rejected item(s)`); it stays a recorded failure, never PASS/PASS-BY-USER. Result priority (identical to SKILL.md section 7 and report-template.md, first match wins): 1. `FAIL` — any machine FAIL row without a written waiver, any NOT RUN, or an undecided USER-JUDGMENT whose machine part has a FAIL (UNAVAILABLE/BLOCKED are NOT handled here); 2. `BLOCKED` — any BLOCKED row; 3. `UNAVAILABLE` — no BLOCKED but UNAVAILABLE rows exist; 4. `PENDING USER` — undecided USER-JUDGMENT with machine part `PASS`, plus `machine part: PASS`; 5. `FAIL-WAIVED` — all FAIL rows have written risk acceptance after 3 unresolved rounds; 6. `PASS` — none of the above. `expected` is the prediction preregistered before collection (`Expected registered (UTC): <time>` in the report header; self-declared, no hash/on-disk ritual); DESIGN may write `n/a`. `expected` and `pass criterion` are two expressions of one condition — a conflict is fixed BEFORE collection; status is decided solely by `pass criterion` against `observed`, while an observed pass that deviates from `expected` still requires fixing the implementation to align with `expected` or marking FAIL. `depends on` drives topological collection: a prerequisite is satisfied only by `PASS` (a `PASS-BY-USER` row is a `USER-JUDGMENT` leaf and cannot be a prerequisite), otherwise the row is `NOT RUN — prerequisite <id> not PASS; not attempted; no evidence file` (never UNAVAILABLE); the graph must be acyclic (a cycle is FAIL) and `USER-JUDGMENT` rows are leaves (no row may depend on them). A `USER-JUDGMENT` row is legal only where no decidable machine criterion exists; machine-judgeable rows are `PASS`/`FAIL`, machine-measurable parts are separate machine-judged rows, the diff-binding assertion is never `USER-JUDGMENT`, and at least one row must be machine-judged or the report is FAIL. On approval a USER-JUDGMENT row becomes `PASS-BY-USER` with the user's verbatim words + date; on rejection it turns FAIL and follows section 9 closure, and only a written waiver after 3 unresolved rounds may set `Result: FAIL-WAIVED` — never PASS-BY-USER and never PASS. `PENDING USER` and `FAIL-WAIVED` are mutually exclusive. `FAIL-WAIVED` is acceptance of a known risk, not confirmation of a machine-untestable dimension — the two are not interchangeable.

## DESIGN

Proves a design was implemented, not merely proposed. The evidence core is a baseline-to-render comparison, item by item. "It looks close" is not a comparison.

Baseline external source (pick by priority, captured BEFORE implementation begins):
1. A design artifact that already existed when implementation began: the repo file plus the commit that created it, or a verbatim quote from a user message that contains or approves it.
2. A spec table you wrote before touching implementation and landed as a baseline file at the moment it was written down — the implementation file did not yet exist.

A baseline that cannot be traced to (1) or (2) is a `Claim`, and gate item 1 fails. Explicitly forbidden: reading colors or sizes back from the implementation and writing them into the baseline. Baseline fields per element: name, size (px), color (hex), spacing (px), exact text/label, states (default/hover/disabled/error/loading), plus a numeric tolerance (per side <=2px, per channel <=8).

Baseline file fixed meta block (mandatory, at the top of `01-design-baseline.<ext>`): the same action — landing the spec on disk + sha256 + timestamp — must be recorded in one fixed block with exactly these fields and no aliases:

```
source_type: <user_verbatim | pre_existing_file | spec_table>
source_quote_or_path: <verbatim user quote, or path to the pre-existing file, or path to the landed spec table>
captured_at_utc: <ISO-8601 UTC timestamp of the moment the baseline was written to disk>
sha256: <sha256 of this baseline file's content>
baseline_method: <user_verbatim quote | pre_existing_file + creating commit | spec_table landed before implementation>
```

`captured_at_utc` is the moment the baseline file lands (before any implementation file exists), not a chat-message timestamp. `sha256` and the timestamp pin the same file, so a reviewer can confirm the baseline was not edited after implementation.

Scope: "every in-scope element" = every element named in the design deliverable. The report must list excluded elements and the reason for each exclusion.

Incomplete spec — three-way rule, each case must be declared explicitly in the baseline or report (never inferred silently):
- `Interpretation`: a reading written into the baseline BEFORE implementation. It may only add position/mapping (which element, which property); it must not contradict any value the user actually gave (e.g. a given `#1f6feb` or `12px` stays unchanged).
- `Excluded`: a dimension the user did not give at all. Write `no baseline value exists` for it and exclude it from comparison (e.g. user said "primary color #1f6feb" but not which element — no element-color baseline exists).
- `UNAVAILABLE`: a baseline value DOES exist but this machine cannot measure it (see gate item 5).
`Excluded` (no value exists) is NOT `UNAVAILABLE` (value exists, unmeasurable here). They are different states and occupy separate report sections — never list an Excluded dimension as UNAVAILABLE or vice versa.

Observed values must be mechanical: computed style JSON, `getBoundingClientRect`, DOM `textContent`, CDP output, saved as files. Reading numbers off a screenshot by eye is not allowed. A screenshot is a human-eye review aid only, never the numeric source. Any value outside the baseline tolerance = FAIL.

Dimension → comparator mapping (capture API and conflict ruling are fixed; do not improvise per element):

| Dimension | Capture API | Compare | Conflict ruling (computed vs rect) |
|-----------|-------------|---------|------------------------------------|
| size (w/h) | `getBoundingClientRect()` | rect px vs baseline px, <=2px per side | rect wins — it is the laid-out box |
| gap | `getBoundingClientRect()` of the two neighbours (edge-to-edge distance) | measured gap vs baseline px, <=2px | rect-derived gap wins over computed margin/gap |
| font-size | `getComputedStyle().fontSize` | parsed px vs baseline px, <=2px | computed wins — rect height includes line-box leading |
| color | `getComputedStyle().color` / `.backgroundColor` (alpha resolved) | hex per channel <=8 | computed wins; screenshot sample is never numeric source |

Viewport: record the MEASURED `window.innerWidth` / `window.innerHeight` into the evidence, not the requested/launch viewport value — the render is compared at the measured size.

Reverse item (mandatory): show via DOM/inspection output or a second screenshot that a baseline value that was NOT implemented, or a value that should be absent (old label, removed button, fixed wrong color), is genuinely absent — proving the comparison can detect a mismatch, not just confirm what was built. To prove the comparator's limit is real, the reverse fixture must place at least one value 1px OUTSIDE the tolerance boundary: e.g. a `240px` spec rendered at `243px` (1px beyond <=2px), so the row must mismatch/FAIL — not a gift case like `260px`. Prefer one just-outside value on each side (+ and -). State the fixture method and the boundary value in the report's reverse-item fields.

| Dimension | What to record per element | Pass condition |
|-----------|---------------------------|----------------|
| Size | width/height px from baseline vs measured from render | within baseline tolerance (<=2px per side) |
| Color | hex from baseline vs sampled hex from render | within baseline tolerance (<=8 per channel), alpha accounted for |
| Spacing | gap/padding/margin px vs measured | within baseline tolerance |
| Text/label | literal string from baseline vs DOM `textContent` | character-for-character, including case and punctuation |
| State | each baseline state vs real render of that state | dual-read passes: `data-*` attr and `textContent` both match and agree |

Semantic dimensions — the criterion must be declared, not assumed:
- Line count ("two lines") means either DOM child count OR visual line boxes via `Range.getClientRects()`. State in the baseline which interpretation is used; a row that switches interpretation after seeing the render is FAIL.
- State uses a DUAL READ: `data-<state>` attribute AND `textContent`, both captured mechanically. If the two disagree (e.g. attr says `disabled` but text says `Save enabled`), that row is FAIL — never pick the convenient one.

Gate items for DESIGN (all required):
1. baseline artifact file with an external source as above AND the fixed meta block filled (source_type, source_quote_or_path, captured_at_utc, sha256, baseline_method)
2. real render screenshot at the change commit (the report's `Change ref`), with MEASURED viewport (innerWidth/innerHeight) and route recorded
3. comparison table covering all five dimensions for every in-scope element, each row citing a baseline value and a mechanically-sourced observed value, tolerance stated in baseline; declared Interpretation/Excluded/UNAVAILABLE dispositions present, Excluded and UNAVAILABLE in separate sections
4. one reverse item with a value 1px OUTSIDE the tolerance limit (e.g. 243px for 240px at +/-2) and raw output showing the mismatch/FAIL is detectable
5. any element whose baseline value exists but cannot be measured -> UNAVAILABLE row with reason, not a silent omission; dimensions with no baseline value -> Excluded, never UNAVAILABLE
6. at least one evidence item lands on the current diff

Zero-dependency CDP capture — reference recipe (adapt paths, do not treat as a dependency). A headless browser can be driven with Node's built-in `WebSocket` and no npm package: launch Chrome with `--headless --remote-debugging-port=9222 --remote-allow-origins=*` (adapt the binary path to this machine), `GET http://127.0.0.1:9222/json` to find the page target's `webSocketDebuggerUrl`, connect with `new WebSocket(url)`, then send `Runtime.evaluate` messages with `expression` and `returnByValue: true`. Collect in one evaluate: `getComputedStyle(el).color` / `.fontSize` for computed values, `el.getBoundingClientRect().width/height` for rects, `el.textContent` for literal text, and `window.innerWidth/innerHeight` for the measured viewport. Save the returned `result.result.value` JSON verbatim as `02-run.log` / a `NN-observed.json`; never retype numbers. This is only one way to obtain mechanical observed values — any tool that yields the same saved JSON/rect/text is fine; nothing here pins a tool version.

## FEATURE

Proves changed runtime behavior works on the real path and that invalid paths are rejected. Compiling and unit tests are not evidence here.

Positive form (mandatory):
- One raw transcript of the real path driven end to end: start the actual app/service with a command available on this machine, exercise the changed behavior via a real request or UI interaction, and capture output verbatim (status code, body, on-screen result, emitted file).
- Record the exact command/action and the change ref (report's `Change ref`) so a second agent can reproduce it.
- The path must be the unchanged production path: no stubs, no injected mocks, no test-only flags that bypass the logic under test.

Reverse form (mandatory — this is what separates FEATURE from a demo):
- "One changed behavior" = each added or modified branch in the diff (if/else, guard, validation, new route). List every one in the report and give each a row in the assertion table with a filled `changed path`.
- One reverse case per changed behavior. Its invalid input must sit on the decidable boundary: the same input is accepted (or behaves differently) on the pre-change implementation and rejected (or behaves correctly) after the change — wrong type/value, missing or invalid permission, boundary value (0, empty, max, negative), or a removed precondition.
- Capture the pre-change baseline: reconstruct the original (git stash, a worktree/checkout of the pre-change commit, or a saved copy of the original file — state which in the report), run the exact same command, and save it as `00-pre-change.log`. A bad case that was already rejected before the change does not count; it does not prove the changed logic is on the real path.
- Capture raw output showing the expected rejection (401/403/400 with the right error code, no state change, no row written). If the bad case is accepted, FAIL, not "known issue". If it cannot be driven, UNAVAILABLE with the reason.
- New route / new guard reverse baseline: if the pre-change service or route did not exist, was not listening, or did not expose the endpoint, that absence IS a valid baseline (connection refused or 404 before the change). Write the boundary as `no 405 -> 405` (or `no route -> 404`), not `accept -> reject`: a guard that did not exist cannot have "accepted" the bad input. Capture the absence as `00-pre-change.log`.

| Item | Evidence form | Pass condition |
|------|--------------|----------------|
| Changed behavior observable | raw real-path I/O transcript | output matches the assertion's checkable condition on a changed path |
| Correct rejection | one reverse transcript per changed behavior | bad input on the changed logic boundary rejected as specified; no side effects |
| Reproducibility | recorded command + change ref | a second agent can re-run and get the same result |
| Assertion coverage | assertion-to-file map with `changed path` in report | every assertion points to a file with a filled `changed path`; >=1 executes the changed path and names the file/function/route |

Gate items for FEATURE (all required):
1. one real positive I/O transcript at the change commit that executes a changed code path
2. one reverse case per changed behavior, each on the decidable boundary (accepted/different before, rejected/correct after), backed by `00-pre-change.log`, with correct rejection
3. command/action and change ref recorded
4. every assertion mapped to a file with a filled `changed path`; at least one assertion executes the changed path and names the changed file/function/route
5. no mock/stub substituting for the chain under test
6. at least one evidence item lands on the current diff

## DATAFLOW

Proves a value travels correctly across stages. The evidence core is one real sample followed through entry -> intermediate -> persistence -> exit, with a correlating id per hop.

Expected transformation (gate item 0): before collecting anything, write one line in `report.md` stating the expected transformation (input shape -> output shape). Every hop snapshot references this line so a second agent can check the value was transformed as intended.

Snapshot form (one file per hop):
- entry: raw input as received (request body, form payload, file, message) with a generated correlation id
- intermediate: transformed value inside the real process, logged with the SAME correlation id via a real log line
- persistence: the stored record READ BACK from the real store — paste the real query statement and its raw return; re-printing the value you wrote is not a snapshot
- exit: emitted response/file/event observed by the consumer, with the SAME correlation id

Integrity checks:
- The correlation id must be identical across all four snapshots. A hop missing the id breaks the chain -> FAIL for that hop.
- Intermediate and persistence must be the real process/store, not a re-print of the input. Persistence must show a re-runable store query and its raw return.
- Pre-change baseline: reconstruct the original (git stash, a worktree/checkout of the pre-change commit, or a saved copy — state which in the report), run the same command, and save `00-pre-change.log` showing that the bad value reached the exit before the change.
- Reverse case: inject a value that should be rejected or dropped (invalid schema, forbidden field, oversized payload) and show via a later-hop snapshot that it does NOT reach the exit — a behavior that differs from the baseline.

| Hop | What the snapshot must contain | Pass condition |
|-----|-------------------------------|----------------|
| Entry | full raw input + correlation id | id present and unique for this run |
| Intermediate | transformed value + same id from a real log | transformation matches the expected line; id unchanged |
| Persistence | read-back record + same id + real query and its raw return | stored value equals transformed value; id unchanged |
| Exit | emitted output + same id | output derived from stored value; id unchanged |

Gate items for DATAFLOW (all required):
0. expected transformation line (input shape -> output shape) written before collection and referenced at each hop
1. one snapshot file per hop (entry, intermediate, persistence, exit), same correlation id in every one
2. persistence snapshot contains the real read query + raw return from the store, not a re-print of the written value
3. values consistent across hops; intermediate and persistence are the real process/store, not a re-print of the input
4. reverse case showing a rejected value does not reach exit, with `00-pre-change.log` baseline showing it reached exit before the change
5. hop-to-file map in the report
6. at least one evidence item lands on the current diff
