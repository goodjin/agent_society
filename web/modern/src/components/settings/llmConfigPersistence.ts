import type { ApiResponse, LlmServiceConfig } from '../../services/api';

export type ProviderType = 'openai' | 'anthropic' | 'azure' | 'custom';

export interface LLMProvider {
  id: string;
  name: string;
  type: ProviderType;
  apiKey: string;
  baseURL: string;
  model: string;
  maxTokens: number;
  temperature: number;
  enabled: boolean;
  capabilityTags: string[];
  transport:
    | 'openai-compatible'
    | 'codex-app-server'
    | 'grok-acp'
    | 'claude-acp'
    | 'dsh-acp';
  executable: string;
  args: string[];
  profile: string;
  sandbox: 'read-only' | 'workspace-write' | 'danger-full-access';
  approvalPolicy: 'untrusted' | 'on-request' | 'never';
  reasoningEffort: string;
  fallbackServiceId: string;
  cliVersion?: string;
  authenticated?: boolean;
  runtimeHealth?: LlmServiceConfig['runtimeHealth'];
}

export interface LlmConfigPersistenceApi {
  addLlmService: (
    service: LlmServiceMutationInput
  ) => Promise<ApiResponse<{ ok: boolean; service: LlmServiceConfig }>>;
  updateLlmService: (
    serviceId: string,
    service: LlmServiceMutationInput
  ) => Promise<ApiResponse<{ ok: boolean; service: LlmServiceConfig }>>;
  deleteLlmService: (
    serviceId: string
  ) => Promise<ApiResponse<{ ok: boolean; deletedId: string }>>;
}

export type LlmServiceMutationInput = Omit<LlmServiceConfig, 'apiKey'> & {
  apiKey?: string;
};

export interface SaveLlmProviderChangesInput {
  api: LlmConfigPersistenceApi;
  providers: LLMProvider[];
  persistedProviderIds: Set<string>;
  deletedProviderIds: string[];
}

export interface SaveLlmProviderChangesResult {
  success: boolean;
  error?: string;
}

export const isMaskedApiKey = (apiKey: string): boolean =>
  apiKey.startsWith('****');

/**
 * 组装模型服务的保存载荷。
 * 注意：description（能力说明）不在这里提交——它统一由「Agent 列表」维护，
 * 保存模型配置时不能把它覆盖掉。
 */
export const toLlmServiceInput = (
  provider: LLMProvider
): LlmServiceMutationInput => {
  const service: LlmServiceMutationInput = {
    id: provider.id,
    name: provider.name,
    baseURL: provider.baseURL,
    model: provider.model,
    weight: provider.enabled ? 100 : 0,
    maxTokens: provider.maxTokens,
    capabilityTags: provider.capabilityTags,
  };

  if (provider.transport !== 'openai-compatible') {
    service.transport = provider.transport;
    service.executable = provider.executable;
    service.args = provider.args;
    service.profile = provider.profile || undefined;
    service.sandbox = provider.sandbox;
    service.approvalPolicy = provider.approvalPolicy;
    service.reasoningEffort = provider.reasoningEffort || undefined;
    service.fallbackServiceId = provider.fallbackServiceId || undefined;
  }

  if (
    provider.transport === 'openai-compatible' &&
    provider.apiKey &&
    !isMaskedApiKey(provider.apiKey)
  ) {
    service.apiKey = provider.apiKey;
  }

  return service;
};

const getResponseError = (
  action: string,
  serviceId: string,
  response: ApiResponse<unknown>
) => response.error || `${action} ${serviceId} 失败`;

export const saveLlmProviderChanges = async ({
  api,
  providers,
  persistedProviderIds,
  deletedProviderIds,
}: SaveLlmProviderChangesInput): Promise<SaveLlmProviderChangesResult> => {
  for (const serviceId of deletedProviderIds) {
    if (!persistedProviderIds.has(serviceId)) continue;

    const response = await api.deleteLlmService(serviceId);
    if (!response.success) {
      return {
        success: false,
        error: getResponseError('删除', serviceId, response),
      };
    }
  }

  for (const provider of providers) {
    const payload = toLlmServiceInput(provider);
    const response = persistedProviderIds.has(provider.id)
      ? await api.updateLlmService(provider.id, payload)
      : await api.addLlmService(payload);

    if (!response.success) {
      return {
        success: false,
        error: getResponseError(
          persistedProviderIds.has(provider.id) ? '更新' : '新增',
          provider.id,
          response
        ),
      };
    }
  }

  return { success: true };
};
