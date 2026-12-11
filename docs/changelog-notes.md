# Changelog notes

Release notes that used to live in the README. For everything before 0.5.2, see the git history and the GitHub releases.

发布说明曾放在 README 里，现在搬到这里。0.5.2 之前的版本见 git 历史与 GitHub Releases。每个版本的中文原文紧跟在英文之后。

## What changed in 1.4.1

- **This is the first published build of the 1.4.x line.** 1.4.0 was never released to the registry: `npm publish --provenance` failed repeatedly against npm's transparency-log service incident (status "Delays in package publish with provenance", `TLOG_CREATE_ENTRY_ERROR 500`). 1.4.1 carries the same feature set and is the first 1.4.x version to reach npm.
- **Decision style is now configuration, not a one-time prompt.** `askStyle` resolves workspace → global; only when both are unset does the loop ask once (multi-select of Technical / Security / Scope changes plus free text) and persist the answer to the **global** layer, so later sessions never ask. `none` means "let the agent decide everything"; an empty workspace value inherits the global one. The Loop settings tab edits both layers with three fixed picks + custom text and an unset/inherit mode.
- **Live Planner cards mirror the streaming thinking text.** A live Planner card shows the host's latest reasoning row as a one-line, click-to-expand (≤12 lines) mirror; Executor and closed cards never show it. This is a DOM mirror — no wire or projection format change.
- **Card counters are hardened.** `sameView()` now compares the phase so a phase-only delta is not swallowed by the host's `Object.is` view push, and a live card guards on `activeCard.openSeq === data.seq` so a shared view after a handoff cannot display another phase's numbers. The originally reported "counter not moving" was a stale installed 1.2.0 client; see `docs/notes/card-counters-root-cause.md`.
- Regression tests added for askStyle parsing/resolution/persistence, the thinking mirror and the counter guards; `pnpm test` green.

## 1.4.1 变更（中文）

- **这是 1.4.x 线的首个已发布构建。** 1.4.0 从未发布到 registry：`npm publish --provenance` 因 npm 官方透明日志服务事故（"Delays in package publish with provenance"，`TLOG_CREATE_ENTRY_ERROR 500`）连续失败。1.4.1 功能与 1.4.0 相同，是第一个真正到达 npm 的 1.4.x 版本。
- **决策风格改为配置项，不再是每次首问。** `askStyle` 按「工作区 → 全局」解析；两层都未配置时才询问一次（多选「技术问题 / 安全问题 / 需求变化」并可填自定义），并把答案写入**全局**层，之后会话不再询问。`none` 表示全部由 agent 自行决策；工作区留空表示继承全局。设置页 Loop tab 可同时编辑两层，提供三个固定类别 + 自定义文本以及未配置/继承模式。
- **live Planner 卡片镜像流式思考文本。** live Planner 卡片把宿主最新的 reasoning 行镜像为单行、点击展开（最多 12 行）的一行；Executor 卡片与已关闭卡片不显示。这是 DOM 镜像，不改变 wire 或投影格式。
- **卡片计数器加固。** `sameView()` 现在比较 phase，避免只有 phase 变化的增量被宿主的 `Object.is` view 推送吞掉；live 卡片新增 `activeCard.openSeq === data.seq` 归属守卫，防止 handoff 后共享的 view 显示其它阶段的数字。最初报告的「计数器不动」根因是装了旧的 1.2.0 客户端，见 `docs/notes/card-counters-root-cause.md`。
- 新增 askStyle 解析/解析优先级/持久化、思考镜像与计数器守卫的回归用例；`pnpm test` 全绿。

## What changed in 1.3.0

- **Cards now have copy and branch actions (#10).** The foot of every Planner / Executor phase card and the Final reply card carries two buttons that match the card's styling. **Copy** writes that card's prose as Markdown — the answer body or internal report / review replies for phase cards, the final summary for the Final card — and briefly shows "Copied"; usage, time, model and the action row itself are never included. **Branch to new session** calls the host's fork at the record that closed the card (the done record for the Final card) and switches to the new session; on a still-running phase the button is shown but disabled, because the cut point does not exist yet. Cards with no prose disable copy instead of flashing a false failure.
- Client-only change: `src/` production code, projection `stateVersion` (11) and the session log format are unchanged. Six regression tests cover copy text, clipboard, both actions, the three close-path cut points and both disabled states.

## 1.3.0 变更（中文）

- **卡片新增复制与「新会话分支」操作（#10）。** Planner / Executor 阶段卡与最终回复卡底部新增两个与卡片风格一致的按钮。**复制**把该卡正文以 Markdown 写入剪贴板——阶段卡是回答正文 / 内部执行报告 / 复核回复，最终卡是最终总结——成功后短暂显示「已复制」；用量、时间、模型名与操作栏本身都不会被复制。**新会话分支**以关闭这张卡的那条记录为切点调用宿主 fork（最终卡用 done 记录），并切换到新会话；阶段尚未结束时按钮显示但禁用，因为切点还不存在。没有正文的卡片会禁用复制按钮，不再误闪「复制失败」。
- 纯客户端改动：`src/` 生产源码、投影 `stateVersion`（11）与会话日志格式均未变；新增 6 条回归用例覆盖复制文本、剪贴板、两个操作、三条关闭路径切点与两个禁用态。

## What changed in 1.2.1

- **The live phase card now shows activity while it runs.** A live card reads the current phase counters straight from the wired projection (`liveView.phase`, folded on every tool/call and assistant/message) instead of waiting for the closed snapshot. Two coloured counters — thinking blocks and tool calls — are rendered with a light-sweep animation and jump once when their number changes; a closed card keeps the quiet metrics row and stops the animation. Previously `phase = closed ? phaseOf(data) : null`, so a long planner turn showed no counter at all and looked frozen.
- **The latest LLM reply preview is clamped to two lines** (`-webkit-line-clamp: 2`) instead of one dotted line; clicking still expands the full reply unchanged.
- **Closed phase cards get a soft role tint**: Planner pale blue, Executor pale green, no longer grey. Only `[data-closed="1"]` cards are affected — live and final cards are unchanged.
- The new animations honour `prefers-reduced-motion`.
- Client-only fix: `src/` production code is unchanged and projection `stateVersion` stays 11. Regression tests added in `src/test/client.test.ts` and `src/test/projection.test.ts`; sample animations and a standalone preview page under `docs/research/`.

## 1.2.1 变更（中文）

- **live 阶段卡片在运行期间显示活动计数。** live 卡片直接从 wire 投影（`liveView.phase`，随每次 tool/call 与 assistant/message 折叠更新）读取当前计数，不再等关闭后的快照：思考块与命令两个彩色计数带流光扫描条，数字变化时跳一下；关闭后回到静态指标行，动画停止。此前 `phase = closed ? phaseOf(data) : null`，planner 长时间规划时卡片没有任何计数更新，看起来像卡死。
- **最新 LLM 回复预览由单行省略改为两行截断**（`-webkit-line-clamp: 2`）；点击展开全文不变。
- **结束态阶段卡片按角色浅色底**：Planner 淡蓝、Executor 淡绿，不再灰色；只命中 `[data-closed="1"]`，live 与 final 卡片不受影响。
- 新动画遵守 `prefers-reduced-motion`。
- 纯客户端修复：`src/` 生产源码零改动，投影 `stateVersion` 仍为 11；`src/test/client.test.ts` 与 `src/test/projection.test.ts` 新增回归用例，样张与独立预览页放在 `docs/research/`。

## What changed in 1.2.0

- **Slash gesture runs a user-only skill directly in the executor.** On a planner first pass, `/<user-only-skill>` now skips slow planning: the plugin commits a compliant minimal plan (single step, `Proof: none`) that carries the injected skill body, then hands off to the executor through the ordinary handoff path. The host-injected `<skill_content>` stays in the step so the executor follows the skill; later review rounds still go through the planner. No decision-style first question is asked on this explicit shortcut.
- **A user Stop now resumes cleanly.** Only a `turn/end` aborted with reason `kind: 'user'` arms a one-shot marker. The next non-user-driven step (goal round / steering / any injected driver) restores the frozen role and plan and replays a resume notice; a real new user message takes priority and discards it, `off()` clears it, non-user aborts arm nothing, and resuming never bumps `reviewRound`.
- **Ask waits are visible on the Planner phase card.** A new `plugin:dsh-orchestrator/ask` record folds all three ask sources — the planner's `ask_user_question` tool, the decision-style first question and the goal-confirmation panel — into `activeCard.asks` by call id, idempotently. The card shows a wait line while a question is pending and keeps the card and step metrics through consecutive steps. Projection `stateVersion` goes 10 → 11.
- Seven named regression tests in `src/test/scenarios.test.ts`; `pnpm check && pnpm test` green; no blocker from review.

## 1.2.0 变更（中文）

- **斜杠手势让 user-only 技能直达 executor。** planner 首过遇到 `/<user-only-skill>` 时跳过慢规划：插件提交一份合规的极简 plan（单步、`Proof: none`）并带上注入的技能正文，再经既有 handoff 路径交给 executor；宿主注入的 `<skill_content>` 保留在本轮里，executor 按技能执行；后续复核轮仍走 planner。这个显式直达不弹 decision-style 首问。
- **用户 Stop 后能干净恢复。** 只有 `turn/end` 且 aborted 原因为 `kind: 'user'` 时才打一次性恢复标记；下一次非用户驱动的 step（goal round / steering / 注入的驱动）恢复冻结的 role+plan 并补发 resume notice；真实新 user 消息优先并作废标记，`off()` 清掉标记，非 user abort 不产生标记，恢复不递增 `reviewRound`。
- **ask 等待期进入 Planner 阶段卡片。** 新增 `plugin:dsh-orchestrator/ask` record，按 callId 幂等地把三路来源——planner 的 `ask_user_question` 工具、decision-style 首问面板、goal 确认面板——折叠进 `activeCard.asks`；问题 pending 时卡片显示等待行，连续 step 期间卡片与步数指标不丢。投影 `stateVersion` 10 → 11。
- `src/test/scenarios.test.ts` 新增 7 条命名回归用例；`pnpm check && pnpm test` 全绿；复审无 blocker。

## What changed in 0.7.1

- **The dock chip, phase cards and final card now show the model's display name.** Instead of the raw id (`glm-5.3-flash`), each label uses the display name from the model catalog (`GLM-5.3-Flash`) when the current model resolves there; the ` · effort` suffix is kept exactly as before. When the catalog has no entry — or has not loaded yet — the raw id is shown, so the label never goes blank. The mouse tooltip (`title`) now shows `provider/model` (e.g. `zai/glm-5.3-flash`) instead of repeating the id twice in the body.
- **README rewritten for users.** The internals, changelog and CI/release notes moved to `docs/`, leaving the README focused on installing, configuring and using the plugin.

## 0.7.1 变更（中文）

- **dock 芯片、阶段卡与完成卡改为显示模型名。** 不再显示裸 id（`glm-5.3-flash`）：当前模型在 catalog 中有条目时显示其显示名（如 `GLM-5.3-Flash`），` · effort` 后缀原样保留；catalog 没有该条目或尚未加载时回退到裸 id，标签不会空白。鼠标悬停的 `title` 现在显示 `provider/model`（如 `zai/glm-5.3-flash`），不再在正文里重复两遍 id。
- **README 面向用户重写。** 内部原理、变更日志与 CI/发布说明搬到 `docs/`，README 只讲安装、配置与使用。

## What changed in 0.7.0

- **A decision layer (optional, off by default).** Three call sites can ask a *decision model* — Jev or Gemini Decisions — for a fast, bounded judgement: classify the incoming user turn, pre-screen the executor's report before the planner reviews it, and suggest whether a task needs a session goal. Each site has its own switch; with all of them off the plugin makes zero outbound calls and behaves exactly as 0.6.0 did.
- **Two backends, pinned models.** `native` talks to TypeSafe directly (`jev-1.13.0`); `go` goes through the OpenCode Go gateway (`jev-1.14`, or `gemini-decision-1`). Model ids are pinned version strings, never aliases. `decisionModel: ''` means the backend's own default.
- **Fail-open by construction.** A missing key, a timeout, an HTTP error, or a response the strict validator rejects all resolve to "no judgement"; the loop keeps its pre-0.7.0 behaviour. The layer never throws into a turn.
- **`gate` mode is opt-in and bounded.** In `hint` mode a review verdict is advisory text in the planner's prompt. In `gate` mode a confident `accept` closes the review round directly — except while an armed goal is active, where the host's `goal-round-driver` owns continuation and the verdict degrades back to a hint.
- **A Decision tab** on the settings page (loop / decision) edits all nine `decision*` keys; they are global (no per-workspace override). `/orchestrator status` gains a `decision:` line with the resolved backend, model, switch states and per-session call counters.

## 0.7.0 变更（中文）

- **决策层（可选，默认关）。** 三个调用点可以问一个*决策模型*（Jev 或 Gemini Decisions）要一个快速、有界的判断：分类用户这一轮的输入、在 planner 复核前预筛 executor 的报告、建议这个任务是否需要 session goal。每个调用点独立开关；全关时插件零出站调用，行为与 0.6.0 完全一致。
- **两个后端，钉死版本。** `native` 直连 TypeSafe（`jev-1.13.0`）；`go` 走 OpenCode Go 网关（`jev-1.14`，或 `gemini-decision-1`）。模型 id 是钉死的版本号，永不用别名。`decisionModel: ''` 表示用后端自己的默认。
- **构造上就是 fail-open。** 缺 key、超时、HTTP 错误、或严格校验器拒绝的响应，全都归为「没有判断」，循环维持 0.7.0 之前的行为。决策层绝不向一轮对话里抛错。
- **`gate` 模式是有意开启且有边界的。** `hint` 模式下审查结论只是 planner 提示词里的一段建议文字。`gate` 模式下高置信度的 `accept` 直接结束复核轮——但在 armed goal 活跃时除外，那时续跑权归宿主的 `goal-round-driver`，结论降级回提示。
- **设置页新增 Decision tab**（loop / decision），编辑全部 9 个 `decision*` 键；它们是全局配置（没有 per-workspace 覆盖）。`/orchestrator status` 多一行 `decision:`，显示生效的后端、模型、各开关状态与调用计数。

## What changed in 0.6.0

- **Exactly one owner continues the loop.** When the session has an active goal, this plugin's silent-stop guard now stands down: the host's `goal-round-driver` continues on `agent/status → idle` with `agent.followup()`, and steering the same round here too drove it twice. Without a goal — or with it paused / blocked / complete, or active but `disarm()`ed — the guard keeps its 0.5.2 job. `disarm()` is not rare: the driver drops activation on any `agent/error` (including every LLM provider error or rate limit), on a `max-tokens` turn end, on an abort before the round is admitted, and when the driver unloads. In those cases only `update_goal resume` re-arms it, and until then the guard is the one keeping the loop alive. Evidence: `docs/notes/goal-driver-handoff.md`.
- **Send-backs default to 10, capped at 20.** `maxReviewRounds` goes 5 → 10 and its bounds 1..10 → 1..20; `/orchestrator config` offers `1 / 5 / 10 / 20` with 10 marked default. The separate "questions written into the reply body" guard is unchanged — it still sends back once per round.

## 0.6.0 变更（中文）

- **续跑只由一个角色负责。** 会话有活跃 goal 时，本插件自己的静默停止 guard 让位：dsh 的 `goal-round-driver` 在 agent 空闲时用 `agent.followup()` 接管续跑，本插件再用 `agent.steer()` 推同一轮就是重复推动。没有 goal、或 goal 处于 paused / blocked / complete、或 goal 虽是 active 但已被 `disarm()` 时，guard 照旧顶住。`disarm()` 并不罕见：driver 在任何 `agent/error`（含每一次 LLM 报错或限流）、`max-tokens` 收尾、goal round 尚未入场就被 abort、以及 driver 卸载时都会撤销授权。这种情况下只有 `update_goal resume` 能重新武装，在那之前是 guard 在维持循环。依据见 `docs/notes/goal-driver-handoff.md`。
- **打回轮次默认 10、硬上限 20。** `maxReviewRounds` 默认值 5 → 10，上下限 1..10 → 1..20；`/orchestrator config` 的向导选项为 `1 / 5 / 10 / 20`，10 标为默认。这一点不改变「提问写正文」那条 guard——它仍然每轮只打回一次。

## What changed in 0.5.2

- **A silent stop no longer ends the loop.** In a review round, a reply with no tool call is the loop's only "end of round" signal, so a planner that concluded "review passed, continue" used to close the round with the plan unfinished. The loop now resumes the executor **once** when the reply states neither a delivery nor a completed plan, with the planner prompted to hand back rather than stop silently.
- **Questions must go through `ask_user_question`.** Questions written into the reply body (`❓ **Q1** …`) are detected and the planner is sent back once to re-ask them through the tool. The bundled skills say so explicitly instead of only describing a prose format.
- **Session goal.** The planner can `get_goal` / `create_goal` / `update_goal`; the executor cannot. When the task spans several handoffs the planner agrees the objective and its observable done condition with the user through `ask_user_question`, then creates the goal. While a goal is active the round cannot be closed — it must be marked complete first.
- **The bundled skills are invisible.** They are no longer registered as runtime skills, so they do not appear in `/skill` or in any picker. See [internals.md](internals.md).

## 0.5.2 变更（中文）

- **纯文本收尾不再终结循环。** review 轮里「没有工具调用的回复」是循环唯一的「本轮结束」信号，所以 planner 一旦判断「审查通过，继续」就收尾，计划会带着未完成的工作被关掉。现在只要回复既没有交付语义、计划也没全部完成，循环就会**续跑一次** executor，并提示 planner 该 handoff 而不是静默停止。
- **提问必须走 `ask_user_question`。** 正文里的 `❓ **Q1** …` 会被检测到，planner 被打回一次、要求改用工具重新提问。包内技能也明确写了这条，不再只描述一种正文格式。
- **session goal。** planner 可 `get_goal` / `create_goal` / `update_goal`，executor 不可。任务跨多次 handoff 时，planner 先用 `ask_user_question` 与用户确认目标与可观测的完成条件，再创建 goal。goal 处于 active 时不能收尾，必须先标记 complete。
- **内置技能对用户不可见。** 不再注册为 runtime skills，因此不出现在 `/skill` 或任何选择器中。详见 [internals.md](internals.md)。
