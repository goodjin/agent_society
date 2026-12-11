# Lint Baseline Execution Result

日期：2026-07-03

关联文档：

- `docs/features/2026-07-03-lint-baseline-plan.md`
- `docs/features/2026-07-03-engineering-baseline-result.md`

## Scope

This step adjusted lint configuration and lint scripts only. It did not mass-fix
historical source style debt, Runtime behavior, Agent prompts, Web UI behavior,
or tests.

## Before

Command:

```bash
npm run lint -- --format json --output-file /tmp/agent-society-lint-before.json || true
```

Result:

```text
errors: 24283
warnings: 2318
```

Top rule categories:

| Rule                                           | Count |
| ---------------------------------------------- | ----: |
| `linebreak-style`                              | 16223 |
| `quotes`                                       |  2219 |
| `no-unused-vars`                               |  1506 |
| `no-undef`                                     |  1131 |
| `no-trailing-spaces`                           |   927 |
| `@typescript-eslint/prefer-nullish-coalescing` |   854 |
| `@typescript-eslint/no-explicit-any`           |   721 |
| `require-await`                                |   412 |
| `@typescript-eslint/no-unused-vars`            |   296 |
| `curly`                                        |   231 |

Top directories:

| Directory       | Count |
| --------------- | ----: |
| `src/platform`  | 25243 |
| `test/platform` |   685 |
| `src/types`     |   104 |
| `src/frontend`  |    69 |
| `src/store`     |    64 |
| `test/unit`     |    60 |

Interpretation:

- The largest category is historical source formatting, especially
  `linebreak-style`.
- Configuration noise was also present: `no-undef`, parser project failures for
  tests, and `prefer-nullish-coalescing` warnings that are not meaningful while
  `strictNullChecks` is disabled.

## Changes

Modified `eslint.config.js`:

- Added shared `nodeGlobals`, `browserGlobals`, and `testGlobals`.
- Restricted type-aware TypeScript linting to `src/**/*.ts`.
- Added a frontend override for browser-facing TypeScript under `src/frontend`.
- Added a scripts/config override for `scripts/**/*.{js,cjs,mjs,ts}` and config
  files.
- Added a test override for `test/**/*.{js,ts,mjs,cjs}`.
- Disabled `@typescript-eslint/prefer-nullish-coalescing` until
  `strictNullChecks` becomes a separate migration.
- Disabled frontend-only type-aware rules after removing `parserOptions.project`
  from the frontend override.
- Removed the duplicated `no-unneeded-ternary` rule.

Modified `package.json`:

```json
"lint": "eslint src test scripts",
"lint:src": "eslint src",
"lint:scripts": "eslint scripts",
"lint:tests": "eslint test",
"lint:fix": "eslint src test scripts --fix"
```

## Focused Lint Results

### `npm run lint:src`

Result: FAIL.

Summary from JSON output:

```text
errors: 23034
warnings: 1464
```

Top categories:

| Rule                                 | Count |
| ------------------------------------ | ----: |
| `linebreak-style`                    | 16223 |
| `quotes`                             |  2219 |
| `no-unused-vars`                     |  1327 |
| `no-trailing-spaces`                 |   927 |
| `@typescript-eslint/no-explicit-any` |   721 |
| `require-await`                      |   412 |
| `@typescript-eslint/no-unused-vars`  |   296 |
| `curly`                              |   231 |
| `operator-linebreak`                 |   227 |
| `quote-props`                        |   215 |

Interpretation:

`src` is still dominated by historical formatting/style debt in `src/platform`.
This step intentionally did not run a repo-wide `eslint --fix`.

### `npm run lint:scripts`

Result: FAIL.

Summary from JSON output:

```text
errors: 18
warnings: 0
```

Top categories:

| Rule             | Count |
| ---------------- | ----: |
| `no-unused-vars` |    17 |
| `no-redeclare`   |     1 |

Interpretation:

Scripts lint is now small and actionable. This is the best candidate for the
next small cleanup step.

### `npm run lint:tests`

Result: FAIL.

Summary from JSON output:

```text
errors: 9
warnings: 345
```

Top categories:

| Rule                                | Count |
| ----------------------------------- | ----: |
| `@typescript-eslint/no-unused-vars` |   340 |
| `no-empty`                          |     5 |
| `no-dupe-keys`                      |     3 |
| `no-redeclare`                      |     3 |
| `parser`                            |     2 |
| `no-useless-catch`                  |     1 |

Interpretation:

Test lint no longer fails broadly because `test/**/*.ts` is excluded from
`tsconfig.json`. There are still two parser-class issues and several real test
hygiene issues, but the remaining scale is now manageable.

## After

Command:

```bash
npm run lint -- --format json --output-file /tmp/agent-society-lint-after.json || true
```

Result:

```text
errors: 23061
warnings: 1809
```

Top rule categories:

| Rule                                 | Count |
| ------------------------------------ | ----: |
| `linebreak-style`                    | 16223 |
| `quotes`                             |  2219 |
| `no-unused-vars`                     |  1344 |
| `no-trailing-spaces`                 |   927 |
| `@typescript-eslint/no-explicit-any` |   721 |
| `@typescript-eslint/no-unused-vars`  |   636 |
| `require-await`                      |   412 |
| `curly`                              |   231 |
| `operator-linebreak`                 |   227 |
| `quote-props`                        |   215 |

Top directories:

| Directory       | Count |
| --------------- | ----: |
| `src/platform`  | 24309 |
| `test/platform` |   190 |
| `test/unit`     |   122 |
| `src/types`     |    97 |
| `src/store`     |    59 |
| `src/agents`    |    21 |
| `src/frontend`  |    12 |
| `test/web`      |     8 |

Improvement:

```text
errors:   24283 -> 23061  (-1222)
warnings:  2318 ->  1809   (-509)
total:    26601 -> 24870  (-1731)
```

The important outcome is not that lint passes. The outcome is that lint no
longer fails primarily because the config cannot understand environments or test
project membership.

## Regression Checks

### `npm run type-check`

Result: PASS.

### `npm run build:verify`

Result: PASS.

Observed build verification:

```text
Total Files: 984
Total Size: 5.42 MB
.js: 328
.d.ts: 328
.map: 328
```

### `bun test`

Result: PASS.

Observation:

`bun test` still runs only the currently discoverable Bun test subset. It is not
a complete test coverage signal for every test file under `test/`.

## Remaining Debt

Primary source debt:

- `src/platform` has 24,309 lint findings.
- `linebreak-style` alone accounts for 16,223 findings.
- `quotes`, `no-unused-vars`, `no-trailing-spaces`, and related style rules
  remain large.

Scripts debt:

- 18 total findings.
- Mostly unused variables.
- Small enough to fix in one focused follow-up.

Tests debt:

- 9 errors and 345 warnings.
- Mostly unused variables and a few parser or duplicate-key issues.

## Next Recommendation

Next small step:

```text
docs/features/2026-07-03-scripts-lint-cleanup-plan.md
```

Suggested scope:

1. Fix only `npm run lint:scripts`.
2. Do not touch `src/platform` formatting yet.
3. Keep `npm run type-check`, `npm run build:verify`, and `bun test` passing.
4. Commit and push one small cleanup.

Reason:

Scripts lint has only 18 findings after this config pass. It is the smallest
area that can turn one focused lint command green without triggering a risky
repo-wide formatting change.
