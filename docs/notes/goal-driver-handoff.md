# Who continues the loop when a goal is active: `goal-round-driver` vs. orchestrator Guard 2

**核验方式：源码阅读，非运行时实测。**

为什么没做运行时实测：要驱动一次真实的 goal round，需要把 `@deepseek-ai/dsh-agent-loop`（真实 agent 循环）+ 一个 `LlmAdapter` 实现 + `dsh-goal` + `dsh-goal-round-driver` 组装进同一个 Cordis Context，再让模型产生一次真实回复。这套组装依赖 `@deepseek-ai/dsh-agent-loop-testkit`，而该包**不在**本仓库的依赖树里（`node_modules/@deepseek-ai/` 下无 `dsh-agent-loop-testkit`，全局安装中也没有）。仓库现有的 `mountRealSessionOrchestrator`（`src/test/orchestrator.test.ts:339`）只桩掉了 `agents` / `llm` / `tools` / `commands`，没有真实的 agent 循环，因此无法用它观察 driver 的行为。

下面每一条都可在依赖包源码中直接读到，文件与行号已标注。包路径相对 `node_modules/@deepseek-ai/`。

---

## 1. driver 默认加载

`dsh-base/cordis.patch.yml:330-331`：

```yaml
    - id: goal-round-driver
      name: '@deepseek-ai/dsh-goal-round-driver'
```

`dsh-base` 是每个 dsh 安装的基础层，所以桌面 profile 里这个 driver 是**常驻**的，不是可选插件。紧邻的 `:327-328` 是 `goal` 域服务，`:333-334` 是 `/goal` 命令。

## 2. 触发点

`dsh-goal-round-driver/src/index.ts:274-301` —— 监听 `agent/status`：

```ts
ctx.on('agent/status', ({ agent, status }) => {
  const state = stateFor(agent)
  if (status === 'idle') {
    ...
    requestDrive(state)
  }
})
```

`agent/status → 'idle'` 是主触发点。第二个触发点是 `:302-313` 的 `goal/changed`（每一次 goal 变更也会请求一次 drive，并置 `needsCheckpoint`）。

注意第 274-301 行处理的是「agent 到达 idle」这件事本身，**与 `agent/turn-stopping` 无关** —— 这是本 note 的核心结论（见第 6 条）。

## 3. 续跑方式

`dsh-goal-round-driver/src/index.ts:190-208`：

```ts
const round = goal.roundsStarted + 1
const content = renderGoalRoundPrompt(goal, round)
const message = createUserMessage({
  content,
  source: { kind: 'goal', goalId: goal.id, revision: goal.revision, round },
})
...
agent.followup(message)
```

用的是 `agent.followup()`（投递一条新的 user message，开启下一轮），**不是** `agent.steer()`。`steer` 是把消息插进**当前**这一轮；`followup` 是排到下一轮。orchestrator Guard 2 用的正是 `agent.steer(notice(NOTICES.resume))`（`src/index.ts:825`），两者是不同的 API、不同的时机。

## 4. 前置条件

`dsh-goal-round-driver/src/index.ts:105-108`：

```ts
function drivable(goal: GoalView | undefined): goal is GoalView {
  return goal !== undefined && goal.phase === 'active' && goal.activation === 'armed'
}
```

`dsh-goal-round-driver/src/index.ts:110-117`：

```ts
function readyToDrive(state: DriverState): boolean {
  return ctx.fiber.state === FiberState.ACTIVE
    && !state.stopping
    && ctx.agents.get(state.agent.id) === state.agent
    && state.agent.status === 'idle'
    && !state.competingQueued
}
```

所以 driver 续跑要同时满足：`phase === 'active'` **且** `activation === 'armed'`（`GoalActivation = 'armed' | 'disarmed'`，见 `dsh-goal/src/types.ts:72`），agent 处于 `idle`，且没有竞争的 inbox 消息。

**这一点直接决定 orchestrator 的判据**：只看 `phase === 'active'` 不够。一个 active 但 `disarmed` 的 goal（例如 driver 被卸载后 —— `dsh-goal/src/index.ts:291` 的 `disarm()` 明确说「移除进程内续跑授权，不改持久 phase」）没有任何人会自动续跑它。此时 Guard 2 必须仍然顶上，否则循环会静默停住。

## 5. 轮次上限

`dsh-goal-round-driver/src/index.ts:182-188`：

```ts
if (goal.roundsStarted >= goal.maxGoalRounds) {
  ctx.goals.block(agent, goalRef(goal), {
    code: 'round-limit',
    message: `Goal reached its configured limit of ${goal.maxGoalRounds} rounds.`,
  })
  return
}
```

`maxGoalRounds` 默认 256（`dsh-goal/src/index.ts:240`，`defaultMaxGoalRounds: z.number().default(256)`）。耗尽后 goal 被标 `blocked`，后续 `drivable()` 返回 false，driver 停止。

## 6. 结论：两条独立路径

| | orchestrator Guard 2 | goal-round-driver |
|---|---|---|
| 触发 | `agent/turn-stopping`（`src/index.ts:780`） | `agent/status → idle`（driver `index.ts:274-301`） |
| 动作 | `agent.steer(...)`（`src/index.ts:825`） | `agent.followup(...)`（driver `index.ts:190-208`） |
| 条件 | 计划未完成 / goal active | `phase==='active' && activation==='armed'` + idle |
| 归属 | orchestrator 自己的角色状态机 | dsh 的 goal 域，与 orchestrator 无关 |

**没有谁调用谁，也没有共享状态。** 在当前 0.5.2 的实现里，`goalActive` 被用作「即使文字看起来像交付也要继续」的**加强条件**（`src/index.ts:807-809`），结果是：有活跃 goal 时，Guard 2 与 driver **都会**试图继续那一轮 —— driver 在 idle 后 `followup` 一条新 goal round，Guard 2 在同一轮 `steer` 一条 resume notice。这是重复推动。

因此关掉 Guard 2（在 goal 有效 armed 时）之后，driver 仍然独立续跑，**orchestrator 不需要任何配合动作**：不需要保持某个 role，不需要在 turn 结束时发事件，不需要改 transition。IDLE 之后 driver 自己 `followup`，而 `followup` 的消息会走 orchestrator 的 `agent/pre-step`，`atStepStart` 会按当时的 role 写入 —— 也就是说下一轮从谁的视角开始，由 orchestrator 已有的 pre-step 逻辑决定，driver 不关心。

反过来说，**没有 goal 时 driver 什么也不做**（`drivable(undefined)` 为 false），这正是 Guard 2 必须继续存在的原因。

## 7. 一个未验证的边角

driver 的 `followup` 发生在 `agent/status → idle`。orchestrator 的 `turn-stopping` 钩子在 turn 结束前跑，它调用的 `agent.steer` 会把消息排进 inbox。如果 Guard 2 在 goal active 时改为**跳过**，那么这一轮结束后的唯一推动者是 driver。若 driver 因为 `competingQueued`（inbox 里还有别的消息，driver `index.ts:315-322`）而暂缓，而那条竞争消息又不触发新一轮，理论上存在一个都不续跑的空档。

这个场景需要真实会话才能验证，本 note 无法覆盖。减轻因素：`competingQueued` 只由 `agent/inbox/inserted` 里进 `nextTurn` 的消息置位（`index.ts:316-320`），用户消息本来就会开启新一轮；`agent/status → idle` 每次都会重新 `requestDrive`。**建议在 0.6.0 发布前用一次真实桌面会话确认**，这也是 proof 里 A1 只做到单测级别的原因。
