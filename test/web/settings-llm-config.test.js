import { describe, expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import {
  saveLlmProviderChanges,
  toLlmServiceInput,
} from '../../web/modern/src/components/settings/llmConfigPersistence.ts';

const apiPath = 'web/modern/src/services/api.ts';
const settingsPath = 'web/modern/src/pages/Settings.tsx';
const sourcePath = 'web/modern/src/components/settings/LLMConfigForm.tsx';

function createApi(overrides = {}) {
  const calls = [];
  const api = {
    calls,
    async addLlmService(service) {
      calls.push({ method: 'add', service });
      return { success: true, data: { ok: true, service } };
    },
    async updateLlmService(serviceId, service) {
      calls.push({ method: 'update', serviceId, service });
      return { success: true, data: { ok: true, service } };
    },
    async deleteLlmService(serviceId) {
      calls.push({ method: 'delete', serviceId });
      return { success: true, data: { ok: true, deletedId: serviceId } };
    },
    ...overrides,
  };
  return api;
}

const existingProvider = {
  id: 'existing-openai',
  name: 'Existing OpenAI',
  type: 'openai',
  apiKey: '****7890',
  baseURL: 'https://api.openai.com/v1',
  model: 'gpt-4o-mini',
  maxTokens: 4096,
  temperature: 0.7,
  enabled: true,
  capabilityTags: ['文本对话'],
};

const newProvider = {
  id: 'manual-new',
  name: 'Manual New',
  type: 'custom',
  apiKey: 'sk-live-secret-123456',
  baseURL: 'https://model.example.test/v1',
  model: 'custom-model',
  maxTokens: 8192,
  temperature: 0.7,
  enabled: false,
  capabilityTags: ['工具调用'],
};

describe('settings LLM config persistence', () => {
  test('manual add, edit, and delete call backend mutation APIs', async () => {
    const api = createApi();

    const result = await saveLlmProviderChanges({
      api,
      providers: [
        {
          ...existingProvider,
          name: 'Updated OpenAI',
          model: 'gpt-4o',
        },
        newProvider,
      ],
      persistedProviderIds: new Set(['existing-openai', 'delete-me']),
      deletedProviderIds: ['delete-me'],
    });

    expect(result).toEqual({ success: true });
    expect(api.calls).toEqual([
      { method: 'delete', serviceId: 'delete-me' },
      {
        method: 'update',
        serviceId: 'existing-openai',
        service: {
          id: 'existing-openai',
          name: 'Updated OpenAI',
          baseURL: 'https://api.openai.com/v1',
          model: 'gpt-4o',
          weight: 100,
          maxTokens: 4096,
          capabilityTags: ['文本对话'],
        },
      },
      {
        method: 'add',
        service: {
          id: 'manual-new',
          name: 'Manual New',
          baseURL: 'https://model.example.test/v1',
          model: 'custom-model',
          apiKey: 'sk-live-secret-123456',
          weight: 0,
          maxTokens: 8192,
          capabilityTags: ['工具调用'],
        },
      },
    ]);
  });

  test('failed save stops later mutations and returns an error for dirty state retention', async () => {
    const api = createApi({
      async updateLlmService(serviceId, service) {
        api.calls.push({ method: 'update', serviceId, service });
        return { success: false, error: 'backend rejected update' };
      },
    });

    const result = await saveLlmProviderChanges({
      api,
      providers: [existingProvider, newProvider],
      persistedProviderIds: new Set(['existing-openai']),
      deletedProviderIds: [],
    });

    expect(result).toEqual({
      success: false,
      error: 'backend rejected update',
    });
    expect(api.calls).toHaveLength(1);
    expect(api.calls[0].method).toBe('update');
  });

  test('masked API keys are never sent back during update payload creation', () => {
    expect(toLlmServiceInput(existingProvider)).not.toHaveProperty('apiKey');
    expect(toLlmServiceInput(newProvider).apiKey).toBe('sk-live-secret-123456');
  });

  test('settings page registers the LLM save handler and only clears dirty on success', async () => {
    const settingsSource = await readFile(settingsPath, 'utf8');
    const formSource = await readFile(sourcePath, 'utf8');
    const apiSource = await readFile(apiPath, 'utf8');

    expect(settingsSource).toContain('llmSaveHandlerRef');
    expect(settingsSource).toContain('if (saved)');
    expect(formSource).toContain('onRegisterSave?.(handleSaveProviders)');
    expect(formSource).toContain('await loadProviders()');
    expect(apiSource).toContain('/config/llm-services/${encodeURIComponent(serviceId)}');
    expect(apiSource).toContain("method: 'DELETE'");
  });

  test('external import remains confirmation-gated and secret-free', async () => {
    const source = await readFile(
      'web/modern/src/components/settings/ExternalModelImportPanel.tsx',
      'utf8'
    );
    const openConfirmIndex = source.indexOf('const handleImportSelected');
    const confirmImportIndex = source.indexOf('const handleConfirmImport');
    const importCallIndex = source.indexOf('configApi.importExternalModelConfigs(');
    const payloadStartIndex = source.indexOf('selectedCandidates.map(candidate => ({');
    const payloadEndIndex = source.indexOf('}))', payloadStartIndex);
    const payloadSnippet = source.slice(payloadStartIndex, payloadEndIndex);

    expect(openConfirmIndex).toBeGreaterThan(-1);
    expect(confirmImportIndex).toBeGreaterThan(openConfirmIndex);
    expect(importCallIndex).toBeGreaterThan(confirmImportIndex);
    expect(source.slice(openConfirmIndex, confirmImportIndex)).toContain('setIsConfirmOpen(true)');
    expect(source.slice(openConfirmIndex, confirmImportIndex)).not.toContain(
      'configApi.importExternalModelConfigs('
    );
    expect(payloadSnippet).toContain('source: candidate.source');
    expect(payloadSnippet).toContain('id: candidate.id');
    expect(payloadSnippet).not.toContain('apiKey');
    expect(source).not.toContain('candidate._apiKey');
  });

  test('the scan/import panel is shared with the Agent list', async () => {
    const formSource = await readFile(sourcePath, 'utf8');
    const agentSettingsSource = await readFile(
      'web/modern/src/components/settings/AgentSettings.tsx',
      'utf8'
    );
    expect(formSource).toContain('<ExternalModelImportPanel');
    expect(agentSettingsSource).toContain('<ExternalModelImportPanel');
  });
});
