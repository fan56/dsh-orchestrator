# @aiwayds/dsh-orchestrator

[![CI](https://github.com/fan56/dsh-orchestrator/actions/workflows/ci.yml/badge.svg)](https://github.com/fan56/dsh-orchestrator/actions/workflows/ci.yml) [![npm](https://img.shields.io/npm/v/@aiwayds/dsh-orchestrator)](https://www.npmjs.com/package/@aiwayds/dsh-orchestrator)

[English] | [简体中文](README.zh-CN.md)

## Demo

<video src="https://github.com/user-attachments/assets/704f211c-4f4d-440b-8011-40a039b63808" controls muted loop playsinline></video>

An agy-style **planner → executor → review** loop for DeepSeek Harness: a strong model plans and reviews, a cheaper model does the work. [Watch the demo video](https://github.com/user-attachments/assets/704f211c-4f4d-440b-8011-40a039b63808).

Enable it explicitly: pick **Orchestrator** in the model picker, run `/orchestrator on`, or flip **Enable Orchestrator** in the session's model menu; unchecking it returns to the model selected before.

![Orchestrator in action](docs/screenshots/orchestrator-3.png)

## Install

```bash
dsh plugin --profile <web|desktop> add @aiwayds/dsh-orchestrator
```

Restart the app after installing.

## Configure

![Orchestrator configuration page](docs/screenshots/orchestrator-1.png)

Three entry points, all editing the same config:

- **Sidebar page** — **Orchestrator** in the left navigation.
- **Web / Desktop settings** — **Plugins → Orchestrator → Configure**.
- **Command wizard** — `/orchestrator config` (also works in the TUI). Use `/orchestrator status` to see the current state.

| Key | Meaning | Default |
|---|---|---|
| `planner`, `executor` | Provider, model and reasoning effort for each role — the default combination | empty (set both) |
| `combos` | Additional named combinations (`orchestrator-<name>`), each with its own `planner` / `executor` route pair; the enable switch and loop limits stay global | `{}` |
| `enabled` | Master switch; off makes the plugin inert | `false` |
| `executorStepCap` | Executor steps before a progress review | `30` |
| `toolFailThreshold` | Consecutive tool failures before returning to the planner | `2` |
| `maxReviewRounds` | Send-backs per plan before the planner must report | `5` |
| `workspaceScoped` | Enable per-workspace overrides | `true` |
| `workspaces` | Overrides keyed by absolute workspace path | `{}` |
| `quotaEnabled` | Show the dock quota chip and allow usage queries | `false` |

Equivalent YAML (profile `cordis.patch.yml`):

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
    executorStepCap: 30
    toolFailThreshold: 2
    maxReviewRounds: 5
    workspaceScoped: true
    workspaces:
      /Users/you/work/project-a:
        executor: { model: glm-5.3-flash }
        executorStepCap: 5
      /Users/you/work/project-b:
        planner: { effort: max }
```

With `workspaceScoped` on, the config for the current workspace overrides the global values; only keys listed there are changed, the rest are inherited. Turn it off to use global values everywhere (saved overrides stay in the file but are ignored). Workspace overrides only affect the default combination, not named ones. Planner and executor on the same provider + model + effort means nothing to orchestrate — the loop does not activate.

**Autosave.** Every change in the settings page is written immediately (number fields after a 400 ms debounce); there is no Save button. Invalid numbers are flagged in place and are not written. If a write is refused, the page keeps the value and offers **Retry**.

**Local snapshot / restore.** Model-related settings (routes, combos, limits, workspace overrides, `plannerSkills`) are mirrored to `dsh-orchestrator.config.json` in the active profile directory (`~/.dsh/profiles/<profile>/`). If the plugin is uninstalled and reinstalled, the next start restores that snapshot **only when the config is completely unconfigured** (both routes empty and no combos) — an existing configuration is never overwritten. Behavior switches (`enabled`, `quotaEnabled`) are not snapshotted; they keep their own defaults on a fresh install.

### Quota chip

When `quotaEnabled` is on, the dock shows a chip with each usage window's **remaining** percentage (e.g. `5h 70% | W 9%`) for opencode go, zai and minimax. The chip takes the worst level across all of those windows: **below 10%** remaining is red, **10–20%** is yellow, and **above 20%** is green. No keys are read and no usage request is sent while the switch is off. It is **off by default**.

### Switching combinations

The configuration page's **Combinations** section manages combination settings (create/delete tabs, edit each named tab's routes; changes save automatically). To switch the **current session** to a combination, use the selector next to **Enable Orchestrator** in the model menu, or run `/orchestrator on [name]` (e.g. `/orchestrator on glm`; no argument selects the default). Switching is instant; the model badge shows `Orchestrator · <name>`. `/orchestrator status` shows the current `combo`.

The first combination is fixed as `orchestrator` (the top-level `planner` / `executor` routes) and cannot be deleted. Additional combinations are exposed as virtual models with the id `orchestrator-<name>`: `<name>` is lowercase letters, digits and hyphens (up to 32 chars) and case-sensitive. The enable switch and loop limits are shared globally.

## Commands

| Command | Effect |
|---|---|
| `/orchestrator on [name]` | activate at the next accepted step (queued when a turn is open); pick a named combination |
| `/orchestrator off` | deactivate; the model is left alone |
| `/orchestrator status` | role, reason, executor steps, consecutive failures, current combo |
| `/orchestrator config` | open the configuration wizard |

## Bundled skills

The plugin vendors eight skills from [mattpocock/skills](https://github.com/mattpocock/skills) (commit `58af1d77`; each vendored `SKILL.md` carries a source-commit comment) and registers them at startup as runtime skills, so the loop never depends on skills installed in your `~/.agents/skills`. Each copy carries `modelInvocable: true` — overriding upstream's `disable-model-invocation` — so both roles can load them through the `skill` tool. Same-name resolution follows the host's registry (registration order across providers): a skill installed in your `~/.agents/skills` is resolved before the package copy in the default layering.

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
- `research` and `prototype` resolve `wayfinder`'s ticket-type references when they are injected transitively.
- Skills configured via `plannerSkills` or mentioned by name still inject as before.

## Notes

- The planner plans and reviews; it does not run shell commands or write files. It can write long-term memory.
- The executor reports back instead of asking the user; questions go through the planner.
- TUI has no settings page — use `/orchestrator config`.
- Each profile needs its own install and config.
- Two roles only: the planner is also the reviewer; no parallel executors.

## Development

```bash
pnpm install     # resolve from the committed lockfile
pnpm build       # tsc → lib/
pnpm test        # build + node --test lib/test/
```

`scripts/link-dsh-closure.mjs` links the peer `@deepseek-ai/*` packages to the installed dsh CLI's own closure.

## CI / Release

Every push to `master` and every PR runs [CI](.github/workflows/ci.yml) with build, tests and a real-host boot smoke test. Tagged `v*` releases are published to npm; see [docs/ci-release.md](docs/ci-release.md).
