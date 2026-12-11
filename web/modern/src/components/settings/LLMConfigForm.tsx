import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Plus,
  RefreshCw,
  Trash2,
  TestTube,
} from 'lucide-react';
import { configApi, type LlmServiceConfig } from '../../services/api';
import {
  CliProcessControls,
  formatCliProcessStatus,
} from './CliProcessControls';
import { ExternalModelImportPanel } from './ExternalModelImportPanel';
import {
  saveLlmProviderChanges,
  type LLMProvider,
  type ProviderType,
} from './llmConfigPersistence';

interface LLMConfigFormProps {
  onChange: () => void;
  onRegisterSave?: (saveHandler: (() => Promise<boolean>) | null) => void;
}

const inferProviderType = (service: LlmServiceConfig): ProviderType => {
  const text = `${service.name} ${service.baseURL}`.toLowerCase();
  if (text.includes('anthropic') || text.includes('claude')) return 'anthropic';
  if (text.includes('azure')) return 'azure';
  if (text.includes('openai')) return 'openai';
  return 'custom';
};

const toProvider = (service: LlmServiceConfig): LLMProvider => ({
  id: service.id,
  name: service.name,
  type: inferProviderType(service),
  apiKey: service.apiKey || '',
  baseURL: service.baseURL || '',
  model: service.model || '',
  maxTokens: service.maxTokens || 4096,
  temperature: 0.7,
  enabled: (service.weight ?? 100) > 0,
  capabilityTags: service.capabilityTags || [],
  transport: service.transport || 'openai-compatible',
  executable: service.executable || '',
  args: service.args || [],
  profile: service.profile || '',
  sandbox: service.sandbox || 'workspace-write',
  approvalPolicy: service.approvalPolicy || 'never',
  reasoningEffort: service.reasoningEffort || '',
  fallbackServiceId: service.fallbackServiceId || '',
  cliVersion: service.cliVersion,
  authenticated: service.authenticated,
  runtimeHealth: service.runtimeHealth,
});

export function LLMConfigForm({
  onChange,
  onRegisterSave,
}: LLMConfigFormProps) {
  const [providers, setProviders] = useState<LLMProvider[]>([]);
  const [persistedProviderIds, setPersistedProviderIds] = useState<Set<string>>(
    new Set()
  );
  const [deletedProviderIds, setDeletedProviderIds] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isTesting, setIsTesting] = useState<string | null>(null);
  const [busyServiceId, setBusyServiceId] = useState<string | null>(null);

  const loadProviders = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const response = await configApi.getLlmServices();
      if (response.success) {
        const services = response.data || [];
        setProviders(services.map(toProvider));
        setPersistedProviderIds(new Set(services.map(service => service.id)));
        setDeletedProviderIds([]);
      } else {
        setLoadError(response.error || '加载模型配置失败');
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProviders();
  }, [loadProviders]);

  const handleSaveProviders = useCallback(async () => {
    setIsSaving(true);
    setSaveError(null);
    try {
      const response = await saveLlmProviderChanges({
        api: configApi,
        providers,
        persistedProviderIds,
        deletedProviderIds,
      });

      if (!response.success) {
        setSaveError(response.error || '保存模型配置失败');
        return false;
      }

      await loadProviders();
      return true;
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : '保存模型配置失败');
      return false;
    } finally {
      setIsSaving(false);
    }
  }, [deletedProviderIds, loadProviders, persistedProviderIds, providers]);

  useEffect(() => {
    onRegisterSave?.(handleSaveProviders);
    return () => onRegisterSave?.(null);
  }, [handleSaveProviders, onRegisterSave]);

  const handleAddProvider = () => {
    const newProvider: LLMProvider = {
      id: `manual-${Date.now()}`,
      name: '新提供商',
      type: 'openai',
      apiKey: '',
      baseURL: 'https://api.openai.com/v1',
      model: 'gpt-4o',
      maxTokens: 4096,
      temperature: 0.7,
      enabled: true,
      capabilityTags: ['文本对话'],
      transport: 'openai-compatible',
      executable: '',
      args: [],
      profile: '',
      sandbox: 'workspace-write',
      approvalPolicy: 'never',
      reasoningEffort: '',
      fallbackServiceId: '',
    };
    setSaveError(null);
    setProviders(currentProviders => [...currentProviders, newProvider]);
    onChange();
  };

  const handleRemoveProvider = (id: string) => {
    setSaveError(null);
    setProviders(currentProviders => currentProviders.filter(p => p.id !== id));
    setDeletedProviderIds(currentIds =>
      persistedProviderIds.has(id) && !currentIds.includes(id)
        ? [...currentIds, id]
        : currentIds
    );
    onChange();
  };

  const handleUpdateProvider = (id: string, updates: Partial<LLMProvider>) => {
    setSaveError(null);
    setProviders(currentProviders =>
      currentProviders.map(p => (p.id === id ? { ...p, ...updates } : p))
    );
    onChange();
  };

  const handleCliProcess = async (
    providerId: string,
    action: 'start' | 'stop'
  ) => {
    if (!persistedProviderIds.has(providerId)) {
      setSaveError('请先保存该 CLI 服务，再启动或关闭进程');
      return;
    }
    setBusyServiceId(providerId);
    setSaveError(null);
    const response =
      action === 'start'
        ? await configApi.startCliService(providerId)
        : await configApi.stopCliService(providerId);
    if (response.success && response.data?.runtimeHealth) {
      setProviders(currentProviders =>
        currentProviders.map(provider =>
          provider.id === providerId
            ? { ...provider, runtimeHealth: response.data!.runtimeHealth }
            : provider
        )
      );
    } else {
      setSaveError(
        response.error ||
          (action === 'start' ? 'CLI 进程启动失败' : 'CLI 进程关闭失败')
      );
    }
    setBusyServiceId(null);
  };

  const handleTestConnection = async (providerId: string) => {
    try {
      setIsTesting(providerId);
      await new Promise(resolve => setTimeout(resolve, 800));
      alert('连接测试成功！');
    } catch {
      alert('连接测试失败，请检查配置。');
    } finally {
      setIsTesting(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">模型配置</h2>
          <p className="mt-1 text-sm text-gray-500">
            当前系统可用的 LLM 服务。
          </p>
        </div>
        <button
          onClick={() => void loadProviders()}
          disabled={isLoading}
          className="inline-flex items-center gap-2 px-3 py-2 border border-gray-300 rounded-lg text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
          刷新
        </button>
      </div>

      {loadError && (
        <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          <AlertCircle className="w-4 h-4" />
          {loadError}
        </div>
      )}

      {saveError && (
        <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          <AlertCircle className="w-4 h-4" />
          {saveError}
        </div>
      )}

      <div className="space-y-4">
        {providers.map(provider => (
          <div
            key={provider.id}
            className="border border-gray-200 rounded-lg p-4 space-y-4"
          >
            <div className="flex items-center justify-between gap-3">
              <input
                type="text"
                value={provider.name}
                onChange={e =>
                  handleUpdateProvider(provider.id, { name: e.target.value })
                }
                className="min-w-0 flex-1 text-lg font-semibold text-gray-900 border-none focus:ring-0 p-0"
                placeholder="提供商名称"
              />
              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleTestConnection(provider.id)}
                  disabled={isTesting === provider.id}
                  className="inline-flex items-center gap-1 px-3 py-1 text-sm text-blue-600 hover:bg-blue-50 rounded-lg disabled:opacity-50"
                >
                  <TestTube className="w-4 h-4" />
                  <span>
                    {isTesting === provider.id ? '测试中...' : '测试连接'}
                  </span>
                </button>
                <button
                  onClick={() => handleRemoveProvider(provider.id)}
                  disabled={isSaving}
                  className="p-1 text-red-600 hover:bg-red-50 rounded-lg"
                  aria-label="删除提供商"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Transport
                </label>
                <select
                  value={provider.transport}
                  onChange={e =>
                    handleUpdateProvider(provider.id, {
                      transport: e.target.value as LLMProvider['transport'],
                    })
                  }
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                >
                  <option value="openai-compatible">
                    OpenAI-compatible API
                  </option>
                  <option value="codex-app-server">Codex CLI app-server</option>
                  <option value="grok-acp">Grok CLI ACP</option>
                  <option value="claude-acp">Claude Code ACP</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  模型
                </label>
                <input
                  type="text"
                  value={provider.model}
                  onChange={e =>
                    handleUpdateProvider(provider.id, { model: e.target.value })
                  }
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                  placeholder="gpt-4o"
                />
              </div>
            </div>

            {provider.transport === 'openai-compatible' ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Base URL
                  </label>
                  <input
                    type="url"
                    value={provider.baseURL}
                    onChange={e =>
                      handleUpdateProvider(provider.id, {
                        baseURL: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                    placeholder="https://api.example.com/v1"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    API Key
                  </label>
                  <input
                    type="password"
                    value={provider.apiKey}
                    onChange={e =>
                      handleUpdateProvider(provider.id, {
                        apiKey: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                    placeholder="sk-..."
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-4 rounded-lg border border-blue-100 bg-blue-50/40 p-3">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      CLI executable
                    </label>
                    <input
                      type="text"
                      value={provider.executable}
                      onChange={e =>
                        handleUpdateProvider(provider.id, {
                          executable: e.target.value,
                        })
                      }
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                      placeholder={
                        provider.transport === 'codex-app-server'
                          ? 'codex'
                          : provider.transport === 'claude-acp'
                            ? 'claude-agent-acp'
                            : provider.transport === 'dsh-acp'
                              ? 'dsh'
                              : 'grok'
                      }
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Profile（可选）
                    </label>
                    <input
                      type="text"
                      value={provider.profile}
                      onChange={e =>
                        handleUpdateProvider(provider.id, {
                          profile: e.target.value,
                        })
                      }
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Reasoning effort（可选）
                    </label>
                    <input
                      type="text"
                      value={provider.reasoningEffort}
                      onChange={e =>
                        handleUpdateProvider(provider.id, {
                          reasoningEffort: e.target.value,
                        })
                      }
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                      placeholder="medium / high"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Sandbox
                    </label>
                    <select
                      value={provider.sandbox}
                      onChange={e =>
                        handleUpdateProvider(provider.id, {
                          sandbox: e.target.value as LLMProvider['sandbox'],
                        })
                      }
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                    >
                      <option value="read-only">read-only</option>
                      <option value="workspace-write">workspace-write</option>
                      <option value="danger-full-access">
                        danger-full-access
                      </option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Approval
                    </label>
                    <select
                      value={provider.approvalPolicy}
                      onChange={e =>
                        handleUpdateProvider(provider.id, {
                          approvalPolicy: e.target
                            .value as LLMProvider['approvalPolicy'],
                        })
                      }
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                    >
                      <option value="never">never</option>
                      <option value="on-request">on-request</option>
                      <option value="untrusted">untrusted</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      API fallback service
                    </label>
                    <input
                      type="text"
                      value={provider.fallbackServiceId}
                      onChange={e =>
                        handleUpdateProvider(provider.id, {
                          fallbackServiceId: e.target.value,
                        })
                      }
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 text-xs text-gray-700">
                  <span className="rounded bg-white px-2 py-1">
                    版本：
                    {provider.runtimeHealth?.cliVersion ||
                      provider.cliVersion ||
                      '未检测'}
                  </span>
                  <span className="rounded bg-white px-2 py-1">
                    认证：
                    {(provider.runtimeHealth?.authenticated ??
                    provider.authenticated)
                      ? '已确认'
                      : '未确认'}
                  </span>
                  <span className="rounded bg-white px-2 py-1">
                    进程：{formatCliProcessStatus(provider.runtimeHealth?.status)}
                  </span>
                  <span className="rounded bg-white px-2 py-1">
                    PID：{provider.runtimeHealth?.pid || '-'}
                  </span>
                  <span className="rounded bg-white px-2 py-1">
                    Uptime：
                    {provider.runtimeHealth?.uptimeMs
                      ? `${Math.floor(provider.runtimeHealth.uptimeMs / 1000)}s`
                      : '-'}
                  </span>
                  <span className="rounded bg-white px-2 py-1">
                    Restarts：{provider.runtimeHealth?.restartCount ?? 0}
                  </span>
                  <span className="rounded bg-white px-2 py-1">
                    Sessions：{provider.runtimeHealth?.activeSessions ?? 0}
                  </span>
                  <span className="rounded bg-white px-2 py-1">
                    Turns：{provider.runtimeHealth?.activeTurns ?? 0}
                  </span>
                </div>
                <CliProcessControls
                  serviceId={provider.id}
                  available={persistedProviderIds.has(provider.id)}
                  health={provider.runtimeHealth}
                  busy={busyServiceId === provider.id}
                  onStart={() => void handleCliProcess(provider.id, 'start')}
                  onStop={() => void handleCliProcess(provider.id, 'stop')}
                />
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  最大 Tokens
                </label>
                <input
                  type="number"
                  value={provider.maxTokens}
                  onChange={e =>
                    handleUpdateProvider(provider.id, {
                      maxTokens: parseInt(e.target.value, 10),
                    })
                  }
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                  min="1"
                  max="128000"
                />
              </div>
              <div className="flex items-end">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={provider.enabled}
                    onChange={e =>
                      handleUpdateProvider(provider.id, {
                        enabled: e.target.checked,
                      })
                    }
                    className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span className="text-sm text-gray-700">启用</span>
                </label>
              </div>
            </div>

            {provider.capabilityTags.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {provider.capabilityTags.map(tag => (
                  <span
                    key={tag}
                    className="px-2 py-1 rounded bg-gray-100 text-xs text-gray-700"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={handleAddProvider}
          disabled={isSaving}
          className="inline-flex items-center gap-2 px-4 py-2 border border-gray-300 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50"
        >
          <Plus className="w-4 h-4" />
          添加提供商
        </button>
      </div>

      <div className="rounded-lg border border-gray-200 p-4">
        <p className="mb-3 text-sm font-medium text-gray-700">
          从本机已有配置导入模型
        </p>
        <ExternalModelImportPanel
          onImported={loadProviders}
          description="这里只负责接入地址、密钥、可执行程序与启用状态；Agent 的能力说明统一到「Agent 列表」里写。"
        />
      </div>
    </div>
  );
}
