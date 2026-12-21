### 觉得有用，就去 GitHub [点个 Star](https://github.com/fan56/dsh-orchestrator/stargazers)；想看作者的其他分享，关注[作者小红书主页](https://xhslink.cn/o/Qf1iWPJZiM)。

![Orchestrator 功能预览](preview.zh.svg)

给 dsh 用的「规划 → 执行 → 评审」循环：强模型负责想和验收，便宜模型负责干活。

## 功能亮点

- **贵模型只动脑，执行交给便宜模型。** Planner 不跑命令、不写文件（可写长期记忆），只负责阅读、提问、写计划并评审；文件、命令、测试由 Executor 执行。
- **每份计划都过评审。** 干完由 Planner 对照计划验收，不合格自动打回重做——默认最多 10 次，硬上限 20 次。
- **动手前先把需求问清。** 访谈类技能（grilling、domain modeling、wayfinder）让 Planner 先问明白「到底要什么」，再写计划。
- **「完成」要拿证据说话。** 计划要求证据时，Executor 必须留下证据文件，并在报告里引用。
- **多套模型组合，一条命令切换。** 存好 planner/executor 搭配，用 `/orchestrator on <名>` 切换，不用来回改设置。
- **额度一眼可见。** 可选的 dock 芯片显示各用量窗口的剩余额度，按最差的一档着色。
- **每个工作区一套配置。** 按工作区覆盖模型路由与循环上限，改完即存，没有「保存」按钮。
- **可选的决策层，默认全关。** 需要时让一个快速的决策模型帮你分类、预筛、判断目标；全关时零决策调用，循环行为与之前完全一致。

## 演示

Planner 先提问，再出计划：

![Planner 先向用户提问，再制定计划](screenshots/orchestrator-3.png)

Executor 按计划执行，进度可见：

![Executor 按计划执行任务并汇报进度](screenshots/orchestrator-2.png)

## 一键安装

选你的版本，复制一条命令。

**Web**

```bash
dsh plugin --profile web add @aiwayds/dsh-orchestrator
```

**Desktop**

```bash
dsh plugin --profile desktop add @aiwayds/dsh-orchestrator
```

装完重启应用即可。

## 开启

三种方式任选其一：

| 方式 | 怎么做 |
|---|---|
| 模型选择器 | 选 **Orchestrator** |
| 命令 | 输入 `/orchestrator on`（可带组合名：`/orchestrator on <名>`） |
| 会话模型菜单 | 勾选 **Enable Orchestrator**；取消勾选即回到之前的模型 |

需求不清楚时，Planner 会先向你提问；评审不通过，就带着意见打回重做。
