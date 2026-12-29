<div align="center">
  <img src="icon.svg" width="72" height="72" alt="Orchestrator icon">
  <h1 align="center">@aiwayds/dsh-orchestrator</h1>
  <p><strong>A strong model thinks, a cheap model types.</strong><br>A planner → executor → review loop for DeepSeek Harness.</p>
  <p>
    <a href="https://www.npmjs.com/package/@aiwayds/dsh-orchestrator"><img src="https://img.shields.io/npm/v/@aiwayds/dsh-orchestrator" alt="npm version"></a>
    <a href="https://github.com/fan56/dsh-orchestrator/actions/workflows/ci.yml"><img src="https://github.com/fan56/dsh-orchestrator/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
    <a href="https://github.com/fan56/dsh-orchestrator/stargazers"><img src="https://img.shields.io/github/stars/fan56/dsh-orchestrator" alt="GitHub stars"></a>
  </p>
  <p>English | <a href="README.zh-CN.md">简体中文</a></p>
</div>

<div align="center">
  <h3>Found it useful? <a href="https://github.com/fan56/dsh-orchestrator/stargazers">Give it a Star on GitHub</a>,<br>and follow the author on <a href="https://xhslink.cn/o/Qf1iWPJZiM">Xiaohongshu</a>.</h3>
</div>

## Highlights

- **Timeline task trees replace Todo.** Turn on the official `@deepseek-ai/dsh-timeline` plugin and Orchestrator switches automatically: Planner and Executor share a weighted, prioritized task tree embedded inside Web, `dsh-opentui`, and `dsh-tui-pi` phase cards, and `timeline-report` routes to Planner with plain-language constraints.
- **Strong model plans, cheap model works.** The planner does not run commands or write files (it can write long-term memory): it reads, asks, writes the plan and reviews. Files, commands and tests are carried out by the executor.
- **Every plan is reviewed.** The planner checks the result against the plan and sends it back when it is not good enough — up to 10 send-backs by default, 20 at most.
- **Requirements first.** Interview-style skills (grilling, domain modeling, wayfinder) make the planner pin down what is actually wanted before any code moves.
- **"Done" needs evidence.** When a plan asks for proof, the executor must leave evidence files and cite them in its report.
- **Several model combinations.** Keep a set of planner/executor pairs and switch with `/orchestrator on <name>` — one command, no settings trip.
- **Quota at a glance.** An optional dock chip shows how much of each usage window is left, colored by the worst one.
- **Per-workspace settings.** A workspace can override the model routes and loop limits, and every settings change saves itself.
- **Optional decision layer, off by default.** Switch on a fast decision model to classify, pre-screen and judge goals; with every switch off there are zero decision calls and the loop behaves exactly as before.

## Demo

<video src="https://github.com/user-attachments/assets/704f211c-4f4d-440b-8011-40a039b63808" controls muted loop playsinline></video>

[Watch the demo video](https://github.com/user-attachments/assets/704f211c-4f4d-440b-8011-40a039b63808)

<a href="docs/screenshots/orchestrator-3.png"><img src="docs/screenshots/orchestrator-3.png" width="640" alt="The planner asks the user questions before writing a plan"></a>

The planner asks first, then plans.

<a href="docs/screenshots/orchestrator-2.png"><img src="docs/screenshots/orchestrator-2.png" width="640" alt="The executor carries out the plan and reports progress"></a>

The executor works through the plan.

## Install

Pick your build and copy one command:

**Web**

```bash
dsh plugin --profile web add @aiwayds/dsh-orchestrator
```

**Desktop**

```bash
dsh plugin --profile desktop add @aiwayds/dsh-orchestrator
```

Restart the app after installing.

> [!IMPORTANT]
> **Want Timeline task trees instead of Todo? Enable Timeline in the host once.**
>
> `@deepseek-ai/dsh-timeline` is an official experimental dsh plugin and is **OFF by default**. `dsh-orchestrator` never force-enables it so existing Todo workflows are not changed silently. Turn it on once and Timeline mode activates automatically:
>
> - **Web / Desktop**: `Plugins` → `More` → `Timeline` → turn on
> - **TUI (`dsh-opentui` / `dsh-tui-pi`)**: run `/plugins` → enable `Timeline`
>
> | Host Timeline state | dsh-orchestrator behavior |
> |---|---|
> | **Enabled (recommended)** | Automatically switches to **Timeline task trees** (replacing `todo_write`), embedded in phase cards + Dock / Inspector |
> | Disabled (default) | Keeps the existing `todo_write` checklist workflow |
>
> **Tip**: While using Orchestrator, auto-opening the Timeline right sidebar defaults to **off** (phase cards and the dock already embed the task tree; manual open via **Open Timeline ↗** or `/timeline` still works). Toggle **Auto-open Timeline side panel** (`timelineAutoOpenSidebar`) in Orchestrator settings to turn it on for Orchestrator sessions. Non-orchestrator sessions still follow `dsh-timeline`'s own **Auto-open sidebar** setting.

## Turn it on

Any one of three ways:

| Where | What to do |
|---|---|
| Model picker | Pick **Orchestrator** |
| Command | Run `/orchestrator on` (or `/orchestrator on <name>` for a named combination) |
| Session model menu | Tick **Enable Orchestrator**; unticking it returns to the model you had before |

<p align="center"><kbd>You describe the task</kbd> → <kbd>Planner writes a plan</kbd> → <kbd>Executor carries it out</kbd> → <kbd>Planner reviews</kbd> → <kbd>Delivered</kbd></p>

If the requirement is unclear, the planner asks you questions first; if the review fails, the work goes back for another round.

## More details

- [Configuration and commands](docs/configuration.md) — every setting, the YAML form, the decision layer and telemetry, notes and development.
- [Internals](docs/internals.md) — bundled skills and injection, autosave, snapshots, combinations, the decision layer, goal rounds.
- [Changelog notes](docs/changelog-notes.md) — what changed in recent releases.
- [CI and release](docs/ci-release.md) — how the build and publish pipelines work.

---

<div align="center">
  <p><strong>If this loop saves you time</strong></p>
  <p><a href="https://github.com/fan56/dsh-orchestrator/stargazers">Star it on GitHub</a> · <a href="https://xhslink.cn/o/Qf1iWPJZiM">Follow the author on Xiaohongshu</a></p>
  <p><sub>Apache 2.0-NC License · <a href="https://github.com/fan56/dsh-orchestrator">fan56/dsh-orchestrator</a></sub></p>
</div>
