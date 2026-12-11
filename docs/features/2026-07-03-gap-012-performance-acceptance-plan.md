# GAP-012 性能验收计划

## 范围

补消息延迟、吞吐、50 agent 并发的可复现基准，覆盖
`NFR-001`、`NFR-002`、`NFR-003`。

## 非范围

- 不立即做性能优化。
- 不使用真实外部 LLM 做基准。
- 不把性能测试放在所有本地开发默认流程中强制运行。

## 涉及文件

- `test/bench/message_bench.ts`
- `test/performance/`
- `scripts/performance-test.ts`
- `package.json`
- `docs/features/performance-baseline-report.md`

## 任务步骤

- `T-01` 固定性能基准环境和 mock 策略，排除真实网络和 LLM 波动。
- `T-02` 补消息延迟和吞吐基准，目标分别对应 `<100ms`、`>=100 msg/s`。
- `T-03` 补 50 agent 并发基准，输出成功率、耗时和资源信息。
- `T-04` 生成固定格式性能报告，并定义失败时返回非 0 或明确告警的规则。

## 验收标准

- 性能报告包含 latency、throughput、concurrency 三类指标。
- 基准可重复运行，输出格式固定。
- 未达标时能明确指出未达标指标。

## 验证命令

- `npm run test:perf`
- `bun test ./test/bench/message_bench.ts`
- `bun test test/performance/prd_performance_acceptance.test.ts`

## 回滚/风险

- 回滚方式：恢复性能脚本和报告模板。
- 风险：性能验收容易受机器负载影响；应记录硬件、Node/Bun 版本和重复次数，不把单次波动当作代码退化。
