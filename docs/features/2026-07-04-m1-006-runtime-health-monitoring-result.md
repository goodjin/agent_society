# M1-006 Runtime Health Monitoring Result

## Scope

- Feature: `m1-006-runtime-health-monitoring`
- Plan: `docs/features/2026-07-04-module-enhancement-milestone-plan.md`
- Task refs: `M1-006/T-01~T-04`
- Branch: `codex/prd-alignment-audit`

## Implementation

- Added `buildRuntimeHealthSummary()` as the runtime health aggregation entry.
- Added `GET /api/monitoring/health`.
- Monitoring page now reads the real health summary API by default.
- Runtime metrics and test baseline metrics are displayed separately.
- Missing resource sampling, missing APM sampling, unavailable runtime, and
  missing `test:perf` baseline are surfaced explicitly.

## Health Summary Shape

The API returns:

- `runtime`: runtime availability, agent count, LLM status.
- `messages`: observed messages, throughput, average latency, error rate.
- `tasks`: total, active, completed, failed, success rate, recent failed tasks.
- `errors`: recent safe failure summaries from runtime errors, retries, and
  failed tasks.
- `resources`: CPU, memory, disk, and network latest samples when
  `ResourceMonitor` is available.
- `performance`: current request/APM sampling when `PerformanceMetricsCollector`
  is available.
- `baseline`: latest persisted `test:perf` report when present; otherwise
  `missing` or `unavailable`.

## Safety Boundaries

- Recent failures return source, level, time, optional safe IDs, and fixed
  category summaries such as `Task failed`, `Runtime error reported`, and
  `Message retry failed`.
- The API does not derive `errors.recent[].summary` from raw log bodies, task
  messages, task descriptions, stack traces, retry error bodies, task payloads,
  or message bodies.
- Missing performance baseline is reported as missing instead of being
  synthesized.

## Verification

- `bun test test/platform/runtime_health_monitoring.test.ts test/web/runtime-health-monitoring.test.js`:
  8 pass.
- `npm run type-check`: passed.
- `npm run build --prefix web/modern`: passed.
- `git diff --check`: passed.

## Limitations

- Runtime resource cards depend on a live `runtime.resourceMonitor` or
  `runtime._resourceMonitor`.
- Current performance metrics depend on a live `performanceMetricsCollector`.
- `test:perf` baseline is only shown when a persisted JSON report exists in one
  of the known report paths.

## Review Focus

- Confirm the live runtime wires `ResourceMonitor` and
  `PerformanceMetricsCollector` under the expected fields.
- Confirm the known baseline report paths match the project's preferred
  `test:perf` persistence location.

## Review Fix

- Addressed `5dde0d2` review failure by replacing raw-text truncation with
  category summaries for task failures, runtime errors, and retry failures.
- Added API-level regression checks for `LOG_BODY_SECRET_TOKEN`,
  `STACKTRACE_SECRET_TOKEN`, `RETRY_SECRET_TOKEN`,
  `TASK_DESCRIPTION_SECRET_TOKEN`, and related sensitive fragments.
- Replaced Web source-string assertions with executable fetcher behavior tests
  for successful and failed `/api/monitoring/health` calls.
