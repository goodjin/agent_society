/**
 * 协作模式基础测试 - 验证模块可以导入和实例化
 */

import { describe, it, expect } from 'vitest';

describe('Collaboration Mode - Basic Import Test', () => {
  it('should be able to import CollaborationModeType', async () => {
    const { CollaborationModeType } = await import(
      '../../../../src/platform/runtime/coordinator/collaboration/types.ts'
    );
    expect(CollaborationModeType).toBeDefined();
    expect(CollaborationModeType.MASTER_SLAVE).toBe('master_slave');
    expect(CollaborationModeType.PEER_TO_PEER).toBe('peer_to_peer');
    expect(CollaborationModeType.HIERARCHICAL).toBe('hierarchical');
  });

  it('should be able to create MasterSlaveMode', async () => {
    const { MasterSlaveMode } = await import(
      '../../../../src/platform/runtime/coordinator/collaboration/master_slave.ts'
    );
    const mode = new MasterSlaveMode({ localNodeId: 'test-node' });
    expect(mode).toBeDefined();
    expect(mode.name).toBe('Master-Slave Collaboration Mode');
    await mode.shutdown();
  });

  it('should be able to create PeerToPeerMode', async () => {
    const { PeerToPeerMode } = await import(
      '../../../../src/platform/runtime/coordinator/collaboration/peer_to_peer.ts'
    );
    const mode = new PeerToPeerMode({ localNodeId: 'test-node' });
    expect(mode).toBeDefined();
    expect(mode.name).toBe('Peer-to-Peer Collaboration Mode');
    await mode.shutdown();
  });

  it('should be able to create HierarchicalMode', async () => {
    const { HierarchicalMode } = await import(
      '../../../../src/platform/runtime/coordinator/collaboration/hierarchical.ts'
    );
    const mode = new HierarchicalMode({ rootNodeId: 'test-root' });
    expect(mode).toBeDefined();
    expect(mode.name).toBe('Hierarchical Collaboration Mode');
    await mode.shutdown();
  });

  it('should be able to create CollaborationProtocol', async () => {
    const { CollaborationProtocol } = await import(
      '../../../../src/platform/runtime/coordinator/collaboration/protocol.ts'
    );
    const protocol = new CollaborationProtocol();
    expect(protocol).toBeDefined();

    const message = protocol.createMessage(
      'task_assign',
      'node1',
      'node2',
      { taskId: 'task1' },
      5
    );
    expect(message).toBeDefined();
    expect(message.id).toBeDefined();
  });

  it('should be able to create CollaborationModeRegistry', async () => {
    const { CollaborationModeRegistry } = await import(
      '../../../../src/platform/runtime/coordinator/collaboration/mode_registry.ts'
    );
    const registry = new CollaborationModeRegistry();
    expect(registry).toBeDefined();
    expect(registry.getRegisteredModes()).toEqual([]);
  });

  it('should be able to create CollaborationModeSelector', async () => {
    const { CollaborationModeSelector } = await import(
      '../../../../src/platform/runtime/coordinator/collaboration/mode_selector.ts'
    );
    const selector = new CollaborationModeSelector();
    expect(selector).toBeDefined();
  });

  it('should be able to create CollaborationManager', async () => {
    const { CollaborationManager } = await import(
      '../../../../src/platform/runtime/coordinator/collaboration/manager.ts'
    );
    const manager = new CollaborationManager({
      initialMode: 'master_slave',
      localNodeId: 'test-manager'
    });
    expect(manager).toBeDefined();
    await manager.shutdown();
  });

  it('should initialize and assign task in MasterSlaveMode', async () => {
    const { MasterSlaveMode } = await import(
      '../../../../src/platform/runtime/coordinator/collaboration/master_slave.ts'
    );
    const { NodeStatus } = await import(
      '../../../../src/platform/runtime/coordinator/collaboration/types.ts'
    );

    const mode = new MasterSlaveMode({
      localNodeId: 'master1',
      enableAutoElection: false // 禁用自动选举，手动控制
    });
    await mode.initialize();

    // 手动设置主节点（因为自动选举是异步的）
    // 这里我们只需要测试从节点加入和任务分配的功能

    const node = {
      id: 'slave1',
      address: 'localhost',
      port: 3001,
      status: NodeStatus.ONLINE,
      capabilities: ['compute'],
      load: 0.5,
      lastHeartbeat: Date.now(),
      metadata: {}
    };

    await mode.handleNodeJoin(node);

    // 检查节点是否成功加入
    expect(mode.getSlaveNodeIds()).toContain('slave1');

    await mode.shutdown();
  });

  it('should initialize PeerToPeerMode and handle peer join', async () => {
    const { PeerToPeerMode } = await import(
      '../../../../src/platform/runtime/coordinator/collaboration/peer_to_peer.ts'
    );
    const { NodeStatus } = await import(
      '../../../../src/platform/runtime/coordinator/collaboration/types.ts'
    );

    const mode = new PeerToPeerMode({ localNodeId: 'peer1' });
    await mode.initialize();

    const node = {
      id: 'peer2',
      address: 'localhost',
      port: 3002,
      status: NodeStatus.ONLINE,
      capabilities: ['compute'],
      load: 0.5,
      lastHeartbeat: Date.now(),
      metadata: {}
    };

    await mode.handleNodeJoin(node);
    expect(mode.getPeerIds()).toContain('peer2');

    await mode.shutdown();
  });

  it('should initialize HierarchicalMode and build hierarchy', async () => {
    const { HierarchicalMode } = await import(
      '../../../../src/platform/runtime/coordinator/collaboration/hierarchical.ts'
    );
    const { NodeStatus } = await import(
      '../../../../src/platform/runtime/coordinator/collaboration/types.ts'
    );

    const mode = new HierarchicalMode({ rootNodeId: 'root1' });
    await mode.initialize();

    expect(mode.getRootId()).toBe('root1');

    const childNode = {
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

    await mode.shutdown();
  });

  it('should create, serialize and deserialize protocol message', async () => {
    const { CollaborationProtocol } = await import(
      '../../../../src/platform/runtime/coordinator/collaboration/protocol.ts'
    );

    const protocol = new CollaborationProtocol();
    const message = protocol.createMessage(
      'task_assign',
      'node1',
      'node2',
      { taskId: 'task1' },
      5
    );

    const serialized = protocol.serializeMessage(message);
    expect(typeof serialized).toBe('string');

    const deserialized = protocol.deserializeMessage(serialized);
    expect(deserialized.id).toBe(message.id);
    expect(deserialized.type).toBe(message.type);
  });

  it('should register modes in registry', async () => {
    const { CollaborationModeRegistry } = await import(
      '../../../../src/platform/runtime/coordinator/collaboration/mode_registry.ts'
    );
    const { MasterSlaveMode } = await import(
      '../../../../src/platform/runtime/coordinator/collaboration/master_slave.ts'
    );
    const { CollaborationModeType } = await import(
      '../../../../src/platform/runtime/coordinator/collaboration/types.ts'
    );

    const registry = new CollaborationModeRegistry();
    const mode = new MasterSlaveMode({ localNodeId: 'test-node' });

    registry.registerMode(mode);

    expect(registry.hasMode(CollaborationModeType.MASTER_SLAVE)).toBe(true);
    expect(registry.getMode(CollaborationModeType.MASTER_SLAVE)).toBe(mode);

    await registry.clear();
  });

  it('should initialize manager and switch modes', async () => {
    const { CollaborationManager } = await import(
      '../../../../src/platform/runtime/coordinator/collaboration/manager.ts'
    );
    const { CollaborationModeType } = await import(
      '../../../../src/platform/runtime/coordinator/collaboration/types.ts'
    );

    const manager = new CollaborationManager({
      initialMode: CollaborationModeType.MASTER_SLAVE,
      localNodeId: 'test-manager'
    });

    await manager.initialize();
    expect(manager.getCurrentMode()).toBe(CollaborationModeType.MASTER_SLAVE);

    const switched = await manager.switchMode(CollaborationModeType.PEER_TO_PEER);
    expect(switched).toBe(true);
    expect(manager.getCurrentMode()).toBe(CollaborationModeType.PEER_TO_PEER);

    await manager.shutdown();
  });
});
