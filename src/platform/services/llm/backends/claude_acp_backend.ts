import { LLM_TRANSPORTS } from './agent_backend.js';
import { AcpBackend, type AcpBackendOptions, type AcpBackendProfile } from './acp_backend.js';

export type ClaudeAcpBackendOptions = AcpBackendOptions;

/**
 * Claude Code 的 ACP 后端，通过官方适配器 `claude-agent-acp`
 * （npm: @agentclientprotocol/claude-agent-acp）以 stdio 常驻运行。
 *
 * 与 Grok 的差异：
 * - 适配器不提供 `authenticate` 方法，直接复用 `claude` CLI 的登录态，
 *   登录身份通过 `_auth/status_update` 扩展通知回推；
 * - 角色提示词通过 `session/new._meta.systemPrompt.append` 追加到 Claude Code
 *   系统提示词，而不是塞进首个用户 prompt；
 * - 工具权限请求 `session/request_permission` 由平台按 permissionPolicy 自动应答；
 * - 支持 `_session/steering` 在 turn 进行中插话。
 */
export const CLAUDE_ACP_PROFILE: AcpBackendProfile = Object.freeze({
  transport: LLM_TRANSPORTS.CLAUDE_ACP,
  label: 'Claude ACP',
  defaultCommand: 'claude-agent-acp',
  defaultArgs: [],
  defaultAuthMethodId: null,
  loginHint: 'run `claude /login` (or `claude auth login`) first',
  instructionsViaSessionMeta: true,
  protocolLabel: 'acp-v1',
});

export class ClaudeAcpBackend extends AcpBackend {
  constructor(options: ClaudeAcpBackendOptions) {
    super(CLAUDE_ACP_PROFILE, options);
  }
}
