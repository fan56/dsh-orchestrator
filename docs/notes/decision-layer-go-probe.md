# Go / Zen 决策端点探针（2026-12-05）

目的：定谳「OpenCode Go 端点到底能不能跑 jev」的争议。
背景矛盾：[nenya 2026-10 实测](https://github.com/gumieri/nenya/blob/main/docs/SYSTEM_ONE.md) 称
`/zen/go/v1/systemone` 对 jev 返回 `400 Model is unavailable`；而
[Go 官方文档](https://opencode.ai/docs/console/go/)（2026-12-01 更新）写的是
`POST https://opencode.ai/inference/go/systemone/v1/systemone`，model `jev-1.14`
与 `gemini-decision-1` 都在 Go 的决策模型表里。

## 探针

用本机 dsh 凭证服务里的 Go key（ref `OPENCODE_GO_API_KEY`）发四个最小 noul 请求，
每个请求一个 choice 无关的 yes/no 问题。**表中不含任何密钥值。**

| # | 端点 | model | 请求字段 | HTTP | 答案字段 | 结论 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `go` / `https://opencode.ai/inference/go/systemone/v1/systemone` | `jev-1.14` | `state` | **200** | `type`, `noul` | ✅ Go 端点跑 jev 正常 |
| 2 | 同上 | `gemini-decision-1` | `input` | **200** | `type`, `noul`, `confidence` | ✅ Go 端点跑 gemini 正常 |
| 3 | `zen` / `https://opencode.ai/inference/systemone/v1/systemone` | `jev-1.14` | `state` | 402 | —（`error`） | 余额不足，非端点问题 |
| 4 | 同上 | `gemini-decision-1` | `input` | 402 | —（`error`） | 同上 |

zen 的 402 报文原文（截断）：`This model is from OpenCode API, which is billed from
your balance, not your Go subscription.` —— 即 zen 路径要求 Console 余额，
与 Go 订阅是两条计费线。这与探针目标无关，`zen` 后端本就标为 reserved。

## 结论

1. **Go 端点对 jev 可用**。nenya 的 400 记的是旧路径 `/zen/go/v1/systemone`；
   官方 12-01 文档迁到 `/inference/go/systemone/v1/systemone` 后不再复现。
   我们的 `backends.ts` 用的正是新路径，model 默认 `jev-1.14`。
2. **gemini-decision-1 经 Go 网关返回的是 Jev 形状**（`noul` 字段），不是 Google
   直连那种 `{type:"yes_no", probability}`。因此 `transport.ts` 的
   `probability`→`noul` 映射在 Go 路径上不会被触发——它保留为「直连 Google
   Developer API 时的兼容层」，那天真走直连才会有用。两条路径都能过
   `normalizeAnswers` 的严格校验。
3. **决策请求不需要 `x-opencode-session`**，与 Go 文档一致（"Decision and
   embedding requests don't need x-opencode-session"）。
4. gemini 的响应多一个 `confidence` 字段（jev 的 noul 答案没有），jev-core 的
   校验器只读它需要的字段，多余字段被忽略，不影响判定。

## 复现方式

```bash
GO_KEY=$(security find-generic-password -s opencode-go -w 2>/dev/null)  # 本机没有这条
# 实际来源：dsh 凭证服务 ref OPENCODE_GO_API_KEY（~/.dsh/.credentials.yaml）
curl -sS -o /tmp/b.json -w '%{http_code}\n' https://opencode.ai/inference/go/systemone/v1/systemone \
  -H "content-type: application/json" -H "authorization: Bearer $GO_KEY" \
  -d '{"model":"jev-1.14","state":"w","questions":{"q":{"type":"noul","instructions":"w","criteria":{"true":"t","false":"f"}}}}'
python3 -c 'import json;d=json.load(open("/tmp/b.json"));print(sorted(d["answers"]["q"]))'
```
