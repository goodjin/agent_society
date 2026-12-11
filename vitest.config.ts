import { defineConfig } from 'vitest/config';
import { resolve } from 'path';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: [
      'test/unit/**/*.test.ts',
      'test/integration/**/*.spec.ts',
      'test/platform/**/*.test.ts',
      'test/web/agent-loop-settings.test.js',
      'test/platform/provider_managed_runtime.test.js',
      'test/platform/cli_service_config.test.js',
      'test/platform/cli_agent_backends.integration.test.js',
      'test/platform/society_cli_tool_bridge.test.js',
      'test/web/cli-settings-llm-config.test.js',
      'test/web/concurrency-settings.test.js',
    ],
    exclude: [
      'test/unit/transaction/**',
      'test/integration/workspace-system.spec.ts',
      'test/integration/consistency-extra.spec.ts',
      'test/integration/boundary-conditions.spec.ts',
      'test/integration/artifact-system.spec.ts',
      'test/integration/message-system.spec.ts',
      'test/integration/prompt-template.spec.ts',
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/platform/services/storage/**/*.ts'],
      exclude: ['src/platform/services/storage/transaction/**'],
    },
  },
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
    },
  },
});
