# decision 层凭证核验（2026-12-05，只读）

用途：确认 `src/decision/` 三个后端各自的 key 在本机是否可达，以及它们实际存放在哪里。
**本表只记录存在性与 account 名，不含任何密钥值。**

## macOS Keychain（`security find-generic-password -s <service>`）

| service | 是否存在 | account | 备注 |
| --- | --- | --- | --- |
| `jev-typesafe` | ❌ 否（exit 44） | — | 原计划的 native service 名，本机不存在 |
| `typesafe.ai` | ✅ 是（exit 0） | `fan56-main (Lyon Org / qingguee@gmail.com)` | **jev-core 的 DEFAULT keychain service**，native key 实际在这里 |
| `opencode-go` | ❌ 否（exit 44） | — | Go key 不在钥匙串 |
| `opencode-zen-inference` | ✅ 是（exit 0） | `opencode zen inference` | zen 免费档 key |
| `gemini-decisions` | ❌ 否（exit 44） | — | 本机无人写过这个名字 |
| `gemini-api-key` | ✅ 是（exit 0） | `qingguee` | Google AI Studio key |
| `gemini` | ✅ 是（exit 0） | `antigravity` | Antigravity CLI 的账号记录，不是 AI Studio key |

## dsh 凭证库

`~/.dsh/.credentials.yaml` 的 `refs:` 段有 **`OPENCODE_GO_API_KEY`**（另有 ZAI/DEEPSEEK/FEISHU/XIAOMI/MINIMAX 等）。
这是 dsh 的 ref 平面，不是进程环境变量——`env | grep OPENCODE` 为空。`src/decision/key.ts` 需要从 refs 平面
（或该文件）读 Go key，只读 `process.env` 会永远拿不到它。

## 对实现的直接结论

1. **native**：keychainByDefault 应指向 **`typesafe.ai`**（jev-core 默认），不是 `jev-typesafe`。也可 env `TYPESAFE_API_KEY`。
2. **go**：`opencode-go` 不存在于钥匙串，key 在 `~/.dsh/.credentials.yaml` 的 `OPENCODE_GO_API_KEY` ref。
   `key.ts` 的 go 分支必须读 refs 平面 + env `OPENCODE_GO_API_KEY`，钥匙串作为第三档（用户以后可自行写入）。
3. **gemini**：`gemini-decision-1` 走 opencode Go 端点时**用 Go key**，不需要单独的 Google key；
   `gemini-api-key` 存在只说明本机有 AI Studio key，本批不用它。

真机验收时三把 key 里 go 与 native 都可达，zen 暂不启用。
