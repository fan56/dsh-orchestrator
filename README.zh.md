# @aiwayds/dsh-orchestrator

[![CI](https://github.com/fan56/dsh-orchestrator/actions/workflows/ci.yml/badge.svg)](https://github.com/fan56/dsh-orchestrator/actions/workflows/ci.yml) [![npm](https://img.shields.io/npm/v/@aiwayds/dsh-orchestrator)](https://www.npmjs.com/package/@aiwayds/dsh-orchestrator)

一个 agy 风格的 **planner → executor → review** 循环，实现在 **agent-loop 层的角色切换**（不是转发型 provider）。

![Planner 阶段：检索、向用户确认、完成](docs/screenshots/orchestrator-3.png)

- **planner** —— 规划与复核，不干活（`tools/pre-execute` 按能力白名单拦截）：读文件/网页/会话/记忆、可用 `git_inspect` 看仓库状态、可写长期记忆（`topic_save` / `topic_observe`），但 shell、文件写入、派子代理一律拒绝；然后回答用户，或带上批注把活交给 executor。
- **executor** —— 用另一个更便宜的模型把计划执行掉，自检后以「不再调用工具」的消息结束，把控制权交回 planner 复核。

激活永远是显式的：在模型选择器里选 **Orchestrator**、运行 `/orchestrator on`，或在该会话的模型菜单里打开「启用 Orchestrator」开关；取消勾选会回到启用前的模型。

![Executor 阶段：计划 todo、工具调用与底部状态栏](docs/screenshots/orchestrator-2.png)

## 安装

```bash
dsh plugin --profile <web|desktop> add @aiwayds/dsh-orchestrator
```

组合包 patch（`cordis.patch.yml`）把 Host 插件挂成 `dsh-orchestrator`。首次安装（以及新增 `exports` 条目）在启动时读取——装完要重启 App；浏览器半边（`client/index.js`）在页面加载时读取，重新构建后刷新页面即可。Host 插件不热重载，从源码开发时重新 `pnpm build` 后要重启。

## 配置

![Orchestrator 配置页](docs/screenshots/orchestrator-1.png)

**侧栏入口** —— 左侧导航栏的 **Orchestrator**，点进去就是配置页（同一条配置，两处都能改）：

- **planner** / **executor**：provider、模型（来自实时模型目录）、reasoning effort
- **启用**开关、progress review 间隔、连续失败阈值、复核轮数
- **作用域**：默认「按工作区独立保存」（开）。开时页面上多一行作用域选择——**全局（所有工作区）** 加每个已注册工作区；选中某个工作区存的就是那个工作区自己的覆盖值，存到全局则所有工作区共用。关掉开关后所有工作区只看全局配置，已存的工作区值留在文件里但不生效。

**插件页** —— **插件 → Orchestrator → 配置**（bundle 页里那一行的 *配置* 控件），编辑的是同一个 entry 的 `config:`。

一次 **保存** 只把改动的叶子作为一次带 revision 的 mutation 提交。写入前做校验：启用时两条路由都必须有 provider 和模型；provider 不能是本插件自己的虚拟路由；planner 与 executor 不能是同一个模型 + 同一个 effort；数字必须落在区间内。所有键都是 `.volatile()`，写被接受后插件热重载、不用重启；模型目录在 `llm/adapters-updated`、`settings/document-updated` 和重连时刷新。

**命令向导** —— 同一次写入的对话版，TUI 或页面不可用时用：

```
/orchestrator config
```

两个 `ask_user_question` 面板——先按角色选 provider（实时 `ctx.llm.listProviders()`），再按角色选模型 + reasoning effort（来自所选 provider 的目录和模型的 `reasoning.efforts`），外加三个阈值——最后一次性 `settings.mutate`。空答案保留当前值；全部跳过则不写入。`/orchestrator status` 打印当前角色、原因和计数器。

等价的 YAML（profile 的 `cordis.patch.yml`）：

```yaml
- id: dsh-orchestrator
  name: '@aiwayds/dsh-orchestrator'
  config:
    enabled: true                 # 总开关；false 隐藏路由且命令不生效
    planner:  { provider: opencode-go, model: hy4-flash-free, effort: high }
    executor: { provider: zai-coding-cn, model: glm-5.3-flash, effort: high }
    executorStepCap: 30           # 每 N 个 executor 步 → 一次 progress review
    toolFailThreshold: 2          # 连续 N 次工具失败 → 回到 planner
    maxReviewRounds: 2            # 每个 plan 最多 send-back 几轮，之后 planner 必须汇报
    workspaceScoped: true         # 按工作区独立保存；默认开，false = 忽略下面的覆盖
    workspaces:                   # 每个工作区按绝对路径覆盖任意叶子
      /Users/you/work/project-a:
        executor: { model: glm-5.3-flash }   # 只覆盖写到的字段，其余继承全局
        executorStepCap: 5
      /Users/you/work/project-b:
        planner: { effort: max }
```

**工作区层怎么生效**：Host 在每次角色切换（`/on`、用户新消息、handoff、复核、工具失败/步数回退）时，用会话头的 `cwd` 解析 `全局 ⊕ workspaces[cwd]`，把结果记进该会话的路由表；适配器按会话转发，所以同一个进程里不同工作区的会话可以指向不同模型。工作区键容忍末尾斜杠；没有一条 `workspaces` 命中时就是纯全局行为。客户端保存时只写与全局不同的叶子，把某个字段改回与全局一致会自动 `unset`，该工作区条目空了就整条删掉。

planner 和 executor 用同一个 provider+model+effort 意味着**没有可编排的东西**：循环不激活，会给出说明；虚拟路由继续转发给 planner。

## 命令

| 命令 | 作用 |
|---|---|
| `/orchestrator on` | 在下一个被接受的 pre-step 激活（回合进行中会排队） |
| `/orchestrator off` | 取消激活；模型保持不变 |
| `/orchestrator status` | 角色、原因、executor 步数、连续失败次数 |
| `/orchestrator config` | 上面的配置向导 |

## 工作原理

- **状态**：每次角色切换写一条 `orchestrator/role` 形态的 **plugin record**（`plugin:dsh-orchestrator/role`，`ignorable: true`，`appendPluginRecord`）。这一点很关键：harness 用自己生成的 event catalog 校验会话日志，仓库外的 `SessionEventMap` 成员会让用过循环的会话变成不可读（"unknown event type … refusing to interpret the log"）；plugin record 会被保留、可跳过、可重载。
- **投影**：`dsh-session-projection` 把 record 与 `step/start` / `tool/call` / `tool/result` 折叠成角色、计划、复核轮次、executor 步数、连续失败数，以及 `switches` 和最近 20 条 `history`（保留作诊断；transcript 时间线直接读 record）——压缩安全、重载安全、fork 安全（fork 的子代理会复制父日志，所以每个 hook 都检查 `delegationDepth === 0`）。投影版本号为 5，旧缓存行按版本失配自动从日志重折。
- **状态条**（`conversation.input.dock`，id `orchestrator`）：输入框上方常驻一行——角色 chip、状态词（规划/审计中、复核中、执行中、已完成）、复核轮次、executor 步数、连续失败数（>0 才显示）、当前模型、切换次数、展开箭头；点开后是本次输入以来的活动总数（按工具细分）、计划步骤与复核备注。每个阶段的「步数 / 命令 / 失败 / 思考块」计数内联在对话流卡片的详情行里，数字在切换发生的那一刻定格。`role === null` 时整条不渲染，未激活的会话完全不受影响。
- **时间线与完成卡**（transcript）：每次角色切换以及同角色终态 `done` 记录，由客户端 `uiConversation.events` 折叠成方案 4 风格的轻量时间线节点，按日志 seq 排在对话流里，重载后仍在。普通切换卡显示所关闭阶段的计数（`执行 N 步 · 命令 · 失败 · 思考块`，planner 阶段无步数；pre-v4 旧记录不渲染计数）；当 planner 结束带计划的循环时，`agent/turn-stopping` 会追加一条 `done` 完成卡，携带本轮总计数与捕获的 Planner 最终总结。
- **只看状态卡片**（`mutePhaseReplies`）：存在编排器角色行时，各阶段内的中间回复、推理行与 `tool-call` 行均会被收起（`data-orchestrator-muted`），对话流只保留用户消息与阶段卡。用户需要读的内容由卡片自己承载：无计划的 planner 阶段就是**回答卡**——完整回答在卡片内展开（标注「回答」，流式中与封存后一致），无需任何点击即可阅读（流式中、回合结束、下一条消息、刷新四个时点都不变）；executor 卡的报告折叠为**内部执行报告**块，不会以面向用户的「LLM 回复」形态出现；带计划的 planner 卡保留点击展开的「LLM 回复」行。只有 planner 与用户对话——executor 不能调用 `ask_user_question`（`src/policy.ts` 中拒绝），缺信息时在报告里交回 planner。没有任何角色行的普通会话一概不动。
- **步边界**（`agent/pre-step`）：为当前步选角色并发出提示——真实用户消息从任何角色重置回 planner；工具失败和步数上限把控制权交回 planner。
- **路由**（虚拟路由的 `LlmAdapter`）：整个循环期间会话一直选中 `dsh-orchestrator/orchestrator`，所以徽章始终显示 *Orchestrator*。适配器把每个请求转发给当前角色的真实路由（含 planner 的 effort），`session-title` / `compaction` 请求回落到 planner。角色按请求解析，因此交接和复核返回都不需要 `agent.model.select()`，也不浪费一步。
- **容量**：`resolveModel()` 暴露 planner 的能力，但收紧到两条路由里更小的上下文窗口和输出上限，这样无论当前谁在跑，循环的压缩阈值都成立。
- **复核与完成**（`agent/turn-stopping`）：executor 结束回合时，角色翻回 planner 并注入复核提示；planner 在存在计划的情况下结束回合时，写入 `done` 完成卡记录并附上本轮总结与总计数。
- **选择器垫片**：选择器选的是 `dsh-orchestrator/orchestrator` 这条虚拟路由（`/orchestrator on` 也一样）。旧版本留下的真实路由会话会在下一个步被重新锚定到虚拟路由，而不是结束循环；手动选任何其他模型会取消激活并给出提示。
- **提示词**：一段随状态变化的 planner 段（首轮 / 复核第 `n/max` 轮 / 中断 / 截断）和一段 executor 段，作为 `orchestrator:role` 系统提示分区渲染。首轮先做需求审计：用 `skill` 工具加载模型可调用的 `grilling` 与 `domain-modeling`（而 `grill-me` / `grill-with-docs` / `wayfinder` 等仅限用户触发的 skill，在用户口头提及或通过 `plannerSkills` 配置时由插件代为注入 planner 上下文，并自动传递加载其声明的依赖 skill，如 `grill-me` → `grilling`、`grill-with-docs` / `wayfinder` → `grilling` + `domain-modeling`），所有澄清一律走 `ask_user_question`（不在正文里发问），不调用 `subagent` 而直接用只读工具查证，planner 读不了的图片交由 executor 代读。planner 的白名单说明由实际强制的工具集生成，提示与代码不会漂移。executor 段会说明先前 "The planner role does not run the work" 的拒绝属于 planner——共享 transcript 否则会让 executor 在第一次工具调用前就停住。

## 限制

- 只有两个角色；planner 兼任复核者。没有并行 executor。
- planner 角色下 `mcp_call` 一律拒绝：dsh 在 `tools/pre-execute` 的 tool 定义里没有 `readOnlyHint`（`ToolSchema` 只有 name/description/parameters），而且本安装把 MCP 收成一个通用 `mcp_call`，无法按名字区分只读与有副作用；`mcp_list`（只读清单）在允许列表里。
- 边界不是「只读」而是「不干活」（`src/policy.ts`）：允许读一切（文件 / 网页 / 会话日志 / 记忆 / `git_inspect`）、写长期记忆（`topic_save` / `topic_observe`）、`todo_write`、`ask_user_question`、`present` 与 `orchestrator_handoff`；拒绝 `bash` / `pwsh` / `terminal_*` / `codemode`、`write` / `edit` / `apply_patch` / `office_*`、`subagent` / `use_agent` / `ask_agent` / `send_message`、`workflow*` / `cron_*` / `schedule_*` / `plugin_manager` / `goal` 变更。未列名的工具默认拒绝（新工具需要人工分类，避免执行类工具默认放行）。策略表还支持**按参数**判定：`working_directory` 拒绝带 `cd` 的调用；`topic_observe` 的 kind 必须是 decision/finding/constraint/question、text ≤ 1000 字符；`topic_save` 的 status 必须是 draft/stable/deprecated、conclusion ≤ 8000 字符、triggers ≤ 12 条。
- **git 工具** `git_inspect`（`src/git-inspect.ts`）：收 argv 数组、不经 shell，子命令白名单为 status / log / diff / show / rev-parse / ls-files / ls-tree / describe / shortlog / cat-file(-p/-t) / for-each-ref 与 `branch` 列表——`grep` 与 `blame` 有意排除：两者都接受 helper（`-O`/`--open-files-in-pager`、`--contents`），且接受短选项簇与缩写长选项（`-nOprog`、`--op=prog`、`--cont=file`），黑名单永远慢一步。`-c` / `-C` 无需拒绝：它们是只能排在子命令前的全局选项，到不了参数校验。按参数拒绝 `--exec-path`、`--output`、`-O` 与 `--open*`（pager/helper 执行面，含附着与缩写形式）、`--ext-diff`、`--textconv`、`--contents`、`--no-index`，以及任何跑出仓库的路径参数（`/`、`~`、`..`）；`git branch -D` 同样拒绝。执行时固定 git 二进制、注入 `core.fsmonitor=` / `core.hooksPath=/dev/null` / `core.pager=cat`，对 diff 族子命令总是追加 `--no-ext-diff --no-textconv`（仓库配置的外部 diff 不能跑，而普通 `git diff` 必须仍可用），并从环境里删掉 `GIT_EXTERNAL_DIFF`；cwd 必须落在工作区内。它只能看，不能 build / test / stage / commit。
- DSH 不附带 TUI 设置页；那里的入口是 `/orchestrator config`。
- Desktop/TUI：只要 Host 插件能加载就能用，但每个 profile 需要各自的 `dsh plugin add` 和 config 条目。

## 测试

```bash
pnpm test
```

## 开发

```bash
pnpm install     # 按提交的 lockfile 安装（zod 4.6.6 精确锁定）
pnpm build       # tsc → lib/
pnpm test        # build + node --test lib/test/
```

`src/` 以 *peer* 形式引入 `@deepseek-ai/*` 宿主包：做类型检查和测试时，它们必须解析到宿主实际使用的那**一份**物理拷贝，否则 `declare module` 增强与 zod 的名义类型身份会一分为二（两份 zod = 指数级深的类型错误）。`scripts/link-dsh-closure.mjs` 就是为此存在：把 `node_modules/@deepseek-ai/*` 用普通符号链接重新指向已安装 dsh CLI 自己的闭包（`$(realpath $(which dsh))/../node_modules/@deepseek-ai`）。

- `DSH_CLOSURE_DIR=<path>` 覆盖闭包发现（例如对未发布的 dsh 线做检查：`npm i --prefix ~/tmp/dsh-alpha-closure @deepseek-ai/dsh@alpha`）。
- **flat 全局布局防护**：全局 dsh 安装若是 flat npm 树，`<npm root -g>/@deepseek-ai` 本身就是闭包——若这棵树同时又是链接目标，脚本必须什么都不做。脚本检测 closure == target（相同或嵌套的 realpath）并以 exit 0 退出（"nothing to link"）；同时拒绝解析后落在闭包内部的逐条源。此防护源于 2026-12-01 的事故：无防护版本曾把全局闭包的每一条目替换成自引用符号链接。

## CI / 发布

每次 push 到 `master` 以及每个 PR 都会跑 [CI](.github/workflows/ci.yml)：安装（frozen lockfile）→ 把滚动的 dsh CLI 装进临时前缀（`latest`/`next` 中最新者，波次锁定闭包并带回退）→ 链接闭包 → `tsc` → 单元 + 集成测试 → 真实宿主 **boot smoke**（`scripts/smoke-boot.mjs` 把 tarball 装进临时 profile，在真实 `dsh` 下启动，要求挂载成功 + 干净加载 + 干净卸载）。

发布由 tag 驱动：推送带注释的 `v*` tag，[Release](.github/workflows/release.yml) 会重跑同一套门禁、把 `package.json` 盖成 tag 版本、带 **OIDC provenance** 发布到 npm（需要在仓库设置里配置 `NPM_TOKEN` secret）、带重试地校验 registry 落地，然后用 tag message 创建 GitHub Release。预发布分流：`*-alpha.*` → `alpha` dist-tag，其他 `-*` → `next`，否则 `latest`。详见 [docs/ci-release.md](docs/ci-release.md)。
