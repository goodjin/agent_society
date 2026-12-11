import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { constants, accessSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { JsonRpcPeer } from './backends/json_rpc_peer.js';
import { DSH_ACP_PROFILE, readAdvertisedModels } from './backends/dsh_acp_backend.js';

export type DshModelOption = {
  /** DSH 选项值，形如 `["deepseek-official","deepseek-v4-flash"]`，回传给 `session/set_config_option`。 */
  value: string;
  /** 模型服务 id，例如 `deepseek-official`。 */
  provider: string;
  /** 模型 id，例如 `deepseek-v4-flash`。 */
  model: string;
  /** 展示名称。 */
  name: string;
  /** 模型自带描述，用作系统内该 Agent 的备注初值。 */
  description: string;
};

export type DshModelCatalog = {
  available: boolean;
  executable: string | null;
  models: DshModelOption[];
  /** 无法探测时的原因，用于在界面上说明为什么没列出模型。 */
  error: string | null;
  probedAt: string | null;
};

const DEFAULT_TIMEOUT_MS = 45_000;
const CACHE_TTL_MS = 5 * 60_000;

let cached: { at: number; catalog: DshModelCatalog } | null = null;
let inflight: Promise<DshModelCatalog> | null = null;

/**
 * 常见安装位置。系统常常不是从交互式 shell 启动（例如 pm2、IDE、开机自启），
 * 这类进程的 PATH 里往往没有 npm 全局 bin 目录，这里补一轮常见位置。
 */
function commonBinDirectories(): string[] {
  const home = os.homedir();
  const directories = ['/opt/homebrew/bin', '/usr/local/bin', path.join(home, '.bun', 'bin')];
  for (const parent of [
    path.join(home, '.local', 'share'),
    path.join(home, '.nvm', 'versions', 'node'),
  ]) {
    try {
      for (const entry of readdirSync(parent, { withFileTypes: true })) {
        if (entry.isDirectory() && /^(node-|v?\d)/u.test(entry.name)) {
          directories.push(path.join(parent, entry.name, 'bin'));
        }
      }
    } catch {
      // 目录不存在时跳过。
    }
  }
  return directories;
}

/** 查找 `dsh` 可执行文件：先走 PATH，再补常见安装位置，返回绝对路径。 */
export function resolveDshExecutable(envPath = process.env.PATH || ''): string | null {
  const command = DSH_ACP_PROFILE.defaultCommand;
  const directories = [
    ...envPath.split(path.delimiter).filter(Boolean),
    ...commonBinDirectories(),
  ];
  const seen = new Set<string>();
  for (const directory of directories) {
    if (seen.has(directory)) {
      continue;
    }
    seen.add(directory);
    const candidate = path.join(directory, command);
    try {
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch {
      // 继续在下一个目录查找，不经过 shell。
    }
  }
  return null;
}

function parseModelValue(value: string): { provider: string; model: string } {
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed) && parsed.length >= 2) {
      return { provider: String(parsed[0]), model: String(parsed[1]) };
    }
  } catch {
    // 不是 JSON 数组时按原始字符串处理。
  }
  return { provider: '', model: value };
}

function toModelOption(entry: {
  value: string;
  name: string;
  provider: string;
  description: string;
}): DshModelOption {
  const parsed = parseModelValue(entry.value);
  return {
    value: entry.value,
    provider: entry.provider || parsed.provider,
    model: parsed.model || entry.name,
    name: entry.name,
    description: entry.description,
  };
}

type ProbeOptions = {
  command?: string;
  args?: string[];
  cwd?: string;
  timeoutMs?: number;
  logger?: { warn?: (..._args: any[]) => void; info?: (..._args: any[]) => void };
};

/**
 * 启动一次 `dsh --profile acp` 并读取它公布的模型列表。
 * DSH 的模型目录来自实时 LLM 服务，配置文件里的静态清单可能过时，
 * 因此这里以 agent 实际公布的选项为准。
 */
export async function probeDshModels(options: ProbeOptions = {}): Promise<DshModelCatalog> {
  const command = options.command ?? resolveDshExecutable();
  if (!command) {
    return {
      available: false,
      executable: null,
      models: [],
      error: '未在 PATH 中找到 dsh 可执行文件',
      probedAt: null,
    };
  }
  const args = options.args ?? [...DSH_ACP_PROFILE.defaultArgs];
  const cwd = path.resolve(options.cwd ?? os.homedir());
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  let child: ChildProcessWithoutNullStreams;
  try {
    child = spawn(command, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
  } catch (error) {
    return {
      available: false,
      executable: command,
      models: [],
      error: error instanceof Error ? error.message : String(error),
      probedAt: null,
    };
  }

  const peer = new JsonRpcPeer({
    readable: child.stdout,
    writable: child.stdin,
    includeJsonRpcVersion: true,
    requestTimeoutMs: timeoutMs,
    logger: options.logger,
  });
  // 探测只需要会话的模型目录；子 agent 回调与文件读写一律不参与。
  peer.onRequest('session/request_permission', () => ({
    outcome: { outcome: 'cancelled' },
  }));

  const stop = () => {
    peer.close();
    if (!child.killed) {
      child.kill('SIGTERM');
    }
  };
  const timer = setTimeout(() => {
    stop();
  }, timeoutMs);
  timer.unref?.();
  child.once('exit', () => stop());

  try {
    await peer.request(
      'initialize',
      {
        protocolVersion: 1,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false } },
      },
      { timeoutMs }
    );
    const created = await peer.request(
      'session/new',
      { cwd, mcpServers: [] },
      { timeoutMs }
    );
    const models = readAdvertisedModels(created?.configOptions).map(toModelOption);
    if (created?.sessionId) {
      await peer
        .request('session/close', { sessionId: created.sessionId }, { timeoutMs: 5_000 })
        .catch(() => undefined);
    }
    return {
      available: true,
      executable: command,
      models,
      error: null,
      probedAt: new Date().toISOString(),
    };
  } catch (error) {
    return {
      available: false,
      executable: command,
      models: [],
      error: error instanceof Error ? error.message : String(error),
      probedAt: new Date().toISOString(),
    };
  } finally {
    clearTimeout(timer);
    stop();
  }
}

/** 带缓存的模型目录查询，避免每次打开设置都重新拉起 DSH。 */
export function listDshModels(
  options: ProbeOptions & { maxAgeMs?: number; refresh?: boolean } = {}
): Promise<DshModelCatalog> {
  const maxAgeMs = options.maxAgeMs ?? CACHE_TTL_MS;
  if (!options.refresh && cached && Date.now() - cached.at < maxAgeMs) {
    return Promise.resolve(cached.catalog);
  }
  const running = inflight;
  if (!options.refresh && running !== null) {
    return running;
  }
  const pending = probeDshModels(options)
    .then((catalog) => {
      cached = { at: Date.now(), catalog };
      return catalog;
    })
    .finally(() => {
      inflight = null;
    });
  inflight = pending;
  return pending;
}

/** 测试与「刷新」按钮使用：清空缓存。 */
export function resetDshModelCatalogCache(): void {
  cached = null;
  inflight = null;
}
