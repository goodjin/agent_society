import { describe, expect, test } from 'bun:test';
import { MessageBus } from '../../src/platform/core/message_bus.ts';
import { RuntimeMessaging } from '../../src/platform/runtime/runtime_messaging.ts';

function createRuntimeHarness() {
  const computeStatuses = new Map<string, string>();
  const processed: unknown[] = [];
  const bus = new MessageBus();

  const runtime = {
    _stopRequested: false,
    _activeProcessingAgents: new Set<string>(),
    _agents: new Map([
      [
        'agent-1',
        {
          id: 'agent-1',
          onMessage: async (_ctx: unknown, msg: unknown) => {
            processed.push(msg);
          },
        },
      ],
    ]),
    bus,
    llm: { concurrencyController: { maxConcurrentRequests: 10 } },
    log: {
      debug: () => {},
      info: () => {},
      warn: () => {},
      error: () => {},
    },
    loggerRoot: { logAgentLifecycleEvent: () => {} },
    org: { getAgent: () => ({ status: 'active' }) },
    _state: {
      getAgentComputeStatus: (agentId: string) => computeStatuses.get(agentId) ?? 'idle',
      setAgentComputeStatus: (agentId: string, status: string) => {
        computeStatuses.set(agentId, status);
      },
    },
    _updateAgentActivity: () => {},
    _buildAgentContext: () => ({}),
    _sendErrorNotificationToParent: async () => {},
  };

  return {
    runtime,
    messaging: new RuntimeMessaging(runtime),
    bus,
    processed,
    setStatus: (status: string) => computeStatuses.set('agent-1', status),
  };
}

async function waitForIdle(runtime: { _activeProcessingAgents: Set<string> }) {
  for (let i = 0; i < 20; i++) {
    if (runtime._activeProcessingAgents.size === 0) return;
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
}

describe('RuntimeMessaging paused agent scheduling', () => {
  test('paused agent keeps pending messages unconsumed until resume', async () => {
    const { runtime, messaging, bus, processed, setStatus } = createRuntimeHarness();

    setStatus('paused');
    bus.send({ to: 'agent-1', from: 'user', payload: 'queued while paused' });

    const scheduledWhilePaused = await messaging._scheduleMessageProcessing(10);

    expect(scheduledWhilePaused).toBe(false);
    expect(processed).toHaveLength(0);
    expect(bus.getQueueDepth('agent-1')).toBe(1);
    expect(bus.hasPending()).toBe(true);

    setStatus('idle');
    const scheduledAfterResume = await messaging._scheduleMessageProcessing(10);
    await waitForIdle(runtime);

    expect(scheduledAfterResume).toBe(true);
    expect(processed).toHaveLength(1);
    expect(bus.getQueueDepth('agent-1')).toBe(0);
    expect(bus.hasPending()).toBe(false);
  });

  test('process guard requeues a message if agent becomes paused after dequeue', async () => {
    const { messaging, bus, processed, setStatus } = createRuntimeHarness();
    const msg = { id: 'msg-paused-race', to: 'agent-1', from: 'user', payload: 'race' };

    setStatus('paused');
    await messaging._processAgentMessage('agent-1', msg);

    expect(processed).toHaveLength(0);
    expect(bus.getQueueDepth('agent-1')).toBe(1);
    expect(bus.receiveNext('agent-1')).toMatchObject({ id: 'msg-paused-race' });
  });
});
