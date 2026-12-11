# Lint Baseline Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use
> superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use
> checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make `npm run lint` a trustworthy engineering signal by separating
environment/config failures from historical code-style debt.

**Architecture:** Keep the current flat ESLint config, but split it by file
environment: shared TypeScript source, browser-facing frontend code, Node
scripts, and test files. Do not mass-format or bulk-fix legacy code in this
step; produce a stable lint entrypoint and a documented residual debt list.

**Tech Stack:** ESLint flat config, `@typescript-eslint/parser`, TypeScript,
Bun/npm scripts.

---

## Context

This plan follows:

- `docs/features/2026-07-03-project-improvement-baseline.md`
- `docs/features/2026-07-03-engineering-baseline-plan.md`
- `docs/features/2026-07-03-engineering-baseline-result.md`

Current status from the engineering baseline:

- `npm run type-check` passes.
- `npm run build:verify` passes.
- `bun test` exits 0, but only runs a limited subset of tests.
- `npm run lint` fails with `26603 problems`.

The lint failure currently mixes several categories:

- real code/style issues,
- missing browser globals,
- missing Node globals for `.mjs` / `.cjs`,
- `parserOptions.project` failures for tests excluded by `tsconfig.json`,
- rules that require `strictNullChecks` while `strict` is currently false.

This step should make those categories visible and controllable.

## Files

Modify:

- `eslint.config.js`
  - Split flat config entries by environment.
  - Add browser globals for frontend code.
  - Add Node globals for scripts and config files, including `.mjs` and `.cjs`.
  - Avoid type-aware parser project failures on test files excluded from
    `tsconfig.json`.
  - Disable or scope rules that are invalid without `strictNullChecks`.

- `package.json`
  - Keep `lint` as the main source signal.
  - Add focused scripts for diagnostics, such as `lint:src`, `lint:scripts`, and
    `lint:tests`, only if useful during implementation.

Create:

- `docs/features/2026-07-03-lint-baseline-result.md`
  - Record commands run, pass/fail status, remaining problem classes, and next
    recommendation.

Do not modify:

- Runtime behavior.
- Agent prompts.
- Web UI behavior.
- Test logic.
- Source files only to satisfy style rules, unless the touched file is
  `eslint.config.js` or `package.json`.

## Task 1: Capture A Compact Current Lint Snapshot

**Files:**

- Read: `eslint.config.js`
- Read: `package.json`
- Create later: `docs/features/2026-07-03-lint-baseline-result.md`

- [ ] **Step 1: Run focused lint commands without changing code**

Run:

```bash
npm run lint -- --format json --output-file /tmp/agent-society-lint-before.json || true
```

Expected:

```text
Command exits non-zero but writes /tmp/agent-society-lint-before.json
```

- [ ] **Step 2: Summarize categories from JSON**

Run:

```bash
node - <<'NODE'
const fs = require('fs');
const data = JSON.parse(fs.readFileSync('/tmp/agent-society-lint-before.json', 'utf8'));
const byRule = new Map();
const byDir = new Map();
for (const file of data) {
  const rel = file.filePath.replace(process.cwd() + '/', '');
  const dir = rel.split('/').slice(0, 2).join('/');
  byDir.set(dir, (byDir.get(dir) || 0) + file.errorCount + file.warningCount);
  for (const msg of file.messages) {
    const rule = msg.ruleId || 'parser';
    byRule.set(rule, (byRule.get(rule) || 0) + 1);
  }
}
console.log('Top rules');
console.table([...byRule.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20));
console.log('Top dirs');
console.table([...byDir.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20));
NODE
```

Expected:

```text
Outputs a compact top-rules and top-dirs table.
```

- [ ] **Step 3: Record key observations in the result doc draft**

Add a section to `docs/features/2026-07-03-lint-baseline-result.md`:

````markdown
## Before Snapshot

Command:

```bash
npm run lint -- --format json --output-file /tmp/agent-society-lint-before.json || true
```
````

Summary:

- Top rule failures: paste the top five rows from the `Top rules` table produced
  by Step 2.
- Top directories: paste the top five rows from the `Top dirs` table produced by
  Step 2.
- Interpretation: current lint output is dominated by configuration/environment
  mismatches plus historical style debt.

````

## Task 2: Split ESLint Environments

**Files:**

- Modify: `eslint.config.js`

- [ ] **Step 1: Add shared globals helpers at the top of `eslint.config.js`**

Replace the top import block:

```js
import eslint from '@eslint/js';
import tseslint from '@typescript-eslint/eslint-plugin';
import tsparser from '@typescript-eslint/parser';
````

with:

```js
import eslint from '@eslint/js';
import tseslint from '@typescript-eslint/eslint-plugin';
import tsparser from '@typescript-eslint/parser';

const nodeGlobals = {
  Bun: 'readonly',
  Buffer: 'readonly',
  __dirname: 'readonly',
  __filename: 'readonly',
  console: 'readonly',
  fetch: 'readonly',
  global: 'readonly',
  module: 'readonly',
  process: 'readonly',
  require: 'readonly',
  setTimeout: 'readonly',
  clearTimeout: 'readonly',
};

const browserGlobals = {
  AbortController: 'readonly',
  Blob: 'readonly',
  File: 'readonly',
  FileReader: 'readonly',
  FormData: 'readonly',
  Headers: 'readonly',
  Image: 'readonly',
  Request: 'readonly',
  RequestInit: 'readonly',
  Response: 'readonly',
  URL: 'readonly',
  URLSearchParams: 'readonly',
  WebSocket: 'readonly',
  Worker: 'readonly',
  atob: 'readonly',
  btoa: 'readonly',
  clearInterval: 'readonly',
  clearTimeout: 'readonly',
  console: 'readonly',
  document: 'readonly',
  fetch: 'readonly',
  localStorage: 'readonly',
  navigator: 'readonly',
  requestAnimationFrame: 'readonly',
  setInterval: 'readonly',
  setTimeout: 'readonly',
  window: 'readonly',
};

const testGlobals = {
  afterAll: 'readonly',
  afterEach: 'readonly',
  beforeAll: 'readonly',
  beforeEach: 'readonly',
  describe: 'readonly',
  expect: 'readonly',
  it: 'readonly',
  jest: 'readonly',
  test: 'readonly',
  vi: 'readonly',
};
```

- [ ] **Step 2: Narrow the type-aware TypeScript config to source files**

Change:

```js
files: ['src/**/*.ts', 'test/**/*.ts'],
```

to:

```js
files: ['src/**/*.ts'],
```

Expected effect:

```text
test/**/*.ts no longer fails because it is excluded from tsconfig.json.
```

- [ ] **Step 3: Use `nodeGlobals` in the source TypeScript config**

Replace the inline globals object in the first TypeScript config with:

```js
globals: nodeGlobals;
```

- [ ] **Step 4: Add a browser override for frontend TypeScript service files**

Add this config object after the first TypeScript source config:

```js
{
  files: ['src/frontend/**/*.ts', 'src/frontend/**/*.tsx'],
  languageOptions: {
    parser: tsparser,
    parserOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module'
    },
    globals: {
      ...browserGlobals,
      ...nodeGlobals
    }
  },
  plugins: {
    '@typescript-eslint': tseslint
  },
  rules: {
    '@typescript-eslint/no-explicit-any': 'warn',
    '@typescript-eslint/no-unused-vars': [
      'error',
      {
        argsIgnorePattern: '^_',
        varsIgnorePattern: '^_',
        caughtErrorsIgnorePattern: '^_'
      }
    ],
    '@typescript-eslint/prefer-nullish-coalescing': 'off',
    '@typescript-eslint/no-unnecessary-type-assertion': 'off',
    'no-console': ['warn', { allow: ['warn', 'error', 'info'] }],
    'no-undef': 'off'
  }
}
```

Rationale:

```text
The existing frontend services are outside the built `web/modern` app but use browser APIs. This override removes false environment failures without approving all style debt.
```

- [ ] **Step 5: Expand the scripts/config override**

Change:

```js
files: ['scripts/**/*.js', '*.config.js'],
```

to:

```js
files: ['scripts/**/*.{js,cjs,mjs,ts}', '*.{config.js,config.ts}', '*.config.js'],
```

Replace its globals object with:

```js
globals: nodeGlobals;
```

Add these rules inside that object:

```js
'no-console': 'off',
'no-undef': 'off',
'@typescript-eslint/no-var-requires': 'off'
```

- [ ] **Step 6: Add a test override**

Add this config object before the final `ignores` block:

```js
{
  files: ['test/**/*.{js,ts,mjs,cjs}'],
  languageOptions: {
    parser: tsparser,
    parserOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module'
    },
    globals: {
      ...nodeGlobals,
      ...browserGlobals,
      ...testGlobals
    }
  },
  plugins: {
    '@typescript-eslint': tseslint
  },
  rules: {
    '@typescript-eslint/no-explicit-any': 'off',
    '@typescript-eslint/no-unused-vars': [
      'warn',
      {
        argsIgnorePattern: '^_',
        varsIgnorePattern: '^_',
        caughtErrorsIgnorePattern: '^_'
      }
    ],
    '@typescript-eslint/prefer-nullish-coalescing': 'off',
    '@typescript-eslint/no-unnecessary-type-assertion': 'off',
    'no-console': 'off',
    'no-empty': 'warn',
    'no-undef': 'off'
  }
}
```

- [ ] **Step 7: Disable `prefer-nullish-coalescing` in the shared source
      config**

Change:

```js
'@typescript-eslint/prefer-nullish-coalescing': 'warn',
```

to:

```js
'@typescript-eslint/prefer-nullish-coalescing': 'off',
```

Rationale:

```text
This rule prints a warning for every TypeScript file because strictNullChecks is disabled. It should return only when strictNullChecks becomes a separate migration.
```

- [ ] **Step 8: Remove duplicated `no-unneeded-ternary` rule**

Delete the second duplicate:

```js
'no-unneeded-ternary': 'error',
```

Expected:

```text
No duplicate key error from eslint.config.js itself.
```

## Task 3: Add Focused Lint Scripts

**Files:**

- Modify: `package.json`

- [ ] **Step 1: Add focused scripts**

Change the scripts section from:

```json
"lint": "eslint src test scripts",
"lint:fix": "eslint src test scripts --fix",
```

to:

```json
"lint": "eslint src test scripts",
"lint:src": "eslint src",
"lint:scripts": "eslint scripts",
"lint:tests": "eslint test",
"lint:fix": "eslint src test scripts --fix",
```

Expected:

```text
Future work can isolate source, scripts, and tests without editing commands.
```

## Task 4: Verify Lint Signal After Config Changes

**Files:**

- Read: `eslint.config.js`
- Read: `package.json`
- Modify: `docs/features/2026-07-03-lint-baseline-result.md`

- [ ] **Step 1: Run focused lint checks**

Run:

```bash
npm run lint:src
npm run lint:scripts
npm run lint:tests
```

Expected:

```text
Some commands may still fail, but failures should be real rule debt rather than parser project or missing global configuration.
```

- [ ] **Step 2: Run aggregate lint JSON snapshot**

Run:

```bash
npm run lint -- --format json --output-file /tmp/agent-society-lint-after.json || true
```

Expected:

```text
Writes /tmp/agent-society-lint-after.json.
```

- [ ] **Step 3: Summarize remaining categories**

Run:

```bash
node - <<'NODE'
const fs = require('fs');
const data = JSON.parse(fs.readFileSync('/tmp/agent-society-lint-after.json', 'utf8'));
const byRule = new Map();
const byDir = new Map();
let errors = 0;
let warnings = 0;
for (const file of data) {
  const rel = file.filePath.replace(process.cwd() + '/', '');
  const dir = rel.split('/').slice(0, 2).join('/');
  errors += file.errorCount;
  warnings += file.warningCount;
  byDir.set(dir, (byDir.get(dir) || 0) + file.errorCount + file.warningCount);
  for (const msg of file.messages) {
    const rule = msg.ruleId || 'parser';
    byRule.set(rule, (byRule.get(rule) || 0) + 1);
  }
}
console.log({ errors, warnings });
console.log('Top rules');
console.table([...byRule.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20));
console.log('Top dirs');
console.table([...byDir.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20));
NODE
```

Expected:

```text
Counts should drop substantially if parser/global failures were dominant. If counts remain high, top rules should be actionable style/debt categories.
```

- [ ] **Step 4: Update result document**

Create or update `docs/features/2026-07-03-lint-baseline-result.md` with:

```markdown
# Lint Baseline Execution Result

日期：2026-07-03

## Scope

This step adjusted lint configuration only. It did not mass-fix historical
source style debt.

## Before

- Errors: copy the numeric `errors` value from the before snapshot command
  output.
- Warnings: copy the numeric `warnings` value from the before snapshot command
  output.
- Dominant categories: list the top five rules and top five directories from the
  before snapshot.

## Changes

- Split Node, browser, and test globals.
- Removed type-aware parser project from tests.
- Disabled `prefer-nullish-coalescing` until `strictNullChecks` is enabled.
- Added focused lint scripts.

## After

- `npm run lint:src`: record PASS or FAIL, then add the first five dominant rule
  categories.
- `npm run lint:scripts`: record PASS or FAIL, then add the first five dominant
  rule categories.
- `npm run lint:tests`: record PASS or FAIL, then add the first five dominant
  rule categories.
- `npm run lint`: record PASS or FAIL, then add total error and warning counts.

## Remaining Debt

- List the top five remaining rule categories from the after snapshot.
- List the top five remaining directory categories from the after snapshot.

## Next Recommendation

Write one concrete next step, such as fixing scripts-only lint debt or splitting
test lint from source lint.
```

## Task 5: Run Regression Checks

**Files:**

- Read: `package.json`
- Read: `tsconfig.build.json`

- [ ] **Step 1: Run type check**

Run:

```bash
npm run type-check
```

Expected:

```text
Exit 0.
```

- [ ] **Step 2: Run build verification**

Run:

```bash
npm run build:verify
```

Expected:

```text
Exit 0 and report JS plus d.ts files in dist.
```

- [ ] **Step 3: Run Bun test entrypoint**

Run:

```bash
bun test
```

Expected:

```text
Exit 0. Note that this is still a limited test entrypoint.
```

## Task 6: Commit And Push

**Files:**

- Modify: `eslint.config.js`
- Modify: `package.json`
- Create: `docs/features/2026-07-03-lint-baseline-result.md`

- [ ] **Step 1: Review staged diff**

Run:

```bash
git diff --stat
git diff -- eslint.config.js package.json docs/features/2026-07-03-lint-baseline-result.md
```

Expected:

```text
Diff contains lint config, lint scripts, and result doc only.
```

- [ ] **Step 2: Stage changes**

Run:

```bash
git add eslint.config.js package.json docs/features/2026-07-03-lint-baseline-plan.md docs/features/2026-07-03-lint-baseline-result.md
```

- [ ] **Step 3: Commit**

Run:

```bash
git commit -m "chore: stabilize lint baseline"
```

Expected:

```text
Commit succeeds. If pre-commit fails because touched files have fixable formatting, accept the hook changes, re-run verification, and commit again.
```

- [ ] **Step 4: Push branch**

Run:

```bash
git push
```

Expected:

```text
Current branch is pushed to its upstream.
```

## Acceptance Criteria

This step is complete when:

1. `eslint.config.js` no longer produces parser project failures for
   `test/**/*.ts`.
2. Browser/Node global false positives are reduced or removed for intended
   scopes.
3. `npm run lint:src`, `npm run lint:scripts`, and `npm run lint:tests` exist.
4. `npm run lint` either passes or fails with a documented residual debt list
   that is no longer dominated by config/environment errors.
5. `npm run type-check`, `npm run build:verify`, and `bun test` still pass.
6. A result document records before/after lint counts and the recommended next
   step.

## Non-Goals

- Do not enable `strictNullChecks`.
- Do not run `eslint --fix` across the whole repo.
- Do not reformat legacy Runtime files.
- Do not change runtime behavior.
- Do not change test assertions.
- Do not include `web/modern` app linting in this step unless it is already
  covered by `src`.

## Execution Handoff

Plan complete and saved to `docs/features/2026-07-03-lint-baseline-plan.md`.

Recommended execution approach:

1. Inline execution in this session using `executing-plans`, because the plan is
   config-focused and should be reviewed after each command group.
2. Commit and push only after regression checks pass and the result document is
   written.
