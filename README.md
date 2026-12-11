# @aiwayds/dsh-orchestrator

[![CI](https://github.com/fan56/dsh-orchestrator/actions/workflows/ci.yml/badge.svg)](https://github.com/fan56/dsh-orchestrator/actions/workflows/ci.yml) [![npm](https://img.shields.io/npm/v/@aiwayds/dsh-orchestrator)](https://www.npmjs.com/package/@aiwayds/dsh-orchestrator)

[English] | [简体中文](README.zh-CN.md)

## Intro

An agy-style **planner → executor → review** loop for DeepSeek Harness: a strong model plans and reviews, a cheaper model does the work. Every plan is reviewed before it is accepted, so the expensive model spends its turns thinking while the cheap one spends its turns typing.

## Demo

<video src="https://github.com/user-attachments/assets/704f211c-4f4d-440b-8011-40a039b63808" controls muted loop playsinline></video>

[Watch the demo video](https://github.com/user-attachments/assets/704f211c-4f4d-440b-8011-40a039b63808).

Enable it explicitly: pick **Orchestrator** in the model picker, run `/orchestrator on`, or flip **Enable Orchestrator** in the session's model menu; unchecking it returns to the model selected before.

![Orchestrator in action](docs/screenshots/orchestrator-3.png)

## Highlights

- **Strong model plans, cheap model works.** The planner reads, asks, writes the plan; the executor does every write, command and test.
- **Every plan is reviewed.** The planner checks the result against the plan and sends it back when it is not good enough — up to 10 send-backs by default, 20 at most.
- **Requirements first.** Interview-style skills (grilling, domain modeling, wayfinder) make the planner pin down what is actually wanted before any code moves.
- **"Done" needs evidence.** When a plan asks for proof, the executor must leave evidence files and cite them in its report.
- **Several model combinations.** Keep a set of planner/executor pairs and switch with `/orchestrator on <name>` — one command, no settings trip.
- **Quota at a glance.** An optional dock chip shows how much of each usage window is left, colored by the worst one.
- **Optional decision layer.** A fast, bounded model (Jev or Gemini Decisions) can classify the incoming turn, pre-screen the executor's report and judge whether a task needs a session goal. Off by default: with every switch off there are zero outbound calls and the loop behaves exactly as before.
- **Per-workspace settings.** A workspace can override the model routes and loop limits, and every settings change saves itself.

## Install

```bash
dsh plugin --profile <web|desktop> add @aiwayds/dsh-orchestrator
```

Restart the app after installing.

## Usage

Turn it on in any one of three ways:

- pick **Orchestrator** in the model picker;
- run `/orchestrator on` (or `/orchestrator on <name>` for a named combination);
- tick **Enable Orchestrator** in the session's model menu — unticking it returns to the model you had before.

A round looks like this: you describe the task → the planner writes a plan (asking you questions first if the requirement is unclear) → the executor carries the plan out → the planner reviews the result → pass, it is delivered; fail, it goes back for another round.

| Command | Effect |
|---|---|
| `/orchestrator on [name]` | activate at the next accepted step (queued when a turn is open); pick a named combination |
| `/orchestrator off` | deactivate; the model is left alone |
| `/orchestrator status` | role, reason, executor steps, consecutive failures, current combo, and a `decision:` line when the decision layer is configured |
| `/orchestrator config` | open the configuration wizard |

## Configure

![Orchestrator configuration page](docs/screenshots/orchestrator-1.png)

Three entry points, all editing the same config:

- **Sidebar page** — **Orchestrator** in the left navigation.
- **Web / Desktop settings** — **Plugins → Orchestrator → Configure**.
- **Command wizard** — `/orchestrator config` (also works in the TUI). Use `/orchestrator status` to see the current state.

The settings page has two tabs: **loop** (routes, combinations, limits, quota chip) and **decision** (the optional decision-model layer).

| Key | Meaning | Default |
|---|---|---|
| `planner`, `executor` | The two models: provider, model and reasoning effort (the default combination) | empty (set both) |
| `combos` | Extra named combinations (`orchestrator-<name>`), each with its own planner/executor pair | `{}` |
| `enabled` | Master switch; off makes the plugin inert | `false` |
| `executorStepCap` | Executor steps before a progress review (`0` = disabled; recommended `0` or `50–100` to preserve prompt cache) | `0` |
| `toolFailThreshold` | Consecutive tool failures before returning to the planner | `2` |
| `maxReviewRounds` | Send-backs per plan before the planner must report (hard ceiling 20) | `10` |
| `workspaceScoped` | Enable per-workspace overrides | `true` |
| `workspaces` | Overrides keyed by absolute workspace path | `{}` |
| `askStyle` | Decision categories needing your sign-off: `''` = not configured (ask once, then save to global), `none` = the agent decides everything, otherwise a `、`/comma-separated list; a workspace override of `''` inherits the global value | empty |
| `quotaEnabled` | Show the dock quota chip and allow usage queries | `false` |
| `decisionEnabled` | Master switch for the optional decision layer; off = zero decision calls | `false` |
| `decisionClassify` | Let the decision model classify the incoming user turn | `false` |
| `decisionReview` | Pre-screen the executor's report before the planner reviews it | `false` |
| `decisionGoal` | Let the decision model judge whether a task needs a session goal | `false` |
| `decisionBackend` | Which backend serves the call: `native` or `go` (`zen` is reserved and rejected) | `native` |
| `decisionModel` | Pinned model id; empty means the backend's own pinned default | empty |
| `decisionTimeoutMs` | Per-call deadline for a decision call | `3000` |
| `decisionReviewMode` | How a review verdict is used: `hint` (advisory) or `gate` (act on a confident verdict) | `hint` |
| `decisionReviewThreshold` | Confidence at or above which a `gate` verdict is acted on | `0.7` |

The nine `decision*` keys are global — there is no per-workspace override for them.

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

**Decision style (`askStyle`).** Which plan-level decisions need your sign-off is a config value, resolved workspace → global. When both are unset the loop asks once (a multi-select of Technical / Security / Scope changes plus free text) and saves the answer to the **global** layer, so later sessions never ask again. `none` lets the agent decide everything without asking; a workspace value of `''` inherits the global one. The Loop settings tab edits both layers.

**Quota chip.** With `quotaEnabled` on, the dock shows the **remaining** percentage of each usage window for opencode go, zai and minimax (e.g. `5h 70% | W 9%`), colored by the worst window: below 10% red, 10–20% yellow, above 20% green. Off by default; while it is off no key is read and no request is sent.

**Switching combinations.** Manage combinations in the configuration page's **Combinations** section, then switch the current session from the selector next to **Enable Orchestrator** in the model menu or with `/orchestrator on <name>` (no argument selects the default). The change is instant and the model badge shows `Orchestrator · <name>`. Details in [docs/internals.md](docs/internals.md).

**Decision layer.** The optional decision layer lives on its own **decision** tab: one master switch plus a switch per call site, the backend/model pin and the per-call timeout. It fails open — a missing key, a timeout, an HTTP error or an unusable response all resolve to "no judgement" and the loop keeps its normal behaviour. How the backends and gate mode work is in [docs/internals.md](docs/internals.md).

**Decision telemetry.** While the decision layer is enabled, each call appends one `decision` line to `~/.dsh/orchestrator/decisions.jsonl` (`$DSH_HOME/orchestrator/decisions.jsonl` when `DSH_HOME` is set), and a later `compare` line links back to it with `eventId` once the planner's own verdict is known. Lines carry the site, primary label, confidence, latency, backend/model and ids only — never message text. The **decision** tab shows calls, p50/p95 latency and agreement per site; `decisionLogRetentionDays` (1–30, default 7) controls how long events are kept, swept once a day at startup and before writes. `pnpm decision:report [--days N] [path]` prints the same numbers from the file for offline analysis. With the layer off, nothing is written. Multiple profiles (web / desktop) sharing this file are safe: cleanup compares the file with its first read just before rename and skips the cycle if another process appended in between.

## Notes

- The planner plans and reviews; it does not run shell commands or write files. It can write long-term memory.
- The executor reports back instead of asking you; questions reach you through the planner.
- Only two roles: the planner is also the reviewer; there are no parallel executors.
- Each profile needs its own install and config.
- TUI has no settings page — use `/orchestrator config`.
- An active session goal is continued by the host, not by this plugin; see [docs/internals.md](docs/internals.md).

## Learn more

- [Changelog notes](docs/changelog-notes.md) — what changed in recent releases.
- [Internals](docs/internals.md) — bundled skills and injection, autosave, snapshots, combinations, the decision layer, goal rounds.
- [CI and release](docs/ci-release.md) — how the build and publish pipelines work.

## Development

```bash
pnpm install     # resolve from the committed lockfile
pnpm build       # tsc → lib/
pnpm test        # build + node --test lib/test/
```

Every push to `master` and every PR runs CI (build, typecheck, tests, real-host boot smoke); tagged `v*` releases publish to npm — see [docs/ci-release.md](docs/ci-release.md).
