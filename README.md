# @aiwayds/dsh-orchestrator

[![CI](https://github.com/fan56/dsh-orchestrator/actions/workflows/ci.yml/badge.svg)](https://github.com/fan56/dsh-orchestrator/actions/workflows/ci.yml) [![npm](https://img.shields.io/npm/v/@aiwayds/dsh-orchestrator)](https://www.npmjs.com/package/@aiwayds/dsh-orchestrator)

An agy-style **planner → executor → review** loop for DeepSeek Harness, implemented as **role switching at the agent-loop layer** (not a forwarding provider).

![Planner phase: web research, asking the user, done](docs/screenshots/orchestrator-3.png)

- **planner** — plans and reviews; it does not run the work (a capability allowlist is enforced at `tools/pre-execute`): reads files/web/sessions/memory, inspects the repo with `git_inspect`, may write long-term memory (`topic_save` / `topic_observe`), but shell, file writes, and agent dispatch are denied; then it answers the user or sends the work back with notes.
- **executor** — a second model that carries the plan out, verifies it, and stops with a no-tool-call message; that hands control back to the planner for review.

Activation is always explicit: pick **Orchestrator** in the model picker, run `/orchestrator on`, or flip **Enable Orchestrator** in the session's model menu; unchecking it returns to the model that was selected before.

![Executor phase: the plan's todos, tool calls, and the one-line dock](docs/screenshots/orchestrator-2.png)

## Install

```bash
dsh plugin --profile <web|desktop> add @aiwayds/dsh-orchestrator
```

The bundle patch (`cordis.patch.yml`) mounts the Host plugin as `dsh-orchestrator`. The first install (and any new `exports` entry) is read at boot — restart the app after installing. The browser half is fetched on page load, so a rebuilt `client/index.js` needs only a page refresh. Host plugins are not hot-reloaded, so restart after `pnpm build` when developing from source.

## Configure

![Orchestrator configuration page](docs/screenshots/orchestrator-1.png)

**Sidebar page** — **Orchestrator** in the left navigation column. It is a global main panel (`main` keyed `orchestrator`, paired with a `sidebar.panellist` entry of the same id), so opening it binds no Session and leaving it returns to the conversation. It reads the same `configForms` entry the Plugins page is handed, so both surfaces edit one document.

**Web / Desktop settings page** — **Plugins → Orchestrator → Configure** (the row's *Configure* control). It edits this entry's `config:` live:

- **planner** / **executor**: provider, model (from the live model catalog) and reasoning effort
- **enable** switch, progress-review interval, failure threshold and plan review rounds
- **scope**: *save per workspace* is on by default. When it is on the page grows a scope row — **Global (all workspaces)** plus one entry per registered workspace. Saving in a workspace scope stores that workspace's overrides; saving globally applies everywhere. Turning the switch off makes every workspace read the global values only; saved workspace values stay in the file but are ignored.

One **Save** sends only the changed leaves as a single revision-fenced mutation. The page validates before writing: both routes are required while enabled, a provider cannot be the plugin's own virtual route, planner and executor cannot be the same model + effort, and the numbers stay in their documented bounds. Every key is `.volatile()`, so an accepted write hot-reloads the plugin without a restart; the model catalog refreshes on `llm/adapters-updated`, `settings/document-updated` and reconnect. The page is a Client half (`exports["./client"]`, `dsh.client.platform: "web"`) registering `plugins.row.config` (the row page, which also supplies the one-line summary), `main` and `sidebar.panellist` (the sidebar page).

**Command wizard** — the same writes from the conversation, for the TUI or when the page is unavailable:

```
/orchestrator config
```

Two `ask_user_question` panels — provider per role (live `ctx.llm.listProviders()`), then model + reasoning effort per role (from the chosen provider's catalog and the model's `reasoning.efforts`), plus three thresholds — and one `settings.mutate`. An empty answer keeps the current value; skipping everything writes nothing. `/orchestrator status` prints the role, the reason and the counters.

Equivalent YAML (profile `cordis.patch.yml`):

```yaml
- id: dsh-orchestrator
  name: '@aiwayds/dsh-orchestrator'
  config:
    enabled: true                 # master switch; false hides the route + commands' effect
    planner:  { provider: opencode-go, model: hy4-flash-free, effort: high }
    executor: { provider: zai-coding-cn, model: glm-5.3-flash, effort: high }
    executorStepCap: 30           # every N executor steps → progress review
    toolFailThreshold: 2          # N consecutive executor tool failures → back to the planner
    maxReviewRounds: 2            # send-backs per plan, then the planner must report
    workspaceScoped: true         # save per workspace; on by default, false ignores the map
    workspaces:                   # per-workspace overrides keyed by absolute path
      /Users/you/work/project-a:
        executor: { model: glm-5.3-flash }   # only the leaves named here, the rest inherits
        executorStepCap: 5
      /Users/you/work/project-b:
        planner: { effort: max }
```

**How the workspace layer applies**: at every role transition (`/on`, a new user message, a handoff, a review, a tool-failure/step-cap hand-back) the Host resolves `global ⊕ workspaces[cwd]` from the session header's `cwd` and records the result in that session's route table; the adapter forwards per session, so two workspaces in one process can point at different models. Keys tolerate a trailing separator; no matching entry means plain global behaviour. The client writes only the leaves that differ from the global values, unsets a leaf brought back to the global value, and drops the whole entry once it is empty.

Planner and executor on the same provider+model+effort means *nothing to orchestrate*: the loop does not activate, a notice explains why, and the virtual route keeps forwarding to the planner.

## Commands

| Command | Effect |
|---|---|
| `/orchestrator on` | activate at the next accepted pre-step (queued when a turn is open) |
| `/orchestrator off` | deactivate; the model is left alone |
| `/orchestrator status` | role, reason, executor steps, consecutive failures |
| `/orchestrator config` | the wizard above |

## How it works

- **State**: one `orchestrator/role`-style record per transition — `{ role, reason, plan, notes, reviewRound, prev, selection }`. It is written as a **plugin record** (`plugin:dsh-orchestrator/role`, `ignorable: true`, `appendPluginRecord`). This matters: the harness validates session logs against its own generated event catalog, so an out-of-repo `SessionEventMap` member makes every session that used the loop unreadable ("unknown event type … refusing to interpret the log"); a plugin record is retained, skippable and reloadable.
- **Projection**: `dsh-session-projection` folds the record plus `step/start` / `tool/call` / `tool/result` into role, plan, review round, executor step count, consecutive failures, `switches` and the last 20 `history` entries (kept for diagnostics; the transcript timeline reads the record directly) — compaction-safe, reload-safe, fork-safe (forked sub-agents copy the parent log, so every hook guards `delegationDepth === 0`).
- **Dock** (`conversation.input.dock`, id `orchestrator`, order 15): one persistent line above the composer — role chip, status word (planning / auditing, reviewing, executing, done), review round, executor steps, consecutive failures (when > 0), current route, switch count, chevron — and, when expanded, the per-turn activity totals with per-tool pills, the plan's `## Steps` and the review notes. The per-phase command / failure / thinking-block counts live inline in each transcript card's detail line (frozen at the moment of the switch), not on this bar. `role === null` renders nothing, so inactive sessions are untouched. The projection (`stateVersion: 5`) is registered with a `wire` view (host-only `bashCallIds` and `lastStepText` dropped, `summary: false`); without it the client's `useProjection('orchestrator')` would be `undefined` and the dock would render nothing, silently.
- **Timeline** (transcript): client-side `uiConversation.events` folds every `plugin:dsh-orchestrator/role` record with a role change — plus the same-role terminal `done` record — into one borderless transcript node at its log seq (scheme 4), interleaved with assistant messages so handoffs, progress reviews, send-backs and the completion card stay readable after reload. Each switch card freezes its closing phase's counters (`executed N steps · commands · failures · thinking blocks`, without steps for planner phases; pre-v4 records omit metrics). When the planner finishes a planned loop (`state.role === 'planner' && state.plan !== null`), `agent/turn-stopping` emits a `done` completion card carrying the turn-wide totals (`activity` + `turnSteps`) and the planner's captured final summary.
- **Quiet transcript** (`mutePhaseReplies`): while orchestrator rows exist, intermediate `assistant-step` replies, reasoning blocks and `tool-call` rows inside each phase are muted (`data-orchestrator-muted`), leaving the user rows and the phase cards as the clean transcript surface. The cards carry what the user must read: a plan-less planner phase is the planner's **answer card** — the full answer expanded inside the card (labelled 回答/Answer, live and sealed alike), readable with zero clicks at every point (streaming, turn end, next message, reload); an executor card folds its report into a collapsed **internal report** block, never styled as a user-facing reply; a planner with a plan keeps the click-to-expand "LLM reply" rows. Only the planner talks to the user — the executor cannot call `ask_user_question` (denied in `src/policy.ts`) and hands missing information back to the planner in its report. Conversations with no orchestrator rows are untouched.
- **Step boundary** (`agent/pre-step`): picks the role for the step and emits the notices — a real user message resets to the planner from any role; tool failures and the step cap return control to the planner.
- **Routing** (the virtual route's `LlmAdapter`): the session keeps `dsh-orchestrator/orchestrator` selected for the whole loop, so the badge always reads *Orchestrator*. The adapter forwards every request to the current role's real route (planner effort included) and falls back to the planner for `session-title` / `compaction` requests. Because the role is resolved per request, a handoff or review return needs no `agent.model.select()` — and costs no step of delay.
- **Capacity**: `resolveModel()` advertises the planner's capabilities, tightened to the smaller context window and output cap of the two routes, so the loop's compaction threshold stays valid whichever role runs.
- **Review & Completion** (`agent/turn-stopping`): when the executor ends its turn, the role flips back to the planner and a review notice is steered in; when the planner finishes a planned turn (`plan !== null`), a `done` record is appended with the captured summary and turn totals.
- **Picker shim**: the route `dsh-orchestrator/orchestrator` is what the picker selects (or `/orchestrator on` selects). A session still carrying a real route from an older release is re-anchored to the virtual route at the next step instead of ending the loop; picking any other model by hand deactivates it with a notice.
- **Prompts**: one state-aware planner section (first pass / review round `n/max` / interrupted / truncated) and one executor section, rendered as the `orchestrator:role` system-prompt section. The first pass starts with a requirement audit: load the model-invocable `grilling` and `domain-modeling` skills (while user-only skills such as `grill-me` / `grill-with-docs` / `wayfinder` are proxy-injected into the planner turn when mentioned by the user or configured via `plannerSkills`, along with transitive dependent skills such as `grill-me` → `grilling` and `grill-with-docs` / `wayfinder` → `grilling` + `domain-modeling`), raise every clarification through `ask_user_question` (never in the reply body), inspect facts directly without calling `subagent`, and have the executor read an image the planner cannot. The planner's allowlist sentence is generated from the enforced set, so prompt and code cannot drift. The executor section states that earlier "The planner role does not run the work" denials belong to the planner — a shared transcript otherwise makes the executor stop before its first tool call.

## Limits

- Two roles only; the planner doubles as the reviewer. No parallel executors.
- `mcp_call` stays denied in the planner role: the tool definition at `tools/pre-execute` carries no `readOnlyHint` (`ToolSchema` has only name/description/parameters), and this install folds MCP servers into one generic `mcp_call`, so read-only MCP cannot be told apart from a side-effecting one; `mcp_list` (the read-only catalog) is allowed.
- The boundary is "does not run the work", not "read-only" (`src/policy.ts`): reading everything (files / web / session log / memory / `git_inspect`), writing long-term memory (`topic_save` / `topic_observe`), `todo_write`, `ask_user_question`, `present`, and `orchestrator_handoff` are allowed; `bash` / `pwsh` / `terminal_*` / `codemode`, `write` / `edit` / `apply_patch` / `office_*`, `subagent` / `use_agent` / `ask_agent` / `send_message`, `workflow*` / `cron_*` / `schedule_*` / `plugin_manager` / goal mutations are denied. An unlisted tool defaults to denied, so a new tool must be classified by hand instead of leaking in. The table also checks **arguments**: `working_directory` rejects a `cd`; `topic_observe` requires kind decision/finding/constraint/question and ≤ 1000 characters; `topic_save` requires status draft/stable/deprecated, conclusion ≤ 8000 characters, and ≤ 12 triggers.
- **Git tool** `git_inspect` (`src/git-inspect.ts`): takes an argv array and spawns it without a shell; subcommands are status / log / diff / show / rev-parse / ls-files / ls-tree / describe / shortlog / cat-file (-p/-t) / for-each-ref plus `branch` listing — `grep` and `blame` are excluded on purpose: both take a helper (`-O`/`--open-files-in-pager`, `--contents`) and accept short-option clusters and abbreviated long options, so no flag blacklist stays complete. `-c` / `-C` need no rejection: they are git global options and validation requires the subcommand first, so they never reach the argument list. Per argument it rejects `--exec-path`, `--output`, `-O` and `--open*` (the pager/helper seam, attached and abbreviated forms included), `--ext-diff`, `--textconv`, `--contents`, `--no-index`, and any path argument that leaves the repository (`/`, `~`, `..`); `git branch -D` is rejected. It uses a fixed git binary, injects `core.fsmonitor=` / `core.hooksPath=/dev/null` / `core.pager=cat`, always passes `--no-ext-diff --no-textconv` to diff-family subcommands (a repository's configured external diff must not run, while a plain `git diff` must still work), drops `GIT_EXTERNAL_DIFF` from the environment, and requires cwd to stay inside the workspace. It can look, not build, test, stage, or commit.
- No TUI settings page ships with DSH; `/orchestrator config` is the surface there.
- Desktop/TUI: the plugin works anywhere the Host plugin loads, but each profile needs its own `dsh plugin add` + config entry.

## Tests

```bash
pnpm test        # build + node --test lib/test/
```

Covers the projection fold (step counting, failure classification, the review-round bound, same-selection comparison), the config schema contract, the wizard's answers→settings-ops fold, the prompt shapes, and the browser half's contract (slot key, locale dictionary parity, draft normalization, validation and diffed settings ops).

## Development

```bash
pnpm install     # resolve from the committed lockfile (zod 4.6.6 pinned)
pnpm build       # tsc → lib/
pnpm test        # build + node --test lib/test/
```

`src/` imports the `@deepseek-ai/*` host packages as *peers*: for typecheck and tests they must resolve to the **same physical copy** the host uses, or `declare module` augmentations and zod's nominal type identities break in half (two zod copies = exponentially deep type errors). `scripts/link-dsh-closure.mjs` exists for that: it re-points `node_modules/@deepseek-ai/*` at the installed dsh CLI's own closure (`$(realpath $(which dsh))/../node_modules/@deepseek-ai`) via plain symlinks.

- `DSH_CLOSURE_DIR=<path>` overrides the closure discovery (e.g. a scratch install of an unreleased dsh line: `npm i --prefix ~/tmp/dsh-alpha-closure @deepseek-ai/dsh@alpha`).
- **Flat global layout guard**: when the global dsh install is a flat npm tree, `<npm root -g>/@deepseek-ai` IS the closure — and if that same tree is also the link target the script must do nothing. It detects closure == target (same or nested realpath) and exits 0 ("nothing to link"); it also refuses per-entry sources that resolve inside the closure itself. This guard exists because the unguarded script once replaced every global closure entry with a self-referential symlink (2026-12-01 incident).
- To rebuild the links by hand instead: `ln -s "$(realpath $(which dsh))/../node_modules/@deepseek-ai" node_modules/@deepseek-ai`.

## CI / Release

Every push to `master` and every PR runs [CI](.github/workflows/ci.yml): install (frozen lockfile) → install the rolling dsh CLI into a scratch prefix (newest of `latest`/`next`, wave-pinned closure with fallback) → link the closure → `tsc` → unit + integration tests → a real-host **boot smoke** (`scripts/smoke-boot.mjs` packs the tarball into a scratch profile, boots it under the real `dsh`, and requires mount + clean load + clean removal).

Releases are tag-driven: push an annotated `v*` tag and [Release](.github/workflows/release.yml) re-runs the same gate, stamps `package.json` to the tag version, publishes to npm with **OIDC provenance** (requires the `NPM_TOKEN` secret in repo settings), verifies the landing on the registry with retries, then creates the GitHub Release from the tag message. Prerelease routing: `*-alpha.*` → the `alpha` dist-tag, any other `-*` → `next`, otherwise `latest`. Details: [docs/ci-release.md](docs/ci-release.md).
