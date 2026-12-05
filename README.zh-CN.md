# @aiwayds/dsh-orchestrator

[![CI](https://github.com/fan56/dsh-orchestrator/actions/workflows/ci.yml/badge.svg)](https://github.com/fan56/dsh-orchestrator/actions/workflows/ci.yml) [![npm](https://img.shields.io/npm/v/@aiwayds/dsh-orchestrator)](https://www.npmjs.com/package/@aiwayds/dsh-orchestrator)

[English](README.md) | 简体中文

## Demo

<video src="https://github.com/user-attachments/assets/704f211c-4f4d-440b-8011-40a039b63808" controls muted loop playsinline></video>

agy 风格的 **planner → executor → review** 循环：强模型负责规划与审查，低成本模型负责执行。[观看演示视频](https://github.com/user-attachments/assets/704f211c-4f4d-440b-8011-40a039b63808)。

显式启用：在模型选择器中选 **Orchestrator**、运行 `/orchestrator on`，或在会话模型菜单中打开 **Enable Orchestrator**；取消勾选即回到之前选择的模型。

![Orchestrator 运行画面](docs/screenshots/orchestrator-3.png)

## Install（安装）

```bash
dsh plugin --profile <web|desktop> add @aiwayds/dsh-orchestrator
```

安装完成后重启应用。

## Configure（配置）

![Orchestrator 配置页面](docs/screenshots/orchestrator-1.png)

三个入口，编辑的是同一份配置：

- **侧栏页面** — 左侧导航中的 **Orchestrator**。
- **Web / 桌面设置页** — **Plugins → Orchestrator → Configure**。
- **命令向导** — `/orchestrator config`（TUI 下同样可用）。用 `/orchestrator status` 查看当前状态。

| 配置项 | 含义 | 默认值 |
|---|---|---|
| `planner`、`executor` | 两个角色的 provider、model 和推理强度 —— 默认组合 | 空（需设置两者） |
| `combos` | 额外的具名组合（`orchestrator-<名>`），各有一套 `planner` / `executor` 路由；启用开关与循环阈值为全局共用 | `{}` |
| `enabled` | 总开关；关闭后插件不生效 | `false` |
| `executorStepCap` | 执行多少步后触发一次进度审查 | `30` |
| `toolFailThreshold` | 连续工具失败多少次后交回 planner | `2` |
| `maxReviewRounds` | 每份计划最多打回多少次，之后 planner 必须给出结论（硬上限 20） | `10` |
| `workspaceScoped` | 是否启用按工作区覆盖配置 | `true` |
| `workspaces` | 以工作区绝对路径为键的覆盖项 | `{}` |
| `quotaEnabled` | 是否在 dock 显示额度芯片并允许用量查询 | `false` |

等价 YAML（profile 的 `cordis.patch.yml`）：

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
    maxReviewRounds: 10
    workspaceScoped: true
    workspaces:
      /Users/you/work/project-a:
        executor: { model: glm-5.3-flash }
        executorStepCap: 5
      /Users/you/work/project-b:
        planner: { effort: max }
```

`workspaceScoped` 开启时，当前工作区的配置会覆盖全局值；只覆盖其中列出的键，其余继承全局值。关闭后所有工作区只用全局值（已保存的覆盖项仍保留在文件中，但被忽略）。工作区覆盖只作用于默认组合，不影响具名组合。planner 与 executor 的 provider + model + effort 完全相同就没有可编排的差异——循环不会激活。

**自动保存。** 设置页里的每次改动立即写入（数字输入框防抖 400ms），没有「保存」按钮。无效数字就地标记错误且不写入。写入被拒时页面保留改动并提供「重试」。

**本地快照与恢复。** 模型相关配置（路由、组合、阈值、工作区覆盖、`plannerSkills`）会同步镜像到当前 profile 目录下的 `dsh-orchestrator.config.json`（`~/.dsh/profiles/<profile>/`）。卸载并重新安装插件后，下次启动**仅在配置完全未设置**（两个路由都为空且无具名组合）时从快照恢复——已有配置绝不会被覆盖。行为开关（`enabled`、`quotaEnabled`）不进快照，全新安装走各自默认值。

### 额度芯片

打开 `quotaEnabled` 后，dock 会显示 opencode go / zai / minimax 各用量窗口的**剩余**百分比（例如 `5h 70% | W 9%`）。芯片取所有窗口中最差的一档着色：剩余**低于 10%** 红色、**10–20%** 黄色、**高于 20%** 绿色。开关关闭时不读取密钥、不发起任何用量查询。**默认关闭**。

### 切换组合

配置页的**组合**区域用于管理组合配置（新建/删除 tab、编辑各具名 tab 的路由，改动自动保存）。要切换**当前会话**使用的组合，请用会话模型菜单中 **Enable Orchestrator** 旁的组合选择器，或运行 `/orchestrator on [名]`（如 `/orchestrator on glm`；不带参数则选默认组合）。切换即时生效，模型徽章显示 `Orchestrator · <名>`；`/orchestrator status` 显示当前的 `combo`。

第一个组合固定为 `orchestrator`（顶层 `planner` / `executor` 路由），不可删除。其余组合以虚拟模型 `orchestrator-<名>` 暴露：`<名>` 由小写字母、数字和连字符组成（不超过 32 字符），大小写敏感。启用开关与循环阈值为全局共用。

## Commands（命令）

| 命令 | 作用 |
|---|---|
| `/orchestrator on [名]` | 在下一个可接受的步骤激活（回合进行中则排队）；选择具名组合 |
| `/orchestrator off` | 停用；不改动当前模型 |
| `/orchestrator status` | 当前角色、原因、执行步数、连续失败次数、当前 combo |
| `/orchestrator config` | 打开配置向导 |

## Bundled skills（内置技能）

插件内置了来自 [mattpocock/skills](https://github.com/mattpocock/skills) 的八个技能（commit `58af1d77`；每个 vendored `SKILL.md` 顶部带来源 commit 注释）。它们**不注册**进 skills 服务：这是循环自己的材料，直接从包内读取，在需要的步骤注入。因此它们不会出现在你的 `/skill` 列表或任何客户端技能选择器里；`~/.agents/skills` 里的同名副本也不会被循环采用。你手动加载自己的 `grilling` 副本仍然生效——循环用的那份属于循环。

| 技能 | 用途 |
|---|---|
| `grill-me`、`grill-with-docs` | 需求访谈入口（后者还会写 ADR 和术语表） |
| `grilling`、`domain-modeling` | 入口与 `wayfinder` 依赖的访谈与建模纪律 |
| `wayfinder` | 把大型工作拆解成 tracker 上的决策工单 |
| `research`、`prototype` | `wayfinder` 的工单类型（背景调研、一次性原型） |
| `proof-it-works` | 证据门：在 `$DSH_PROOF_HOME`（默认 `~/.dsh/proof/<repo>/`）下留出证据文件才算 "done" |

注入规则：

- **planner 首轮**（尚无任何 plan 时）预载审计集：`grill-me`、`grill-with-docs`、`grilling`、`domain-modeling`、`wayfinder`。
- 当 plan 声明 `## Proof: required` 时，**executor** 每一步注入 `proof-it-works`，**planner** 每轮复核再次拿到它，用于检查报告是否引用了证据文件。
- `research` 和 `prototype` **永不**注入：两者都要求派生后台 agent，而 planner 不能派。`wayfinder` 里对它们的引用只作说明保留。
- 通过 `plannerSkills` 配置或按名称提及的**用户**技能仍经 skills 服务注入。名字与内置重名时，解析到**包内**副本。

## 0.7.0 变更

- **决策层（可选，默认关）。** 三个调用点可以问一个*决策模型*（Jev 或 Gemini Decisions）要一个快速、有界的判断：分类用户这一轮的输入、在 planner 复核前预筛 executor 的报告、建议这个任务是否需要 session goal。每个调用点独立开关；全关时插件零出站调用，行为与 0.6.0 完全一致。
- **两个后端，钉死版本。** `native` 直连 TypeSafe（`jev-1.13.0`）；`go` 走 OpenCode Go 网关（`jev-1.14`，或 `gemini-decision-1`）。模型 id 是钉死的版本号，永不用别名。`decisionModel: ''` 表示用后端自己的默认。
- **构造上就是 fail-open。** 缺 key、超时、HTTP 错误、或严格校验器拒绝的响应，全都归为「没有判断」，循环维持 0.7.0 之前的行为。决策层绝不向一轮对话里抛错。
- **`gate` 模式是有意开启且有边界的。** `hint` 模式下审查结论只是 planner 提示词里的一段建议文字。`gate` 模式下高置信度的 `accept` 直接结束复核轮——但在 armed goal 活跃时除外，那时续跑权归宿主的 `goal-round-driver`，结论降级回提示。
- **设置页新增 Decision tab**（loop / decision），编辑全部 9 个 `decision*` 键；它们是全局配置（没有 per-workspace 覆盖）。`/orchestrator status` 多一行 `decision:`，显示生效的后端、模型、各开关状态与调用计数。

## 0.6.0 变更

- **续跑只由一个角色负责。** 会话有活跃 goal 时，本插件自己的静默停止 guard 让位：dsh 的 `goal-round-driver` 在 agent 空闲时用 `agent.followup()` 接管续跑，本插件再用 `agent.steer()` 推同一轮就是重复推动。没有 goal、或 goal 处于 paused / blocked / complete、或 goal 虽是 active 但已被 `disarm()` 时，guard 照旧顶住。`disarm()` 并不罕见：driver 在任何 `agent/error`（含每一次 LLM 报错或限流）、`max-tokens` 收尾、goal round 尚未入场就被 abort、以及 driver 卸载时都会撤销授权。这种情况下只有 `update_goal resume` 能重新武装，在那之前是 guard 在维持循环。依据见 `docs/notes/goal-driver-handoff.md`。
- **打回轮次默认 10、硬上限 20。** `maxReviewRounds` 默认值 5 → 10，上下限 1..10 → 1..20；`/orchestrator config` 的向导选项为 `1 / 5 / 10 / 20`，10 标为默认。这一点不改变「提问写正文」那条 guard——它仍然每轮只打回一次。

## 0.5.2 变更

- **纯文本收尾不再终结循环。** review 轮里「没有工具调用的回复」是循环唯一的「本轮结束」信号，所以 planner 一旦判断「审查通过，继续」就收尾，计划会带着未完成的工作被关掉。现在只要回复既没有交付语义、计划也没全部完成，循环就会**续跑一次** executor，并提示 planner 该 handoff 而不是静默停止。
- **提问必须走 `ask_user_question`。** 正文里的 `❓ **Q1** …` 会被检测到，planner 被打回一次、要求改用工具重新提问。包内技能也明确写了这条，不再只描述一种正文格式。
- **session goal。** planner 可 `get_goal` / `create_goal` / `update_goal`，executor 不可。任务跨多次 handoff 时，planner 先用 `ask_user_question` 与用户确认目标与可观测的完成条件，再创建 goal。goal 处于 active 时不能收尾，必须先标记 complete。
- **内置技能对用户不可见。** 不再注册为 runtime skills，因此不出现在 `/skill` 或任何选择器中。详见上一节。

## Notes（注意事项）

- planner 只规划和审查，不执行 shell 命令、不写文件；它可以写长期记忆。
- executor 不直接向用户提问，问题由 planner 转达。
- goal 轮次：宿主的 `goal-round-driver` 会在 agent 空闲时自动续跑 active goal。0.6.0 起两者不再重叠——active + armed 的 goal 归 driver，其余情况归本插件的 guard。
- TUI 没有设置页，请用 `/orchestrator config`。
- 每个 profile 都需要单独安装和配置。
- 只有两个角色：planner 同时担任审查者；没有并行 executor。

## Development（开发）

```bash
pnpm install     # 按提交的 lockfile 安装依赖
pnpm build       # tsc → lib/
pnpm test        # build + node --test lib/test/
```

`scripts/link-dsh-closure.mjs` 把 peer 依赖 `@deepseek-ai/*` 链接到已安装 dsh CLI 自身的依赖闭包。

## CI / Release（持续集成与发布）

每次推送到 `master` 和每个 PR 都会运行 [CI](.github/workflows/ci.yml)：构建、测试和真实宿主启动冒烟测试。推送 `v*` 标签会发布到 npm；详见 [docs/ci-release.md](docs/ci-release.md)。
