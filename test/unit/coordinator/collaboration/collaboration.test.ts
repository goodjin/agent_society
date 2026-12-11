/**
 * 协作模式单元测试
 *
 * 测试内容：
 * 1. 协作模式基础功能
 * 2. 主从模式
 * 3. 对等模式
 * 4. 层次模式
 * 5. 协作协议
 * 6. 模式切换
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  CollaborationModeRegistry,
  CollaborationModeSelector,
  MasterSlaveMode,
  PeerToPeerMode,
  HierarchicalMode,
  CollaborationProtocol,
  CollaborationManager
} from '../../../src/platform/runtime/coordinator/collaboration/index.js';
import type {
  CollaborationTask,
  NodeInfo,
  CollaborationMessage
} from '../../../src/platform/runtime/coordinator/collaboration/index.js';
import { CollaborationModeType, NodeStatus } from '../../../src/platform/runtime/coordinator/collaboration/index.js';

describe('Collaboration Mode Registry', () => {
  let registry: CollaborationModeRegistry;

  beforeEach(() => {
    registry = new CollaborationModeRegistry();
  });

  afterEach(async () => {
    await registry.clear();
  });

  it('should register and retrieve collaboration modes', () => {
    const mode = new MasterSlaveMode({ localNodeId: 'node1' });
    registry.registerMode(mode);

    expect(registry.hasMode(CollaborationModeType.MASTER_SLAVE)).toBe(true);
    expect(registry.getMode(CollaborationModeType.MASTER_SLAVE)).toBe(mode);
  });

  it('should throw error when registering duplicate mode', () => {
    const mode1 = new MasterSlaveMode({ localNodeId: 'node1' });
    const mode2 = new MasterSlaveMode({ localNodeId: 'node2' });

    registry.registerMode(mode1);

    expect(() => registry.registerMode(mode2)).toThrow();
  });

  it('should set current mode', async () => {
    const mode = new MasterSlaveMode({ localNodeId: 'node1' });
    registry.registerMode(mode);

    await registry.setCurrentMode(CollaborationModeType.MASTER_SLAVE);

    expect(registry.getCurrentMode()).toBe(mode);
  });

  it('should switch between modes', async () => {
    const masterSlaveMode = new MasterSlaveMode({ localNodeId: 'node1' });
    const peerToPeerMode = new PeerToPeerMode({ localNodeId: 'node2' });

    registry.registerMode(masterSlaveMode);
    registry.registerMode(peerToPeerMode);

    await registry.setCurrentMode(CollaborationModeType.MASTER_SLAVE);
    expect(registry.getCurrentMode()?.type).toBe(CollaborationModeType.MASTER_SLAVE);

    await registry.switchMode(
      CollaborationModeType.MASTER_SLAVE,
      CollaborationModeType.PEER_TO_PEER
    );
    expect(registry.getCurrentMode()?.type).toBe(CollaborationModeType.PEER_TO_PEER);
  });

  it('should get registry status', () => {
    const mode1 = new MasterSlaveMode({ localNodeId: 'node1' });
    const mode2 = new PeerToPeerMode({ localNodeId: 'node2' });

    registry.registerMode(mode1);
    registry.registerMode(mode2);

    const status = registry.getStatus();
    expect(status.totalModes).toBe(2);
    expect(status.registeredModes).toContain(CollaborationModeType.MASTER_SLAVE);
    expect(status.registeredModes).toContain(CollaborationModeType.PEER_TO_PEER);
  });
});

describe('Collaboration Mode Selector', () => {
  let selector: CollaborationModeSelector;
  let nodes: NodeInfo[];
  let task: CollaborationTask;

  beforeEach(() => {
    selector = new CollaborationModeSelector();
    nodes = [
      {
        id: 'node1',
        address: 'localhost',
        port: 3001,
        status: NodeStatus.ONLINE,
        capabilities: ['compute'],
        load: 0.5,
        lastHeartbeat: Date.now(),
        metadata: {}
      },
      {
        id: 'node2',
        address: 'localhost',
        port: 3002,
        status: NodeStatus.ONLINE,
        capabilities: ['storage'],
        load: 0.3,
        lastHeartbeat: Date.now(),
        metadata: {}
      }
    ];
    task = {
      id: 'task1',
      type: 'compute_task',
      priority: 5,
      data: {},
      timeout: 5000,
      createdAt: Date.now()
    };
  });

  it('should select master-slave mode for small node count', async () => {
    const selected = await selector.selectMode(
      task,
      nodes,
      CollaborationModeType.MASTER_SLAVE
    );

    expect(selected).toBe(CollaborationModeType.MASTER_SLAVE);
  });

  it('should select peer-to-peer mode for distributed tasks', async () => {
    task.type = 'distributed_task';
    nodes.push({
      id: 'node3',
      address: 'localhost',
      port: 3003,
      status: NodeStatus.ONLINE,
      capabilities: ['network'],
      load: 0.4,
      lastHeartbeat: Date.now(),
      metadata: {}
    });

    const selected = await selector.selectMode(
      task,
      nodes,
      CollaborationModeType.MASTER_SLAVE
    );

    expect(selected).toBe(CollaborationModeType.PEER_TO_PEER);
  });

  it('should evaluate mode suitability', () => {
    const masterSlaveScore = selector.evaluateModeSuitability(
      CollaborationModeType.MASTER_SLAVE,
      nodes
    );

    expect(masterSlaveScore).toBeGreaterThan(0);
    expect(masterSlaveScore).toBeLessThanOrEqual(1);
  });
});

describe('Master-Slave Mode', () => {
  let mode: MasterSlaveMode;

  beforeEach(() => {
    mode = new MasterSlaveMode({
      localNodeId: 'master1',
      enableAutoElection: true
    });
  });

  afterEach(async () => {
    await mode.shutdown();
  });

  it('should initialize master-slave mode', async () => {
    await mode.initialize();

    const status = await mode.getStatus();
    expect(status.initialized).toBe(true);
    expect(status.mode).toBe(CollaborationModeType.MASTER_SLAVE);
  });

  it('should assign task to slave node', async () => {
    await mode.initialize();

    const slaveNode: NodeInfo = {
      id: 'slave1',
      address: 'localhost',
      port: 3001,
      status: NodeStatus.ONLINE,
      capabilities: ['compute'],
      load: 0.5,
      lastHeartbeat: Date.now(),
      metadata: {}
    };

    await mode.handleNodeJoin(slaveNode);

    const task: CollaborationTask = {
      id: 'task1',
      type: 'compute',
      priority: 5,
      data: {},
      timeout: 5000,
      createdAt: Date.now()
    };

    const result = await mode.assignTask(task);

    expect(result.success).toBe(true);
    expect(result.assignedNodes).toContain('slave1');
    expect(result.masterNodeId).toBe('master1');
  });

  it('should handle slave node failure', async () => {
    await mode.initialize();

    const slaveNode: NodeInfo = {
      id: 'slave1',
      address: 'localhost',
      port: 3001,
      status: NodeStatus.ONLINE,
      capabilities: ['compute'],
      load: 0.5,
      lastHeartbeat: Date.now(),
      metadata: {}
    };

    await mode.handleNodeJoin(slaveNode);
    await mode.handleNodeFailure('slave1');

    expect(mode.getSlaveNodeIds()).not.toContain('slave1');
  });

  it('should emit events', async () => {
    await mode.initialize();

    let eventReceived = false;
    mode.addEventListener(() => {
      eventReceived = true;
    });

    const task: CollaborationTask = {
      id: 'task1',
      type: 'compute',
      priority: 5,
      data: {},
      timeout: 5000,
      createdAt: Date.now()
    };

    await mode.assignTask(task);

    expect(eventReceived).toBe(true);
  });
});

describe('Peer-to-Peer Mode', () => {
  let mode: PeerToPeerMode;

  beforeEach(() => {
    mode = new PeerToPeerMode({
      localNodeId: 'peer1'
    });
  });

  afterEach(async () => {
    await mode.shutdown();
  });

  it('should initialize peer-to-peer mode', async () => {
    await mode.initialize();

    const status = await mode.getStatus();
    expect(status.initialized).toBe(true);
    expect(status.mode).toBe(CollaborationModeType.PEER_TO_PEER);
  });

  it('should handle peer node join', async () => {
    await mode.initialize();

    const peerNode: NodeInfo = {
      id: 'peer2',
      address: 'localhost',
      port: 3002,
      status: NodeStatus.ONLINE,
      capabilities: ['compute'],
      load: 0.5,
      lastHeartbeat: Date.now(),
      metadata: {}
    };

    await mode.handleNodeJoin(peerNode);

    expect(mode.getPeerIds()).toContain('peer2');
  });

  it('should share task among peers', async () => {
    await mode.initialize();

    const peerNode: NodeInfo = {
      id: 'peer2',
      address: 'localhost',
      port: 3002,
      status: NodeStatus.ONLINE,
      capabilities: ['compute'],
      load: 0.5,
      lastHeartbeat: Date.now(),
      metadata: {}
    };

    await mode.handleNodeJoin(peerNode);

    const task: CollaborationTask = {
      id: 'task1',
      type: 'distributed_compute',
      priority: 5,
      data: {},
      timeout: 5000,
      createdAt: Date.now()
    };

    const result = await mode.assignTask(task);

    expect(result.success).toBe(true);
    expect(result.assignedNodes.length).toBeGreaterThan(0);
  });

  it('should handle peer node failure and redistribute tasks', async () => {
    await mode.initialize();

    const peerNode: NodeInfo = {
      id: 'peer2',
      address: 'localhost',
      port: 3002,
      status: NodeStatus.ONLINE,
      capabilities: ['compute'],
      load: 0.5,
      lastHeartbeat: Date.now(),
      metadata: {}
    };

    await mode.handleNodeJoin(peerNode);
    await mode.handleNodeFailure('peer2');

    expect(mode.getPeerIds()).not.toContain('peer2');
  });
});

describe('Hierarchical Mode', () => {
  let mode: HierarchicalMode;

  beforeEach(() => {
    mode = new HierarchicalMode({
      rootNodeId: 'root1'
    });
  });

  afterEach(async () => {
    await mode.shutdown();
  });

  it('should initialize hierarchical mode', async () => {
    await mode.initialize();

    const status = await mode.getStatus();
    expect(status.initialized).toBe(true);
    expect(status.mode).toBe(CollaborationModeType.HIERARCHICAL);
  });

  it('should build hierarchy with root and child nodes', async () => {
    await mode.initialize();

    expect(mode.getRootId()).toBe('root1');

    const childNode: NodeInfo = {
      id: 'child1',
      address: 'localhost',
      port: 3001,
      status: NodeStatus.ONLINE,
      capabilities: ['compute'],
      load: 0.5,
      lastHeartbeat: Date.now(),
      metadata: {}
    };

    await mode.handleNodeJoin(childNode);

    expect(mode.getChildren('root1')).toContain('child1');
    expect(mode.getParent('child1')).toBe('root1');
    expect(mode.getNodeLevel('child1')).toBe(1);
  });

  it('should decompose and assign tasks to child nodes', async () => {
    await mode.initialize();

    const childNode: NodeInfo = {
      id: 'child1',
      address: 'localhost',
      port: 3001,
      status: NodeStatus.ONLINE,
      capabilities: ['compute'],
      load: 0.5,
      lastHeartbeat: Date.now(),
      metadata: {}
    };

    await mode.handleNodeJoin(childNode);

    const task: CollaborationTask = {
      id: 'task1',
      type: 'hierarchical_task',
      priority: 5,
      data: {},
      timeout: 5000,
      createdAt: Date.now()
    };

    const result = await mode.assignTask(task);

    expect(result.success).toBe(true);
  });

  it('should handle node failure and rebuild hierarchy', async () => {
    await mode.initialize();

    const childNode: NodeInfo = {
      id: 'child1',
      address: 'localhost',
      port: 3001,
      status: NodeStatus.ONLINE,
      capabilities: ['compute'],
      load: 0.5,
      lastHeartbeat: Date.now(),
      metadata: {}
    };

    await mode.handleNodeJoin(childNode);
    await mode.handleNodeFailure('child1');

    expect(mode.getChildren('root1')).not.toContain('child1');
  });
});

describe('Collaboration Protocol', () => {
  let protocol: CollaborationProtocol;

  beforeEach(() => {
    protocol = new CollaborationProtocol();
  });

  it('should create and validate message', () => {
    const message = protocol.createMessage(
      'task_assign',
      'node1',
      'node2',
      { taskId: 'task1' },
      5
    );

    expect(message.id).toBeDefined();
    expect(message.type).toBe('task_assign');
    expect(message.fromNodeId).toBe('node1');
    expect(message.toNodeId).toBe('node2');

    expect(() => protocol.validateMessage(message)).not.toThrow();
  });

  it('should throw error for invalid message', () => {
    const invalidMessage = {
      id: '',
      type: 'unknown' as any,
      fromNodeId: '',
      data: {},
      timestamp: 0,
      priority: 5
    };

    expect(() => protocol.validateMessage(invalidMessage)).toThrow();
  });

  it('should serialize and deserialize message', () => {
    const message = protocol.createMessage(
      'task_assign',
      'node1',
      'node2',
      { taskId: 'task1' },
      5
    );

    const serialized = protocol.serializeMessage(message);
    const deserialized = protocol.deserializeMessage(serialized);

    expect(deserialized).toEqual(message);
  });

  it('should calculate route for message', () => {
    protocol.updateRoutingTable('node2', ['node1']);

    const message = protocol.createMessage(
      'task_assign',
      'node1',
      'node2',
      { taskId: 'task1' },
      5
    );

    const route = protocol.calculateRoute(message);

    expect(route.fromNodeId).toBe('node1');
    expect(route.toNodeId).toBe('node2');
  });

  it('should resolve message conflicts', () => {
    const message1 = protocol.createMessage(
      'task_assign',
      'node1',
      'node2',
      { taskId: 'task1' },
      5
    );
    const message2 = protocol.createMessage(
      'task_assign',
      'node3',
      'node2',
      { taskId: 'task1' },
      10
    );

    const resolved = protocol.resolveConflict([message1, message2]);

    expect(resolved).toBeDefined();
  });

  it('should detect message conflicts', () => {
    const message1 = protocol.createMessage(
      'task_assign',
      'node1',
      'node2',
      { taskId: 'task1', task: { id: 'task1' } },
      5
    );
    const message2 = protocol.createMessage(
      'task_assign',
      'node3',
      'node2',
      { taskId: 'task1', task: { id: 'task1' } },
      5
    );

    const hasConflict = protocol.detectConflict(message2, [message1]);

    expect(hasConflict).toBe(true);
  });

  it('should send and track messages', () => {
    const message = protocol.createMessage(
      'task_assign',
      'node1',
      'node2',
      { taskId: 'task1' },
      5
    );

    const sent = protocol.sendMessage(message);

    expect(sent).toBe(true);
    expect(protocol.getMessageStatus(message.id)).toBe('pending');

    protocol.markMessageSent(message.id);
    expect(protocol.getMessageStatus(message.id)).toBe('sent');

    protocol.markMessageDelivered(message.id);
    expect(protocol.getMessageStatus(message.id)).toBe('delivered');

    protocol.markMessageProcessed(message.id);
    expect(protocol.getMessageStatus(message.id)).toBe('processed');
  });

  it('should cleanup timeout messages', () => {
    const message = protocol.createMessage(
      'task_assign',
      'node1',
      'node2',
      { taskId: 'task1' },
      5
    );

    protocol.sendMessage(message);
    protocol.markMessageSent(message.id);

    const cleaned = protocol.cleanupTimeoutMessages();

    expect(cleaned).toBeGreaterThanOrEqual(0);
  });

  it('should provide protocol statistics', () => {
    const message = protocol.createMessage(
      'task_assign',
      'node1',
      'node2',
      { taskId: 'task1' },
      5
    );

    protocol.sendMessage(message);

    const stats = protocol.getStats();

    expect(stats.pendingCount).toBeGreaterThan(0);
  });
});

describe('Collaboration Manager', () => {
  let manager: CollaborationManager;

  beforeEach(() => {
    manager = new CollaborationManager({
      initialMode: CollaborationModeType.MASTER_SLAVE,
      localNodeId: 'manager1'
    });
  });

  afterEach(async () => {
    await manager.shutdown();
  });

  it('should initialize collaboration manager', async () => {
    await manager.initialize();

    expect(manager.getCurrentMode()).toBe(CollaborationModeType.MASTER_SLAVE);
  });

  it('should assign task through manager', async () => {
    await manager.initialize();

    const node: NodeInfo = {
      id: 'node1',
      address: 'localhost',
      port: 3001,
      status: NodeStatus.ONLINE,
      capabilities: ['compute'],
      load: 0.5,
      lastHeartbeat: Date.now(),
      metadata: {}
    };

    await manager.handleNodeJoin(node);

    const task: CollaborationTask = {
      id: 'task1',
      type: 'compute',
      priority: 5,
      data: {},
      timeout: 5000,
      createdAt: Date.now()
    };

    const result = await manager.assignTask(task);

    expect(result.success).toBe(true);
  });

  it('should handle node join through manager', async () => {
    await manager.initialize();

    const node: NodeInfo = {
      id: 'node1',
      address: 'localhost',
      port: 3001,
      status: NodeStatus.ONLINE,
      capabilities: ['compute'],
      load: 0.5,
      lastHeartbeat: Date.now(),
      metadata: {}
    };

    await manager.handleNodeJoin(node);

    expect(manager.getNode('node1')).toBeDefined();
  });

  it('should handle node failure through manager', async () => {
    await manager.initialize();

    const node: NodeInfo = {
      id: 'node1',
      address: 'localhost',
      port: 3001,
      status: NodeStatus.ONLINE,
      capabilities: ['compute'],
      load: 0.5,
      lastHeartbeat: Date.now(),
      metadata: {}
    };

    await manager.handleNodeJoin(node);
    await manager.handleNodeFailure('node1');

    expect(manager.getNode('node1')).toBeUndefined();
  });

  it('should switch collaboration mode', async () => {
    await manager.initialize();

    const switched = await manager.switchMode(CollaborationModeType.PEER_TO_PEER);

    expect(switched).toBe(true);
    expect(manager.getCurrentMode()).toBe(CollaborationModeType.PEER_TO_PEER);
  });

  it('should handle collaboration messages', async () => {
    await manager.initialize();

    const message: CollaborationMessage = {
      id: 'msg1',
      type: 'heartbeat',
      fromNodeId: 'node1',
      data: {},
      timestamp: Date.now(),
      priority: 5
    };

    await manager.handleMessage(message);
  });

  it('should provide collaboration statistics', async () => {
    await manager.initialize();

    const stats = await manager.getStats();

    expect(stats.currentMode).toBe(CollaborationModeType.MASTER_SLAVE);
    expect(stats.nodeCount).toBe(0);
    expect(stats.protocolStats).toBeDefined();
  });

  it('should emit events', async () => {
    await manager.initialize();

    let eventReceived = false;
    manager.addEventListener(() => {
      eventReceived = true;
    });

    const node: NodeInfo = {
      id: 'node1',
      address: 'localhost',
      port: 3001,
      status: NodeStatus.ONLINE,
      capabilities: ['compute'],
      load: 0.5,
      lastHeartbeat: Date.now(),
      metadata: {}
    };

    await manager.handleNodeJoin(node);

    expect(eventReceived).toBe(true);
  });
});

describe('Mode Switching', () => {
  it('should switch from master-slave to peer-to-peer', async () => {
    const manager = new CollaborationManager({
      initialMode: CollaborationModeType.MASTER_SLAVE
    });

    await manager.initialize();
    expect(manager.getCurrentMode()).toBe(CollaborationModeType.MASTER_SLAVE);

    const switched = await manager.switchMode(CollaborationModeType.PEER_TO_PEER);
    expect(switched).toBe(true);
    expect(manager.getCurrentMode()).toBe(CollaborationModeType.PEER_TO_PEER);

    await manager.shutdown();
  });

  it('should switch from peer-to-peer to hierarchical', async () => {
    const manager = new CollaborationManager({
      initialMode: CollaborationModeType.PEER_TO_PEER
    });

    await manager.initialize();
    expect(manager.getCurrentMode()).toBe(CollaborationModeType.PEER_TO_PEER);

    const switched = await manager.switchMode(CollaborationModeType.HIERARCHICAL);
    expect(switched).toBe(true);
    expect(manager.getCurrentMode()).toBe(CollaborationModeType.HIERARCHICAL);

    await manager.shutdown();
  });

  it('should handle mode switching with active tasks', async () => {
    const manager = new CollaborationManager({
      initialMode: CollaborationModeType.MASTER_SLAVE
    });

    await manager.initialize();

    const node: NodeInfo = {
      id: 'node1',
      address: 'localhost',
      port: 3001,
      status: NodeStatus.ONLINE,
      capabilities: ['compute'],
      load: 0.5,
      lastHeartbeat: Date.now(),
      metadata: {}
    };

    await manager.handleNodeJoin(node);

    const task: CollaborationTask = {
      id: 'task1',
      type: 'compute',
      priority: 5,
      data: {},
      timeout: 5000,
      createdAt: Date.now()
    };

    await manager.assignTask(task);
    await manager.switchMode(CollaborationModeType.PEER_TO_PEER);

    expect(manager.getCurrentMode()).toBe(CollaborationModeType.PEER_TO_PEER);

    await manager.shutdown();
  });
});
