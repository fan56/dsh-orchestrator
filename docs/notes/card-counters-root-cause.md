# Card counters — root cause

Date: 2026-12-11
Scope: "executor 的 think 和 tool 的计数器好像没有正常工作" (user report)

## Symptom, reproduced live

Web profile GUI, session `计数器与思考流显示修复` (this session), captured in
`02-forensic-live-dom.json`:

| card | data-closed | `.dsh-orc-activity` row | `.dsh-orc-cardMetrics` |
|---|---|---|---|
| planner (direct answer) | 1 | absent | absent |
| planner (handed off) | 1 | absent | `68 commands · 6 failed · 19 thinking blocks` |
| **executor (live)** | **0** | **absent** | **absent** |

A live executor card renders **no counter at all** — not a stale number, not a
zero: the row does not exist. The user reported the counter "not working".

## Root cause

The **installed** client in the web profile is **1.2.0**, which hardcodes the
phase for a live card to `null`:

```js
// web profile, @aiwayds/dsh-orchestrator@1.2.0, client/index.js:2944
const phase = closed ? phaseOf(data) : null
```

`activityNode` is built only under `if (!closed && phase !== null)` and
`renderCardMetrics()` returns `null` for a `null` phase, so a live card gets
neither the animated activity row nor the metrics row. The counter is therefore
invisible for the entire duration of a phase and only appears after the phase
closes — which is exactly the "10–20 分钟无更新 / 计数器不动" complaint.

The repo source at HEAD (**1.3.0**) already fixed this:

```js
// repo HEAD, client/index.js:3072
const phase = closed ? phaseOf(data) : livePhase
```

where `livePhase` is `normalizeActivity(liveView.phase)` read through
`props.useProjection('orchestrator')`. So the counter defect the user sees is a
**stale installed version**, not a defect in the current source.

## What is NOT the cause (checked, so the fix does not chase it)

1. **`sameView()` omits `phase`** (`src/projection.ts:475-500`). This is a real
   latent hazard — `orchestratorView()` reuses the previous view object by
   content and the host pushes with `Object.is` — but it does not produce the
   reported symptom. Replaying this session's real 664-event log through
   `lib/projection.js` (`01-root-cause.log`) shows **365 view pushes and 0
   phase changes swallowed**: every phase delta is accompanied by an `activity`
   or `sessionActivity` delta, which `sameView` does compare, so a new view
   object is always produced. The omission is still worth closing, because a
   hypothetical event that changes only `phase` would be dropped.

2. **`useProjection` is not passed to keyed chat-node components.** The host
   slot catalog (`dsh-cordis-client-runner/src/client/slot-catalog.ts`) lists
   `useProjection: UseProjection` among the **standardProps** of
   `conversation.chat.node`, and the live 1.2.0 card already received it
   (the dock renders through the same prop). So the live data is available.

3. **Projection counters are wrong.** They are not: the replay's final
   `view.phase` is `{toolCalls:51, toolFailures:1, reasoningBlocks:17, byTool:{…}}`,
   matching the session's real tool calls.

## Think counter granularity (separate, real limitation)

`reasoningBlocks` is folded only when a whole `assistant/message` event lands
(`src/projection.ts:849-876`); reasoning has no event of its own. A long
thinking window therefore produces **no host event at all**, so the think
counter cannot tick during it — it jumps when the message is committed. Making
it tick per token would require observing `StreamChunk` reasoning deltas in
`adapter.stream()` (currently passed through untouched), which is out of scope
here and is not what the user asked for.

## Conclusion / what to fix

- The visible defect is closed by **shipping the current source (1.3.0+)** to
  the profiles still on 1.2.0. No client code change is needed for it.
- `sameView()` is hardened to compare `phase` anyway (defence in depth; it can
  only ever prevent a dropped push).
- The planner-card streaming think text is a genuinely new feature (requirement 2).
