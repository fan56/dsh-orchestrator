<div align="center">
  <img src="icon.svg" width="72" height="72" alt="Orchestrator 图标">
  <h1 align="center">@aiwayds/dsh-orchestrator</h1>
  <p><strong>强模型想，便宜模型写。</strong><br>给 DeepSeek Harness 的 planner → executor → review 循环。</p>
  <p>
    <a href="https://www.npmjs.com/package/@aiwayds/dsh-orchestrator"><img src="https://img.shields.io/npm/v/@aiwayds/dsh-orchestrator" alt="npm 版本"></a>
    <a href="https://github.com/fan56/dsh-orchestrator/actions/workflows/ci.yml"><img src="https://github.com/fan56/dsh-orchestrator/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
    <a href="https://github.com/fan56/dsh-orchestrator/stargazers"><img src="https://img.shields.io/github/stars/fan56/dsh-orchestrator" alt="GitHub stars"></a>
  </p>
  <p><a href="README.md">English</a> | 简体中文</p>
</div>

<div align="center">
  <h3>觉得有用，就去 GitHub <a href="https://github.com/fan56/dsh-orchestrator/stargazers">点个 Star</a>；<br>想看作者的其他分享，关注<a href="https://xhslink.cn/o/Qf1iWPJZiM">作者小红书主页</a>。</h3>
</div>

## 功能亮点

- **支持 Timeline 任务树替代 Todo。** 宿主开启官方 `@deepseek-ai/dsh-timeline` 后自动切换：Planner 与 Executor 共享带权重和优先级的任务树，Web / `dsh-opentui` / `dsh-tui-pi` 阶段卡片直接内嵌进度树，`timeline-report` 路由到 Planner 并做去 AI 味语言优化。
- **贵模型只动脑，执行交给便宜模型。** Planner 不跑命令、不写文件（可写长期记忆），只负责阅读、提问、写计划并评审；文件、命令、测试由 Executor 执行。
- **每份计划都过评审。** 干完由 Planner 对照计划验收，不合格自动打回重做——默认最多 10 次，硬上限 20 次。
- **动手前先把需求问清。** 访谈类技能（grilling、domain modeling、wayfinder）让 Planner 先问明白「到底要什么」，再写计划。
- **「完成」要拿证据说话。** 计划要求证据时，Executor 必须留下证据文件，并在报告里引用。
- **多套模型组合，一条命令切换。** 存好 planner/executor 搭配，用 `/orchestrator on <名>` 切换，不用来回改设置。
- **额度一眼可见。** 可选的 dock 芯片显示各用量窗口的剩余额度，按最差的一档着色。
- **每个工作区一套配置。** 按工作区覆盖模型路由与循环上限，改完即存，没有「保存」按钮。
- **可选的决策层，默认全关。** 需要时让一个快速的决策模型帮你分类、预筛、判断目标；全关时零决策调用，循环行为与之前完全一致。

## 演示

<video src="https://github.com/user-attachments/assets/704f211c-4f4d-440b-8011-40a039b63808" controls muted loop playsinline></video>

[观看完整演示视频](https://github.com/user-attachments/assets/704f211c-4f4d-440b-8011-40a039b63808)

<a href="docs/screenshots/orchestrator-3.png"><img src="docs/screenshots/orchestrator-3.png" width="640" alt="Planner 先向用户提问，再制定计划"></a>

Planner 先提问，再出计划。

<a href="docs/screenshots/orchestrator-2.png"><img src="docs/screenshots/orchestrator-2.png" width="640" alt="Executor 按计划执行任务并汇报进度"></a>

Executor 按计划执行，进度可见。

## 一键安装

选你的版本，复制一条命令：

**Web**

```bash
dsh plugin --profile web add @aiwayds/dsh-orchestrator
```

**Desktop**

```bash
dsh plugin --profile desktop add @aiwayds/dsh-orchestrator
```

装完重启应用即可。

> [!IMPORTANT]
> **想用 Timeline 任务树替代 Todo？需先在宿主手动开启一次。**
>
> `@deepseek-ai/dsh-timeline` 是 dsh 官方实验性插件，**默认关闭**。`dsh-orchestrator` 不会替你强开它，避免无提示改变你现有的 Todo 工作流。开启后自动生效，无需改 Orchestrator 配置：
>
> - **Web / Desktop**：`Plugins` → `More` → `Timeline` → 打开开关
> - **TUI（`dsh-opentui` / `dsh-tui-pi`）**：运行 `/plugins` → 启用 `Timeline`
>
> | 宿主 Timeline 状态 | dsh-orchestrator 行为 |
> |---|---|
> | **已开启（推荐）** | 自动切换到 **Timeline 任务树**（替代 `todo_write`），卡片内嵌树状进度 + Dock / Inspector 同步显示 |
> | 未开启（默认） | 保持原有 `todo_write` 清单模式 |
>
> **小提示**：使用 Orchestrator 时，Timeline 右侧栏自动弹出默认**关闭**（阶段卡片与 Dock 已内嵌任务树，仍可随时点击「打开 Timeline ↗」或运行 `/timeline` 手动打开）。可在 Orchestrator 设置中切换 **自动弹出 Timeline 右侧栏**（`timelineAutoOpenSidebar`）。未使用 Orchestrator 的会话仍遵循 `dsh-timeline` 自身的 **Auto-open sidebar** 设置。

## 开启

三种方式任选其一：

| 方式 | 怎么做 |
|---|---|
| 模型选择器 | 选 **Orchestrator** |
| 命令 | 输入 `/orchestrator on`（可带组合名：`/orchestrator on <名>`） |
| 会话模型菜单 | 勾选 **Enable Orchestrator**；取消勾选即回到之前的模型 |

<p align="center"><kbd>你提需求</kbd> → <kbd>Planner 出计划</kbd> → <kbd>Executor 执行</kbd> → <kbd>Planner 评审</kbd> → <kbd>交付</kbd></p>

需求不清楚时，Planner 会先向你提问；评审不通过，就带着意见打回重做。

## 更多细节

- [配置与命令](docs/configuration.zh-CN.md) — 全部配置项、YAML 写法、决策层与埋点、注意事项与开发。
- [技术细节](docs/internals.md) — 内置技能与注入、自动保存、快照恢复、组合命名、决策层、goal 轮次。
- [变更记录](docs/changelog-notes.md) — 最近几个版本改了什么。
- [CI 与发布](docs/ci-release.md) — 构建与发布流水线怎么跑。

---

<div align="center">
  <p><strong>如果这套循环帮你省下了时间</strong></p>
  <p><a href="https://github.com/fan56/dsh-orchestrator/stargazers">去 GitHub 点个 Star</a> · <a href="https://xhslink.cn/o/Qf1iWPJZiM">关注作者小红书主页</a></p>
  <p><sub>Apache 2.0-NC License · <a href="https://github.com/fan56/dsh-orchestrator">fan56/dsh-orchestrator</a></sub></p>
</div>
