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
| `maxReviewRounds` | 每份计划最多打回多少次，之后 planner 必须给出结论 | `5` |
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
    maxReviewRounds: 5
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

插件内置了来自 [mattpocock/skills](https://github.com/mattpocock/skills) 的八个技能（commit `58af1d77`；每个 vendored `SKILL.md` 顶部带来源 commit 注释），启动时作为 runtime skills 注册，因此循环不依赖你 `~/.agents/skills` 里的自装技能。每份副本都带 `modelInvocable: true`——覆盖上游的 `disable-model-invocation`——两个角色都能通过 `skill` 工具加载。同名解析按宿主注册表（各 provider 的注册顺序）处理：默认分层下，装在 `~/.agents/skills` 里的技能先于包内副本被解析到。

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
- `research` 和 `prototype` 在被传递注入时解析 `wayfinder` 的工单类型引用。
- 通过 `plannerSkills` 配置或按名称提及的技能仍按原有逻辑注入。

## Notes（注意事项）

- planner 只规划和审查，不执行 shell 命令、不写文件；它可以写长期记忆。
- executor 不直接向用户提问，问题由 planner 转达。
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
