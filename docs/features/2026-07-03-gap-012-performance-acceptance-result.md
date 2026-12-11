# GAP-012 性能验收执行结果

## 结论

已完成 `NFR-001`、`NFR-002`、`NFR-003` 的本地性能验收基准。

当前通过口径是 MessageBus 本地消息处理能力：

- 平均消息处理延迟 `<100ms`。
- 消息吞吐 `>=100 msg/s`。
- 至少 `50` 个 agent 并发队列可完整收发消息。

本 GAP 不声明真实 LLM 调用、网络通信、浏览器端渲染或端到端生产部署性能已经达标。

## 变更内容

- 重写 `test/bench/message_bench.ts`，提供可复用的 `runPrdMessageBenchmark`
  和固定格式 `prd-performance-report/v1`。
- 新增
  `test/performance/prd_performance_acceptance.test.ts`，覆盖报告结构、阈值通过和阈值失败场景。
- 更新 `scripts/performance-test.ts`，让 `npm run test:perf`
  使用同一套 PRD 性能基准，未达标时退出非 0。
- 新增
  `docs/features/performance-baseline-report.md`，记录固定报告格式、运行命令和当前基线。
- 更新 `test/prd/README.md`，加入 GAP-012 性能验收入口说明。

## 验证记录

```bash
bun test ./test/bench/message_bench.ts
```

结果：通过，输出 `PRD Performance Report`，所有指标 `pass`。

```bash
bun test test/performance/prd_performance_acceptance.test.ts
```

结果：3 pass，0 fail。

```bash
npm run test:perf
```

结果：通过，退出码 0。当前样例指标：

- `latency.averageMs`: `0.005ms`
- `throughput.messagesPerSecond`: `1084697.521 msg/s`
- `concurrency.agentCount`: `50`
- `concurrency.successRate`: `1`

## 后续注意

- 性能指标受机器负载影响，历史比较应优先看同机器、同运行时版本下的趋势。
- 当前阈值来自 PRD NFR：`<100ms`、`>=100 msg/s`、`>=50 agents`。
- 如果未来把真实 Runtime、LLM 或 UI 端到端链路纳入性能验收，需要新增独立基准，不应混入当前 MessageBus 本地基准。
