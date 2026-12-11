# 工程基线执行结果

日期：2026-07-03

关联文档：

- `docs/features/2026-07-03-project-improvement-baseline.md`
- `docs/features/2026-07-03-engineering-baseline-plan.md`

## 执行范围

本次只执行第一小步：工程基线修复与验证。

实际处理内容：

1. 使用 Bun 安装依赖。
2. 让 `type-check` 使用本地 TypeScript 并通过。
3. 增加后端 build 专用 TypeScript 配置。
4. 调整 `build` / `build:verify` 语义，使其能真实生成并验证 `dist`。
5. 修复一个阻断 emit 的 `.ts` 后缀导入。
6. 修复构建验证脚本对 `.d.ts` 文件的识别。
7. 收敛 lint 扫描范围，记录剩余 lint 历史问题。

未处理内容：

- 未清理 `.bak`、`.backup`、`.final` 文件。
- 未重构 Runtime、Agent、MessageBus、LLM、工作空间或多模态逻辑。
- 未批量修复 lint 历史问题。
- 未修复或扩展测试集。
- 未接前端真实 API。
- 未更新 README。

## 分支

本次工作在以下分支执行：

```text
codex/engineering-baseline
```

## 依赖安装

执行命令：

```bash
bun install
```

结果：通过。

关键信息：

```text
472 packages installed
Saved lockfile
```

影响：

- 生成本地 `node_modules`
- 更新 `bun.lock`

说明：

安装依赖后，`npm run type-check` 使用本地
`typescript@5.9.3`。此前失败的 TypeScript 6 `baseUrl`
弃用错误，是因为没有本地依赖时命令落到了环境里的其他 TypeScript 版本。

## 类型检查

执行命令：

```bash
npm run type-check
```

结果：通过。

输出：

```text
> type-check
> tsc --noEmit
```

结论：

当前 `src/**/*` 在现有 `tsconfig.json` 下可以完成类型检查。

## 构建策略验证

初始试验：

```bash
npx tsc --outDir dist --noEmit false
```

结果：失败。

原因：

```text
Option 'allowImportingTsExtensions' can only be used when either 'noEmit' or 'emitDeclarationOnly' is set.
```

继续试验：

```bash
npx tsc --outDir dist --noEmit false --allowImportingTsExtensions false
```

结果：失败。

原因：

```text
src/platform/utils/logger/logger_factory.ts 中有两个 .ts 后缀导入
```

处理：

将 `src/platform/utils/logger/logger_factory.ts` 中的导入从：

```ts
from './structured_logger.ts'
from './log_storage.ts'
```

改为项目现有 ESM 编译风格：

```ts
from './structured_logger.js'
from './log_storage.js'
```

## 脚本与配置调整

新增：

```text
tsconfig.build.json
```

用途：

- 继承 `tsconfig.json`
- 关闭 `noEmit`
- 关闭 `allowImportingTsExtensions`
- 输出到 `dist`
- 生成 `.d.ts` 和 `.d.ts.map`

调整 `package.json`：

```json
"build": "tsc -p tsconfig.build.json",
"build:verify": "npm run build && bun run scripts/verify-build.ts",
"lint": "eslint src test scripts",
"lint:fix": "eslint src test scripts --fix"
```

调整 `scripts/verify-build.ts`：

```ts
const ext = file.endsWith('.d.ts')
  ? 'd.ts'
  : file.split('.').pop() || 'unknown';
```

原因：

原脚本把 `.d.ts` 统计成 `.ts`，导致声明文件存在时仍然误判失败。

## 构建验证

执行命令：

```bash
npm run build
```

结果：通过。

执行命令：

```bash
npm run build:verify
```

结果：通过。

关键输出：

```text
Total Files: 984
Total Size: 5.42 MB

File Types:
   .map: 328 (33.3%)
   .js: 328 (33.3%)
   .d.ts: 328 (33.3%)

PASS: Build output exists
PASS: Build size is reasonable (< 50MB)
PASS: JavaScript files present
PASS: TypeScript declaration files present
```

本地文件系统观察：

```text
dist 文件数：984
dist 目录大小：7.5M
```

说明：

`scripts/verify-build.ts` 使用原始字节数统计为 5.42 MB；`du -sh dist`
按文件系统占用显示为 7.5M，二者口径不同。

## Lint 验证

第一次执行：

```bash
npm run lint
```

在原始脚本 `"lint": "eslint"` 下失败，输出极大。

主要问题：

- 默认扫描了根目录临时脚本。
- 扫描了旧 Web 静态文件和构建产物。
- 扫描了刚生成的 `dist`。
- 大量浏览器/Node globals 未按环境分开配置。

处理：

将 lint 范围收敛为：

```json
"lint": "eslint src test scripts"
```

第二次执行：

```bash
npm run lint
```

结果：仍失败。

统计：

```text
26603 problems (24285 errors, 2318 warnings)
20498 errors and 145 warnings potentially fixable with --fix
```

主要类型：

- `scripts/*.js` / `.cjs` / `.mjs` 的 Node globals 配置不完整，例如
  `console`、`process`、`fetch`。
- `src/frontend` 有浏览器 globals 误报，例如
  `fetch`、`URL`、`AbortController`、`Response`。
- `test/**/*.ts` 不在当前 `tsconfig.json` include 中，导致
  `parserOptions.project` 报错。
- 大量历史格式规则问题，例如 quotes、curly、operator-linebreak、trailing
  spaces。
- `@typescript-eslint/prefer-nullish-coalescing` 在 `strictNullChecks`
  未开启时持续产生规则级警告。

结论：

lint 入口已比原来更可控，但 lint 基线仍不通过。后续应单独规划 lint 基线，不应混在本次工程 build 基线里批量修。

## 测试入口

执行命令：

```bash
bun test
```

结果：通过，退出码 0。

观察：

当前 Bun 只运行了少量可识别测试入口，例如：

- `test/task_recovery_test.mjs`
- `test/tool_argument_validation.test.js`

输出中 `tool_argument_validation` 显示：

```text
测试结果: 5 通过, 0 失败
```

结论：

`bun test` 入口可运行，但它不代表整个 `test/`
目录所有测试都被纳入。测试分层和覆盖范围需要后续单独规划。

## 当前健康检查状态

| 命令                   | 状态 | 说明                                   |
| ---------------------- | ---- | -------------------------------------- |
| `bun install`          | 通过 | 依赖安装完成，更新 `bun.lock`          |
| `npm run type-check`   | 通过 | 当前 `src/**/*` 类型检查通过           |
| `npm run build`        | 通过 | 生成后端 `dist`                        |
| `npm run build:verify` | 通过 | 验证 `dist` 文件数、大小、JS、声明文件 |
| `npm run lint`         | 失败 | 仍有大量历史 lint 问题                 |
| `bun test`             | 通过 | 测试入口可运行，但覆盖范围有限         |

## 本步结论

第一小步已完成核心目标：

1. 依赖安装方式明确为优先 Bun。
2. 类型检查恢复可用。
3. 后端构建可以真实生成 `dist`。
4. `build:verify` 不再依赖不存在的产物，可以独立完成 build + verify。
5. lint 的问题从“扫描范围失控”推进到“历史规则债务清单”，但尚未修复。

## 后续建议

下一步不建议直接处理业务功能。建议先做第二小步：

```text
docs/features/2026-07-03-lint-baseline-plan.md
```

目标只处理 lint 基线：

1. 按环境拆分 ESLint 配置：Node scripts、browser frontend、tests。
2. 让 `npm run lint` 至少不因为环境 globals 和 parser project 配置失败。
3. 将大规模历史风格问题分为可自动修复和需人工确认两类。
4. 决定 CI 阶段先纳入哪一部分 lint。

暂不建议在下一步修 Runtime 或前端 API，因为 lint/测试基线仍然会影响后续回归判断。
