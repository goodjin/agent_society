# Agent Society 项目完善基线分析与第一步计划

日期：2026-07-03

## 目标

本轮工作先不修改业务代码，先建立可追溯的项目完善基线：

1. 理清项目当前定位、模块边界和运行入口。
2. 记录当前可复现的工程状态。
3. 找出最适合先处理的一小步，避免一开始就做大范围重构。
4. 后续每一步都先有计划文档，再经确认执行。

## 当前项目定位

Agent
Society 是一个本地运行的自组织多智能体协作框架。它的核心不是固定工作流，而是让根智能体接收用户需求后，通过工具创建角色、创建子智能体、发送消息、操作工作空间、写入工件，并把协作结果返回给用户。

主要链路：

```text
用户提交需求
  -> AgentSociety 创建任务与工作空间
  -> Root/Messenger 智能体分析需求
  -> 通过组织原语创建角色和子智能体
  -> 子智能体使用 LLM、文件、命令、HTTP、多模态、工件等工具执行任务
  -> 结果通过消息、工件和工作空间返回
```

## 主要代码结构

```text
start.js                         启动入口，加载配置并创建 AgentSociety
src/platform/core/               核心入口、Runtime、消息总线、组织原语
src/platform/runtime/            消息处理、LLM 调用、工具执行、上下文构建、生命周期
src/platform/services/           LLM、HTTP、工件、工作空间、任务、存储、监控、安全等服务
src/agents/                      Agent、Root Agent、行为定义
web/modern/                      React/Vite 管理界面
config/                          app、LLM、多模态、提示词、工具描述等配置
test/                            单元、集成、Web、性能等测试
```

## 已验证事实

### 仓库状态

- 当前分支：`master`
- 工作区：检查时为干净状态
- 根目录没有 `AGENTS.md`
- 项目内有 `src/agents/agents.md`，更像业务文档，不是仓库级协作指令

### 本地环境

- Bun：`1.3.10`
- Node.js：`v25.9.0`
- npm：`11.12.1`
- `node_modules`：当前不存在

### 工程体检命令

#### `npm run type-check`

结果：失败。

失败点：

```text
tsconfig.json(20,5): error TS5101: Option 'baseUrl' is deprecated and will stop functioning in TypeScript 7.0.
Specify compilerOption '"ignoreDeprecations": "6.0"' to silence this error.
```

含义：当前类型检查没有进入真实源码检查阶段，先被 TypeScript
6 的配置兼容问题拦住。

#### `npm run build:verify`

结果：失败。

失败点：

```text
Build output directory not found: /Users/jin/gitee/agent_society/dist
```

含义：验证脚本假设已经存在
`dist`，但当前仓库未先生成构建产物；构建验证命令不能作为独立健康检查使用。

#### `npm run lint -- --max-warnings=0`

结果：失败。

失败点：

```text
sh: eslint: command not found
```

含义：当前未安装依赖，lint 基线暂时不可用。这里先不自动安装依赖，避免把依赖安装带来的文件变化混入分析阶段。

### 结构性观察

- 源码、测试和前端合计约 656 个 TS/TSX/JS 文件。
- 仓库中存在约 79 个 `.bak`、`.backup`、`.final` 这类备份或迁移残留文件。
- 核心路径中存在较多 `@ts-nocheck`、`eslint-disable`。
- Web 现代前端中仍有多处模拟数据，例如 Dashboard、Agents、Messages、Monitoring。
- README 和真实源码有一定错位：README 多处仍按 `.js`
  结构描述，实际核心源码主要是 `.ts`。
- `package.json` 的 `build` 为 `tsc`，但 `tsconfig.json` 里配置了
  `noEmit: true`，这与 `build:verify` 期望 `dist` 的行为存在冲突。

## 主要风险判断

### 1. 工程基线不可验证

当前 `type-check`、`lint`、`build:verify`
都不能给出可用结论。后续如果直接改业务逻辑，很难判断是新改动引入问题，还是原有基线就不可用。

### 2. 源码和历史备份混杂

大量 `.bak`、`.backup`、`.final`
文件会增加搜索噪音，也可能让维护者误读真实入口。短期不建议直接删除，但需要先建立清单和保留规则。

### 3. 类型系统保护弱

`strict: false` 加上大量
`@ts-nocheck`，说明 TypeScript 目前更多是语法组织工具，不是可靠的行为保护网。后续改 Runtime、Agent、消息协议时风险较高。

### 4. 前后端真实状态不完全闭合

后端 API 比较丰富，但前端仍有若干页面使用模拟数据。用户通过 UI 看到的状态，未必等于 Runtime 真实状态。

### 5. 产品文档偏理想状态

PRD 和架构文档写得完整，但有些“已实现”需要用测试、启动和实际 API 行为逐项验证。后续文档应区分“设计目标”“代码存在”“运行验证通过”。

## 建议的工作方法

后续每次只推进一小步：

1. 先写计划文档，放在 `docs/features/`。
2. 用户确认后再改代码或配置。
3. 每步只绑定一个可验证目标。
4. 每步结束记录：
   - 修改了什么
   - 没改什么
   - 跑了哪些命令
   - 通过/失败原因
   - 下一步建议
5. 功能完成或 bugfix 完成后再提交并推送。

## 第一小步建议

第一步不要碰 Agent 行为和业务逻辑，先做“工程基线修复与验证计划”。

### 目标

让项目至少具备一个可信的本地健康检查入口，能回答：

```text
当前代码是否能完成类型检查？
当前依赖是否安装完整？
当前 build/build:verify 的语义是否一致？
```

### 第一小步范围

只处理以下内容：

1. 梳理 `package.json`、`tsconfig.json`、`scripts/verify-build.ts` 之间的冲突。
2. 决定 `build` 是只做类型检查，还是应该真实输出到 `dist`。
3. 给出最小修改方案。
4. 用户确认后再执行。

### 暂不处理

- 不清理 `.bak` 文件。
- 不重构 Runtime。
- 不改 Agent prompt。
- 不接前端真实 API。
- 不修测试集。
- 不改 LLM、多模态、工作空间业务行为。

## 待确认问题

1. 后续是否允许我先安装依赖并保留 `package-lock.json` / `bun.lock` 的变化？
2. 这个项目后续运行环境优先按 Bun 还是 Node/npm 来收敛？
3. `build` 的期望产物是后端 `dist`、前端 `web/modern/dist`，还是两者都要？

## 下一份文档

如确认第一小步，我会新增：

```text
docs/features/2026-07-03-engineering-baseline-plan.md
```

该文档只规划工程基线修复，不进入业务功能完善。
