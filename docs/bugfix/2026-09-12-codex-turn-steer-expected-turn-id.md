# Bug Fix: Codex turn/steer 缺少 expectedTurnId

## 问题描述

- 日期：2026-09-12
- 严重程度：Medium
- 影响范围：Codex Agent Loop 的插话（steer）能力

对 Codex app-server 0.148 生成的 v2 JSON Schema 核查发现，`TurnSteerParams` 要求
`threadId`、`expectedTurnId`、`input` 三个必填字段，而
`CodexAppServerBackend.steer()` 只发送 `threadId` 与
`input`，真实调用会被 app-server 以参数无效拒绝。单元测试的假进程不校验参数，因此未暴露。

## 根因分析

- 位置：`src/platform/services/llm/backends/codex_app_server_backend.ts` 的
  `steer()`。
- 当前 turn 的 id 已保存在 `pending.turnId`，只是没有随请求发出。

## 修复方案

- `turn/steer` 请求附带
  `expectedTurnId: pending.turnId`；turn 尚未拿到 id 时直接报错而不是发出无效请求。
- `codex_app_server_backend.test.ts` 的 steer 用例改为断言请求参数包含
  `threadId` 与形如 `turn-*` 的 `expectedTurnId`。

## 验证步骤

1. ✅ `codex_app_server_backend.test.ts` 8/8 通过。
2. ✅ `tsc --noEmit` 通过。
3. ⚠️ 未做真实 Codex 插话验证：本机 ChatGPT 账号 Codex 用量已达上限。

## 设计建议

对接 CLI 协议的假进程测试应至少校验官方 schema 的必填字段，避免协议漂移只在真实运行时暴露。
