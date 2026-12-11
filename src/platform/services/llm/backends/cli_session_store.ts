import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createNoopModuleLogger } from '../../../utils/logger/logger.js';
import {
  normalizeLlmTransport,
  type SessionBinding,
  type SessionBindingState,
} from './agent_backend.js';

const STORE_VERSION = 1;
const VALID_STATES = new Set<SessionBindingState>([
  'starting',
  'ready',
  'running',
  'interrupted',
  'recovering',
  'failed',
]);

function bindingKey(agentId: string, serviceId: string): string {
  return `${serviceId}::${agentId}`;
}

function sanitizeBinding(input: SessionBinding): SessionBinding {
  if (!input || typeof input !== 'object') {
    throw new Error('Session binding must be an object');
  }
  for (const field of ['agentId', 'serviceId', 'providerSessionId', 'workspacePath'] as const) {
    if (typeof input[field] !== 'string' || !input[field].trim()) {
      throw new Error(`Session binding ${field} must be a non-empty string`);
    }
  }
  const now = new Date().toISOString();
  const state = VALID_STATES.has(input.state) ? input.state : 'failed';
  return {
    agentId: input.agentId,
    serviceId: input.serviceId,
    transport: normalizeLlmTransport(input.transport),
    providerSessionId: input.providerSessionId,
    ...(input.providerSessionRootId ? { providerSessionRootId: input.providerSessionRootId } : {}),
    workspacePath: path.resolve(input.workspacePath),
    state,
    createdAt: input.createdAt || now,
    updatedAt: input.updatedAt || now,
    ...(input.lastTurnId ? { lastTurnId: input.lastTurnId } : {}),
    ...(input.protocolVersion ? { protocolVersion: input.protocolVersion } : {}),
    ...(input.cliVersion ? { cliVersion: input.cliVersion } : {}),
  };
}

export class CliSessionStore {
  readonly filePath: string;
  private readonly log: any;
  private readonly bindings = new Map<string, SessionBinding>();
  private loaded = false;
  private writeQueue: Promise<void> = Promise.resolve();
  private tempCounter = 0;

  constructor(options: { dataDir: string; filePath?: string; logger?: any }) {
    if (!options?.dataDir && !options?.filePath) {
      throw new Error('CliSessionStore requires dataDir or filePath');
    }
    this.filePath = path.resolve(
      options.filePath ?? path.join(options.dataDir, 'state', 'cli_agent_sessions.json')
    );
    this.log = options.logger ?? createNoopModuleLogger();
  }

  async load(): Promise<SessionBinding[]> {
    if (this.loaded) {
      return this.list();
    }
    this.bindings.clear();
    try {
      const parsed = JSON.parse(await readFile(this.filePath, 'utf8'));
      if (parsed?.version !== STORE_VERSION || !Array.isArray(parsed.bindings)) {
        throw new Error('Unsupported CLI session store format');
      }
      for (const rawBinding of parsed.bindings) {
        try {
          const binding = sanitizeBinding(rawBinding);
          this.bindings.set(bindingKey(binding.agentId, binding.serviceId), binding);
        } catch (error) {
          void this.log.warn?.('Ignoring invalid CLI session binding', {
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
    } catch (error: any) {
      if (error?.code !== 'ENOENT') {
        void this.log.warn?.('Unable to load CLI session bindings', {
          path: this.filePath,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    this.loaded = true;
    return this.list();
  }

  get(agentId: string, serviceId: string): SessionBinding | null {
    const binding = this.bindings.get(bindingKey(agentId, serviceId));
    return binding ? { ...binding } : null;
  }

  list(options: { serviceId?: string; agentId?: string } = {}): SessionBinding[] {
    return Array.from(this.bindings.values())
      .filter((binding) => !options.serviceId || binding.serviceId === options.serviceId)
      .filter((binding) => !options.agentId || binding.agentId === options.agentId)
      .map((binding) => ({ ...binding }));
  }

  async upsert(input: SessionBinding): Promise<SessionBinding> {
    if (!this.loaded) {
      await this.load();
    }
    const binding = sanitizeBinding({ ...input, updatedAt: new Date().toISOString() });
    this.bindings.set(bindingKey(binding.agentId, binding.serviceId), binding);
    await this.persist();
    return { ...binding };
  }

  updateState(
    agentId: string,
    serviceId: string,
    state: SessionBindingState,
    patch: Partial<
      Pick<
        SessionBinding,
        | 'lastTurnId'
        | 'providerSessionId'
        | 'providerSessionRootId'
        | 'protocolVersion'
        | 'cliVersion'
      >
    > = {}
  ): Promise<SessionBinding | null> {
    const existing = this.get(agentId, serviceId);
    if (!existing) {
      return null;
    }
    return this.upsert({ ...existing, ...patch, state });
  }

  async remove(agentId: string, serviceId: string): Promise<boolean> {
    if (!this.loaded) {
      await this.load();
    }
    const deleted = this.bindings.delete(bindingKey(agentId, serviceId));
    if (deleted) {
      await this.persist();
    }
    return deleted;
  }

  private persist(): Promise<void> {
    const operation = async () => {
      await mkdir(path.dirname(this.filePath), { recursive: true });
      const tempPath = `${this.filePath}.tmp-${process.pid}-${++this.tempCounter}`;
      const payload = {
        version: STORE_VERSION,
        updatedAt: new Date().toISOString(),
        bindings: this.list(),
      };
      try {
        await writeFile(tempPath, `${JSON.stringify(payload, null, 2)}\n`, {
          encoding: 'utf8',
          mode: 0o600,
        });
        await rename(tempPath, this.filePath);
      } catch (error) {
        await unlink(tempPath).catch(() => undefined);
        throw error;
      }
    };
    this.writeQueue = this.writeQueue.then(operation, operation);
    return this.writeQueue;
  }
}
