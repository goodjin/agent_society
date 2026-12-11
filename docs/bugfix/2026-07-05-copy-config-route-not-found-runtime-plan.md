# Bug Fix: 复制完整配置接口在运行态返回 not_found

## 问题描述

- 日期: 2026-07-05
- 严重程度: Medium
- 影响范围: 设置页 > 模型配置 > 扫描外部配置 > 复制完整配置

用户选中一个外部配置项后点击“复制完整配置”，前端提示 `not_found`。

## 已复现现象

- 当前运行的 Agent Society 进程监听 `8080`，命令为 `bun run start.js`。
- 进程启动时间早于新增 `copy-config` 路由的提交。
- live 请求结果:
  - `GET http://127.0.0.1:8080/api/config/external-models/scan` 返回 200
  - `POST http://127.0.0.1:8080/api/config/external-models/copy-config`
    返回 404:
    - `{"error":"not_found","path":"/api/config/external-models/copy-config"}`

## 根因分析

- 代码中已经存在后端路由 `POST /api/config/external-models/copy-config`。
- 当前 8080 进程是在路由新增前启动的，没有加载新代码。
- 因此前端新构建产物调用了新接口，但后端运行态仍是旧路由表，返回 `not_found`。

## 修复方案

1. 重启当前 8080 的 Agent Society 后端进程，让 Bun 重新加载最新代码。
2. 重新请求 `POST /api/config/external-models/copy-config`，验证不再返回路由级
   `not_found`。
3. 如果接口返回候选项不存在，则用扫描接口返回的真实候选项 `{source,id}`
   再验证完整复制路径。
4. 如需提交文档记录，则提交并推送本 bugfix 文档。

## 验证步骤

1. 重启服务后确认 8080 可访问。
2. `GET /api/config/external-models/scan` 返回候选项。
3. 使用 scan 返回的一个可导入候选项请求
   `POST /api/config/external-models/copy-config`。
4. 响应状态为 200，返回 `config.services[0].apiKey` 字段。

## 风险

- 重启会短暂中断当前 8080 服务。
- 不修改业务代码，只刷新运行态。

## 执行结果

- 已停止旧的 8080 进程。
- 已使用最新代码重新启动 Agent Society。
- 当前监听进程:
  - 端口: `8080`
  - PID: `25748`
  - 启动命令: `bun start.js --no-browser`

## 验证记录

- `GET /api/config/external-models/scan`
  - 候选项数量: `12`
- `POST /api/config/external-models/copy-config`
  - HTTP 状态: `200`
  - `ok`: `true`
  - `config.services.length`: `1`
  - `apiKeyPresent`: `true`
  - `errors`: `0`
  - `scanErrors`: `0`

验证时只检查 `apiKey` 是否存在，未在文档中记录完整密钥。
