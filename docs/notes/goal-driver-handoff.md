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

## 7. `competingQueued` 空档 —— 源码核验：不成立

这一节原本记录一个担心的场景：Guard 2 在 goal active 时跳过，而 driver 因为 `competingQueued`（inbox 里还有别的消息，driver `index.ts:315-322`）暂缓，那条竞争消息又不触发新一轮，于是这一轮一个推动者都没有。**oldfox 在 PR #11 review 时核验了这条路径，结论是不成立**，核验依据如下。

**不变量：进 `nextTurn` 的每条消息都会自己开一轮。** 编译产物里没有任何 `inbox.splice / append / prepend('next-turn', …)` 的直接写入者（全量 grep `@deepseek-ai/*/lib`，零命中）。所有 `nextTurn` 写入都走 `agent.followup()` → `send(msg, 'next-turn', wakeup = true)` → `wakeDriver()`（`dsh-agent-loop/src/agent.ts:235`）。`dsh-schedule` 的注释直接写了这条不变量：「at the next-turn tail so followup opens its driver」。

**三种时序都收敛到「下一轮自然恢复」：**

| 竞争消息到达时机 | 结果 |
|---|---|
| `turn-stopping` **之前** | `hasPending` → 直接开下一轮消费它（`agent.ts:433`），agent 根本没 idle，driver 不参与 |
| `turn-stopping` **之后、idle 之前**（microtask 窗口） | `setPhase(idle)` → driver handler（`index.ts:277`）**先** `competingQueued = false` **再** `requestDrive` → driver 正常排队，排在用户消息后面（`claim` 每轮只取 1 条，`inbox.ts:110`） |
| driver `await flush / waitForTreeWork` **期间** | `competingQueued = true`，但同一时刻 `followup()` 的 `wakeDriver()` 已把 agent 变成 `running` → `readyAfterCheckpoint` 失败 → driver 返回；用户轮跑完 idle → 重置 → `requestDrive` |

所以不存在永久卡死。原 note 里「建议在 0.6.0 发布前用一次真实桌面会话确认」这句删掉了——它暗示了一个不存在的风险。

## 8. 真实存在的坑：goal round 进来时的 role 处理

这一节记录的是 0.6.0 **真的踩到**的坑（oldfox 在 PR #11 review 时发现并用 PR 自己的 harness 复现，已修）。后人改 guard 逻辑时大概率会再踩一次。

**现象。** 0.6.0 的第一版让 Guard 2 在 `active + armed` 时「让位」——跳过 resume 分支，然后落到了下面的 `transition(session, 'planner', 'done')`。这看起来只是「不续跑、把本轮关掉」，但实际后果是：**此后每一轮 goal round 都以只读 planner 身份空转，直到 `maxGoalRounds`（默认 256）耗尽**，用户看到一张「完成」卡片加一堆 planner 纯文本。

**链路。**

1. `transition('done')` → `projection.ts:579-581`：`activeCard = null`、`running = false`，**但 `role` 仍是 `'planner'`、`plan` 仍保留**。
2. driver 在 idle 后 `followup` 一条 `source.kind === 'goal'` 的消息。
3. `atStepStart` 当时只对 `source.kind === 'user'` 做角色记录。`'goal'` 不是 → 不走 `pendingUserRole`，原样 `return decision`。**0 条 role record，0 次 steer。**
4. 该步以 `stepRole = 'planner'` 运行 → `roleDenial` 拒绝所有 bash / write。而 goal round 的提示词要求「Make concrete progress and verify the result」——planner 做不到。
5. 该步结束后 `turn-stopping`：guard 块被 `state.reason !== 'done'` 挡掉。无卡片、无转换。idle → driver 再推一轮 → 回到第 2 步。

**根因是两个独立假设叠在一起：**

- 假设「`done` 会重置角色」——不会，它只关卡片。
- 假设「goal round 会被当作一次新的 user turn」——当时不会。

**修法（0.6.0 最终版）。** 两处各一行，缺一不可：

- (a) `driverOwnsContinuation` 时 guard 块**直接 `return`**，不写 `done`。`reason` 停在 `review`，`activeCard` 保持打开。(a) 单独不够：goal round 进来仍是 zombie。
- (b) `atStepStart` 的判断加 `|| message.source.kind === 'goal'`，并把 `session/event` 里触发 `flushPendingUserRole` 的条件也加上 `'goal'`。goal round 走 `pendingUserRole { role: 'planner', reason: 'user' }` → 落 `user/message` 时 `plan: null`、`reviewRound: 0`、`sessionTodos` 清空 → 第 2 步起 first-pass 重新规划 → handoff 继续。

**时序：第 1 步仍是复审，第 2 步起才 first-pass。** `systemPrompt.assemble()`（`dsh-agent-loop` `agent.ts:300`）在 `agent/pre-step`（`agent.ts:302`）**之前**把 `section.text(context)` 一次性求值（`dsh-system-prompt` `index.ts:669`），之后 `refreshContext` 从不重算 sections。所以 `atStepStart` 里刚设好的 `pendingUserRole` 影响不到本步的系统提示：goal round 的第 1 步带着上一轮非空的 `plan` 与旧 `reviewRound`，按**复审**提示运行；`user/message` 落地、`flushPendingUserRole` 提交 `plan: null` 之后，第 2 步才翻成 first-pass。结果是对的（第 2 步自纠），措辞已按此对齐（`src/prompts.ts:84`、`src/index.ts:1275`）。

**代价（已知且接受）。** goal round 等价于用户插话：`resetActivity` 触发、`reviewRound` 归零。语义上可接受——goal round 本来就是新一轮。

**为什么会漏。** proof 的 A1 只断言到 `turn-stopping`，没有把 goal round 送进 `pre-step`。`source.kind = 'goal'` 完全可以用现有测试桩模拟，这不是「driver 不可测」的问题，是断言范围的问题。现在 `orchestrator.test.ts` 里 `goal round enters as a planner turn after the guard stood down` 这条用例专门覆盖这条链路，并按真实时序分别断言第 1 步（复审提示）与第 2 步（first-pass）。

**顺带一个 prompt 修正。** `src/prompts.ts` 原来在 armed 时写「a plain reply now would be dropped」。0.6.0 之前 guard 确实会丢弃它（steer 回 executor）；修好之后 plain reply 是「结束本轮，下一轮 goal round 的第 1 步仍以复审提示跑上一份计划，第 2 步起重新规划」。措辞已同步改掉，否则 planner 每轮都会被这句误导。
