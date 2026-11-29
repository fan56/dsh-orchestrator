# @aiwayds/dsh-orchestrator

An agy-style **planner → executor → review** loop for DeepSeek Harness, implemented as **role switching at the agent-loop layer** (not a forwarding provider).

- **planner** — read-only (every tool outside a small allowlist is denied at `tools/pre-execute`): explores, writes a plan, reviews the executor's report, then answers the user or sends the work back with notes.
- **executor** — a second model that carries the plan out, verifies it, and stops with a no-tool-call message; that hands control back to the planner for review.

Activation is always explicit: pick **Orchestrator** in the model picker, or run `/orchestrator on`.

## Install

```bash
dsh plugin --profile <web|desktop> add ~/github/dsh-orchestrator   # link, not a registry install
```

The bundle patch (`cordis.patch.yml`) mounts the Host plugin as `dsh-orchestrator`. Restart the app after a rebuild (`pnpm build`), because Host plugins are not hot-reloaded.

## Configure

```
/orchestrator config
```

Two `ask_user_question` panels — provider per role (live `ctx.llm.listProviders()`), then model + reasoning effort per role (from the chosen provider's catalog and the model's `reasoning.efforts`), plus three thresholds — and one `settings.mutate` into this entry's `config:` section. An empty answer keeps the current value; skipping everything writes nothing. `/orchestrator status` prints the role, the reason and the counters.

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
```

Planner and executor on the same provider+model+effort means *nothing to orchestrate*: the picker route is rewritten to that model without activating and a notice says so.

## Commands

| Command | Effect |
|---|---|
| `/orchestrator on` | activate at the next accepted pre-step (queued when a turn is open) |
| `/orchestrator off` | deactivate; the model is left alone |
| `/orchestrator status` | role, reason, executor steps, consecutive failures |
| `/orchestrator config` | the wizard above |

## How it works

- **State**: one `orchestrator/role`-style record per transition — `{ role, reason, plan, notes, reviewRound, prev, selection }`. It is written as a **plugin record** (`plugin:dsh-orchestrator/role`, `ignorable: true`, `appendPluginRecord`). This matters: the harness validates session logs against its own generated event catalog, so an out-of-repo `SessionEventMap` member makes every session that used the loop unreadable ("unknown event type … refusing to interpret the log"); a plugin record is retained, skippable and reloadable.
- **Projection**: `dsh-session-projection` folds the record plus `step/start` / `tool/call` / `tool/result` into role, plan, review round, executor step count and consecutive failures — compaction-safe, reload-safe, fork-safe (forked sub-agents copy the parent log, so every hook guards `delegationDepth === 0`).
- **Step boundary** (`agent/pre-step`): picks the role for the step, switches the model with `agent.model.select()` (effective from the next step), and emits the notices — a real user message resets to the planner from any role; tool failures and the step cap return control to the planner.
- **Review** (`agent/turn-stopping`): when the executor ends its turn, the role flips back to the planner, the planner model is selected and a review notice is steered in.
- **Picker shim**: the route `dsh-orchestrator/orchestrator` is only a trigger. The loop captures a step's selection *before* `agent/pre-step`, so the first step of the turn that carries the virtual route runs through a passthrough adapter — it forwards to the planner route including its effort — and from the next step on the real route is selected.
- **Prompts**: one state-aware planner section (first pass / review round `n/max` / interrupted / truncated) and one executor section, rendered as the `orchestrator:role` system-prompt section. The planner's allowlist sentence is generated from the enforced set, so prompt and code cannot drift.

## Limits

- Two roles only; the planner doubles as the reviewer. No parallel executors.
- MCP tools stay denied in the planner role: dsh does not expose `readOnlyHint` at `tools/pre-execute`, so read-only MCP cannot be distinguished from a side-effecting one.
- Web settings page: not implemented (`/orchestrator config` is the surface).
- Desktop/TUI: the plugin works anywhere the Host plugin loads, but each profile needs its own `dsh plugin add` + config entry.

## Tests

```bash
pnpm test        # build + node --test lib/test/
```

Covers the projection fold (step counting, failure classification, the review-round bound, same-selection comparison), the config schema contract, the wizard's answers→settings-ops fold, and the prompt shapes.
