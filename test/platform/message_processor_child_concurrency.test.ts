import { describe, expect, test } from 'vitest';
import { MessageProcessor } from '../../src/platform/runtime/message_processor.js';

type Deferred = { promise: Promise<void>; resolve: () => void };
const deferred = (): Deferred => {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

/**
 * 最小化的 runtime 桩：只提供 MessageProcessor 调度路径依赖的字段。
 */
function createRuntime(options: { maxActiveChildrenPerAgent?: number } = {}) {
  const agents = new Map<string, any>();
  const meta = new Map<string, any>();
  const queues = new Map<string, any[]>();
  const gates = new Map<string, Deferred>();
  const started: string[] = [];

  const runtime: any = {
    _agents: agents,
    _agentMetaById: meta,
    _activeProcessingAgents: new Set<string>(),
    _agentLastActivityTime: new Map<string, number>(),
    _idleWarningEmitted: new Set<string>(),
    _stopRequested: false,
    _forceExit: false,
    config:
      options.maxActiveChildrenPerAgent === undefined
        ? {}
        : { concurrency: { maxActiveChildrenPerAgent: options.maxActiveChildrenPerAgent } },
    log: { debug() {}, info() {}, warn() {}, error() {} },
    bus: {
      receiveNext(agentId: string) {
        const queue = queues.get(agentId);
        return queue && queue.length > 0 ? queue.shift() : null;
      },
      hasPending() {
        return [...queues.values()].some((q) => q.length > 0);
      },
    },
    _buildAgentContext() {
      return {};
    },
  };

  const addAgent = (id: string, parentAgentId: string | null) => {
    const gate = deferred();
    gates.set(id, gate);
    agents.set(id, {
      id,
      async onMessage() {
        started.push(id);
        await gate.promise;
      },
    });
    meta.set(id, { id, roleId: 'r', parentAgentId, agentName: id });
    queues.set(id, [{ id: `msg-${id}`, to: id, from: 'user', payload: { text: 'go' } }]);
  };

  const finish = async (id: string) => {
    gates.get(id)!.resolve();
    // 让 finally 回调执行，释放并发槽位
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
  };

  return { runtime, addAgent, finish, started };
}

async function scheduleAll(processor: MessageProcessor, maxConcurrent = 50) {
  // 反复调度直到一轮无法再调度任何智能体
  for (let i = 0; i < 100; i += 1) {
    const scheduled = await processor.scheduleMessageProcessing(maxConcurrent);
    if (!scheduled) break;
  }
}

describe('MessageProcessor child concurrency limit', () => {
  test('limits concurrently processing children of one parent to the configured value', async () => {
    const { runtime, addAgent, finish, started } = createRuntime({ maxActiveChildrenPerAgent: 2 });
    const processor = new MessageProcessor(runtime);
    addAgent('coordinator', 'root');
    for (let i = 1; i <= 4; i += 1) addAgent(`analyst-${i}`, 'coordinator');

    await scheduleAll(processor);

    // coordinator 是 root 的唯一子智能体，不受影响；analyst 只能同时跑 2 个
    expect(started).toEqual(['coordinator', 'analyst-1', 'analyst-2']);
    expect(runtime._activeProcessingAgents.size).toBe(3);

    await finish('analyst-1');
    await scheduleAll(processor);
    expect(started).toEqual(['coordinator', 'analyst-1', 'analyst-2', 'analyst-3']);

    await finish('analyst-2');
    await finish('analyst-3');
    await scheduleAll(processor);
    expect(started).toContain('analyst-4');
    expect(runtime.bus.hasPending()).toBe(false);
  });

  test('defaults to 5 when no concurrency config is present', async () => {
    const { runtime, addAgent, started } = createRuntime();
    const processor = new MessageProcessor(runtime);
    for (let i = 1; i <= 7; i += 1) addAgent(`child-${i}`, 'root');

    await scheduleAll(processor);

    expect(started).toHaveLength(5);
    expect(runtime.bus.hasPending()).toBe(true);
  });

  test('children of different parents do not share a limit', async () => {
    const { runtime, addAgent, started } = createRuntime({ maxActiveChildrenPerAgent: 1 });
    const processor = new MessageProcessor(runtime);
    addAgent('a-1', 'parent-a');
    addAgent('a-2', 'parent-a');
    addAgent('b-1', 'parent-b');

    await scheduleAll(processor);

    expect(started).toEqual(['a-1', 'b-1']);
  });

  test('top-level agents without a parent are never throttled', async () => {
    const { runtime, addAgent, started } = createRuntime({ maxActiveChildrenPerAgent: 1 });
    const processor = new MessageProcessor(runtime);
    addAgent('root', null);
    addAgent('user', null);
    addAgent('child', 'root');

    await scheduleAll(processor);

    expect(started).toEqual(['root', 'user', 'child']);
  });

  test('deliverOneRound applies the same limit', async () => {
    const { runtime, addAgent, finish, started } = createRuntime({ maxActiveChildrenPerAgent: 2 });
    const processor = new MessageProcessor(runtime);
    for (let i = 1; i <= 4; i += 1) addAgent(`child-${i}`, 'root');

    const round = processor.deliverOneRound();
    await new Promise((r) => setTimeout(r, 0));
    expect(started).toEqual(['child-1', 'child-2']);
    expect(runtime._activeProcessingAgents.size).toBe(2);

    await finish('child-1');
    await finish('child-2');
    await expect(round).resolves.toBe(true);
    expect(runtime._activeProcessingAgents.size).toBe(0);
  });
});
