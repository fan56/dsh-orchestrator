# Internals and technical notes

Details moved out of the README: how the bundled skills are injected, how settings are persisted, how the optional decision layer works, and the corner cases of the loop. For user-facing usage, see [the README](../README.md).

## Bundled skills

The plugin vendors eight skills from [mattpocock/skills](https://github.com/mattpocock/skills) (commit `58af1d77`; each vendored `SKILL.md` carries a source-commit comment). They are **not registered** with the skills service: they are the loop's own material, read straight from the package and injected at the steps that need them. They therefore never appear in your `/skill` list or in any client skill picker, and a same-named skill in your `~/.agents/skills` is never consulted for them. Loading a copy of `grilling` by hand still gives you your own file — the loop's text stays the loop's.

| Skill | Used for |
|---|---|
| `grill-me`, `grill-with-docs` | Requirement interview entry points (the latter also writes ADRs and a glossary) |
| `grilling`, `domain-modeling` | The interview and modeling discipline the entry points and `wayfinder` depend on |
| `wayfinder` | Charting a large effort as decision tickets on a tracker |
| `research`, `prototype` | `wayfinder` ticket types (background research, throwaway prototypes) |
| `proof-it-works` | The proof gate: evidence files under `$DSH_PROOF_HOME` (default `~/.dsh/proof/<repo>/`) before "done" |

Injection rules:

- The **planner's first pass** (before any plan exists) is preloaded with the audit set: `grill-me`, `grill-with-docs`, `grilling`, `domain-modeling`, `wayfinder`.
- When a plan declares `## Proof: required`, the **executor** is injected with `proof-it-works` on every step, and the **planner** gets it again on each review round to check the report cites evidence files.
- `research` and `prototype` are **never** injected: both tell the reader to dispatch a background agent, and the planner cannot. `wayfinder`'s references to them stay in the text as documentation only.
- User skills configured via `plannerSkills` or mentioned by name still inject through the skills service as before. A name that collides with a bundled one resolves to the **package** copy.

## When the loop does not activate

Planner and executor on the same provider + model + effort means nothing to orchestrate — the loop does not activate.

## Autosave

Every change in the settings page is written immediately (number fields after a 400 ms debounce); there is no Save button. Invalid numbers are flagged in place and are not written. If a write is refused, the page keeps the value and offers **Retry**.

## Local snapshot / restore

Model-related settings (routes, combos, limits, workspace overrides, `plannerSkills`) are mirrored to `dsh-orchestrator.config.json` in the active profile directory (`~/.dsh/profiles/<profile>/`). If the plugin is uninstalled and reinstalled, the next start restores that snapshot **only when the config is completely unconfigured** (both routes empty and no combos) — an existing configuration is never overwritten. Behavior switches (`enabled`, `quotaEnabled`) are not snapshotted; they keep their own defaults on a fresh install.

## Combination naming

The first combination is fixed as `orchestrator` (the top-level `planner` / `executor` routes) and cannot be deleted. Additional combinations are exposed as virtual models with the id `orchestrator-<name>`: `<name>` is lowercase letters, digits and hyphens (up to 32 chars) and case-sensitive. The enable switch and loop limits are shared globally.

Workspace overrides only affect the default combination, not named ones. With `workspaceScoped` on, the config for the current workspace overrides the global values; only keys listed there are changed, the rest are inherited. Turn it off to use global values everywhere (saved overrides stay in the file but are ignored).

## Decision layer

An optional pre-judgement step in front of the loop. Each call site is switched on separately, and the layer is fail-open: a missing key, a timeout, an HTTP error or a response the strict validator rejects all resolve to "no judgement" and the loop keeps its normal behaviour. It never throws into a turn.

- **Call sites.** `decisionClassify` labels the incoming user turn; `decisionReview` pre-screens the executor's report before the planner reads it; `decisionGoal` judges goal lifecycle (needs a goal / complete / blocked).
- **Backends.** `native` talks to TypeSafe directly and uses `jev-1.13.0`; `go` goes through the OpenCode Go gateway and uses `jev-1.14` or `gemini-decision-1`. Model ids are pinned version strings, never aliases — a floating alias would silently change the model under a deployed config. `decisionModel: ''` means the backend's own pinned default.
- **`zen` is reserved.** It is declared in the backend table but rejected at resolve time, so the config schema only accepts `native` and `go`.
- **Review mode.** `hint` injects the verdict as review context and the planner still decides. `gate` lets a verdict at or above `decisionReviewThreshold` close the review round directly — except while an armed goal is active, where the host's `goal-round-driver` owns continuation and the verdict degrades back to a hint.
- **Scope.** All nine `decision*` keys are global; there is no per-workspace override.

### Decision style (`askStyle`)

Which decision categories need the user's sign-off is a config value, not a per-session question. `askStyle` is one string: `''` means "not configured" (a workspace override of `''` inherits the global value), `'none'` is an explicit "decide everything without asking", and anything else is a `、`/comma-separated category list (the three fixed picks are `技术问题` / `安全问题` / `需求变化`, plus any custom text). Resolution is workspace → global; only when both are empty does the loop ask once and write the answer to the **global** layer, so later sessions never ask. A planner's explicit re-ask and a late answer overwrite only the session, not the saved config. The settings page (Loop tab, "Decision style" section) edits both layers: global offers unset/none/custom, workspace offers inherit/none/custom; an empty custom selection encodes `'none'` (never `''`, which would ask again). The string form is deliberate: the host's generic settings form renders a closed union as a select that cannot express "none + arbitrary custom categories".

## Phase-card live activity and thinking

- **Counters.** A live card reads its think/tool counters straight from the wired `orchestrator` projection (`liveView.phase`), not from the sealed role record — this is what makes the numbers move during a phase. `sameView()` compares `phase` so a phase-only delta is not swallowed by the host's `Object.is` view push, and the card guards on `activeCard.openSeq === data.seq` so a shared view after a handoff cannot display another phase's numbers. The originally reported "counter not moving" was a **stale installed 1.2.0** client (it hardcoded `phase = closed ? phaseOf(data) : null`); shipping 1.3.0+ closes it. `reasoningBlocks` still folds only when a whole `assistant/message` lands, so a long thinking window ticks the counter when the message commits, not token-by-token. Evidence: `docs/notes/card-counters-root-cause.md`.
- **Planner thinking mirror.** A live planner card mirrors the host's last reasoning row into its own one-line, click-to-expand (≤12 lines) row: it locates its transcript row, scans forward to the next boundary (user / steering / another card) and reads the last `assistant-step[reasoning]`, using `textContent` (the rows are muted with `display:none`, so `innerText` is empty). The host concatenates a visually-hidden `Running` badge + `Think` header before the reasoning text, so the reader prefers the `[data-disclosure-header]` text and strips both labels. A callback ref (settled into state) re-runs the observer when a deferred `activate` card actually mounts. Executor and closed cards never show the row. The projection has no reasoning-text channel, so this stays a DOM mirror — no StreamChunk / wire changes.

## Goal rounds

The host's `goal-round-driver` auto-continues an active goal when the agent is idle. As of 0.6.0 the two no longer overlap — an active + armed goal belongs to the driver, every other case to this plugin's guard. When the session has an active goal, the plugin's silent-stop guard stands down: the driver continues on `agent/status → idle` with `agent.followup()`, and steering the same round here too would drive it twice. Without a goal — or with it paused / blocked / complete, or active but `disarm()`ed — the guard keeps its 0.5.2 job. `disarm()` is not rare: the driver drops activation on any `agent/error` (including every LLM provider error or rate limit), on a `max-tokens` turn end, on an abort before the round is admitted, and when the driver unloads. In those cases only `update_goal resume` re-arms it, and until then the guard is the one keeping the loop alive. Evidence: `docs/notes/goal-driver-handoff.md`.
