// @ts-nocheck
import { constants, existsSync } from 'node:fs';
import { access, readdir, readFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { listDshModels, resolveDshExecutable } from './dsh_model_catalog.js';

const execFileAsync = promisify(execFile);

const DEFAULT_PATHS = {
  codexDir: path.join(os.homedir(), '.codex'),
  grokDir: path.join(os.homedir(), '.grok'),
  claudeDir: path.join(os.homedir(), '.claude'),
  opencodeDir: path.join(os.homedir(), '.config', 'opencode'),
  dshDir: process.env.DSH_HOME || path.join(os.homedir(), '.dsh'),
};

async function findExecutable(command, envPath = process.env.PATH || '') {
  if (path.isAbsolute(command)) {
    await access(command, constants.X_OK);
    return command;
  }
  for (const directory of envPath.split(path.delimiter).filter(Boolean)) {
    const candidate = path.join(directory, command);
    try {
      await access(candidate, constants.X_OK);
      return candidate;
    } catch {
      // Continue searching PATH without executing a shell.
    }
  }
  return null;
}

async function probeCliExecutable(command) {
  const executable = await findExecutable(command).catch(() => null);
  if (!executable) {
    return null;
  }
  try {
    const { stdout, stderr } = await execFileAsync(executable, ['--version'], {
      timeout: 5_000,
      maxBuffer: 64 * 1024,
    });
    return {
      executable,
      version:
        String(stdout || stderr || '')
          .trim()
          .split('\n')[0] || null,
    };
  } catch {
    return { executable, version: null };
  }
}

const CLI_TRANSPORTS = new Set(['codex-app-server', 'grok-acp', 'claude-acp', 'dsh-acp']);

const CLI_DEFAULT_ARGS = {
  'codex-app-server': ['app-server', '--listen', 'stdio://'],
  // Grok / Claude 沿用既有的启动参数，不在本次改动范围内。
  'grok-acp': ['--no-auto-update', 'agent', 'stdio'],
  'claude-acp': ['--no-auto-update', 'agent', 'stdio'],
  'dsh-acp': ['--profile', 'acp'],
};

function isCliTransport(transport) {
  return CLI_TRANSPORTS.has(transport);
}

function maskSecret(value) {
  if (!value || typeof value !== 'string') {
    return '****';
  }
  const trimmed = value.trim();
  if (trimmed.length <= 4) {
    return '****';
  }
  return `****${trimmed.slice(-4)}`;
}

function slugify(value) {
  return (
    String(value || 'model')
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, '-')
      .replace(/^-+|-+$/gu, '')
      .slice(0, 80) || 'model'
  );
}

function uniquePush(list, value) {
  if (value && !list.includes(value)) {
    list.push(value);
  }
}

function normalizeModalities(input) {
  const values = Array.isArray(input) ? input : [];
  const normalized = [];
  for (const item of values) {
    if (item === 'image') {
      uniquePush(normalized, 'vision');
    } else if (typeof item === 'string') {
      uniquePush(normalized, item);
    }
  }
  if (!normalized.includes('text')) {
    normalized.unshift('text');
  }
  return normalized;
}

function inferTags(capabilities, provider, extras = []) {
  const tags = [...extras];
  if (provider) {
    uniquePush(tags, provider);
  }
  if (capabilities.input.includes('vision')) {
    uniquePush(tags, '视觉理解');
  }
  if (capabilities.input.includes('video')) {
    uniquePush(tags, '视频理解');
  }
  if (capabilities.input.includes('file')) {
    uniquePush(tags, '文件阅读');
  }
  if (capabilities.output.includes('tool_calling')) {
    uniquePush(tags, '工具调用');
  }
  if (tags.length === 0) {
    tags.push('文本对话');
  }
  return tags;
}

async function readJson(filePath) {
  const raw = await readFile(filePath, 'utf8');
  return JSON.parse(raw);
}

function readOptionalJson(filePath) {
  if (!existsSync(filePath)) {
    return null;
  }
  return readJson(filePath);
}

function readOptionalText(filePath) {
  if (!existsSync(filePath)) {
    return null;
  }
  return readFile(filePath, 'utf8');
}

function parseTomlString(raw, key) {
  const pattern = new RegExp(`^\\s*${key}\\s*=\\s*["']([^"']+)["']`, 'mu');
  return raw.match(pattern)?.[1] || null;
}

function findModelInCodexCache(cache, model) {
  if (!cache || !model) {
    return null;
  }
  const stack = [cache];
  const seen = new Set();
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current || typeof current !== 'object' || seen.has(current)) {
      continue;
    }
    seen.add(current);
    if (
      (current.id === model || current.model === model || current.name === model) &&
      (current.provider || current.baseURL || current.context_window || current.max_output_tokens)
    ) {
      return current;
    }
    for (const value of Object.values(current)) {
      if (value && typeof value === 'object') {
        stack.push(value);
      }
    }
  }
  return null;
}

function makeCandidate(input) {
  const capabilities = input.capabilities || { input: ['text'], output: ['text'] };
  const warnings = input.warnings || [];
  const baseURL = input.baseURL || '';
  const model = input.model || '';
  const id = input.id || `${input.source}-${slugify(input.provider)}-${slugify(model)}`;
  return {
    source: input.source,
    sourceLabel: input.sourceLabel,
    configPath: input.configPath,
    id,
    name: input.name || model || id,
    provider: input.provider || '',
    transport: input.transport || 'openai-compatible',
    executable: input.executable,
    cliVersion: input.cliVersion,
    authenticated: typeof input.authenticated === 'boolean' ? input.authenticated : undefined,
    authStatus: input.authStatus,
    baseURL,
    model,
    description: input.description || '',
    hasApiKey: Boolean(input.apiKey),
    apiKeyPreview: maskSecret(input.apiKey),
    capabilityTags: input.capabilityTags || inferTags(capabilities, input.provider),
    capabilities,
    maxTokens: input.maxTokens,
    maxConcurrentRequests: input.maxConcurrentRequests,
    warnings,
    importable: isCliTransport(input.transport)
      ? Boolean(input.executable)
      : Boolean(baseURL && model),
    existingServiceId: input.existingServiceId,
    _apiKey: input.apiKey || '',
  };
}

function publicCandidate(candidate) {
  const safe = { ...candidate };
  delete safe._apiKey;
  return safe;
}

export class ExternalModelConfigScanner {
  constructor(options = {}) {
    this.paths = { ...DEFAULT_PATHS, ...(options.paths || {}) };
    this.cliProbe = options.cliProbe || probeCliExecutable;
    // 测试可以注入固定的 DSH 模型目录，避免真实拉起 DSH 进程。
    this.dshCatalog = options.dshCatalog || null;
  }

  async scan(existingServices = []) {
    const candidates = [];
    const errors = [];
    const existingIds = new Set((existingServices || []).map((service) => service.id));

    for (const scanner of [
      this.scanCodex.bind(this),
      this.scanGrok.bind(this),
      this.scanClaudeAgentAcp.bind(this),
      this.scanClaudeCode.bind(this),
      this.scanOpenCode.bind(this),
      this.scanDsh.bind(this),
    ]) {
      try {
        candidates.push(...(await scanner()));
      } catch (error) {
        errors.push(error?.message || String(error));
      }
    }

    for (const candidate of candidates) {
      if (existingIds.has(candidate.id)) {
        candidate.existingServiceId = candidate.id;
      }
    }

    return { candidates, errors };
  }

  async scanPublic(existingServices = []) {
    const result = await this.scan(existingServices);
    return {
      candidates: result.candidates.map(publicCandidate),
      errors: result.errors,
    };
  }

  async scanCodex() {
    const configPath = path.join(this.paths.codexDir, 'config.toml');
    const raw = await readOptionalText(configPath);
    const probe = await this.cliProbe('codex');
    if (!raw && !probe) {
      return [];
    }

    const model = raw ? parseTomlString(raw, 'model') : null;

    const cache = await readOptionalJson(path.join(this.paths.codexDir, 'models_cache.json'));
    const cachedModel = findModelInCodexCache(cache, model);
    const capabilities = {
      input: normalizeModalities(cachedModel?.modalities?.input || ['text']),
      output: normalizeModalities(cachedModel?.modalities?.output || ['text']),
    };
    const warnings = [];
    if (!probe) {
      warnings.push('未在 PATH 中找到 Codex CLI；导入后可能需要补充 executable。');
    }
    if (model && !cachedModel) {
      warnings.push('未在 models_cache.json 中找到模型详情。');
    }
    const authenticated = existsSync(path.join(this.paths.codexDir, 'auth.json'));

    return [
      makeCandidate({
        source: 'codex',
        sourceLabel: 'Codex',
        configPath,
        id: `codex-${slugify(model || 'default')}`,
        name: `Codex CLI${model ? ` ${model}` : ''}`,
        provider: cachedModel?.provider || 'codex',
        transport: 'codex-app-server',
        executable: probe?.executable,
        cliVersion: probe?.version,
        authenticated,
        authStatus: authenticated ? 'cached-login-detected' : 'login-required-or-unknown',
        baseURL: '',
        model: model || '',
        apiKey: '',
        capabilities,
        maxTokens: cachedModel?.limit?.output || cachedModel?.max_output_tokens,
        capabilityTags: inferTags(capabilities, 'Codex'),
        warnings,
      }),
    ];
  }

  async scanGrok() {
    const probe = await this.cliProbe('grok');
    if (!probe) {
      return [];
    }
    const authenticated =
      existsSync(path.join(this.paths.grokDir, 'auth.json')) ||
      existsSync(path.join(this.paths.grokDir, 'config.json'));
    return [
      makeCandidate({
        source: 'grok',
        sourceLabel: 'Grok CLI',
        configPath: this.paths.grokDir,
        id: 'grok-cli-default',
        name: 'Grok CLI',
        provider: 'grok',
        transport: 'grok-acp',
        executable: probe.executable,
        cliVersion: probe.version,
        authenticated,
        authStatus: authenticated ? 'cached-login-detected' : 'login-required-or-unknown',
        baseURL: '',
        model: '',
        capabilities: { input: ['text', 'vision', 'file'], output: ['text', 'tool_calling'] },
        capabilityTags: ['Grok CLI', '工具调用', '文件阅读'],
        warnings: authenticated ? [] : ['未检测到本地登录标记；启动时将由 ACP 握手确认认证状态。'],
      }),
    ];
  }

  /**
   * Claude Code 通过官方 ACP 适配器 `claude-agent-acp` 接入。只探测可执行文件与
   * 本机登录标记，不读取任何凭据内容。
   */
  async scanClaudeAgentAcp() {
    const probe = await this.cliProbe('claude-agent-acp');
    if (!probe) {
      return [];
    }
    const claudeDir = this.paths.claudeDir;
    let authenticated = existsSync(path.join(claudeDir, '.credentials.json'));
    if (!authenticated) {
      // macOS 上凭据保存在钥匙串，只能通过 ~/.claude.json 的账号记录判断是否登录过。
      try {
        const settings = JSON.parse(
          await readFile(path.join(path.dirname(claudeDir), '.claude.json'), 'utf-8')
        );
        authenticated = Boolean(settings?.oauthAccount);
      } catch {
        authenticated = false;
      }
    }
    return [
      makeCandidate({
        source: 'claude-acp',
        sourceLabel: 'Claude Code (ACP)',
        configPath: claudeDir,
        id: 'claude-agent-acp-default',
        name: 'Claude Code CLI',
        provider: 'anthropic',
        transport: 'claude-acp',
        executable: probe.executable,
        cliVersion: probe.version ? `claude-agent-acp ${probe.version}` : null,
        authenticated,
        authStatus: authenticated ? 'cached-login-detected' : 'login-required-or-unknown',
        baseURL: '',
        model: '',
        capabilities: { input: ['text', 'vision', 'file'], output: ['text', 'tool_calling'] },
        capabilityTags: ['Claude Code', '工具调用', '文件阅读'],
        warnings: authenticated
          ? []
          : ['未检测到本地登录标记；启动后由 ACP `_auth/status_update` 确认认证状态。'],
      }),
    ];
  }

  async scanClaudeCode() {
    const dir = this.paths.claudeDir;
    if (!existsSync(dir)) {
      return [];
    }
    const entries = await readdir(dir);
    const settingsFiles = entries.filter((name) => /^settings(?:_.+)?\.json$/u.test(name)).sort();
    const candidates = [];

    for (const fileName of settingsFiles) {
      const configPath = path.join(dir, fileName);
      let config;
      try {
        config = await readJson(configPath);
      } catch {
        continue;
      }
      const env = config.env || {};
      const baseURL = env.ANTHROPIC_BASE_URL || env.CLAUDE_BASE_URL || '';
      const apiKey = env.ANTHROPIC_AUTH_TOKEN || env.ANTHROPIC_API_KEY || env.CLAUDE_API_KEY || '';
      const model = config.model || env.ANTHROPIC_MODEL || env.CLAUDE_MODEL || 'claude-sonnet-4-5';
      const warnings = [];
      if (!config.model && !env.ANTHROPIC_MODEL && !env.CLAUDE_MODEL) {
        warnings.push('配置文件未声明模型，使用 Claude Code 常见默认模型占位。');
      }
      if (!baseURL) {
        warnings.push('未找到 ANTHROPIC_BASE_URL，导入后需要补充 baseURL。');
      }

      const capabilities = {
        input: ['text', 'vision', 'file'],
        output: ['text', 'tool_calling'],
      };
      candidates.push(
        makeCandidate({
          source: 'claude-code',
          sourceLabel: 'Claude Code',
          configPath,
          id: `claude-code-${slugify(fileName.replace(/\.json$/u, ''))}-${slugify(model)}`,
          name: `Claude Code ${model}`,
          provider: 'anthropic-compatible',
          baseURL,
          model,
          apiKey,
          capabilities,
          maxTokens: 8192,
          capabilityTags: inferTags(capabilities, 'Claude Code', ['Anthropic']),
          warnings,
        })
      );
    }

    return candidates;
  }

  /**
   * DSH（DeepSeek Harness）通过 `dsh --profile acp` 接入。模型是会话级选项，
   * 这里向本机 DSH 询问它真实可用的模型，**每个模型产出一个候选项**，
   * 导入后每个模型就是一个独立的 Agent（模型服务），自带模型描述作为备注。
   */
  async scanDsh() {
    if (this.dshCatalog) {
      return this.buildDshCandidates(await this.dshCatalog(), null);
    }
    const executable = resolveDshExecutable();
    if (!executable) {
      return [];
    }
    const catalog = await listDshModels({ refresh: true });
    return this.buildDshCandidates(catalog, executable);
  }

  /** 每个 DSH 模型一个候选项；模型自带的描述作为该 Agent 的备注初值。 */
  buildDshCandidates(catalog, executable) {
    const warnings = catalog?.error ? [`读取 DSH 模型目录失败: ${catalog.error}`] : [];
    const models = Array.isArray(catalog?.models) ? catalog.models : [];
    if (!models.length) {
      // 探测不到模型时仍给出占位候选项，让用户可以手工补模型值。
      return executable && warnings.length > 0
        ? [makeCandidate(this.dshFallbackCandidate(executable, warnings))]
        : [];
    }
    return models.map((model) =>
      makeCandidate({
        source: 'dsh',
        sourceLabel: 'DSH',
        configPath: this.paths.dshDir,
        id: `dsh-${slugify(model.provider || 'deepseek')}-${slugify(model.model || model.name)}`,
        name: `DSH ${model.name}`,
        provider: model.provider || 'dsh',
        transport: 'dsh-acp',
        executable,
        authenticated: true,
        authStatus: 'dsh-local-profile',
        baseURL: '',
        // DSH 的选项值本身就是模型选择参数，会话建立时原样回传。
        model: model.value,
        description: model.description,
        capabilities: { input: ['text', 'vision', 'file'], output: ['text', 'tool_calling'] },
        capabilityTags: inferTags(
          { input: ['text', 'vision', 'file'], output: ['text', 'tool_calling'] },
          'DSH'
        ),
        warnings,
      })
    );
  }

  dshFallbackCandidate(executable, warnings) {
    return {
      source: 'dsh',
      sourceLabel: 'DSH',
      configPath: this.paths.dshDir,
      id: 'dsh-default',
      name: 'DSH 默认模型',
      provider: 'dsh',
      transport: 'dsh-acp',
      executable,
      baseURL: '',
      model: '',
      capabilities: { input: ['text', 'vision', 'file'], output: ['text', 'tool_calling'] },
      capabilityTags: ['DSH', '工具调用', '文件阅读'],
      warnings,
    };
  }

  async scanOpenCode() {
    const configPath = path.join(this.paths.opencodeDir, 'opencode.json');
    const config = await readOptionalJson(configPath);
    if (!config) {
      return [];
    }

    const providers = config.provider || {};
    const selectedRefs = [config.model, config.small_model].filter(Boolean);
    const candidates = [];
    const seen = new Set();

    const addModel = (providerId, modelId, modelConfig = {}) => {
      const key = `${providerId}/${modelId}`;
      if (seen.has(key)) {
        return;
      }
      seen.add(key);

      const provider = providers[providerId] || {};
      const baseURL =
        provider.options?.baseURL ||
        provider.options?.baseUrl ||
        provider.baseURL ||
        provider.baseUrl ||
        '';
      const inputCapabilities = normalizeModalities(modelConfig.modalities?.input || ['text']);
      const outputCapabilities = normalizeModalities(modelConfig.modalities?.output || ['text']);
      if (modelConfig.tool_call === true) {
        uniquePush(outputCapabilities, 'tool_calling');
      }
      const capabilities = { input: inputCapabilities, output: outputCapabilities };
      const warnings = [];
      if (!baseURL) {
        warnings.push('OpenCode provider 未声明 baseURL，导入后需要补充。');
      }

      candidates.push(
        makeCandidate({
          source: 'opencode',
          sourceLabel: 'OpenCode',
          configPath,
          id: `opencode-${slugify(providerId)}-${slugify(modelId)}`,
          name: modelConfig.name || `${providerId}/${modelId}`,
          provider: providerId,
          baseURL,
          model: modelId,
          apiKey: provider.options?.apiKey || provider.options?.api_key || provider.apiKey || '',
          capabilities,
          maxTokens: modelConfig.limit?.output,
          maxConcurrentRequests: modelConfig.concurrency,
          capabilityTags: inferTags(capabilities, providerId, ['OpenCode']),
          warnings,
        })
      );
    };

    for (const ref of selectedRefs) {
      const [providerId, modelId] = String(ref).split('/');
      if (providerId && modelId) {
        addModel(providerId, modelId, providers[providerId]?.models?.[modelId] || {});
      }
    }

    for (const [providerId, provider] of Object.entries(providers)) {
      for (const [modelId, modelConfig] of Object.entries(provider?.models || {})) {
        addModel(providerId, modelId, modelConfig);
      }
    }

    return candidates;
  }

  toService(candidate) {
    const common = {
      id: candidate.id,
      name: candidate.name,
      transport: candidate.transport || 'openai-compatible',
      baseURL: candidate.baseURL,
      model: candidate.model,
      apiKey: candidate._apiKey || '',
      maxConcurrentRequests: candidate.maxConcurrentRequests,
      maxTokens: candidate.maxTokens,
      capabilityTags: candidate.capabilityTags || [],
      capabilities: candidate.capabilities || { input: ['text'], output: ['text'] },
      // 候选自带描述时（例如 DSH 模型的能力说明）直接作为备注，否则记录导入来源。
      description: candidate.description
        || `从 ${candidate.sourceLabel} 配置导入。来源: ${candidate.configPath}`,
    };
    if (isCliTransport(candidate.transport)) {
      return {
        ...common,
        baseURL: '',
        apiKey: '',
        executable: candidate.executable,
        cliVersion: candidate.cliVersion,
        authenticated: candidate.authenticated,
        args: CLI_DEFAULT_ARGS[candidate.transport] || [],
        sandbox: candidate.transport === 'codex-app-server' ? 'workspace-write' : undefined,
        approvalPolicy: candidate.transport === 'codex-app-server' ? 'never' : undefined,
      };
    }
    return common;
  }

  toConfig(candidates) {
    return {
      version: '1.0',
      services: candidates.map((candidate) => this.toService(candidate)),
    };
  }
}

export function createExternalModelConfigScanner(options = {}) {
  return new ExternalModelConfigScanner(options);
}
