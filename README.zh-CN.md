# @aiwayds/dsh-orchestrator

[![CI](https://github.com/fan56/dsh-orchestrator/actions/workflows/ci.yml/badge.svg)](https://github.com/fan56/dsh-orchestrator/actions/workflows/ci.yml) [![npm](https://img.shields.io/npm/v/@aiwayds/dsh-orchestrator)](https://www.npmjs.com/package/@aiwayds/dsh-orchestrator)

[English](README.md) | 简体中文

## 简介

agy 风格的 **planner → executor → review** 循环，跑在 DeepSeek Harness 上：强模型负责规划与评审，便宜模型负责干活。每份计划都要先过评审才放行，代价高的模型花时间想，代价低的模型花时间写。

## Demo

<video src="https://github.com/user-attachments/assets/704f211c-4f4d-440b-8011-40a039b63808" controls muted loop playsinline></video>

[观看演示视频](https://github.com/user-attachments/assets/704f211c-4f4d-440b-8011-40a039b63808)。

显式启用：在模型选择器中选 **Orchestrator**、运行 `/orchestrator on`，或在会话模型菜单中打开 **Enable Orchestrator**；取消勾选即回到之前选择的模型。

![Orchestrator 运行画面](docs/screenshots/orchestrator-3.png)

## 功能亮点

- **强模型规划，便宜模型执行。** planner 负责读、问、写计划；executor 负责所有写文件、跑命令、跑测试。
- **每份计划都过评审。** planner 拿结果对照计划检查，不合格就打回重做——默认最多打回 10 次，硬上限 20 次。
- **需求先问清。** 访谈类技能（grilling、domain modeling、wayfinder）让 planner 在动手前把「到底要什么」问明白。
- **「完成」要有证据。** 计划要求证据时，executor 必须留下证据文件并在报告里引用。
- **多套模型组合。** 可以存多组 planner/executor 搭配，用 `/orchestrator on <名>` 一键切换，不用来回改设置。
- **额度一眼可见。** 可选的 dock 芯片显示各用量窗口的剩余额度，并按最差的一档着色。
- **可选的决策层。** 一个快速、有界的决策模型（Jev 或 Gemini Decisions）可以分类用户这一轮的输入、在 planner 复核前预筛 executor 的报告、判断任务是否需要 session goal。默认全关：全部关闭时零出站调用，循环行为与之前完全一致。
- **按工作区覆盖配置。** 每个工作区可以单独覆盖模型路由和循环阈值，设置改完即存。

## 安装

```bash
dsh plugin --profile <web|desktop> add @aiwayds/dsh-orchestrator
```

安装完成后重启应用。

## 用法

三种方式任选其一开启：

- 在模型选择器中选 **Orchestrator**；
- 运行 `/orchestrator on`（或 `/orchestrator on <名>` 使用指定组合）；
- 在会话模型菜单中勾选 **Enable Orchestrator**——取消勾选即回到之前的模型。

一轮循环的样子：你提需求 → planner 出计划（需求不清楚时先向你提问）→ executor 按计划执行 → planner 评审结果 → 通过就交付，不通过就打回重做。

| 命令 | 作用 |
|---|---|
| `/orchestrator on [名]` | 在下一个可接受的步骤激活（回合进行中则排队）；选择具名组合 |
| `/orchestrator off` | 停用；不改动当前模型 |
| `/orchestrator status` | 当前角色、原因、执行步数、连续失败次数、当前 combo；配置了决策层时还会多一行 `decision:` |
| `/orchestrator config` | 打开配置向导 |

## 配置

![Orchestrator 配置页面](docs/screenshots/orchestrator-1.png)

三个入口，编辑的是同一份配置：

- **侧栏页面** — 左侧导航中的 **Orchestrator**。
- **Web / 桌面设置页** — **Plugins → Orchestrator → Configure**。
- **命令向导** — `/orchestrator config`（TUI 下同样可用）。用 `/orchestrator status` 查看当前状态。

设置页有两个 tab：**loop**（路由、组合、阈值、额度芯片）与 **decision**（可选的决策模型层）。

| 配置项 | 含义 | 默认值 |
|---|---|---|
| `planner`、`executor` | 两个角色用的模型：provider、model 与推理强度（默认组合） | 空（两者都要设） |
| `combos` | 额外的具名组合（`orchestrator-<名>`），各有一套 planner/executor 搭配 | `{}` |
| `enabled` | 总开关；关闭后插件不生效 | `false` |
| `executorStepCap` | 执行多少步后触发一次进度审查（`0` = 关闭，仅靠连续失败与主动汇报回切；建议 `0` 或 `50–100` 以保留缓存命中率） | `0` |
| `toolFailThreshold` | 连续工具失败多少次后交回 planner | `2` |
| `maxReviewRounds` | 每份计划最多打回多少次，之后 planner 必须给出结论（硬上限 20） | `10` |
| `workspaceScoped` | 是否启用按工作区覆盖配置 | `true` |
| `workspaces` | 以工作区绝对路径为键的覆盖项 | `{}` |
| `askStyle` | 需要用户拍板的决策类别：`''` = 未配置（首次询问一次并写入全局）、`none` = 全部由 agent 自行决策，其他值为 `、`/逗号分隔的类别列表；工作区留空表示继承全局 | 空 |
| `quotaEnabled` | 是否在 dock 显示额度芯片并允许用量查询 | `false` |
| `decisionEnabled` | 可选决策层的总开关；关闭 = 零决策调用 | `false` |
| `decisionClassify` | 用决策模型分类用户这一轮的输入 | `false` |
| `decisionReview` | 在 planner 复核前预筛 executor 的报告 | `false` |
| `decisionGoal` | 用决策模型判断任务是否需要 session goal | `false` |
| `decisionBackend` | 决策调用的后端：`native` 或 `go`（`zen` 保留、会被拒绝） | `native` |
| `decisionModel` | 钉死的模型 id；留空表示用后端自己的钉死默认值 | 空 |
| `decisionTimeoutMs` | 单次决策调用的总超时 | `3000` |
| `decisionReviewMode` | 审核结论的用法：`hint`（仅提示）或 `gate`（高置信度直接生效） | `hint` |
| `decisionReviewThreshold` | `gate` 模式下采纳结论所需的最低置信度 | `0.7` |

这九个 `decision*` 键是全局配置，没有按工作区覆盖。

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

**决策风格（`askStyle`）。** 哪些计划层决策需要用户拍板是一个配置项，按「工作区 → 全局」解析。两层都未配置时只询问一次（多选「技术问题 / 安全问题 / 需求变化」并可填自定义类别），并把答案写入**全局**层，之后会话不再询问。`none` 表示全部由 agent 自行决策；工作区值为 `''` 时继承全局。设置页 Loop tab 可编辑这两层。

**额度芯片。** 打开 `quotaEnabled` 后，dock 显示 opencode go / zai / minimax 各用量窗口的**剩余**百分比（例如 `5h 70% | W 9%`），并按最差的一档着色：剩余低于 10% 红色、10–20% 黄色、高于 20% 绿色。默认关闭；关闭时不读取密钥、不发起任何用量查询。

**切换组合。** 在配置页的**组合**区域管理组合，然后用会话模型菜单中 **Enable Orchestrator** 旁的选择器，或 `/orchestrator on <名>` 切换当前会话（不带参数则用默认组合）。切换即时生效，模型徽章显示 `Orchestrator · <名>`。细节见 [docs/internals.md](docs/internals.md)。

**决策层。** 可选的决策层在单独的 **decision** tab 里：一个总开关、每个调用点一个独立开关、后端与模型固定值、单次调用超时。它是 fail-open 的——缺 key、超时、HTTP 错误、或不可用的响应都归为「没有判断」，循环维持原有行为。后端与 gate 模式的细节见 [docs/internals.md](docs/internals.md)。

**决策埋点。** 决策层开启时，每次调用立刻往 `~/.dsh/orchestrator/decisions.jsonl` 追加一条 `decision` 事件（设置 `DSH_HOME` 时为 `$DSH_HOME/orchestrator/decisions.jsonl`）；等 planner 自己的结论出现后再追加一条 `compare` 事件，用 `eventId` 关联。事件只记录调用点、主标签、置信度、耗时、后端/模型与 id，**不记录消息原文**。decision tab 展示每个调用点的次数、p50/p95 延迟和一致率；`decisionLogRetentionDays`（1–30，默认 7）控制保留天数，启动时和每次写入前每天最多清理一次。`pnpm decision:report [--days N] [path]` 从文件打印同样的统计，便于离线分析。关闭决策层时完全不写文件。 多个 profile（web / desktop）共用同一文件时，清理在 rename 前比对文件未被其他进程改动，若改动则跳过本次。

## 说明

- planner 只规划和评审，不执行 shell 命令、不写文件；它可以写长期记忆。
- executor 不直接向你提问，问题由 planner 转达。
- 只有两个角色：planner 同时担任审查者；没有并行 executor。
- 每个 profile 都需要单独安装和配置。
- TUI 没有设置页，请用 `/orchestrator config`。
- 会话里有活跃 goal 时，续跑由宿主负责，不由本插件负责；详见 [docs/internals.md](docs/internals.md)。

## 更多

- [变更记录](docs/changelog-notes.md) — 最近几个版本改了什么。
- [技术细节](docs/internals.md) — 内置技能与注入、自动保存、快照恢复、组合命名、决策层、goal 轮次。
- [CI 与发布](docs/ci-release.md) — 构建与发布流水线怎么跑。

## 开发

```bash
pnpm install     # 按提交的 lockfile 安装依赖
pnpm build       # tsc → lib/
pnpm test        # build + node --test lib/test/
```

每次推送到 `master` 和每个 PR 都会跑 CI（构建、类型检查、测试、真实宿主启动冒烟）；推送 `v*` 标签会发布到 npm——见 [docs/ci-release.md](docs/ci-release.md)。
