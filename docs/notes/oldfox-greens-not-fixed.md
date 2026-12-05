# oldfox 🟢 findings deliberately left as-is

Review: oldfox, decision-layer round (worktree `feat/decision-layer`, v0.7.0 line).
Fixed this round: 🟢#6, 🟢#13, 🟢#14. The rest are recorded here instead of
changed: each is either cosmetic, test-only, or would alter runtime behaviour
beyond this round's scope. Revisit when the decision layer gets its next
substantive change.

## 🟢#7 — `reviewHint` is read-and-delete, so any other render consumes it
`src/index.ts:976-977` — the hint is stored in a per-session map and deleted on
first read. A prompt assembled for a non-planner role, or a second assembly
within one step, swallows it (the review test itself asserts "a second render is
empty"). Not fixed: the fix means binding the hint to a role-event sequence
number, which changes how the prompt section is keyed — that is a structural
change to the prompt pipeline, not a decision-layer fix. Current behaviour is
fail-open (a lost hint only means the loop behaves as it did before the layer
existed).

## 🟢#8 — a failed classification burns the message id permanently
`src/index.ts:807-808`, `src/index.ts:913-914` — the id is recorded *before* the
call (so a re-entered step cannot double-bill), which means a timeout or network
blip leaves that message unclassified forever. The abort branch deliberately
keeps retry eligibility, so the two paths are asymmetric. Not fixed: moving the
write to the success path re-opens the double-billing window the current order
exists to close, and choosing between the two needs a policy decision (bounded
retry count) rather than a patch.

## 🟢#9 — the `caller()` stamp ignores override *values* (tests only)
`src/index.ts:755` — the stamp records whether `decisionFetchImpl` /
`decisionApiKeyOverride` are set, not which value they hold, so swapping in a
second fake fetch reuses the caller built for the first. Test-only: production
sets these once at most. Not fixed: it is a test seam, and the affected tests
either construct a fresh orchestrator or set the override before the first call.

## 🟢#10 — `keychainByDefault` documents a `false` case nothing uses
`src/decision/backends.ts:46-51` (doc), `:73` / `:83` (both `true`), `:84-85`
(the Go comment says its key lives in the credentials service). Not fixed:
flipping `go` to `false` would change key resolution on a live backend (a
keychain-only Go setup would stop authenticating) — that needs a real
keychain/credentials audit, not a review-round edit. Dropping the field is
blocked by the same concern: it is the switch that keeps a stale shared-keychain
entry from answering for a paid backend.

## 🟢#11 — three `as never` casts on the `render*` helpers
`src/decision/caller.ts:236-238` — `renderClassifyNotice` etc. receive
`answers as never`. Not fixed: cosmetic; removing it means exporting the answer
subsets the renderers read, which widens the module's public surface for no
behavioural gain.

## 🟢#12 — `DECISION_BACKENDS` is exported but the settings `<select>` hardcodes options
`client/index.js:73` (constant) vs the decision-backend `<select>` (≈L1530-1545).
Not fixed: the client bundle and the server module do not share a build-time
module graph (the client is plain JS served as a plugin asset), so importing the
constant would need a duplicated copy or a new build step. The hardcoded pair is
two `<option>`s that already match the schema union.

## 🟢#14 — FIXED
`decisionStatus()` now resolves backend and model through
`decisionRouteLabels()` (`src/decision/status.ts`), which try/catches each half
separately and renders `✗` instead of throwing.
