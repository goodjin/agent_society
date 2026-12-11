import { LLM_TRANSPORTS } from './agent_backend.js';
import { AcpBackend, type AcpBackendOptions, type AcpBackendProfile } from './acp_backend.js';
import type { JsonRpcPeer } from './json_rpc_peer.js';

export type DshAcpBackendOptions = AcpBackendOptions;

export const DSH_ACP_PROFILE: AcpBackendProfile = Object.freeze({
  transport: LLM_TRANSPORTS.DSH_ACP,
  label: 'DSH ACP',
  defaultCommand: 'dsh',
  defaultArgs: ['--profile', 'acp'],
  // DSH 不做额外认证，直接复用本机 `dsh` 的登录态。
  defaultAuthMethodId: null,
  loginHint: 'run `dsh` once to sign in first',
  protocolLabel: 'acp-v1-dsh',
});

type DshConfigOption = {
  id?: string;
  options?: Array<{
    group?: string;
    name?: string;
    options?: Array<{ value?: string; name?: string; description?: string }>;
  }>;
};

/**
 * DeepSeek Harness 的 ACP 后端：`dsh --profile acp` 以 stdio 提供标准 ACP 服务。
 *
 * 与 Grok / Claude 不同，DSH 的模型是**会话级可选配置**：新建会话时 ACP 会公布
 * `model` 选项（每个可选模型一个条目，带自己的描述）。因此每个 DSH 模型在系统里
 * 都是一个独立的模型服务（一个 Agent），这里在建会话后用 `session/set_config_option`
 * 把该服务声明的模型固定到会话上。
 */
export class DshAcpBackend extends AcpBackend {
  constructor(options: DshAcpBackendOptions) {
    super(DSH_ACP_PROFILE, options);
  }

  protected override async applySessionConfig(
    peer: JsonRpcPeer,
    sessionId: string,
    newSessionResponse: Record<string, unknown>,
    model?: string
  ): Promise<void> {
    // 一个 DSH 进程同时服务多个模型：每个会话在建好后固定自己那个模型。
    const targetModel = model ?? this.model;
    if (!targetModel) {
      return;
    }
    const available = readAdvertisedModels(newSessionResponse?.configOptions).map(
      (option) => option.value
    );
    if (available.length > 0 && !available.includes(targetModel)) {
      throw new Error(
        `${this.label} 模型不可用: ${targetModel}；当前可选: ${available.join(', ')}`
      );
    }
    try {
      await peer.request(
        'session/set_config_option',
        { sessionId, configId: 'model', value: targetModel },
        { timeoutMs: this.requestTimeoutMs }
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`${this.label} 选择模型失败: ${message}`, { cause: error });
    }
  }
}

/** 从 `session/new` 返回的配置项里读出 DSH 公布的模型选项。 */
export function readAdvertisedModels(configOptions: unknown): Array<{
  value: string;
  name: string;
  provider: string;
  description: string;
}> {
  const options: DshConfigOption[] = Array.isArray(configOptions)
    ? (configOptions as DshConfigOption[])
    : [];
  const modelOption = options.find((option) => option?.id === 'model');
  const groups = modelOption?.options ?? [];
  const models: Array<{ value: string; name: string; provider: string; description: string }> = [];
  for (const group of groups) {
    const provider = group?.group || group?.name || '';
    for (const option of group?.options ?? []) {
      if (typeof option?.value !== 'string' || !option.value) {
        continue;
      }
      models.push({
        value: option.value,
        name: option.name || option.value,
        provider,
        description: typeof option.description === 'string' ? option.description : '',
      });
    }
  }
  return models;
}
