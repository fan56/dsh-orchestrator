# 配置与命令

全部配置项、YAML 写法、可选的决策层与埋点、注意事项与开发说明。快速上手见 [README](../README.zh-CN.md)。

## 命令一览

| 命令 | 作用 |
|---|---|
| `/orchestrator on [名]` | 在下一个可接受的步骤激活（回合进行中则排队）；选择具名组合 |
| `/orchestrator off` | 停用；有 restore 快照时恢复激活前的真实模型，旧会话没有快照时可能保持虚拟路由，需要手动选模型（回合进行中则排队） |
| `/orchestrator status` | Orchestrator 活动时输出角色、原因、复核轮次（仅在已有 plan 时）、执行步数、连续失败次数、当前 combo 和 `decision:` 行；关闭时只输出 `Orchestrator is off.` |
| `/orchestrator config` | 打开配置向导（使用宿主的提问面板；界面没有提问面板时会报错并提示去 Settings → Plugins → dsh-orchestrator 设置） |

## 配置

配置页有三个入口，编辑的是同一份配置：

- **侧栏页面** — 左侧导航中的 **Orchestrator**。
- **Web / 桌面设置页** — **Plugins → Orchestrator → Configure**。
- **命令向导** — `/orchestrator config`。用 `/orchestrator status` 查看当前状态。

设置页打开时会访问 npm registry 做版本检查。

设置页有四个 tab：

- **模型（Models）** — `enabled` 开关、组合（默认组合与具名组合），以及当前选中组合的 planner / executor 路由。
- **循环（Loop）** — 循环阈值（`executorStepCap`、`toolFailThreshold`、`maxReviewRounds`）与并行执行（`parallelEnabled`、`maxParallelTasks`、`taskTimeoutMs`、`parallelFailurePolicy`）。
- **决策层（Decision）** — 可选的决策层：总开关、各调用点开关、后端/模型、超时、日志保留天数、复核模式/阈值，以及只读的埋点统计表。
- **工具与偏好（Tools & prefs）** — 额度芯片开关（`quotaEnabled`）、决策风格（`askStyle`）与 Planner 额外工具（`plannerExtraTools`）。

tab 栏上方常驻一条作用域栏，用于在全局与工作区之间切换（`workspaceScoped`）。

| 配置项 | 含义 | 默认值 |
|---|---|---|
| `planner`、`executor` | 两个角色用的模型：provider、model 与推理强度（默认组合） | 空（两者都要设） |
| `combos` | 额外的具名组合（`orchestrator-<名>`），各有一套 planner/executor 搭配 | `{}` |
| `enabled` | 总开关；关闭后插件不生效 | `false` |
| `executorStepCap` | 执行多少步后触发一次进度审查（`0` = 关闭；界面范围 `0–500`；建议 `0` 或 `50–100` 以保留缓存命中率） | `0` |
| `toolFailThreshold` | 连续工具失败多少次后交回 planner（界面范围 `1–20`） | `2` |
| `maxReviewRounds` | 每份计划最多打回多少次，之后 planner 必须给出结论（界面范围 `1–20`，硬上限 20） | `10` |
| `workspaceScoped` | 是否启用按工作区覆盖配置 | `true` |
| `workspaces` | 以工作区绝对路径为键的覆盖项 | `{}` |
| `plannerSkills` | 为 planner 预加载的技能名，仅在会话可见面里没有该技能时注入（包含 `disable-model-invocation: true` 的用户专用技能）；仅支持配置/YAML，设置页没有对应控件 | `[]` |
| `plannerExtraTools` | 在内置白名单之外额外放行给 planner 的工具名（大小写敏感、精确匹配；工作区覆盖为替换全局列表，显式 `[]` 表示清空） | `[]` |
| `quotaEnabled` | 是否在 dock 显示额度芯片并允许用量查询（仅全局） | `false` |
| `timelineAutoOpenSidebar` | 使用 Orchestrator 时，首次创建 Timeline 任务树是否自动弹出右侧栏（仅宽屏、仅全局；不影响未使用 Orchestrator 的会话） | `false` |
| `decisionEnabled` | 可选决策层的总开关；关闭 = 零决策调用 | `false` |
| `decisionClassify` | 用决策模型分类用户这一轮的输入 | `false` |
| `decisionReview` | 在 planner 复核前预筛 executor 的报告 | `false` |
| `decisionGoal` | 用决策模型判断任务是否需要 session goal | `false` |
| `decisionBackend` | 决策调用的后端：`native` 或 `go`（`zen` 保留、会被拒绝） | `native` |
| `decisionModel` | 钉死的模型 id：`''` 表示用后端自己的钉死默认值，或取 `jev-1.13.0`、`jev-1.14`、`gemini-decision-1`（`gemini-decision-1` 需要 `go` 后端） | 空 |
| `decisionTimeoutMs` | 单次决策调用的总超时（界面范围 `100–60000`） | `3000` |
| `decisionReviewMode` | 审核结论的用法：`hint`（仅提示）或 `gate`（高置信度直接生效） | `hint` |
| `decisionReviewThreshold` | `gate` 模式下采纳结论所需的最低置信度（`0–1`） | `0.7` |
| `decisionLogRetentionDays` | 本地决策埋点保留天数（`1–30`） | `7` |
| `askStyle` | 需要用户拍板的决策类别：`''` = 未配置（首次询问一次并写入全局）、`none` = 全部由 agent 自行决策，其他值为 `、`/逗号分隔的类别列表；工作区留空表示继承全局 | 空 |
| `parallelEnabled` | 并行 DAG 规划与子代理并发的总开关 | `true` |
| `maxParallelTasks` | 每份计划最多并发多少个 executor 子代理（`1–8`） | `3` |
| `taskTimeoutMs` | 单个任务超时（毫秒）：`0` = 不限时，或 `30000–3600000`（超时先发消息通知平滑停止，5 分钟未结束再强制停止） | `1200000` |
| `parallelFailurePolicy` | 并行任务中某个兄弟任务失败时的处理：`continue` 或 `fail-fast` | `continue` |

十个 `decision*` 键（含 `decisionLogRetentionDays`）都是全局配置，没有按工作区覆盖。`quotaEnabled`、`timelineAutoOpenSidebar` 与 `plannerSkills` 同样是全局配置，不在工作区覆盖的结构里。

同一份配置的 YAML 写法（profile 的 `cordis.patch.yml`）：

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

工作区覆盖只改其中列出的键，其余继承全局值。设置页里的改动随改随存，没有「保存」按钮。

**决策风格（`askStyle`）。** 哪些计划层决策需要用户拍板是一个配置项，按「工作区 → 全局」解析。两层都未配置时只询问一次（多选「技术问题 / 安全问题 / 需求变化」并可填自定义类别），并把答案写入**全局**层，之后会话不再询问。`none` 表示全部由 agent 自行决策；工作区值为 `''` 时继承全局。**工具与偏好** tab 可编辑这两层。

**额外 planner 工具（`plannerExtraTools`）。** planner 默认只有固定的内置只读白名单；`plannerExtraTools` 在白名单之外追加精确的工具名。系统提示词保持逐字节不变，当前生效列表通过 `<orchestrator-state>` 通知注入，从而保留提示词缓存，修改后热更新即时生效。工具名大小写敏感、精确匹配（不支持通配符）；设置页接受逗号、空格或换行分隔，YAML 中为字符串数组。工作区覆盖是**替换**而非追加全局列表，显式 `[]` 表示该工作区清空全局额外工具。内置安全护栏优先：已由逐调用检查保护的工具（如 `working_directory`、`topic_observe`、`topic_save`）不会因为加入此列表而被绕过。**安全提醒：** 只应添加只读或上下文管理类工具，请勿添加执行命令、写文件或调度子代理类工具。`billion-context` 场景的典型配置为 `compress, decompress, search_context, acp_status`。**工具与偏好** tab 可编辑两层，并对高风险工具展示非阻塞警告；配置快照包含该键，旧版快照缺省时按默认 `[]` 恢复。输入时会按宿主实时工具注册表给出补全候选，并标记当前打开的会话中「近期调用过」的工具；实时清单不可用（如 PTC 模式）时候选回落内置名单。

**额度芯片。** 打开 `quotaEnabled` 后，dock 显示 opencode go / zai / minimax 各用量窗口的**剩余**百分比（例如 `5h 70% | W 9%`），并按最差的一档着色：剩余低于 10% 红色、10–20% 黄色、高于 20% 绿色。默认关闭；关闭时不读取密钥、不发起任何用量查询。该开关仅全局可改，工作区作用域下禁用。

**切换组合。** 在**模型（Models）** tab 的**组合（Combinations）**区域管理组合，然后用会话模型菜单中 **Enable Orchestrator** 旁的选择器，或 `/orchestrator on <名>` 切换当前会话（不带参数则用默认组合）。具名组合只在全局作用域编辑。切换即时生效，模型徽章显示 `Orchestrator · <名>`。细节见 [internals.md](internals.md)。

**并行执行。** 打开 `parallelEnabled`（默认开启）后，planner 可以在交接时附带任务的依赖关系图，executor 通过 `orchestrator_run_tasks` 借助宿主的子代理服务把互不依赖的任务交给子代理并发执行。`maxParallelTasks` 限制并发数（1–8，默认 3），`taskTimeoutMs` 设单任务超时（0 = 不限时，或 30000–3600000，默认 1200000 / 20 分钟；超时后先发消息通知子代理平滑停止，5 分钟未结束再强制停止，并保留可继续会话与已产生内容），`parallelFailurePolicy` 决定兄弟任务失败时的处理：`continue` 让无关的兄弟任务跑完，`fail-fast` 立即取消在跑的兄弟任务。关闭 `parallelEnabled` 时全部串行执行，并行工具会拒绝运行；宿主没有提供子代理服务时也会退回串行步骤。这些设置位于**循环（Loop）** tab。

**决策层。** 可选的决策层在单独的**决策层（Decision）** tab 里：一个总开关、每个调用点一个独立开关、后端与模型固定值、单次调用超时、日志保留天数、复核模式/阈值，以及只读的埋点统计表。所有决策键都是全局的，因此选中工作区作用域时整个 tab 禁用。它是 fail-open 的——缺 key、超时、HTTP 错误、或不可用的响应都归为「没有判断」，循环维持原有行为。后端与 gate 模式的细节见 [internals.md](internals.md)。

**决策埋点。** 决策层开启时，每次调用尝试（成功或失败）立刻往 `~/.dsh/orchestrator/decisions.jsonl` 追加一条 `decision` 事件（设置 `DSH_HOME` 时为 `$DSH_HOME/orchestrator/decisions.jsonl`）；等 planner 自己的结论出现后再追加一条 `compare` 事件，用 `eventId` 关联。事件**不包含消息原文**。**决策层** tab 展示每个调用点的次数、p50/p95 延迟和一致率；`decisionLogRetentionDays`（1–30，默认 7）控制保留天数，启动时和每次写入前每天最多清理一次。`pnpm decision:report [--days N] [path]` 从文件打印同样的统计，便于离线分析。总开关关闭时不再追加新的 `decision` / `compare` 事件，但启动时仍会执行一次保留期清理，可能清理旧事件。多个 profile（web / desktop）共用同一文件只是 best-effort（尽力而为）：清理在 rename 前会比对文件是否被其他进程改动，若改动则跳过本次；但读取与 rename 之间没有锁，另一个 profile 恰好在这段时间追加的事件可能被覆盖丢失。彻底解决需要改代码（跨进程锁，或每个 profile 使用独立日志）。

## 说明

- planner 只规划和评审，不执行 shell 命令、不写文件（内置白名单只有只读工具与长期记忆；只有通过 `plannerExtraTools` 手动追加的工具名才会额外放行）。
- executor 不直接向你提问，问题由 planner 转达。
- 只有两个角色：planner 同时担任审查者。打开 `parallelEnabled`（默认开启）时，executor 可以把计划中互不依赖的任务交给并行子代理；关闭后全部串行执行（见上文**并行执行**）。
- 每个 profile 都需要单独安装和配置。
- TUI 没有设置页，请用 `/orchestrator config`。
- 只有 active + armed 的 goal 交给宿主的 `goal-round-driver` 续跑；active + disarmed 的 goal 由本插件的 guard 继续；goal 处于 paused / blocked / complete 或会话没有 goal 时，按普通计划的规则收尾或继续。详见 [internals.md](internals.md)。

## 开发

```bash
pnpm install     # 按提交的 lockfile 安装依赖
pnpm build       # 生成内置技能，再 tsc → lib/
pnpm test        # build + node --test "lib/test/*.test.js"
```

每次推送到 `master` 和每个 PR 都会跑 CI（构建、类型检查、测试、真实宿主启动冒烟与真实 Web UI 冒烟）；推送 `v*` 标签会发布到 npm——见 [ci-release.md](ci-release.md)。

## 更多文档

- [变更记录](changelog-notes.md) — 最近几个版本改了什么。
- [技术细节](internals.md) — 内置技能与注入、自动保存、快照恢复、组合命名、决策层、goal 轮次。
- [CI 与发布](ci-release.md) — 构建与发布流水线怎么跑。
