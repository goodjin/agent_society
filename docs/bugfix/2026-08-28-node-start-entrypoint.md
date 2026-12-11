# Bug Fix: Node 启动入口无法加载

## 问题描述

- 日期：2026-08-28
- 严重程度：High
- 影响范围：本地启动、无 Bun 环境、Node/PM2 部署入口

执行 `node start.js --no-browser` 时，Node 报错无法找到
`src/platform/core/agent_society.js`。同时 `npm start`
固定调用 Bun，导致没有安装 Bun 的环境无法使用项目声明的 Node 启动方式。

## 根因分析

- 问题位置：`start.js`、`package.json`
- `start.js` 静态导入源码目录中的 `.js`，但源码实际为 TypeScript 文件。
- 编译后的 Node 可执行模块位于 `dist/`。
- `npm start` 没有构建后端，并直接依赖 Bun。
- 启动模块被测试导入时还会无条件执行 `main()`，产生启动副作用。

## 修复方案

- 启动函数动态加载 `dist/` 中的后端模块。
- `npm start` 先构建前端和后端，再使用 Node 执行入口。
- 仅在 `start.js` 被直接执行时运行 `main()`。
- 增加入口可安全导入的 Vitest 回归测试。

## 验证步骤

1. ✅ 入口回归测试通过（1/1）。
2. ✅ TypeScript 后端构建通过。
3. ✅ 执行 `npm start -- --port 8081 --no-browser`，系统初始化成功。
4. ✅ `/web/` 与 `/api/monitoring/health` 均返回 HTTP 200。

默认端口 8080 当时被本机 Java 进程占用，因此本次运行实例使用 8081。

## 设计建议

`start.js` 作为部署入口只依赖构建产物；源码开发模式由独立的 watch/dev 命令负责。
