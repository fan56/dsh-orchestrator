# Configuration and commands

Every setting, the YAML form, the optional decision layer and telemetry, notes and development. For the quick tour, see the [README](../README.md).

## Commands

| Command | Effect |
|---|---|
| `/orchestrator on [name]` | activate at the next accepted step (queued when a turn is open); pick a named combination |
| `/orchestrator off` | deactivate; restores the real model from the restore snapshot when one exists, while a legacy session without one may stay on the virtual route and need a manual model pick (queued when a turn is open) |
| `/orchestrator status` | when active: role, reason, review round (only when a plan exists), executor steps, consecutive failures, current combo, and the `decision:` line; when off: only `Orchestrator is off.` |
| `/orchestrator config` | open the configuration wizard (uses the host's question panel; when the UI has none it reports an error and points to Settings → Plugins → dsh-orchestrator) |

## Configure

Three entry points, all editing the same config:

- **Sidebar page** — **Orchestrator** in the left navigation.
- **Web / Desktop settings** — **Plugins → Orchestrator → Configure**.
- **Command wizard** — `/orchestrator config`. Use `/orchestrator status` to see the current state.

The settings page queries the npm registry for a version check when it opens.

The settings page has four tabs:

- **Models** — the `enabled` switch, combinations (default plus named pairs) and the selected combination's planner / executor routes.
- **Loop** — loop limits (`executorStepCap`, `toolFailThreshold`, `maxReviewRounds`) and parallel execution (`parallelEnabled`, `maxParallelTasks`, `taskTimeoutMs`, `parallelFailurePolicy`).
- **Decision** — the optional decision layer: master switch, per-site switches, backend/model, timeout, log retention, review mode/threshold and the read-only telemetry table.
- **Tools & prefs** — the quota chip switch (`quotaEnabled`), decision style (`askStyle`) and extra planner tools (`plannerExtraTools`).

A persistent scope bar above the tabs switches between the global scope and a workspace (`workspaceScoped`).

| Key | Meaning | Default |
|---|---|---|
| `planner`, `executor` | The two models: provider, model and reasoning effort (the default combination) | empty (set both) |
| `combos` | Extra named combinations (`orchestrator-<name>`), each with its own planner/executor pair | `{}` |
| `enabled` | Master switch; off makes the plugin inert | `false` |
| `executorStepCap` | Executor steps before a progress review (`0` = disabled; UI range `0–500`; recommended `0` or `50–100` to preserve prompt cache) | `0` |
| `toolFailThreshold` | Consecutive tool failures before returning to the planner (UI range `1–20`) | `2` |
| `maxReviewRounds` | Send-backs per plan before the planner must report (UI range `1–20`, hard ceiling 20) | `10` |
| `workspaceScoped` | Enable per-workspace overrides | `true` |
| `workspaces` | Overrides keyed by absolute workspace path | `{}` |
| `plannerSkills` | Skill names preloaded for the planner when absent from the visible session surface (including user-only skills with `disable-model-invocation: true`); config/YAML only, no settings-page control | `[]` |
| `plannerExtraTools` | Extra tool names allowed for the planner beyond the built-in allowlist (case-sensitive exact names; a workspace override replaces the global list, and an explicit `[]` clears it) | `[]` |
| `quotaEnabled` | Show the dock quota chip and allow usage queries (global only) | `false` |
| `timelineAutoOpenSidebar` | Auto-open Timeline's right side panel when the first task tree appears while using Orchestrator on wide viewports (global only; non-orchestrator sessions are unaffected) | `false` |
| `decisionEnabled` | Master switch for the optional decision layer; off = zero decision calls | `false` |
| `decisionClassify` | Let the decision model classify the incoming user turn | `false` |
| `decisionReview` | Pre-screen the executor's report before the planner reviews it | `false` |
| `decisionGoal` | Let the decision model judge whether a task needs a session goal | `false` |
| `decisionBackend` | Which backend serves the call: `native` or `go` (`zen` is reserved and rejected) | `native` |
| `decisionModel` | Pinned model id: `''` = the backend's own pinned default, or one of `jev-1.13.0`, `jev-1.14`, `gemini-decision-1` (`gemini-decision-1` requires `go`) | empty |
| `decisionTimeoutMs` | Per-call deadline for a decision call (UI range `100–60000`) | `3000` |
| `decisionReviewMode` | How a review verdict is used: `hint` (advisory) or `gate` (act on a confident verdict) | `hint` |
| `decisionReviewThreshold` | Confidence at or above which a `gate` verdict is acted on (`0–1`) | `0.7` |
| `decisionLogRetentionDays` | Days to keep local decision telemetry (`1–30`) | `7` |
| `askStyle` | Decision categories needing your sign-off: `''` = not configured (ask once, then save to global), `none` = the agent decides everything, otherwise a `、`/comma-separated list; a workspace override of `''` inherits the global value | empty |
| `parallelEnabled` | Master switch for parallel DAG planning and subagent execution | `true` |
| `maxParallelTasks` | Maximum concurrent executor subagents per plan (`1–8`) | `3` |
| `taskTimeoutMs` | Per-task timeout in milliseconds: `0` = no timeout, or `30000–3600000` (sends a graceful-stop message on timeout, then force-stops after a 5 min grace window) | `1200000` |
| `parallelFailurePolicy` | How parallel execution reacts when a sibling task fails: `continue` or `fail-fast` | `continue` |

All ten `decision*` keys (including `decisionLogRetentionDays`) are global — there is no per-workspace override for them. `quotaEnabled`, `timelineAutoOpenSidebar`, and `plannerSkills` are global as well and are not part of the workspace override schema.

The same thing as YAML (profile `cordis.patch.yml`):

```yaml
- id: dsh-orchestrator
  name: '@aiwayds/dsh-orchestrator'
  config:
    enabled: true
    planner:  { provider: opencode-go, model: hy4-flash-free, effort: high }
    executor: { provider: zai-coding-cn, model: glm-5.3-flash, effort: high }
    combos:
      glm:
        planner:  { provider: opencode-go, model: hy4-flash-free, effort: high }
        executor: { provider: zai-coding-cn, model: glm-5.3-flash, effort: high }
    workspaces:
      /Users/you/work/project-a:
        executor: { model: glm-5.3-flash }
        executorStepCap: 5
```

Only the keys listed in a workspace override change; the rest are inherited. Settings typed into the page are saved as you go — there is no Save button.

**Decision style (`askStyle`).** Which plan-level decisions need your sign-off is a config value, resolved workspace → global. When both are unset the loop asks once (a multi-select of Technical / Security / Scope changes plus free text) and saves the answer to the **global** layer, so later sessions never ask again. `none` lets the agent decide everything without asking; a workspace value of `''` inherits the global one. The **Tools & prefs** tab edits both layers.

**Extra planner tools (`plannerExtraTools`).** The planner runs with a fixed built-in read-only allowlist; `plannerExtraTools` adds exact tool names on top of it. The system prompt stays byte-identical — the active list is announced through an `<orchestrator-state>` notice — so prompt caching is preserved, and changes take effect live. Names are case-sensitive and match exactly (no wildcards); the settings UI accepts comma-, space- or newline-separated input, and the config is a string array in YAML. A workspace override **replaces** the global list rather than extending it, and an explicit `[]` clears the global extras for that workspace. Built-in safety checks still win: per-call guarded tools (e.g. `working_directory`, `topic_observe`, `topic_save`) cannot be bypassed by listing them here. **Security:** only add read-only or context-management tools — never command execution, file writing, or subagent dispatch tools. For a `billion-context` setup, a typical value is `compress, decompress, search_context, acp_status`. The **Tools & prefs** tab edits both layers and shows a non-blocking warning for high-risk names; snapshots include the key, and legacy snapshots without it restore with the default `[]`. As you type, the input offers completions from the host's live tool registry and marks tools called in currently open sessions as "used recently"; when the live registry is unavailable (e.g. PTC mode) the candidates fall back to the built-in list.

**Quota chip.** With `quotaEnabled` on, the dock shows the **remaining** percentage of each usage window for opencode go, zai and minimax (e.g. `5h 70% | W 9%`), colored by the worst window: below 10% red, 10–20% yellow, above 20% green. Off by default; while it is off no key is read and no request is sent. The switch is global only and is disabled under a workspace scope.

**Switching combinations.** Manage combinations in the **Models** tab's **Combinations** section, then switch the current session from the selector next to **Enable Orchestrator** in the model menu or with `/orchestrator on <name>` (no argument selects the default). Named combinations are edited in the global scope only. The change is instant and the model badge shows `Orchestrator · <name>`. Details in [internals.md](internals.md).

**Parallel execution.** With `parallelEnabled` on (the default), the planner can attach a dependency graph of tasks to its handoff and the executor can run independent tasks concurrently as subagents through `orchestrator_run_tasks`, within the host's subagent service. `maxParallelTasks` caps concurrent workers (1–8, default 3), `taskTimeoutMs` sets a per-task timeout (0 = none, or 30000–3600000, default 1200000 / 20 min; on timeout the runner sends a graceful-stop message and waits up to 5 min before force-stopping, keeping the child resumable and capturing partial progress), and `parallelFailurePolicy` decides what happens when a sibling fails: `continue` lets unrelated siblings finish, `fail-fast` cancels running siblings immediately. With `parallelEnabled` off, execution stays serial and the parallel tool refuses to run; if the host exposes no subagents service the run degrades to serial steps. These settings live on the **Loop** tab.

**Decision layer.** The optional decision layer lives on its own **Decision** tab: one master switch plus a switch per call site, the backend/model pin, the per-call timeout, log retention, the review mode/threshold and the read-only telemetry table. The whole tab is disabled while a workspace scope is selected, because every decision key is global. It fails open — a missing key, a timeout, an HTTP error or an unusable response all resolve to "no judgement" and the loop keeps its normal behaviour. How the backends and gate mode work is in [internals.md](internals.md).

**Decision telemetry.** While the decision layer is enabled, each call attempt (successful or failed) appends one `decision` line to `~/.dsh/orchestrator/decisions.jsonl` (`$DSH_HOME/orchestrator/decisions.jsonl` when `DSH_HOME` is set), and a later `compare` line links back to it with `eventId` once the planner's own verdict is known. Events never include message text. The **Decision** tab shows calls, p50/p95 latency and agreement per site; `decisionLogRetentionDays` (1–30, default 7) controls how long events are kept, swept once a day at startup and before writes. `pnpm decision:report [--days N] [path]` prints the same numbers from the file for offline analysis. With the master switch off, no new `decision` or `compare` events are appended, but startup still runs one retention sweep that may remove old events. Multiple profiles (web / desktop) sharing this file is best-effort: cleanup compares the file with its first read before rename and skips the cycle if it changed, but there is no lock between the read and the rename, so an event another profile appends in that window can be overwritten and lost. Closing the gap needs a code change (a cross-process lock or a separate log per profile).

## Notes

- The planner plans and reviews; it does not run shell commands or write files (its built-in allowlist is read-only plus long-term memory; extra names are only allowed when you add them via `plannerExtraTools`).
- The executor reports back instead of asking you; questions reach you through the planner.
- Only two roles: the planner is also the reviewer. The executor can fan a plan's independent tasks out to parallel subagents when `parallelEnabled` is on (default); turn it off to run everything serially (see **Parallel execution** above).
- Each profile needs its own install and config.
- TUI has no settings page — use `/orchestrator config`.
- Only an active + armed goal is continued by the host's `goal-round-driver`; an active + disarmed goal is continued by this plugin's guard; when the goal is paused, blocked or complete, or the session has no goal, ordinary plan-only rules apply and the loop wraps up or continues. See [internals.md](internals.md).

## Development

```bash
pnpm install     # resolve from the committed lockfile
pnpm build       # build bundled skills, then tsc → lib/
pnpm test        # build + node --test "lib/test/*.test.js"
```

Every push to `master` and every PR runs CI (build, typecheck, tests, real-host boot smoke and a real Web UI smoke); tagged `v*` releases publish to npm — see [ci-release.md](ci-release.md).

## Learn more

- [Changelog notes](changelog-notes.md) — what changed in recent releases.
- [Internals](internals.md) — bundled skills and injection, autosave, snapshots, combinations, the decision layer, goal rounds.
- [CI and release](ci-release.md) — how the build and publish pipelines work.
