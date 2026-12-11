import { LLM_TRANSPORTS } from './agent_backend.js';
import { AcpBackend, type AcpBackendOptions, type AcpBackendProfile } from './acp_backend.js';

export type GrokAcpBackendOptions = AcpBackendOptions;

export const GROK_ACP_PROFILE: AcpBackendProfile = Object.freeze({
  transport: LLM_TRANSPORTS.GROK_ACP,
  label: 'Grok ACP',
  defaultCommand: 'grok',
  defaultArgs: ['--no-auto-update', 'agent', 'stdio'],
  defaultAuthMethodId: 'cached_token',
  loginHint: 'run `grok login` first',
  protocolLabel: 'acp-v1',
});

/**
 * Grok CLI 的 ACP 后端：`grok agent stdio` 常驻进程，使用 `cached_token`
 * 复用本机登录态。协议实现位于 {@link AcpBackend}。
 */
export class GrokAcpBackend extends AcpBackend {
  constructor(options: GrokAcpBackendOptions) {
    super(GROK_ACP_PROFILE, options);
  }
}
