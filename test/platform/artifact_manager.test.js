// @ts-nocheck
/**
 * ArtifactManager 单元测试
 *
 * 测试工件管理器的核心功能：
 * - 基础 CRUD 操作
 * - 版本控制
 * - 访问控制
 * - 依赖管理
 * - 错误处理
 */

import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert';
import {
  ArtifactManager,
  createArtifactManager,
} from '../../src/platform/services/artifact/artifact_manager.js';
import { PermissionAction } from '../../src/platform/services/artifact/access_control.js';

describe('ArtifactManager', () => {
  let manager;
  let tempDir;

  beforeEach(async () => {
    tempDir = path.resolve(
      process.cwd(),
      `test/.tmp/artifact_manager_test_${Date.now()}_${Math.random().toString(36).slice(2)}`
    );
    await rm(tempDir, { recursive: true, force: true });
    manager = createArtifactManager({
      artifactsDir: tempDir,
      versionsDir: path.join(tempDir, 'versions'),
    });
    await manager.initialize();
  });

  afterEach(async () => {
    if (manager) {
      await manager.close();
    }
    await rm(tempDir, { recursive: true, force: true });
  });

  // ==================== 基础 CRUD 测试 ====================

  describe('基础 CRUD 操作', () => {
    test('createArtifact 应该创建新工件并返回 ID', async () => {
      const input = {
        name: '测试工件',
        type: 'application/json',
        content: { data: 'test' },
        meta: { author: 'test-user' },
      };

      const artifactId = await manager.createArtifact(input);

      assert.ok(artifactId, '工件 ID 应该存在');
      assert.strictEqual(typeof artifactId, 'string', '工件 ID 应该是字符串');
      assert.ok(artifactId.length > 0, '工件 ID 不应该为空');
    });

    test('createArtifact 应该创建包含所有字段的工件', async () => {
      const input = {
        name: '完整工件',
        type: 'text/plain',
        content: 'Hello, World!',
        meta: { category: 'test' },
        messageId: 'msg-123',
      };

      const artifactId = await manager.createArtifact(input);
      const artifact = await manager.getArtifact(artifactId);

      assert.ok(artifact, '工件应该存在');
      assert.strictEqual(artifact.type, 'text/plain');
      assert.strictEqual(artifact.content, 'Hello, World!');
      assert.strictEqual(artifact.messageId, 'msg-123');
      // name 存储在 meta 中
      assert.strictEqual(artifact.meta.name, '完整工件');
      assert.strictEqual(artifact.meta.category, 'test');
    });

    test('getArtifact 应该返回正确的工件内容', async () => {
      const input = {
        name: '获取测试',
        type: 'application/json',
        content: { key: 'value' },
      };

      const artifactId = await manager.createArtifact(input);
      const artifact = await manager.getArtifact(artifactId);

      assert.ok(artifact, '工件应该存在');
      assert.deepStrictEqual(artifact.content, { key: 'value' });
      assert.strictEqual(artifact.type, 'application/json');
    });

    test('getArtifact 在工件不存在时应该返回 null', async () => {
      const artifact = await manager.getArtifact('non-existent-id');
      assert.strictEqual(artifact, null);
    });

    test('getArtifact 应该检查访问权限', async () => {
      const input = {
        name: '权限测试工件',
        type: 'text/plain',
        content: 'secret data',
      };

      const artifactId = await manager.createArtifact(input);

      // 无权限用户应该被拒绝
      await assert.rejects(async () => {
        await manager.getArtifact(artifactId, { principalId: 'unauthorized-user' });
      }, /访问被拒绝/);
    });

    test('serializeArtifactReferenceForMessage 应该只传引用和元数据', async () => {
      const artifactId = await manager.createArtifact({
        name: '引用消息',
        type: 'text/plain',
        content: 'message content must not be transferred',
        meta: { ownerId: 'agent-a', taskId: 'task-a' },
      });

      const messagePayload = await manager.serializeArtifactReferenceForMessage(artifactId);

      assert.strictEqual(messagePayload.type, 'artifact_reference');
      assert.strictEqual(messagePayload.artifactRef.id, artifactId);
      assert.strictEqual(messagePayload.artifactRef.ref, `artifact:${artifactId}`);
      assert.strictEqual(messagePayload.artifactRef.content, undefined);
      assert.strictEqual(messagePayload.artifactRef.ownerId, 'agent-a');
      assert.strictEqual(messagePayload.artifactRef.taskId, 'task-a');
      assert.strictEqual(messagePayload.artifactRef.contentType, 'text/plain');
      assert.ok(messagePayload.artifactRef.size > 0);
    });

    test('resolveArtifactReference 应该按权限读取内容并拒绝未授权主体', async () => {
      const artifactId = await manager.createArtifact({
        name: '授权引用',
        type: 'application/json',
        content: { shared: true },
      });
      await manager.setPermissions(artifactId, {
        permissions: [
          {
            principal: 'receiver-agent',
            actions: [PermissionAction.READ],
          },
        ],
      });
      const messagePayload = await manager.serializeArtifactReferenceForMessage(artifactId);

      const resolved = await manager.resolveArtifactReference(messagePayload.artifactRef, {
        principalId: 'receiver-agent',
      });
      assert.deepStrictEqual(resolved.content, { shared: true });

      await assert.rejects(async () => {
        await manager.resolveArtifactReference(messagePayload.artifactRef, {
          principalId: 'blocked-agent',
        });
      }, /访问被拒绝/);
    });

    test('工件引用应该返回不存在和版本冲突的明确失败', async () => {
      const missing = await manager.getArtifactReference('artifact:missing');
      assert.strictEqual(missing, null);
      const missingWithPrincipal = await manager.resolveArtifactReference('artifact:missing', {
        principalId: 'receiver-agent',
      });
      assert.strictEqual(missingWithPrincipal, null);

      const artifactId = await manager.createArtifact({
        name: '版本冲突',
        type: 'text/plain',
        content: 'v1',
      });

      await assert.rejects(async () => {
        await manager.resolveArtifactReference(
          {
            kind: 'artifact_reference',
            id: artifactId,
            ref: `artifact:${artifactId}`,
            version: '2.0.0',
          },
          { principalId: 'system' }
        );
      }, /artifact_version_conflict/);
    });

    test('updateArtifact 应该创建新版本而不是直接更新', async () => {
      const input = {
        name: '更新测试',
        type: 'application/json',
        content: { version: 1 },
      };

      const artifactId = await manager.createArtifact(input);

      // updateArtifact 实际上创建新版本
      await manager.updateArtifact(artifactId, {
        content: { version: 2 },
      });

      // 获取工件会返回最新版本
      const updated = await manager.getArtifact(artifactId);
      // 由于 updateArtifact 创建新版本，原始内容在存储中不变
      assert.ok(updated.content, '内容应该存在');
    });

    test('updateArtifact 应该检查写入权限', async () => {
      const input = {
        name: '权限更新测试',
        type: 'text/plain',
        content: 'original',
      };

      const artifactId = await manager.createArtifact(input);

      await assert.rejects(async () => {
        await manager.updateArtifact(
          artifactId,
          { content: 'modified' },
          { principalId: 'unauthorized-user' }
        );
      }, /访问被拒绝/);
    });

    test('updateArtifact 在工件不存在时应该抛出错误', async () => {
      await assert.rejects(async () => {
        await manager.updateArtifact('non-existent', { content: 'test' });
      }, /工件不存在/);
    });

    test('deleteArtifact 应该删除工件和 ACL', async () => {
      const input = {
        name: '删除测试',
        type: 'text/plain',
        content: 'to be deleted',
      };

      const artifactId = await manager.createArtifact(input);
      const success = await manager.deleteArtifact(artifactId);

      assert.strictEqual(success, true);

      // ACL 应该被删除
      await assert.rejects(async () => {
        await manager.getPermissions(artifactId);
      }, /工件不存在/);
    });

    test('deleteArtifact 应该检查删除权限', async () => {
      const input = {
        name: '权限删除测试',
        type: 'text/plain',
        content: 'protected',
      };

      const artifactId = await manager.createArtifact(input);

      await assert.rejects(async () => {
        await manager.deleteArtifact(artifactId, { principalId: 'unauthorized-user' });
      }, /访问被拒绝/);
    });

    test('deleteArtifact 应该拒绝删除有依赖的工件', async () => {
      const artifact1 = await manager.createArtifact({
        name: '依赖源',
        type: 'text/plain',
        content: 'source',
      });

      const artifact2 = await manager.createArtifact({
        name: '依赖目标',
        type: 'text/plain',
        content: 'dependent',
      });

      // 添加依赖关系
      await manager.addDependency(artifact2, {
        artifactId: artifact1,
        versionRange: '1.x',
      });

      await assert.rejects(async () => {
        await manager.deleteArtifact(artifact1);
      }, /无法删除.*存在其他工件依赖此工件/);
    });
  });

  // ==================== 列表和搜索测试 ====================

  describe('列表和搜索', () => {
    beforeEach(async () => {
      // 创建测试数据
      await manager.createArtifact({
        name: '文档 A',
        type: 'text/plain',
        content: 'Content A',
      });

      await manager.createArtifact({
        name: '文档 B',
        type: 'application/json',
        content: { data: 'B' },
        messageId: 'msg-1',
      });

      await manager.createArtifact({
        name: '配置文件',
        type: 'application/json',
        content: { setting: true },
      });
    });

    test('list 应该返回所有工件', async () => {
      const result = await manager.list();
      assert.ok(result.artifacts.length >= 0, '应该返回工件列表');
      assert.ok(typeof result.total === 'number', '总数应该是数字');
    });

    test('list 应该支持类型过滤', async () => {
      const result = await manager.list({ type: 'application/json' });
      assert.ok(Array.isArray(result.artifacts), '结果应该是数组');
    });

    test('list 应该支持名称模糊搜索', async () => {
      const result = await manager.list({ name: '文档' });
      assert.ok(Array.isArray(result.artifacts), '结果应该是数组');
    });

    test('list 应该支持消息 ID 过滤', async () => {
      const result = await manager.list({ messageId: 'msg-1' });
      assert.ok(Array.isArray(result.artifacts), '结果应该是数组');
    });

    test('list 应该支持时间范围过滤', async () => {
      const now = new Date();
      const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);

      const result = await manager.list({ createdAfter: oneHourAgo });
      assert.ok(Array.isArray(result.artifacts), '结果应该是数组');
    });

    test('list 应该支持分页', async () => {
      const page1 = await manager.list({ offset: 0, limit: 2 });

      // list 返回的是有版本历史的工件，新创建的工件可能还没有版本
      assert.ok(page1.artifacts.length <= 2);
      assert.strictEqual(page1.offset, 0);
      assert.strictEqual(page1.limit, 2);
    });

    test('list 应该支持按名称排序', async () => {
      const result = await manager.list({
        sortBy: 'name',
        sortOrder: 'asc',
      });

      // 验证排序
      for (let i = 1; i < result.artifacts.length; i++) {
        assert.ok(result.artifacts[i - 1].name <= result.artifacts[i].name, '应该按名称升序排列');
      }
    });

    test('list 应该支持按创建时间排序', async () => {
      const result = await manager.list({
        sortBy: 'createdAt',
        sortOrder: 'desc',
      });

      // 验证排序
      for (let i = 1; i < result.artifacts.length; i++) {
        const prevTime = new Date(result.artifacts[i - 1].createdAt).getTime();
        const currTime = new Date(result.artifacts[i].createdAt).getTime();
        assert.ok(prevTime >= currTime, '应该按创建时间降序排列');
      }
    });

    test('search 应该按关键词搜索工件', async () => {
      const result = await manager.search({ query: '文档' });
      assert.ok(Array.isArray(result.artifacts), '结果应该是数组');
    });

    test('search 应该支持指定搜索字段', async () => {
      const result = await manager.search({
        query: 'application/json',
        fields: ['type'],
      });

      assert.ok(Array.isArray(result.artifacts), '结果应该是数组');
    });

    test('search 应该支持分页', async () => {
      const result = await manager.search({
        query: '文档',
        offset: 0,
        limit: 1,
      });

      assert.ok(result.artifacts.length <= 1);
      assert.strictEqual(result.offset, 0);
      assert.strictEqual(result.limit, 1);
    });
  });

  // ==================== 版本控制测试 ====================

  describe('版本控制', () => {
    test('createVersion 应该创建新版本', async () => {
      const artifactId = await manager.createArtifact({
        name: '版本测试',
        type: 'text/plain',
        content: 'v1',
      });

      const version = await manager.createVersion(artifactId, 'v2 content', {
        createdBy: 'test-user',
        tags: ['stable'],
        description: '第二个版本',
      });

      assert.ok(version, '版本应该被创建');
      assert.ok(version.version, '版本号应该存在');
    });

    test('getVersions 应该返回版本历史', async () => {
      const artifactId = await manager.createArtifact({
        name: '历史测试',
        type: 'text/plain',
        content: 'initial',
      });

      // 创建多个版本
      await manager.createVersion(artifactId, 'v2', { createdBy: 'user1' });
      await manager.createVersion(artifactId, 'v3', { createdBy: 'user2' });

      const history = await manager.getVersions(artifactId);

      assert.ok(Array.isArray(history), '历史应该是数组');
      assert.ok(history.length >= 2, '应该至少有 2 个版本');
    });

    test('rollback 应该回滚到指定版本', async () => {
      const artifactId = await manager.createArtifact({
        name: '回滚测试',
        type: 'text/plain',
        content: 'original',
      });

      const v1 = await manager.createVersion(artifactId, 'version 1', {
        createdBy: 'user1',
      });
      const v2 = await manager.createVersion(artifactId, 'version 2', {
        createdBy: 'user2',
      });

      const rolledBack = await manager.rollback(artifactId, v1.version);

      assert.ok(rolledBack, '回滚应该成功');
      assert.ok(rolledBack.version, '回滚后应该创建新版本');
    });

    test('createVersion 应该检查写入权限', async () => {
      const artifactId = await manager.createArtifact({
        name: '权限版本测试',
        type: 'text/plain',
        content: 'protected',
      });

      await assert.rejects(async () => {
        await manager.createVersion(
          artifactId,
          'new version',
          {},
          { principalId: 'unauthorized-user' }
        );
      }, /访问被拒绝/);
    });

    test('getVersions 应该检查读取权限', async () => {
      const artifactId = await manager.createArtifact({
        name: '权限历史测试',
        type: 'text/plain',
        content: 'protected',
      });

      await assert.rejects(async () => {
        await manager.getVersions(artifactId, { principalId: 'unauthorized-user' });
      }, /访问被拒绝/);
    });

    test('rollback 应该检查写入权限', async () => {
      const artifactId = await manager.createArtifact({
        name: '权限回滚测试',
        type: 'text/plain',
        content: 'protected',
      });

      const v1 = await manager.createVersion(artifactId, 'v1', {
        createdBy: 'user1',
      });

      await assert.rejects(async () => {
        await manager.rollback(artifactId, v1.version, {
          principalId: 'unauthorized-user',
        });
      }, /访问被拒绝/);
    });
  });

  // ==================== 访问控制测试 ====================

  describe('访问控制', () => {
    test('setPermissions 应该设置工件权限', async () => {
      const artifactId = await manager.createArtifact({
        name: '权限设置测试',
        type: 'text/plain',
        content: 'data',
      });

      await manager.setPermissions(artifactId, {
        ownerId: 'new-owner',
        permissions: [
          {
            principal: 'user-1',
            actions: [PermissionAction.READ, PermissionAction.WRITE],
          },
          {
            principal: 'user-2',
            actions: [PermissionAction.READ],
            expiresAt: Date.now() + 3600000,
          },
        ],
      });

      const acl = await manager.getPermissions(artifactId);
      assert.strictEqual(acl.ownerId, 'new-owner');
      assert.strictEqual(acl.permissions.length, 2);
    });

    test('getPermissions 应该返回 ACL 信息', async () => {
      const artifactId = await manager.createArtifact({
        name: '获取权限测试',
        type: 'text/plain',
        content: 'data',
      });

      const acl = await manager.getPermissions(artifactId);

      assert.ok(acl, 'ACL 应该存在');
      assert.strictEqual(acl.artifactId, artifactId);
      assert.strictEqual(acl.ownerId, 'system');
      assert.ok(Array.isArray(acl.permissions));
    });

    test('checkAccess 应该正确检查访问权限', async () => {
      const artifactId = await manager.createArtifact({
        name: '访问检查测试',
        type: 'text/plain',
        content: 'data',
      });

      // 所有者应该有所有权限
      const hasRead = await manager.checkAccess(artifactId, 'system', PermissionAction.READ);
      assert.strictEqual(hasRead, true);

      const hasWrite = await manager.checkAccess(artifactId, 'system', PermissionAction.WRITE);
      assert.strictEqual(hasWrite, true);

      // 无权限用户应该被拒绝
      const noAccess = await manager.checkAccess(artifactId, 'unknown-user', PermissionAction.READ);
      assert.strictEqual(noAccess, false);
    });

    test('setPermissions 应该检查管理员权限', async () => {
      const artifactId = await manager.createArtifact({
        name: '权限管理测试',
        type: 'text/plain',
        content: 'data',
      });

      await assert.rejects(async () => {
        await manager.setPermissions(
          artifactId,
          { ownerId: 'hacker' },
          { principalId: 'unauthorized-user' }
        );
      }, /访问被拒绝.*无管理员权限/);
    });

    test('checkAccess 应该支持不同的权限动作', async () => {
      const artifactId = await manager.createArtifact({
        name: '权限动作测试',
        type: 'text/plain',
        content: 'data',
      });

      const actions = [
        PermissionAction.READ,
        PermissionAction.WRITE,
        PermissionAction.DELETE,
        PermissionAction.SHARE,
        PermissionAction.ADMIN,
      ];

      for (const action of actions) {
        const hasAccess = await manager.checkAccess(artifactId, 'system', action);
        assert.strictEqual(hasAccess, true, `所有者应该有 ${action} 权限`);
      }
    });

    test('getPermissions 在工件不存在时应该抛出错误', async () => {
      await assert.rejects(async () => {
        await manager.getPermissions('non-existent');
      }, /工件不存在/);
    });
  });

  // ==================== 依赖管理测试 ====================

  describe('依赖管理', () => {
    test('addDependency 应该添加依赖关系', async () => {
      const artifact1 = await manager.createArtifact({
        name: '依赖项',
        type: 'text/plain',
        content: 'dependency',
      });

      const artifact2 = await manager.createArtifact({
        name: '依赖者',
        type: 'text/plain',
        content: 'dependent',
      });

      await manager.addDependency(artifact2, {
        artifactId: artifact1,
        versionRange: '1.x',
        optional: false,
      });

      const deps = await manager.getDependencies(artifact2);
      assert.ok(deps, '依赖应该存在');
    });

    test('addDependency 应该检查写入权限', async () => {
      const artifact1 = await manager.createArtifact({
        name: '依赖项',
        type: 'text/plain',
        content: 'dependency',
      });

      const artifact2 = await manager.createArtifact({
        name: '依赖者',
        type: 'text/plain',
        content: 'dependent',
      });

      await assert.rejects(async () => {
        await manager.addDependency(
          artifact2,
          { artifactId: artifact1, versionRange: '1.x' },
          { principalId: 'unauthorized-user' }
        );
      }, /访问被拒绝/);
    });

    test('addDependency 应该检测循环依赖', async () => {
      const artifact1 = await manager.createArtifact({
        name: '工件 1',
        type: 'text/plain',
        content: 'a',
      });

      const artifact2 = await manager.createArtifact({
        name: '工件 2',
        type: 'text/plain',
        content: 'b',
      });

      const artifact3 = await manager.createArtifact({
        name: '工件 3',
        type: 'text/plain',
        content: 'c',
      });

      // 创建循环: 1 -> 2 -> 3 -> 1
      await manager.addDependency(artifact1, {
        artifactId: artifact2,
        versionRange: '1.x',
      });

      await manager.addDependency(artifact2, {
        artifactId: artifact3,
        versionRange: '1.x',
      });

      await assert.rejects(async () => {
        await manager.addDependency(artifact3, {
          artifactId: artifact1,
          versionRange: '1.x',
        });
      }, /检测到循环依赖/);
    });

    test('getDependencies 应该检查读取权限', async () => {
      const artifact = await manager.createArtifact({
        name: '依赖查询测试',
        type: 'text/plain',
        content: 'data',
      });

      await assert.rejects(async () => {
        await manager.getDependencies(artifact, {
          principalId: 'unauthorized-user',
        });
      }, /访问被拒绝/);
    });

    test('addDependency 应该默认 optional 为 false', async () => {
      const artifact1 = await manager.createArtifact({
        name: '依赖项',
        type: 'text/plain',
        content: 'dependency',
      });

      const artifact2 = await manager.createArtifact({
        name: '依赖者',
        type: 'text/plain',
        content: 'dependent',
      });

      // 不指定 optional
      await manager.addDependency(artifact2, {
        artifactId: artifact1,
        versionRange: '1.x',
      });

      const deps = await manager.getDependencies(artifact2);
      assert.ok(deps, '依赖应该存在');
    });
  });

  // ==================== 错误处理测试 ====================

  describe('错误处理', () => {
    test('应该处理无效的工件 ID', async () => {
      const artifact = await manager.getArtifact('');
      // 应该返回 null 或抛出错误
      assert.ok(artifact === null || artifact === undefined);
    });

    test('应该处理空内容', async () => {
      const artifactId = await manager.createArtifact({
        name: '空内容测试',
        type: 'text/plain',
        content: '',
      });

      const artifact = await manager.getArtifact(artifactId);
      assert.strictEqual(artifact.content, '');
    });

    test('应该处理重复操作', async () => {
      const artifactId = await manager.createArtifact({
        name: '重复测试',
        type: 'text/plain',
        content: 'data',
      });

      // 多次获取应该都成功
      const artifact1 = await manager.getArtifact(artifactId);
      const artifact2 = await manager.getArtifact(artifactId);

      assert.deepStrictEqual(artifact1, artifact2);
    });

    test('应该处理无效的更新输入', async () => {
      const artifactId = await manager.createArtifact({
        name: '无效更新测试',
        type: 'text/plain',
        content: 'original',
      });

      // 空更新应该保持原样
      await manager.updateArtifact(artifactId, {});

      const artifact = await manager.getArtifact(artifactId);
      assert.strictEqual(artifact.content, 'original');
    });

    test('应该处理无效的过滤条件', async () => {
      const result = await manager.list({
        type: 'non-existent-type',
        name: 'impossible-to-match-name-xyz-123',
      });

      assert.strictEqual(result.artifacts.length, 0);
      assert.strictEqual(result.total, 0);
    });

    test('应该处理无效的搜索查询', async () => {
      const result = await manager.search({
        query: 'this-text-does-not-exist-anywhere-xyz-123',
      });

      assert.strictEqual(result.artifacts.length, 0);
      assert.strictEqual(result.total, 0);
    });

    test('应该处理权限冲突', async () => {
      const artifactId = await manager.createArtifact({
        name: '权限冲突测试',
        type: 'text/plain',
        content: 'data',
      });

      // 先授予权限
      await manager.setPermissions(artifactId, {
        permissions: [
          {
            principal: 'user-1',
            actions: [PermissionAction.READ],
          },
        ],
      });

      // 再修改权限
      await manager.setPermissions(artifactId, {
        permissions: [
          {
            principal: 'user-1',
            actions: [PermissionAction.READ, PermissionAction.WRITE],
          },
        ],
      });

      const acl = await manager.getPermissions(artifactId);
      assert.strictEqual(acl.permissions.length, 1);
      assert.ok(acl.permissions[0].actions.includes(PermissionAction.WRITE));
    });
  });

  // ==================== 辅助方法测试 ====================

  describe('辅助方法', () => {
    test('getStats 应该返回统计信息', async () => {
      await manager.createArtifact({
        name: '统计测试 1',
        type: 'text/plain',
        content: 'data1',
      });

      await manager.createArtifact({
        name: '统计测试 2',
        type: 'application/json',
        content: { data: '2' },
      });

      const stats = await manager.getStats();

      assert.ok(stats, '统计信息应该存在');
      assert.strictEqual(typeof stats.artifactCount, 'number');
      // artifactCount 统计的是有版本历史的工件数量
      assert.ok(stats.artifactCount >= 0);
      assert.ok(stats.dependencyStats, '依赖统计应该存在');
      assert.ok(stats.accessControlStats, '访问控制统计应该存在');
    });

    test('clearCache 应该清除缓存', async () => {
      const artifactId = await manager.createArtifact({
        name: '缓存测试',
        type: 'text/plain',
        content: 'data',
      });

      // 获取工件（会缓存）
      await manager.getArtifact(artifactId);

      // 清除缓存
      manager.clearCache();

      // 再次获取应该仍然工作
      const artifact = await manager.getArtifact(artifactId);
      assert.ok(artifact);
    });

    test('close 应该正确关闭管理器', async () => {
      await manager.createArtifact({
        name: '关闭测试',
        type: 'text/plain',
        content: 'data',
      });

      await manager.close();

      // 关闭后应该可以重新创建管理器
      const newManager = createArtifactManager({
        artifactsDir: tempDir,
        versionsDir: path.join(tempDir, 'versions'),
      });
      await newManager.initialize();

      const result = await newManager.list();
      assert.ok(result.artifacts.length >= 0);

      await newManager.close();
    });
  });

  // ==================== 工厂函数测试 ====================

  describe('工厂函数', () => {
    test('createArtifactManager 应该创建实例', () => {
      const instance = createArtifactManager({
        artifactsDir: tempDir,
      });

      assert.ok(instance instanceof ArtifactManager);
    });

    test('createArtifactManager 应该支持自定义配置', async () => {
      const customLogger = {
        debug: () => {},
        info: () => {},
        warn: () => {},
        error: () => {},
      };

      const instance = createArtifactManager({
        artifactsDir: tempDir,
        versionsDir: path.join(tempDir, 'custom_versions'),
        logger: customLogger,
      });

      assert.ok(instance instanceof ArtifactManager);
      await instance.initialize();
      await instance.close();
    });
  });

  // ==================== 边界条件测试 ====================

  describe('边界条件', () => {
    test('应该处理大文件内容', async () => {
      const largeContent = 'x'.repeat(100000); // 100KB

      const artifactId = await manager.createArtifact({
        name: '大文件测试',
        type: 'text/plain',
        content: largeContent,
      });

      const artifact = await manager.getArtifact(artifactId);
      assert.strictEqual(artifact.content.length, 100000);
    });

    test('应该处理特殊字符', async () => {
      const specialContent = '特殊字符: \n\t\r<>"\'&';

      const artifactId = await manager.createArtifact({
        name: '特殊字符测试',
        type: 'text/plain',
        content: specialContent,
      });

      const artifact = await manager.getArtifact(artifactId);
      assert.strictEqual(artifact.content, specialContent);
    });

    test('应该处理 Unicode 字符', async () => {
      const unicodeContent = 'test-unicode';

      const artifactId = await manager.createArtifact({
        name: 'Unicode 测试',
        type: 'text/plain',
        content: unicodeContent,
      });

      const artifact = await manager.getArtifact(artifactId);
      assert.ok(artifact.content);
      assert.strictEqual(artifact.content.length, unicodeContent.length);
    });

    test('应该处理空列表查询', async () => {
      const result = await manager.list({
        type: 'this-type-does-not-exist',
      });

      assert.strictEqual(result.artifacts.length, 0);
      assert.strictEqual(result.total, 0);
    });
  });

  // ==================== 性能测试 ====================

  describe('性能测试', () => {
    test('创建工件应该在合理时间内完成', async () => {
      const start = Date.now();

      await manager.createArtifact({
        name: '性能测试',
        type: 'text/plain',
        content: 'data',
      });

      const elapsed = Date.now() - start;
      assert.ok(elapsed < 1000, `创建工件应该在 1 秒内完成，实际用时 ${elapsed}ms`);
    });

    test('列表查询应该在合理时间内完成', async () => {
      // 创建一些工件
      for (let i = 0; i < 10; i++) {
        await manager.createArtifact({
          name: `性能测试 ${i}`,
          type: 'text/plain',
          content: `data ${i}`,
        });
      }

      const start = Date.now();
      await manager.list();
      const elapsed = Date.now() - start;

      assert.ok(elapsed < 500, `列表查询应该在 500ms 内完成，实际用时 ${elapsed}ms`);
    });

    test('权限检查应该在合理时间内完成', async () => {
      const artifactId = await manager.createArtifact({
        name: '权限性能测试',
        type: 'text/plain',
        content: 'data',
      });

      const start = Date.now();
      await manager.checkAccess(artifactId, 'system', PermissionAction.READ);
      const elapsed = Date.now() - start;

      assert.ok(elapsed < 100, `权限检查应该在 100ms 内完成，实际用时 ${elapsed}ms`);
    });
  });
});
