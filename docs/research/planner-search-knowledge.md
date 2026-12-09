# Planner 搜索能力调研（第二轮，2026-12-08；2026-12-09 按 Gemini review 修订）

> 第一轮结论（根因 + 7 行 `Search discipline` 提示词补丁 `1af9815`）见 topic
> `dsh-planner-搜索效率glob-根因与-skill-借鉴`。本文是补充：新查到的知名 skill /
> 系统提示词实践，以及本机实测的工具行为，重点是「还能借鉴什么、哪些命令组合容易出错」。
> `afda428` 按 oldfox 意见改过措辞；2026-12-09 的 Gemini 独立 review 又发现 3 个 A 级事实错误，本文与 `src/prompts.ts` 已同步修订。

## 1. 现状（最终提示词）

`src/prompts.ts` 的 `PLANNER_TOOLS` 中 `Search discipline` 段现含：

- 不从 `$HOME` / `Library/` 起搜；session cwd 在仓库之上时必须给 `grep` / `glob` 传 `path`，并给 `git_inspect` 传 `cwd: "<repo>"`（否则它默认在 session cwd 运行，非 git 目录直接 exit 128）。
- 仓内用 `git_inspect ls-files` 枚举；新文件未 `git add` 时用 `["ls-files", "--cached", "--others", "--exclude-standard", "<pathspec>"]`；`ls-files` 返回相对 repo 的路径，喂 `read` 前要加 `<repo>/` 前缀。
- **必须缩 `path`**：带 `**` 的 pattern 只过滤输出、不剪枝遍历；不传 `path` 时仍会扫 `Library/` / `node_modules/`，撞 exit 2 或超时。pattern 再按 session cwd 相对路径加目录锚点（cwd 在 repo 根用 `src/**/*.ts`，在其上用 `<repo>/src/**/*.ts`）。
- `grep` 管内容（遵守 .gitignore），`glob` 只管 git 忽略/隐藏文件（`--no-ignore --hidden`）。
- 按模型**实际看到**的错误文本处置：`search failed (exit 2): <stderr>` 里 `Permission denied` / `Operation not permitted` = 不可读目录（缩 `path` 重试同一 pattern），`No such file or directory` = `path` 写错，`pattern rejected by ripgrep` = regex 非法；`was aborted before completion` = 超时，`over the ...-byte cap` = 输出过大，`(Showing 100 of N paths...)` 且 N 很大 = 搜索面过宽。只有干净的 `No files found`（glob）/ `No matches found`（grep）才换 pattern 语义。
- 精确标识符先 `grep`，但 dsh `grep` 只收 ripgrep regex（无 `--fixed-strings`），元字符要转义（`plannerSection\(`、`try \{`、`catch \(`）；能拼出路径就直接 `read`。`grep` 的 `include` 与 `glob` 的 pattern 都相对 session cwd，返回路径可直接传给 `read`（cwd 外则已是绝对路径）。
- 独立查询并行发，一次搜索只答一个假设；默认顺序是结构（`ls-files`）→ 内容（`grep`）→ `read offset/limit`；AST 级搜索写成 executor 的显式步骤（`verify:` 是检查步骤，不负责为计划发现目标）。

结论未变：主流做法是把搜索纪律写在角色提示里，**不单独做一个 search skill**；planner 工具白名单不动。

## 2. 本轮参考（第一轮未覆盖）

| 来源 | 可直接借鉴的点 | 对 dsh planner 的适配（已按 review 校正） |
|---|---|---|
| [Ripgrep Retrieval Conventions（skilled-agent-harness）](https://raw.githubusercontent.com/MichelKerkmeester/skilled-agent-harness_spec-driven-loops/main/.skilled/skills/system-spec-kit/references/retrieval/retrieval-conventions.md) | **0/1/2 三态退出码契约**：0 有匹配、1 干净无命中、2 执行/配置错误；stdout 为空无法区分 1 和 2，必须看 stderr。`--no-config` 防止 `RIPGREP_CONFIG_PATH` 注入参数；`-- 'pattern'` 让以 `-` 开头的 pattern 不被当 flag；`--fixed-strings` 做字面匹配；一次调用只用一个输出模式；按位置路径缩小范围而不是改 pattern；**ripgrep 只产出证据，相关性排序是调用方的事** | 提示词已覆盖 1/2 区分、按 stderr 分支、缩 `path` 而非乱改 pattern。dsh `grep` **没有** `--fixed-strings`，「字面量」只能表达为「regex-safe 的转义写法」；`--no-config` / `--` 已由 `dsh-util-ripgrep` 和 `grep.ts` 内建（见 §5） |
| [Claude Code 工具描述（Piebald-AI 抄录）](https://raw.githubusercontent.com/Piebald-AI/claude-code-system-prompts/main/system-prompts/tool-description-grep.md) | **ALWAYS 用专用 Grep 工具，绝不用 Bash 跑 `grep`/`rg`**；默认输出 `files_with_matches` 只回路径省 token；内容模式才回行；regex 元字符要转义（`interface\{\}`）；跨行才开 multiline | dsh 已有 `grep` 工具，planner 白名单禁止 bash，方向一致。dsh `grep` 没有 `output_mode`，恒返回匹配行（上限 250 行），所以「先只取路径」做不到；替代做法是只对少量命中 `read offset/limit`，提示词没写不存在的参数 |
| [Explore 子代理提示词（Leonxlnx 抄录）](https://github.com/Leonxlnx/agentic-ai-prompt-research/blob/main/prompts/08_explore_agent.md) | 只读探索角色；**「尽可能并行调用 grep/read」**；用 thoroughness 级别（quick / medium / very thorough）控制成本；只读 bash 命令白名单 | dsh planner 不能派子代理（策略禁止），但「并行」和「分级」可照搬：一条消息里把互不依赖的 `grep`/`read` 一起发；一次搜索只答一个假设，避免无界扫描 |
| [Codex CLI 基础指令（openai/codex 源码）](https://github.com/openai/codex/blob/main/codex-rs/protocol/src/prompts/base_instructions/default.md) | 「搜文本用 `rg`、搜文件用 `rg --files`，比 grep/find 快」；有专用工具就优先专用工具 | 印证 `git_inspect ls-files` / 内置 `grep` 优先，别在 shell 里造搜索命令 |
| [code-structural-search（agent-studio）](https://github.com/oimiragieo/agent-studio/blob/main/.claude/skills/code-structural-search/SKILL.md) / [ast-grep 官方 AI 用法](https://ast-grep.github.io/advanced/prompting.html) | 按**代码结构**搜而不是关键词：`async function $NAME($$)`、`try { $$ } catch ($ERR) { $$ }`，适合「所有缺错误处理的 async 函数」这类问题 | planner 无 bash/AST 工具，改写成「结构型问题拆成语法锚点 grep：`async function` / `try \{` / `interface `（元字符转义）；AST 级搜索写成 executor 的显式步骤，不塞进 `verify:` 做发现」 |
| [read-first scope-size probe（nklisch/skills commit）](https://github.com/nklisch/skills/commit/ed2eff4488749c75831397d0a61b96e1139fc19d) | 派探索代理前先自己做 Glob→Grep→Read 2-5 个代表文件，再决定 dispatch 规模；小任务不派、大任务才扇出 | 与 planner「不要 subagent、直接读」的约束同构：先自己把结构摸清，别一上来扩大搜索面 |
| [systematic-debugging（obra/superpowers）](https://skillhub.360.com/skills/obra/superpowers/systematic-debugging) | Iron Law：没找到根因不许修；多层系统先跑一次收集分层证据，再分析；「3 次修复失败要质疑架构」 | 搜索只是取证：一次查询要能回答一个具体假设；反复换 pattern 盲搜属于症状修补 |

第一轮已记录、这里不重复：[mattpocock diagnosing-bugs 的 "Never log everything and grep"](https://github.com/mattpocock/skills)、Anthropic 官方 best-practices 的宽搜索隔离到 Explore agent、Claude Code 工具参考的 100 条上限语义。

## 3. 本机实测与源码核对

1. **`grep` 也会 exit 2 并丢结果**，不只是 `glob`。构造 `chmod 000` 目录作搜索根：两者都返回 `search failed (exit 2): ... Permission denied`，已找到的命中不返回。缩 `path` 到可读子目录后两者都正常。模型实际看到的是 `Error: <message>`（`dsh-tools` 只把 `error.message` 写进 tool result），**不是** `SEARCH_FAILED` / `SEARCH_ABORTED` 这些 code；page 页脚在默认 `sampleOverCapGlobResults=false` 下是 `(Showing 100 of <N> paths. Full sorted result stored at: ...)`，没有 `sampled across` 字样。
2. **`glob` 的 pattern 匹配对象与返回路径都相对 session cwd，不是相对 `path` 参数**。实测 cwd=`$HOME`、`path=github/dsh-orchestrator`：pattern `github/dsh-orchestrator/src/**/*.ts` 得 55 条，`src/**/*.ts` 得 0 条。把返回字符串原样传给 `read` 是可行的；**把 `path` 与返回字符串再拼接**才会踩坑。`grep` 的 `include` 同理。
3. **带 `**` 的 pattern 不剪枝**。`buildGlobCommand` 仅在 `path === undefined` 且每段目录匹配 `/^[\w .-]+$/` 时追加 `--glob=!** --glob={dirs}/`；`src/**/*.ts` 含 `**` 会关掉剪枝。实测从 repo 根跑 `rg --files --glob='src/**/*.ts'` 仍遍历 1484 个 node_modules 条目（仅过滤 stdout），加 `path: src` 才降到 0；从 `$HOME` 只给 pattern 不给 `path` 会撞 `Library/` 的 `Operation not permitted` 并超时。**结论：缩 `path` 和目录锚定都要做。**
4. `rg --files -g '!**/node_modules/**'` 在 probe 树里正确排除 node_modules；dsh `glob` 默认没有这个排除（命令行是 `rg --files --no-ignore --hidden ...`），这是「仓内优先 ls-files」的硬理由。
5. `git_inspect` 默认 cwd 是 `session.header.cwd`；cwd 是 `$HOME` 时 `git_inspect ["status"]` 必然 exit 128，必须显式传 `cwd: "<repo>"`。`git ls-files` 只读 `.git/index`，未 `git add` 的新文件不会列出（`--cached --others --exclude-standard` 可覆盖）；返回路径相对 repo，需加 `<repo>/` 前缀才能被 `read` 找到。
6. 并行发多个无依赖的 `grep` / `read` 可用且不增加往返延迟——与「一次搜索一个问题」配合：同一假设的多个探针并行，而不是一次宽搜。

## 4. 最终落地（不在文档里留待办措辞）

- 精确标识符：`Exact identifiers first — the pattern is a ripgrep regex, escape metacharacters (\`plannerSection\(\` not \`plannerSection(\`); a path you can spell is a \`read\`, not a search.`
- 并行/单假设：`Batch independent lookups in one message; ... grep syntax anchors with regex metacharacters escaped (\`async function\`, \`try \{\`, \`catch \(\`); AST-level search → explicit executor step, not a \`verify:\` discovery.`
- 路径规则：`glob` pattern 与 `grep` include 都相对 session cwd；返回路径可直接 `read`（cwd 外已是绝对路径）；`ls-files` 返回相对 repo，要加 `<repo>/`。

不做的事：不加 search skill、不改 planner 工具白名单（仍是只读）、不把宽搜索交给子代理（策略禁止）。

## 5. 仍然开放

- PR #19 何时合入、bump、发布并进 profile 运行时（临时 cp `lib/` 会被插件管理器全量重装冲掉）。
- 上游 `@deepseek-ai/dsh-tool-fs-search`：exit 2 且有 stdout 时返回 partial success、默认排除 node_modules、`--sort=modified` 可选化。这三点若修好，提示词里的规避清单可以瘦身。
- 已闭环：`--no-config` 由 `dsh-util-ripgrep/src/index.ts` 在每次 spawn 时固定前置；`grep` 用 `--regexp=<pattern>` / `--glob=<include>` / `-- <path>`，不存在注入面（源码核对 2026-12-09）。
