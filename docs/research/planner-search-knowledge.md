# Planner 搜索能力调研（第二轮，2026-12-08）

> 第一轮结论（根因 + 7 行 `Search discipline` 提示词补丁 `1af9815`）见 topic
> `dsh-planner-搜索效率glob-根因与-skill-借鉴`。本文是补充：新查到的知名 skill /
> 系统提示词实践，以及本机实测的工具行为，重点是「还能借鉴什么、哪些命令组合容易出错」。

## 1. 现状

- `src/prompts.ts` 的 `PLANNER_TOOLS` 已含：不用 `$HOME` 做搜索根、仓内 `git_inspect ls-files` 优先于 glob、pattern 带目录锚定、`grep` 管内容 / `glob` 管忽略文件、exit 2 / 超时 / 100 条采样的解读、结构→内容→读取的顺序。
- 该补丁在 `fix/planner-search-discipline` 分支，**尚未合入主线、未进 profile 运行时**。
- 结论未变：主流做法是把搜索纪律写在角色提示里，**不单独做一个 search skill**。

## 2. 本轮新参考（第一轮未覆盖）

| 来源 | 可直接借鉴的点 | 对 dsh planner 的适配 |
|---|---|---|
| [Ripgrep Retrieval Conventions（skilled-agent-harness）](https://raw.githubusercontent.com/MichelKerkmeester/skilled-agent-harness_spec-driven-loops/main/.skilled/skills/system-spec-kit/references/retrieval/retrieval-conventions.md) | **0/1/2 三态退出码契约**：0 有匹配、1 干净无命中、2 执行/配置错误；stdout 为空无法区分 1 和 2，必须看 stderr。`--no-config` 防止 `RIPGREP_CONFIG_PATH` 注入参数；`-- 'pattern'` 让以 `-` 开头的 pattern 不被当 flag；`--fixed-strings` 做字面匹配；一次调用只用一个输出模式（`--json` 与 `--count`/`-l` 组合时最后一个静默获胜，exit 0，解析方拿到错形状）；按位置路径缩小范围而不是改 pattern；**ripgrep 只产出证据，相关性排序是调用方的事** | planner 侧已覆盖 1/2 区分。值得再补的是「精确标识符先字面搜」：符号、配置项、错误码、路径能准确拼出时，先 `grep` 字面量，不要 glob 猜文件名；「一次搜索回答一个问题，排序/取舍由自己做完再读」 |
| [Claude Code 工具描述（Piebald-AI 抄录）](https://raw.githubusercontent.com/Piebald-AI/claude-code-system-prompts/main/system-prompts/tool-description-grep.md) | **ALWAYS 用专用 Grep 工具，绝不用 Bash 跑 `grep`/`rg`**；默认输出 `files_with_matches` 只回路径省 token；内容模式才回行；regex 元字符要转义（`interface\{\}`）；跨行才开 multiline | dsh 已有 `grep` 工具，planner 白名单禁止 bash，方向一致。可在提示里明确「先只取路径/少量行，确认命中文件再 `read offset/limit`」 |
| [Explore 子代理提示词（Leonxlnx 抄录）](https://github.com/Leonxlnx/agentic-ai-prompt-research/blob/main/prompts/08_explore_agent.md) | 只读探索角色；**「尽可能并行调用 grep/read」**；用 thoroughness 级别（quick / medium / very thorough）控制成本；A bash-only 的只读命令白名单 | dsh planner 不能派子代理（策略禁止），但「并行」和「分级」可照搬：一条消息里把互不依赖的 `grep`/`read` 一起发；大范围调查先声明范围级别，避免无界扫描 |
| [Codex CLI 基础指令（openai/codex 源码）](https://github.com/openai/codex/blob/main/codex-rs/protocol/src/prompts/base_instructions/default.md) | 「搜文本用 `rg`、搜文件用 `rg --files`，比 grep/find 快」；有专用工具就优先专用工具 | 印证 `git_inspect ls-files` / 内置 `grep` 优先，别在 shell 里造搜索命令 |
| [code-structural-search（agent-studio）](https://github.com/oimiragieo/agent-studio/blob/main/.claude/skills/code-structural-search/SKILL.md) / [ast-grep 官方 AI 用法](https://ast-grep.github.io/advanced/prompting.html) | 按**代码结构**搜而不是关键词：`async function $NAME($$)`、`try { $$ } catch ($ERR) { $$ }`，适合「所有缺错误处理的 async 函数」这类问题 | planner 无 bash/AST 工具，改写成「结构型问题拆成语法锚点 grep：`async function` / `try {` / `interface ` 等；实在需要 AST 级搜索则写进计划的 verify 交给 executor」 |
| [read-first scope-size probe（nklisch/skills commit）](https://github.com/nklisch/skills/commit/ed2eff4488749c75831397d0a61b96e1139fc19d) | 派探索代理前先自己做 Glob→Grep→Read 2-5 个代表文件，再决定 dispatch 规模；小任务不派、大任务才扇出 | 与 planner「不要 subagent、直接读」的约束同构：先自己把结构摸清，别一上来扩大搜索面 |
| [systematic-debugging（obra/superpowers）](https://skillhub.360.com/skills/obra/superpowers/systematic-debugging) | Iron Law：没找到根因不许修；多层系统先跑一次收集分层证据，再分析；「3 次修复失败要质疑架构」 | 搜索只是取证：一次查询要能回答一个具体假设；反复换 pattern 盲搜属于症状修补 |

第一轮已记录、这里不重复：[mattpocock diagnosing-bugs 的 "Never log everything and grep"](https://github.com/mattpocock/skills)、Anthropic 官方 best-practices 的宽搜索隔离到 Explore agent、Claude Code 工具参考的 100 条上限语义。

## 3. 本轮本机实测补充

1. **`grep` 也会 exit 2 并丢结果**，不只是 `glob`。构造 `chmod 000` 目录作搜索根：`glob **/*.ts` 与 `grep needle` 都返回 `search failed (exit 2): ... Permission denied`，已找到的命中不返回。把 `path` 缩到可读子目录后，两者都正常返回。**结论：提示词里「缩 path、重试同一 pattern」对两个工具都适用。**
2. **dsh `glob` 的返回路径相对会话 cwd，不是相对传入的 `path`**。以绝对路径 `/Users/qingguee/github/dsh-orchestrator/src` 搜索 `*.ts`，返回形如 `github/dsh-orchestrator/src/prompts.ts`。planner 若把结果直接拼进 `read` 会踩坑；引用命中时以返回字符串原样使用。
3. **无斜杠 pattern + 显式 `path` 仍可能扫到 ignore 文件**：`glob *.ts path=.../src` 返回了 56 个 `.ts`（含 `src/test/*`），没有 node_modules，因为根已限定；但在仓库根做同样的事曾被 node_modules 淹没。**根限定 + 目录锚定二者至少有一个，最好都有。**
4. `rg --files -g '!**/node_modules/**'` 在 probe 树里把 `node_modules/x/y.ts` 正确排除；dsh `glob` 没有这个默认排除（其命令行是 `rg --files --no-ignore --hidden ...`），这是「仓内优先 ls-files」的硬理由。
5. 并行发多个无依赖的 `grep` / `read` 在本会话可用，且不增加往返延迟——应与「一次搜索一个问题」配合：同一假设的多个探针并行，而不是一次宽搜。

## 4. 建议的提示词增量（可选，3 行）

在 `PLANNER_TOOLS` 的 Search discipline 段末追加，措辞待 oldfox 过：

- `Exact identifiers first — a symbol, path, flag, error code or config key you can spell is a literal-match problem: grep it as a literal before guessing filenames with glob.`
- `Batch independent lookups in one message (several grep / read calls together); keep each search to one hypothesis. For a "find all functions without X" question, grep syntax anchors (async function, try {, interface ) and put AST-level search in the plan's verify for the executor.`
- `A glob result path is relative to the session cwd, not to the path argument — reuse the returned string verbatim in read.`

不做的事：不加 search skill、不改 planner 工具白名单（仍是只读）、不把宽搜索交给子代理（策略禁止）。

## 5. 仍然开放

- `1af9815` 何时合入、bump、发布并进 profile 运行时（临时 cp `lib/` 会被插件管理器全量重装冲掉）。
- 上游 `@deepseek-ai/dsh-tool-fs-search`：exit 2 且有 stdout 时返回 partial success、默认排除 node_modules、`--sort=modified` 可选化。这三点若修好，提示词里的规避清单可以瘦身。
- dsh `grep` 是否也遵守 `--no-config` / `--` 之类的注入防护（需看 `@deepseek-ai/dsh-tool-fs-search/src/grep.ts`，本轮未展开）。
