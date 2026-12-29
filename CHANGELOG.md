# Changelog

## Unreleased

### Changed

- Switch license from Apache-2.0 to Apache 2.0-NC (source-available, No Claude exclusion; see LICENSE).

## 1.22.1 (2026-12-29)

### Changed

- Move the persistent scope/toggle section (`data-scope-bar`) and the Timeline enable/status banner (`data-role="timeline-notice"`) to the bottom of the Orchestrator settings page (`FormBody`), with the Timeline banner at the very bottom so the tab bar and active settings panel render immediately at the top.

### Fixed

- Hide Planner per-round LLM replies (`.dsh-orc-replies`) and Planner/Executor per-round thoughts (`每轮思考`, `.dsh-orc-thoughtList`) on `OrchestratorPhaseCard` when Timeline is active (`card.timeline !== null`), while keeping Executor internal execution reports (`.dsh-orc-internalReport`) and the Inspector drawer intact. Include `timeline !== null` in `isPlanningWork` so Timeline cards are never misclassified as direct answers.

## 1.22.0 (2026-12-29)

### Added

- Embed `@deepseek-ai/dsh-timeline`'s native right-sidebar `Panel` inside live open (`!closed`) Planner/Executor `OrchestratorPhaseCard` cards (`EmbeddedTimelinePanel`, `resolveTimelinePanelEntry`, `TimelinePanelErrorBoundary`, `useObservableSource`) using an isolated per-card store (`entry.store.create(sessionId)`), noop `useSelection`/`consumeSelection` (never hijacks sidebar `/timeline` selection), and stable `useTabInfo`; closed historical cards and hosts without Timeline render the frozen `dsh-orc-tlBox` snapshot.

### Fixed

- Fixed `#68`: Settings footer (`data-footer="save"`) now reflects Host-confirmed `accepted` state (`accepted.enabled === true` and `effectiveRoutes`) instead of unsaved draft state, and `clearWarnFeedback()` clears stale `'warn'` row feedback on successful or clean no-op `commit()` while preserving `'saved'`/`'saving'` entries on other rows.
- Fixed narrow-width overlap in `.dsh-orc-dock` by adding CSS container queries (`container-type:inline-size;container-name:orc-dock` with `640px`, `500px`, `390px` breakpoints) and changing `.dsh-orc-right` to `flex:0 1 auto;margin-left:auto;min-width:0`.
- Fixed CSS hot-reload and token/class collisions in `client/index.js`: `ensureDockCss`/`ensureToggleCss`/`ensurePanelCss` now update existing `<style>` tags when content changes; renamed fallback `.dsh-orc-tlRow` → `.dsh-orc-tlItemRow` to avoid colliding with Inspector's `.dsh-orc-tlRow`; replaced undefined `--orc-chip`/`--orc-muted`/`--orc-err-soft` tokens.

## 1.21.0 (2026-12-29)

### Added

- **Orchestrator-scoped `timelineAutoOpenSidebar` setting (global, volatile, default `false`)**:
  - Added `timelineAutoOpenSidebar` to `src/config.ts` so users can choose whether `@deepseek-ai/dsh-timeline`'s right side panel auto-opens when the first task tree appears while using Orchestrator.
  - Added `installTimelineSidebarAutoOpenGuard` in `client/index.js` via optional `ctx.inject(['sidebarRight', 'sessions'], ...)`: suppresses first-tree auto-open by default in Orchestrator sessions (handling both subscriber orders and deferred `timeline-experimental` settings loading) while preserving all manual opens (`打开 Timeline ↗`, `/timeline`, `TaskDock`, `TaskCard`, explicit `options`) and leaving non-orchestrator sessions untouched; when enabled, allows wide-viewport (`> 768px`) auto-open once even if `dsh-timeline`'s own `autoOpenSidebar` is `false`.
  - Added the **Auto-open Timeline side panel** toggle (`data-field="timelineAutoOpenSidebar"`) in the persistent scope bar of the shared settings UI with matching `zh`/`en` copy, and updated the Timeline notice banner and docs (`README.md`, `README.zh-CN.md`, `docs/configuration.md`, `docs/configuration.zh-CN.md`).
  - Added unit tests for schema validation, draft normalization/diff/global-only behavior, `FormBody` rendering/toggling, and `installTimelineSidebarAutoOpenGuard`.

## 1.20.1 (2026-12-28)

### Fixed

- Fixed `ReferenceError: ctx is not defined` inside `OrchestratorPhaseCard`'s `renderTimelineBox` (`client/index.js`), which crashed and hid Planner/Executor phase cards in Web/Desktop as soon as a Timeline tree was created (`pluginCtx` is now used with a safe `get('sidebarRight')` lookup).
- Included `card.timeline !== null` in `hasPhaseWork` so Timeline-only phases are never dropped.

### Added

- Prominent Timeline enable/status banner at the top of the shared Orchestrator settings UI (`RowConfigPage` in Plugins → Orchestrator → Settings and the left-sidebar `OrchestratorPanel`), detecting live host Timeline availability (`timeline_tree` in the tool catalog or `timeline` right-sidebar tab) and showing Web/Desktop, TUI, and `Auto-open sidebar` tips.
- Prominent GitHub `> [!IMPORTANT]` Timeline activation guides and Highlight bullets in `README.md` and `README.zh-CN.md`.
- Added offline preview HTML at `docs/research/timeline-enable-notice-preview.html`.

## 1.20.0 (2026-12-28)

### Added

- **Timeline task-tree support (replaces Todo when `@deepseek-ai/dsh-timeline` is active)**:
  - Zero-dependency dual-track detection (`taskTrackerMode`: `'timeline' | 'todo' | 'none'`) with automatic fallback to Todo and full backward compatibility for legacy `todo/write` session replays.
  - Pure `src/timeline-fold.ts` mirroring weighted progress measurement (excludes `retired`, derives group status precedence `done > active > blocked > paused > pending`, inherits priorities, caps incomplete progress at `0.9999`), and folds `plugin:timeline/{tree,select,import,import-ready,remove,priority}` (`stateVersion` 16 → 17) without synthetic `step/start` status mutation.
  - Guard 2 (`isPlanWorkSettled` / `hasRunnableTimelineWork`) ignores user-`paused` and `blocked` leaves so stopping respects paused work instead of auto-resuming.
  - Planner allowlist adds all 5 Timeline tools (`timeline_tree`, `timeline_tasks`, `timeline_pull`, `timeline_read`, `timeline_reply`); `EXECUTOR_DENIED` blocks only `timeline_reply` while Executor runs the planner's shared tree by `[<leaf-id>]`.
  - Pre-exploration gate requires `timeline_tree` / `timeline_tasks` on first pass (never blocks review passes), and `orchestrator_handoff` provides a fail-open public-tool fallback (`seedTimelineOnHandoff`) when a deliverable tree has no runnable leaves yet.
  - Parallel subagent prompts echo `Timeline: tree=<id>; tasks=<task.id>` for shared plan traceability.
  - `timeline-report` routes to the Planner model (`PLANNER_PURPOSES`) and appends concise `unslop` + `talk-like-human` writing rules strictly compatible with `parseSummary` (controlled by volatile `timelineReportStyle`, default `true`).
  - Web (`client/index.js`), Tier-A (`src/ui-surface.ts`), and Tier-B OpenTUI (`opentui/index.mjs`) cards, docks, and Inspector render hierarchical Timeline trees with segmented progress bars, 6-state badges, priority tags, and active notes.
  - Added interactive offline design preview at `docs/research/timeline-replaces-todo.html`.

## 1.19.1 (2026-12-28)

### Fixed

- **Preserve assistant `replayState` across virtual-route forwarding**: `OrchestratorAdapter.stream` now restores the real `provider`/`model` recorded in each historical assistant message's `replayState.response` (supporting both `pi-ai` v2 envelopes and model-only envelopes such as `deepseek-messages` v1 when matching the target model) via a non-mutating copy before calling `ctx.llm.stream`. This prevents `LlmRuntime.forAdapter()` from stripping `replayState` and downstream replay validators from degrading every virtual-route assistant message to `foreignAssistant` (which previously dropped `rs_*`/`encrypted_content`/`msg_*`/`fc_*` and flattened thinking blocks into plain text), while preserving cross-adapter isolation.

## 1.19.0 (2026-12-28)

### Changed

- **Settings-page upgrade goes through the host plugin manager**: `run` now calls `pluginManager.updateBundle`, which uses the pnpm configured for the profile, instead of spawning pnpm itself. Removed `PNPM_PATH` and the pnpm path fallback. Hosts without `updateBundle` are refused with a pointer to the Plugins page. Copies installed from a local path or by any git method can no longer be upgraded from the button. Upgrades are saved as an exact version, and the target must pass the host's dsh compatibility check. The success notice distinguishes applied from restart-required.
- On hosts with hot reload enabled, the plugin is temporarily disabled during an upgrade and reloaded automatically once it finishes; if disabling the old version fails, re-enable it from the Plugins page.
- Upgrade error messages follow the interface language (Chinese or English).

### Fixed

- Upgrading on a profile with a different pnpm layout is no longer refused and no longer writes broken dependencies.

## 1.16.0 (2026-12-25)

### Added

- **Planner-callable decision model tool (`orchestrator_decide`)**: gated strictly on `decisionEnabled` + a valid backend/model pair (zero impact when disabled, denied by `tools/pre-execute` and `execute()` with explicit prompt-fallback guidance). Supports 1–8 typed `choice` / `noul` (bilateral criteria auto-fill) / `score` questions, built-in outbound secret scanning, fail-open `fallback: 'decide_directly'`, KV-cache-invariant mounting, and hot-toggle state notices.
- **Explicit 3-tier proof mode (`full` | `quick` | `none`)**: planner chooses proof weight via `orchestrator_handoff({ proofMode })` and `## Proof` (`parsePlanProofMode`, `applyPlanProofMode`, `truncatePlanPreservingProof`, preserving legacy `required` alias). Only `full` injects `proof-it-works`; `quick` runs only the specified verification command(s) with no proof directory ceremony; `none` skips proof.

### Changed

- **Lean planner prompt & skill architecture**: extracted static role prompts into standalone `prompts/*.md` templates (`staticOrchestratorPrompt()` reduced ~36.5% while preserving byte-invariance and single-source policy placeholders), extracted `src/planner-skills.ts` with in-memory `SKILL.md` caching, and switched heavy bundled skills (`grill-me`, `grill-with-docs`, `domain-modeling`, `wayfinder`) to on-demand loading while preloading only `grilling` on first pass.
- **Low-think executor plan contract & higher limits**: upgraded plan templates and worker instructions with explicit `## Tests & Verification` and `## Return contract`, raised `PLAN_MAX_CHARS` from `8000` to `16000` (preserving `## Proof` on truncation), and raised `TASK_INSTRUCTION_MAX_CHARS` from `2000` to `4000` to eliminate parallel handoff validation retry loops.

## 1.15.0 (2026-12-24)

### Added

- **Per-round `time` & `round` metadata on replies and thoughts (`stateVersion` 15 → 16)**: `PhaseReply` now captures optional `event.time` and 1-based session round (`sessionSteps`) on both `replies` and `thoughts` across `activeCard`, `fitReplies`, and `phaseLog` (backward-compatible with legacy records). Desktop phase cards (`Planner`, `Executor` internal report, `thoughtListNode`) and `OrchestratorInspector` render `HH:MM` and `Round N` chips per entry while keeping `FinalReplyCard` clean.
- **Planner multi-round progress prompt guidance**: added a byte-invariant rule in `PLANNER_TOOLS` (`src/prompts.ts`) instructing the Planner to include a brief 1–2 sentence declarative progress note alongside tool calls across multi-round planning/review passes (never standalone text-only mid-pass, never prose questions).

### Fixed

- **First-pass Planner card reply rendering**: Planner cards with `plan: ''` that perform planning work (`todos`, `latestTool`, `asks`, `thoughts`) or close via `handoff` now render per-round `dsh-orc-replies` rows instead of mislabeling progress updates as direct-answer blocks.

## 1.14.0 (2026-12-23)

### Added

- **Tier-B OpenTUI Slot plugin entry (`opentui/index.mjs`)**: added zero-build pure ESM `dsh.opentui` (`apiVersion: 1`) plugin declaring `session.dock`, `session.transcript.card`, and `session.panel` slots (with pure view-model builders `buildDockSummary`, `buildCardSummary`, `buildInspectorTabs` and `createOpenTuiPlugin()`), plus unit tests in `src/test/opentui-tierb.test.ts`. Existing Tier-A `src/ui-surface.ts` remains intact for hosts without Tier-B.

## 1.13.0 (2026-12-23)

### Changed

- **Default parallel task timeout raised to 20m**: updated `taskTimeoutMs` default from `300000` (5 min) to `1200000` (20 min) and raised the max ceiling from `1800000` (30 min) to `3600000` (60 min) across config, runtime clamping, client UI, docs, and tests.

### Added

- **Two-phase graceful subagent timeout, resumability & partial content capture**: when a parallel subagent reaches `taskTimeoutMs`, `runParallelTasks` sends a smooth-stop steering message via `subagents.sendMessage` and waits up to a 5 min grace period (`DEFAULT_TASK_GRACE_TIMEOUT_MS = 300_000`) for clean wrap-up before falling back to `activation.dispose()`. Settled `TaskResultSummary` records now preserve `subagentName`, `resumable`, `timeoutPhase` (`'graceful' | 'forced'`), `partialContent`, and `filesChanged` captured from live child events and `readChildSnapshot` fallback (including when `activation.result` rejects or force-stops). Rendered `orchestrator_run_tasks` output, `<task_results>`, and prompt rules surface continuation hints via `send_message`.

### Fixed

- **Stable `orchestrator_run_tasks` tool mounting for KV-cache invariance**: fixed `executorParallelToolVisible()` so `orchestrator_run_tasks` remains stably mounted throughout active orchestrator sessions whenever `parallelEnabled` is on and `subagents` is available, matching `plannerToolVisible()` instead of toggling on/off mid-session across role transitions and task settlement. Planner calls remain blocked by `PLANNER_ALLOWED` / `roleDenial` and `execute()` guards.

## 1.12.0 (2026-12-23)

### Added

- **Optional Tier-A `ctx.uiSurface` integration for `dsh-opentui`**: added zero-dependency `src/ui-surface.ts` registering a scoped dock `status` (badges, DAG/Todos progress, `inspect` action), status pill `role`, 3-tab `inspector` panel (`Overview & Plan` / `Tasks & DAG` / `Phases & Activity` with `refresh`), `onSessionReplay` sync, Cordis 4-safe `resolveUiSurface` (`forPlugin('@aiwayds/dsh-orchestrator')`), and `/orchestrator ui|view` command with text fallback when no surface is mounted.

## 1.11.2 (2026-12-21)

### Added

- **Remembered phase-card fold state**: toggling any collapsible section in `OrchestratorPhaseCard` (`handoffPlan`, `handoffFullPlan`, `handoffNotes`, `plannerTodos`, `executorReport`, `thoughts`, and live `thinkRow`) now saves the preference to `localStorage` (`dsh.orchestrator.cardFolds`, with in-memory fallback), syncs already-mounted cards strictly below the clicked card (`seq > clickedSeq`), and applies to newly mounted or newly sealed cards while keeping individual cards toggleable. `handoffPlan` (R0 primary handoff) and `handoffFullPlan` (R1+ full plan under review notes) are tracked separately so peeking at one does not flip the other.

## 1.11.1 (2026-12-21)

### Changed

- **Planner todos expanded by default**: sealed Planner phase cards now default `showClosedTodos` to `true` so the full checklist stays visible without clicking (manual collapse toggle retained).

### Fixed

- **Planner `todo_write` enforcement before exploration**: promoted `## Planner checklist (todo_write) — REQUIRED before exploration` to the top of `PLANNER_FIRST_PASS_RULES`, aligned `Search discipline` and `plannerStateNotice` (first-pass and non-exhausted review) to instruct calling `todo_write` first, and added a one-shot pre-exploration checklist gate (`PLANNER_EXPLORATION_TOOLS` / `requireTodoChecklist` in `src/policy.ts` and `shouldRequirePlannerTodo` in `src/index.ts`) that blocks exploration once per Planner phase when `todo_write` is mounted on the agent scope and no todos exist yet (with safe bypasses for batched `[..., todo_write]` calls, non-exploration tools, profiles without `todo_write`, and a one-step safety valve).

## 1.11.0 (2026-12-21)

### Added

- **Planner Todo checklist workflow**: added `## Planner checklist (todo_write)` rules to `src/prompts.ts` (first pass: 3–6 concrete items; review pass: 2–4 review items; static system prompt remains byte-invariant) so the Planner surfaces live progress instead of long silent thinking.
- **Planner Todo rendering & embedded Handoff output**: `OrchestratorPhaseCard` renders live blue Planner/Review Todo checklists (auto-collapsing to a single expandable line when sealed) and embeds the `orchestrator_handoff` output at the bottom of sealed Planner cards (R0 expands the full Plan; R1+ expands amber review Notes while collapsing the full Plan, with copy buttons and `cardCopyText` fallback).
- **Dock first-pass progress badge**: `dockTaskBadgeOf` displays `规划 {done}/{total}` / `Plan {done}/{total}` while the Planner works through its checklist before a plan exists.
- **Design prototype**: added self-contained interactive prototype at `docs/research/planner-todo-and-handoff.html`.

### Fixed

- **Strict `sessionTodos` isolation (`stateVersion` 14 → 15)**: Planner `todo/write` and `tool/call(todo_write)` now fold into `activeCard.todos` only, and `sessionTodosOf` ignores Planner `activeCard.todos`, preventing Planner checklists from overwriting Executor plan progress or misfiring Guard 2 (`allTodosCompleted`).

## 1.10.2 (Unreleased)

### Fixed

- **Config page autosave no longer interrupts typing**: every text and number input on the Orchestrator configuration page now only updates the local draft while typing; the single save is issued when the input loses focus (blur). Previously text fields wrote on every keystroke and number/ratio fields wrote after a 400 ms debounce, so the post-write state refresh could interrupt input. Checkboxes and selects keep saving immediately. An uncommitted typed draft is flushed once when switching scope, page tab or combination tab, or when the page unmounts; a blur that arrives while another write is in flight is parked behind it, and a newer draft typed during an in-flight write survives that write settling. Invalid numbers are still flagged in place and never written.

## 1.10.1 (2026-12-19)

### Fixed

- **Config panel sticky tab bar floating on macOS Electron**: pinned `.dsh-orc-cfg--panel .dsh-orc-cfg__bar` flush to `top: 0` instead of `top: var(--dsh-frame-top-clearance, 0px)` so scrolled content no longer peeks out above the bar. Gated top clearance via `min(var(--dsh-frame-top-clearance, 0px), var(--dsh-frame-leading-clearance, 0px))` so macOS window-chrome padding only applies when the sidebar is collapsed, removed the double-counted `--dsh-frame-top-clearance` from `scroll-padding-top`, added a bottom border separator, lowered sticky bar `z-index` from `20` to `10` (below host `.leadingSeat`'s `15`), and observed the bar element directly in `ResizeObserver`.
- **Config panel grid-cell input alignment & form hierarchy**: flattened `.dsh-orc-cfg__info` (`display: contents`) inside `@container dsh-orc-cell (width < 560px)` to order Label → Control → Hint → Feedback so inputs stay on the same horizontal baseline regardless of multi-line hint length. Standardized `<select>`/`<input>` control height at `36px` (`lineHeight: '20px'`, `padding: '6px 10px'`), sharpened label vs hint contrast (`13px`/`500` primary ink vs `12px`/`1.5` muted ink), and relaxed `S.grid` spacing (`14px 16px`, `minmax(200px, 1fr)`, `alignItems: 'start'`).

## 1.10.0 (2026-12-19)

### Fixed

- **Inspector drawer portal & flex layout**: rendered `OrchestratorInspector` into `document.body` via `react-dom` `createPortal` (clearing the composer seat's stacking/resize context), raised overlay `z-index` to `1000/1001` respecting `--dsh-frame-chrome-top`, and added `flex: none` to all drawer headers, tabs, filter bars, phase groups, and reply rows so items never crush or clip vertically inside the scrollable body.
- **Inspector Replies tab usability**: sorted newest phase first, filtered empty placeholder phases, merged `replies` and reasoning-only `thoughts` chronologically, replaced duplicate `.dsh-orc-replyAuto` collapsed rows with a single clickable disclosure row, and defaulted to expanding only the newest phase on open.
- **Chinese `思考` prefix duplication**: updated `THINK_LABEL_RE` to strip Chinese `运行中` / `思考` / `思考中` prefixes alongside English `Running` / `Think` / `Thinking`.

### Added

- **Four-tab config panel redesign (PR #48)**: redesigned the Web/Desktop Orchestrator settings panel (shared by main sidebar panel and plugin row page) with four persistent tabs (Models / Loop / Decision / Tools), cold palette (`PANEL_CSS`), `@container` responsive layout, inline per-field save feedback (`已保存` / slow-write indicator), write-failure alert bar with retry, inline confirmation for combo deletion and plugin upgrade, eager tool-catalog loading (60s TTL), 3-state decision metrics, combo delete rollback, and fixes for `maxReviewRounds` hint, multi-field validation error merging, and `versionLatest` label.
- **Per-round `thoughts` for reasoning-only steps (`stateVersion` 13 → 14)**: captured trimmed reasoning summaries (capped at `THOUGHT_MAX_CHARS = 600` and `PHASE_REPLIES_CAP = 12`) onto `activeCard.thoughts` / `phaseLog.thoughts` when an assistant step emits reasoning with no text block (e.g. `minimax-m4` tool-calling rounds), keeping `replies` and `cardCopyText` untouched. Exposed as a collapsible `每轮思考 (N)` disclosure on phase cards and merged into the Inspector Replies tab.

## 1.9.0 (2026-12-19)

### Added

- **Live streaming reply mirror (`responseTextOf` / `liveResponseTextOf`)**: running Planner and Executor phase cards now mirror the muted host streaming `response` row in real time (`.dsh-orc-streamRow` with pulsing caret), deduplicating automatically once the step settles into `activeCard.replies` and hiding when stopped or closed.
- **3-tab Orchestrator Inspector drawer (`Plan` / `Replies` / `Activity`)**: added `phaseLog` to the `orchestrator` projection (`stateVersion` 12 → 13, capped at `PHASE_LOG_CAP = 20`) and a slide-over `OrchestratorInspector` accessible from the bottom `OrchestratorDock` (`详情 · N`) and every card's footer action row (`详情 · N 条回复` / `查看交接计划`). Supports role filtering (`全部` / `仅 Planner` / `仅 Executor`), expand/collapse all, and `Escape` / backdrop close.
- **Executor bottom think / tool / reply layout**: live Executor cards now mirror the streaming reasoning row (`.dsh-orc-thinkRow`, collapsed to 1 line / expandable to 12 lines), positioned directly below the Todos / Tasks block and above `latestTool`, and expand the latest settled reply inside `.dsh-orc-reportBody` while keeping earlier replies as previews.

## 1.8.1 (2026-12-18)

### Fixed

- **Phase card stopped-state indicator (PR #44)**: stopped Planner and Executor phase cards (`OrchestratorPhaseCard` when `useSession` or `orchestrator.running` is `false`) now hide the animated `think` / `tool` activity pills (`.dsh-orc-activity`) and header pulse dot (`.dsh-orc-pulse`) while retaining the static phase metrics row (`.dsh-orc-cardMetrics`).

### Changed

- **0.3.0-rc.4 host closure wave (PR #45)**: bumped `devDependencies` (`@deepseek-ai/dsh-*` `0.3.0-rc.2` → `0.3.0-rc.4`, `@deepseek-ai/cordis` `4.2.0` → `4.2.1`, `@deepseek-ai/schemastery` `3.20.0` → `3.20.1`), regenerated `pnpm-lock.yaml`, and updated CI/Release pinned host and closure assertions to `0.3.0-rc.4`.

## 1.8.0 (2026-12-18)

### Added

- **Tool-name suggestions for `plannerExtraTools` (`refs #39`)**: the Loop settings input now offers candidates from the host tool registry (`POST /api/dsh-orchestrator/tool-catalog`) with exact / prefix / substring / subsequence matching, a single "did you mean" hint for typos, a "used recently" marker (called in a currently open session), built-in / high-risk / added badges, keyboard navigation (↑/↓/Enter/Escape) and ARIA combobox/listbox semantics. When the live list is unavailable (PTC registry, empty list, registry or composition error) the RPC degrades to the built-in allowlist plus denied list and the UI shows a caption; free-text entry keeps working in every state.

### Fixed

- The `plannerExtraTools` hint and placeholder no longer use the nonexistent `webfetch` as an example; examples now use real host tool names (the host's web fetch tool is `web_fetch`, which is already built in).

## 1.7.0 (2026-12-18)

### Added

- **Parallel planner DAG & concurrent executor subagent runner (PR #40)**:
  - **Planner DAG & static validation**: `orchestrator_handoff` accepts `dependencyAnalysis` and optional structured `tasks[]` (`id`, `dependsOn`, `writes`, `sharedResources`, `title`, `instruction`, `verify`, `mode`), validated synchronously in `src/plan-validator.ts` (cycle path detection, dangling/self dependencies, concurrent write-path and shared-resource conflict checks, anti-over-splitting) before committing transitions; simple or strictly serial plans degrade automatically to the existing serial loop.
  - **Concurrent Ready-Queue scheduler & write-scope guard**: added `orchestrator_run_tasks` and `src/parallel-runner.ts` over `ctx.subagents.startActivation({ provider: 'spawn', delivery: 'caller', outputSchema })` (with graceful serial fallback when `ctx.subagents` is unavailable), enforcing runtime write-path boundaries on managed worker subagents via `src/write-scope-guard.ts`, `ACTIVATION_LIMIT_REACHED` backoff, per-task timeouts, cascade `blocked` propagation, and `continue` vs. `fail-fast` sibling policies.
  - **Subagent safety & dual-track review**: fixed `OrchestratorAdapter` to route orchestrated child subagent sessions to their parent's resolved `executor` route, extended `EXECUTOR_DENIED` to orchestrated subagents, deferred `agent/turn-stopping` while child subagents are active, persisted `plan-<round>.tasks.json` / `results-<round>.json`, injected an anti-tamper `<task_results>` ledger into planner review notices (preserving `staticOrchestratorPrompt()` KV-cache invariance), and blocked `decisionReviewMode: 'gate'` auto-accept whenever any task in the round is non-`completed`.
  - **Config, projection v12 & Web UI observability**: added `parallelEnabled` (default `true`), `maxParallelTasks` (default `3`), `taskTimeoutMs` (default `300000`), and `parallelFailurePolicy` (default `'continue'`) with workspace overrides, config snapshots, and Loop tab settings; added `TASK_RECORD` and bumped `roleProjectionDefinition.stateVersion` from 11 to 12; added 6-state `.dsh-orc-taskBox` phase card rendering and parallel/failure dock badges in `client/index.js`.
- **Configurable planner extra tools (`plannerExtraTools`, closes #39)**: an exact-name allowlist that extends the planner's built-in read-only tools without changing the system prompt bytes (the active list is announced via an `<orchestrator-state>` notice, preserving prompt cache; changes take effect live without restart). Built-in allowlist and per-call guards take precedence and cannot be bypassed. Supports per-workspace overrides with replace semantics and explicit `[]` clearing, a dedicated section in the Loop settings tab with a non-blocking warning for high-risk tools, bilingual dictionaries, config snapshots (legacy snapshots without the key leave it unwritten, so the current configured value — the default `[]` when unconfigured — stays in effect), and round-trip persistence.

## 1.6.1 (2026-12-16)

### Changed

- **0.3.0-rc.2 wave (host adaptation)**: devDependencies exact pins `@deepseek-ai/dsh-*` `0.3.0-rc.1` → `0.3.0-rc.2` (9 entries); peer ranges unchanged; CI/release host pin moved to `0.3.0-rc.2` with a fail-closed `HOST_VERSION_ASSERT`/`CLOSURE_ASSERT` immediately after linking, before build/check/test; `pnpm-lock.yaml` regenerated for the rc.2 closure. No runtime/code changes in this adaptation.
- Carries the `1.6.0` runtime feature already published from PR #37: **client card reply display aligned with tui-pi rules** (every reply renders; earlier replies one-line previews, sealed card's last reply auto-expands as full Markdown; executor internal report starts expanded; direct done close keeps replies on the planner card; empty final summary backfilled from last reply with `dropLast` on the sealed planner card), plus the review follow-ups in `fe1098c` (dead replies-fold locale keys CSS removed, protocol premise documented, test hardening).

## 1.6.0 (2026-12-15)

### Added

- `feat(client): align card reply display with tui-pi rules` (PR #37, merged as `ae95105d`; published as npm 1.6.0 by tag workflow stamp before this changelog file existed). See 1.6.1 entry above for the feature set.
