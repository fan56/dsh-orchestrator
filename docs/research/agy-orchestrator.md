# Google Antigravity CLI (`agy`) "Orchestrator" — research report (2026-11-29, agy 1.5.20)

## (a) What it is — and is not

**Verified.** Orchestrator is a *model-selector option / virtual model*, not a new foundation model and **not a first-prompt router**. `agy models` lists three IDs: `gemini-pro-orchestrator-neon`, `gemini-pro-orchestrator` (Carbon), `gemini-pro-orchestrator-argon`. Docs: "Orchestrator isn't a router that classifies your prompt upfront and sends the whole request to a single model. Instead, both models collaborate within the same task and hand control back and forth." It pairs a larger **planner** (explores, writes plan, reviews) with a faster **executor** (search, edits, builds, tests) in *one agent / one conversation*; parallel work is explicitly delegated to subagents, `/swarm`, Boost, or Teamwork. Local settings confirm `"model": "Orchestrator (Neon)"`; binary strings show config keys `enable-orchestrator-model-selection`, `orchestrator-model-roles` (orchestrators: neon/carbon/argon/claude-opus-5-5; executors: hydrogen/neon/claude-sonnet-5-5), `GET_CASCADE_MODEL_CONFIG_DATA`, step type `PLANNER_RESPONSE`, and internal `exit_plan_mode`/cascade machinery.

## (b) Control loop

**Verified (docs + live probes).** Each message begins with a **read-only planning phase**: the planner explores the codebase, resolves ambiguity, and writes a concrete plan including explicit re-planning triggers. Questions/reviews that need no changes are answered directly by the planner; small settled follow-ups get a short plan immediately. Handoff is via `exit_plan_mode` (seen in a forum `transcript.jsonl`: `parent=gemini-pro-orchestrator tool=exit_plan_mode`), after which the executor takes over edits/builds/tests and verifies against the plan. Control returns to the planner on friction (e.g. a verification step failing twice, unexpected interface, unsettled design choice), on longer-task progress reviews, or whenever the user sends a message mid-execution; the planner inspects conversation state, repairs the plan, and hands back. All within one response/trajectory.

**Workers:** one executor, not a pool — no configurable worker count. **Context:** both roles share the same conversation/trajectory; the executor sees the full conversation plus the plan (stated by the model in the identity probe); the planner reviews by inspecting the conversation state. *Inferred:* no separate serialized planner→executor context blob; docs describe handoffs inside one session.

**User-visible progress:** status line shows the active planner beside "Orchestrator" (changelog 1.5.14); a live `N/M steps` checklist appears during multi-step turns (1.5.16); `stream-json` emits `step_update` events (`user_input`, `agent_response` with text deltas, duration, token usage) and a final `result`. `/context` uses the planner's context window and `/btw` inherits configured roles (1.5.15/1.5.17). My trivial no-tool probe produced only one `agent_response` step (`num_turns: 1`), consistent with 1.5.17: picking the **same model and effort** for Planner and Executor collapses to a single-agent run on that model.

## (c) What the user can configure

**Verified.** App: Settings → Models → Orchestrator Settings lets you pick planner model + thinking level and executor model + thinking level (local conversations, Pro/Ultra). CLI: `/model` shows one Orchestrator row with a Planner bar (Neon/Carbon/Argon) and, since 1.5.14, Tab-cycled Planner/Executor **Effort** sliders; saved under `"orchestrator"` in `settings.json` / `--settings`, persisting across sessions. `--model` takes the full family ID; `--effort`/`/effort` are documented as *not applicable* to Orchestrator (fixed budget), though per-role effort in `/model` exists; 1.5.15 made both roles default to `high`. Gemini Enterprise / ADC (`AGY_ADC_AUTH`) is **fixed**: Carbon (High) planner + Hydrogen (High) executor, no role customization. Executor options are limited to Hydrogen and Claude Sonnet 5.5 (Neon is not selectable as executor — forum, 2026-11-21).

## (d) Billing / quota

**Verified.** No standalone Orchestrator API model or separate price; the two roles consume their respective model families' quota. `agy -p '/usage'` reports two buckets: `Gemini Models` (weekly + 5-hour) and `Claude and GPT models`; Orchestrator with a Claude planner/executor would presumably draw from the Claude bucket — *inferred, unverified*. Google's launch post claims near-Carbon success on Terminal-Bench 4.1 while using on average **24% less quota and 19% faster** than Carbon alone. On a flat Pro/Ultra subscription that is quota efficiency, not a lower bill.

## (e) Known limitations

- Single agent; no parallel executors or built-in adversarial reviewer — use Swarm/Teamwork.
- `--effort` not adjustable (per docs); CLI 1.5.13/App 2.34.0 users reported verification subagents (`model: inherit`) silently inheriting Hydrogen after `exit_plan_mode`, so Hydrogen code was reviewed by Hydrogen; Neon-as-executor and literal catalog IDs in subagent frontmatter are unsupported (forum; Google reply confirms current behavior).
- Enterprise/ADC roles fixed; custom selection is Pro/Ultra-only. Argon, 3.8 Flash, GPT-OSS retire 2026-11-30.
- Older posts (2026-11-13) saying "Ultra-only, no effort dial" are superseded by current docs/1.5.14+ changelog.

## (f) Verified vs inferred, and DSH relevance

**Verified:** local `agy models/changelog/help`, installed config, binary strings, two live `-p` probes, official docs/blog/changelog, Google forum thread. **Inferred:** exact in-memory handoff mechanism, bucket behavior for Claude roles, generalizing the 24%/19% benchmark to arbitrary tasks.

**DSH checkout:** a full scan of `app.asar/dsh/` found **zero** occurrences of `agyModel`, `gemini-pro-orchestrator`, or "orchestrator model"; its `orchestrator.ts` is unrelated plugin-run orchestration. The agy member lives in the installed `@aiwayds/dsh-subagent-registry` 0.26.0: it treats `gemini-pro-orchestrator*` as three opaque family strings among 11, validates against ACP `configOptions.model.options`, sends `session/set_config_option {configId:'model'}`, and offers `agyThinking` via `thought_level` — **no planner/executor control**. A DSH equivalent therefore needs a new virtual-model loop (planner → executor → review) above the provider layer.

Sources: [models docs](https://antigravity.google/docs/models/) · [launch blog](https://antigravity.google/blog/gemini-4-hydrogen-in-google-antigravity/) · [CLI changelog](https://github.com/google-antigravity/antigravity-cli/blob/main/CHANGELOG.md) · [forum limitation report](https://discuss.ai.google.dev/t/antigravity-2-34-0-agy-1-5-13-orchestrator-modes-downgrade-verification-subagents-to-hydrogen-and-exclude-gemini-4-neon-from-executor-model/203336) · [eesel analysis](https://www.eesel.ai/blog/google-antigravity-orchestrator) · [how agents work](https://antigravity.google/docs/learn/how-agents-work/)
