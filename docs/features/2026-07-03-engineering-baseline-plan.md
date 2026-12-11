# 工程基线修复计划

日期：2026-07-03

关联文档：

- `docs/features/2026-07-03-project-improvement-baseline.md`

## 目的

本计划只解决一个问题：让项目有一个可信、可重复运行的本地工程健康检查入口。

当前不进入 Agent 行为、前端页面、Runtime 业务逻辑或测试修复。先把“怎样判断项目当前是否健康”这件事收敛清楚。

## 当前问题

### 1. 依赖状态不明确

当前本地没有 `node_modules`。因此 `lint` 等依赖本地包的命令不能运行。

已观察到：

```text
npm run lint -- --max-warnings=0
sh: eslint: command not found
```

这不是代码质量结论，只说明依赖没有安装。

### 2. `type-check` 被配置兼容问题拦住

当前 `npm run type-check` 失败在 TypeScript 配置层：

```text
tsconfig.json(20,5): error TS5101: Option 'baseUrl' is deprecated and will stop functioning in TypeScript 7.0.
Specify compilerOption '"ignoreDeprecations": "6.0"' to silence this error.
```

这意味着源码真实类型错误还没有被完整暴露。

### 3. `build` 和 `build:verify` 语义冲突

当前脚本：

```json
"build": "tsc",
"build:verify": "bun run scripts/verify-build.ts"
```

当前 `tsconfig.json`：

```json
"noEmit": true
```

这会导致：

- `build` 实际不会生成 `dist`
- `build:verify` 又要求 `dist` 存在

所以 `build:verify` 现在不能作为独立验证命令。

### 4. CI 命令语义不稳定

当前脚本：

```json
"ci": "npm run type-check && npm run lint && npm run test && npm run build",
"ci:check": "npm run type-check && npm run lint && npm run build:verify"
```

问题：

- `ci` 里的 `build` 目前更像类型检查，不像构建。
- `ci:check` 依赖 `build:verify`，但没有先生成 `dist`。
- 如果依赖未安装，lint 会直接失败，错误信息容易误导。

## 第一小步的范围

只处理工程命令和配置的最小闭环。

### 包含

1. 明确依赖安装方式。
2. 修复 `type-check` 能进入源码检查阶段。
3. 明确 `build` 是否应该生成产物。
4. 调整 `build:verify` 与 `build` 的关系。
5. 记录验证命令和结果。

### 不包含

- 不清理 `.bak`、`.backup`、`.final` 文件。
- 不修复大量 TypeScript 类型错误，除非它们是阻断基线命令的入口级错误。
- 不改 Runtime、MessageBus、Agent、LLM 业务逻辑。
- 不改 prompt。
- 不接前端真实 API。
- 不整理 README。
- 不调整测试用例。

## 执行前需要确认的策略

### 策略 A：包管理器

推荐先按 Bun 收敛，理由：

- README 推荐 Bun。
- `start`、`test`、`docs:generate`、`quality` 等脚本大量使用 `bun run`。
- 仓库已有 `bun.lock`。

执行时优先使用：

```bash
bun install
```

保留：

- `bun.lock` 的必要变化

暂不主动使用：

```bash
npm install
```

除非 Bun 安装失败，或发现当前依赖锁与 npm 生态强绑定。

### 策略 B：`build` 的语义

推荐把命令语义分清：

```text
type-check  只做类型检查，不产物
build       生成后端可验证产物
build:web   生成前端产物
build:verify 验证已生成的后端产物
```

但这里有一个现实约束：当前项目源码大量使用 `.js` 后缀 import 指向 `.ts`
源文件编译产物，是否能顺利 emit 需要验证。

因此第一步不直接承诺改成完整发布构建，而是先验证可行性。

### 策略 C：TypeScript 6 兼容处理

候选方案：

1. 在 `tsconfig.json` 加：

```json
"ignoreDeprecations": "6.0"
```

优点：最小变更，能先进入源码类型检查。

缺点：只是压制弃用提示，没有解决未来 TypeScript 7 的迁移。

2. 移除 `baseUrl` 并调整 `paths`。

优点：更面向未来。

缺点：可能牵涉导入路径解析，风险更高。

本轮推荐方案 1。理由是先建立基线，不在第一步做路径系统迁移。

## 拟执行步骤

用户确认后，按以下顺序执行。

### Step 1：安装依赖

命令：

```bash
bun install
```

记录：

- 是否成功
- `bun.lock` 是否变化
- 是否产生 `node_modules`

验收：

```bash
test -d node_modules
```

### Step 2：修复 TypeScript 配置入口阻断

修改目标：

```text
tsconfig.json
```

候选最小修改：

```json
"ignoreDeprecations": "6.0"
```

验收命令：

```bash
npm run type-check
```

验收判断：

- 如果通过，记录为基线通过。
- 如果失败，记录真实源码类型错误清单，只处理阻断级别问题，不扩大修复范围。

### Step 3：确认构建产物策略

先不立即修改构建脚本，先试验：

```bash
npx tsc --outDir dist --noEmit false
```

可能结果：

- 如果能生成 `dist`，再考虑把 `build` 调整为真实构建。
- 如果不能生成，记录阻断原因，暂时把 `build` 明确为类型检查，把 `build:verify`
  标为待重构命令。

### Step 4：调整脚本语义

根据 Step 3 结果二选一。

#### 方案 4A：后端可 emit

可能修改：

```json
"type-check": "tsc --noEmit",
"build": "tsc --outDir dist --noEmit false",
"build:verify": "npm run build && bun run scripts/verify-build.ts"
```

验收：

```bash
npm run type-check
npm run build
npm run build:verify
```

#### 方案 4B：后端暂不可 emit

可能修改：

```json
"type-check": "tsc --noEmit",
"build": "npm run type-check",
"build:verify": "npm run build && bun run scripts/verify-build.ts"
```

但如果 `build:verify` 仍然依赖 `dist`，则需要进一步选择：

1. 暂时从 `ci:check` 移除 `build:verify`。
2. 或修改 `scripts/verify-build.ts`，让它在没有 `dist`
   时给出明确说明，而不是伪装成构建失败。

本轮优先选 1，避免为了验证脚本扩大改动。

### Step 5：跑最小健康检查

建议命令：

```bash
npm run type-check
npm run lint
npm run build
```

如果耗时可控，再追加：

```bash
bun test
```

记录每条命令的结果，不把历史遗留错误混成新改动问题。

## 验收标准

第一小步完成时，至少满足以下条件：

1. 文档记录清楚依赖安装方式。
2. `type-check` 不再被 TypeScript 配置弃用项拦截。
3. `build` 和 `build:verify` 的关系不再自相矛盾。
4. `ci` / `ci:check` 的含义被记录清楚，必要时做最小脚本调整。
5. 产生一份执行记录文档，说明哪些命令通过、哪些失败、失败原因是什么。

执行记录计划文件：

```text
docs/features/2026-07-03-engineering-baseline-result.md
```

## 回滚策略

如果改动导致状态更差，回滚本小步涉及文件即可：

- `tsconfig.json`
- `package.json`
- `bun.lock`
- `scripts/verify-build.ts`，如果本轮实际修改了它
- 本轮新增结果文档不回滚，保留失败记录

不使用破坏性 git 命令。需要回滚时使用定向补丁。

## 建议提交范围

如果用户确认执行并通过验收，建议单独提交一次：

```text
docs + engineering baseline scripts/config only
```

提交内容只包含：

- 本计划文档
- 执行结果文档
- 工程基线相关配置或脚本
- 必要的 lockfile 变化

不混入业务代码改动。
