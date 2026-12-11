# sch-003 turn 压缩审查修复计划

## 背景

审查 `sch-003-turn-range-compression` 时，顺序调用已经能按 10 个已闭合 turn 形成
`1-10`、`11-20` 区间，并通过已有测试验证。但 `maybeCompress()`
在摘要生成前只读取一次已有摘要；如果同一 agent 的压缩在并发路径中同时触发，两个调用可能同时判断同一 range 未压缩，随后重复写入
`compressionSummaries` 和 `history_summary`。

## 修复范围

- 在 `TurnCompressionManager` 内增加 agent/range 级别的 in-flight 去重。
- 摘要生成后、写入前再次读取
  `compressionSummaries`，避免并发或多个 manager 实例造成重复写入。
- 补充边界测试：
  - 同一 range 并发触发只写入一次摘要。
  - summarizer 失败时不写入摘要和 `history_summary`，原始 turn/record 保留。
  - failed/interrupted/replied 都作为已闭合业务 turn 参与 10-turn 区间。
  - 不同 agent 的压缩互相隔离。

## 验证

- `bun test test/platform/turn_compression_manager.test.js test/platform/context_assembler.test.js test/platform/runtime_llm_structured_context.test.js`
- `npm run type-check`
