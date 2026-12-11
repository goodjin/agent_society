// @ts-nocheck
/**
 * 工件访问控制单元测试
 */

import { describe, it, expect, beforeEach, mock } from 'bun:test';
import {
  ArtifactAccessControl,
  PermissionAction,
  AccessControlList,
  AuditLogEntry,
  createArtifactAccessControl
} from '../../../src/platform/services/artifact/access_control';

describe('ArtifactAccessControl', () => {
  let accessControl: ArtifactAccessControl;
  let mockLogger: any;

  beforeEach(() => {
    mockLogger = {
      debug: mock(() => Promise.resolve()),
      info: mock(() => Promise.resolve()),
      warn: mock(() => Promise.resolve()),
      error: mock(() => Promise.resolve())
    };
    accessControl = new ArtifactAccessControl({ logger: mockLogger });
  });

  // ==================== T-009-01: 权限模型测试 ====================

  describe('权限模型 (T-009-01)', () => {
    it('应该定义所有权限类型', () => {
      const types = accessControl.definePermissionTypes();
      expect(types).toEqual([
        PermissionAction.READ,
        PermissionAction.WRITE,
        PermissionAction.DELETE,
        PermissionAction.SHARE,
        PermissionAction.ADMIN
      ]);
    });

    it('应该创建权限检查接口', async () => {
      const artifactId = 'artifact-1';
      const ownerId = 'user-1';
      accessControl.createACL(artifactId, ownerId);

      const request = {
        artifactId,
        action: PermissionAction.READ,
        context: {
          principalId: ownerId,
          timestamp: Date.now()
        }
      };

      const result = await accessControl.checkPermission(request);
      expect(result.granted).toBe(true);
      expect(result.reason).toBe('Owner has full access');
    });

    it('应该实现权限继承', async () => {
      const parentArtifactId = 'artifact-parent';
      const childArtifactId = 'artifact-child';
      const ownerId = 'user-1';
      const otherUser = 'user-2';

      // 创建父 ACL 并添加权限
      accessControl.createACL(parentArtifactId, ownerId);
      accessControl.addPermission(parentArtifactId, {
        principal: otherUser,
        actions: [PermissionAction.READ]
      });

      // 创建子 ACL 并设置继承
      accessControl.createACL(childArtifactId, ownerId);
      accessControl.setPermissionInheritance(childArtifactId, parentArtifactId);

      // 验证继承的权限
      const request = {
        artifactId: childArtifactId,
        action: PermissionAction.READ,
        context: {
          principalId: otherUser,
          timestamp: Date.now()
        }
      };

      const result = await accessControl.checkPermission(request);
      expect(result.granted).toBe(true);
    });

    it('应该实现权限委托', async () => {
      const artifactId = 'artifact-1';
      const ownerId = 'user-1';
      const delegateeId = 'user-2';

      accessControl.createACL(artifactId, ownerId);

      // 委托权限
      await accessControl.delegatePermission(
        artifactId,
        ownerId,
        delegateeId,
        [PermissionAction.READ, PermissionAction.WRITE]
      );

      // 验证委托的权限
      const acl = accessControl.getACL(artifactId);
      expect(acl?.permissions).toHaveLength(1);
      expect(acl?.permissions[0].principal).toBe(delegateeId);
      expect(acl?.permissions[0].actions).toContain(PermissionAction.READ);
      expect(acl?.permissions[0].actions).toContain(PermissionAction.WRITE);
    });

    it('应该拒绝没有权限的委托', async () => {
      const artifactId = 'artifact-1';
      const user1 = 'user-1';
      const user2 = 'user-2';
      const user3 = 'user-3';

      accessControl.createACL(artifactId, user1);

      // user2 尝试委托权限给 user3（但 user2 没有 SHARE 权限）
      let errorThrown = false;
      try {
        await accessControl.delegatePermission(
          artifactId,
          user2,
          user3,
          [PermissionAction.READ]
        );
      } catch (e) {
        errorThrown = true;
        expect(e.message).toContain('Delegator does not have SHARE permission');
      }
      expect(errorThrown).toBe(true);
    });

    it('应该评估权限条件', async () => {
      const artifactId = 'artifact-1';
      const ownerId = 'user-1';
      const otherUser = 'user-2';

      accessControl.createACL(artifactId, ownerId);

      // 添加带时间条件的权限
      const expiresAt = Date.now() + 3600000; // 1小时后过期
      accessControl.addPermission(artifactId, {
        principal: otherUser,
        actions: [PermissionAction.READ],
        expiresAt
      });

      // 在有效时间内访问
      const request = {
        artifactId,
        action: PermissionAction.READ,
        context: {
          principalId: otherUser,
          timestamp: Date.now()
        }
      };

      const result = await accessControl.checkPermission(request);
      expect(result.granted).toBe(true);
    });

    it('应该拒绝过期的权限', async () => {
      const artifactId = 'artifact-1';
      const ownerId = 'user-1';
      const otherUser = 'user-2';

      accessControl.createACL(artifactId, ownerId);

      // 添加已过期的权限
      const expiresAt = Date.now() - 1000; // 1秒前过期
      accessControl.addPermission(artifactId, {
        principal: otherUser,
        actions: [PermissionAction.READ],
        expiresAt
      });

      // 尝试访问
      const request = {
        artifactId,
        action: PermissionAction.READ,
        context: {
          principalId: otherUser,
          timestamp: Date.now()
        }
      };

      const result = await accessControl.checkPermission(request);
      expect(result.granted).toBe(false);
      expect(result.reason).toBe('Permission expired');
    });
  });

  // ==================== T-009-02: 访问控制测试 ====================

  describe('访问控制 (T-009-02)', () => {
    it('应该创建 ACL', () => {
      const artifactId = 'artifact-1';
      const ownerId = 'user-1';

      const acl = accessControl.createACL(artifactId, ownerId);

      expect(acl.artifactId).toBe(artifactId);
      expect(acl.ownerId).toBe(ownerId);
      expect(acl.permissions).toEqual([]);
      expect(acl.createdAt).toBeLessThanOrEqual(Date.now());
      expect(acl.updatedAt).toBeLessThanOrEqual(Date.now());
    });

    it('应该拒绝创建重复的 ACL', () => {
      const artifactId = 'artifact-1';
      const ownerId = 'user-1';

      accessControl.createACL(artifactId, ownerId);

      expect(() => {
        accessControl.createACL(artifactId, ownerId);
      }).toThrow('ACL already exists');
    });

    it('应该获取 ACL', () => {
      const artifactId = 'artifact-1';
      const ownerId = 'user-1';

      accessControl.createACL(artifactId, ownerId);
      const acl = accessControl.getACL(artifactId);

      expect(acl).not.toBeNull();
      expect(acl?.artifactId).toBe(artifactId);
    });

    it('应该返回不存在的 ACL 为 null', () => {
      const acl = accessControl.getACL('non-existent');
      expect(acl).toBeNull();
    });

    it('应该删除 ACL', () => {
      const artifactId = 'artifact-1';
      const ownerId = 'user-1';

      accessControl.createACL(artifactId, ownerId);
      const deleted = accessControl.deleteACL(artifactId);

      expect(deleted).toBe(true);
      expect(accessControl.getACL(artifactId)).toBeNull();
    });

    it('应该转移所有权', () => {
      const artifactId = 'artifact-1';
      const oldOwnerId = 'user-1';
      const newOwnerId = 'user-2';

      accessControl.createACL(artifactId, oldOwnerId);
      accessControl.setOwner(artifactId, newOwnerId, oldOwnerId);

      const acl = accessControl.getACL(artifactId);
      expect(acl?.ownerId).toBe(newOwnerId);
    });

    it('应该拒绝非所有者转移所有权', () => {
      const artifactId = 'artifact-1';
      const ownerId = 'user-1';
      const attackerId = 'user-2';
      const newOwnerId = 'user-3';

      accessControl.createACL(artifactId, ownerId);

      expect(() => {
        accessControl.setOwner(artifactId, newOwnerId, attackerId);
      }).toThrow('Only the current owner can transfer ownership');
    });

    it('应该添加权限', () => {
      const artifactId = 'artifact-1';
      const ownerId = 'user-1';
      const otherUser = 'user-2';

      accessControl.createACL(artifactId, ownerId);
      accessControl.addPermission(artifactId, {
        principal: otherUser,
        actions: [PermissionAction.READ, PermissionAction.WRITE]
      });

      const acl = accessControl.getACL(artifactId);
      expect(acl?.permissions).toHaveLength(1);
      expect(acl?.permissions[0].principal).toBe(otherUser);
      expect(acl?.permissions[0].actions).toEqual([
        PermissionAction.READ,
        PermissionAction.WRITE
      ]);
    });

    it('应该合并已有的权限', () => {
      const artifactId = 'artifact-1';
      const ownerId = 'user-1';
      const otherUser = 'user-2';

      accessControl.createACL(artifactId, ownerId);
      accessControl.addPermission(artifactId, {
        principal: otherUser,
        actions: [PermissionAction.READ]
      });
      accessControl.addPermission(artifactId, {
        principal: otherUser,
        actions: [PermissionAction.WRITE]
      });

      const acl = accessControl.getACL(artifactId);
      expect(acl?.permissions).toHaveLength(1);
      expect(acl?.permissions[0].actions).toContain(PermissionAction.READ);
      expect(acl?.permissions[0].actions).toContain(PermissionAction.WRITE);
    });

    it('应该移除权限', () => {
      const artifactId = 'artifact-1';
      const ownerId = 'user-1';
      const otherUser = 'user-2';

      accessControl.createACL(artifactId, ownerId);
      accessControl.addPermission(artifactId, {
        principal: otherUser,
        actions: [PermissionAction.READ]
      });
      accessControl.removePermission(artifactId, otherUser);

      const acl = accessControl.getACL(artifactId);
      expect(acl?.permissions).toHaveLength(0);
    });

    it('应该验证权限并记录审计', async () => {
      const artifactId = 'artifact-1';
      const ownerId = 'user-1';

      accessControl.createACL(artifactId, ownerId);

      const request = {
        artifactId,
        action: PermissionAction.READ,
        context: {
          principalId: ownerId,
          timestamp: Date.now()
        }
      };

      const granted = await accessControl.verifyPermission(request);
      expect(granted).toBe(true);

      // 验证审计日志已记录
      const logs = accessControl.queryAuditLogs({ artifactId });
      expect(logs).toHaveLength(1);
      expect(logs[0].granted).toBe(true);
    });

    it('应该正确处理权限拒绝', async () => {
      const artifactId = 'artifact-1';
      const ownerId = 'user-1';
      const otherUser = 'user-2';

      accessControl.createACL(artifactId, ownerId);

      const request = {
        artifactId,
        action: PermissionAction.READ,
        context: {
          principalId: otherUser,
          timestamp: Date.now()
        }
      };

      const error = accessControl.handleAccessDenied(request, 'No permission');
      expect(error.name).toBe('AccessDeniedError');
      expect(error.code).toBe('ACCESS_DENIED');
      expect(error.details).toEqual({
        artifactId,
        action: PermissionAction.READ,
        principalId: otherUser,
        reason: 'No permission'
      });
    });
  });

  // ==================== T-009-03: 审计日志测试 ====================

  describe('审计日志 (T-009-03)', () => {
    it('应该记录审计日志', () => {
      const entry: AuditLogEntry = {
        id: 'log-1',
        artifactId: 'artifact-1',
        principalId: 'user-1',
        action: PermissionAction.READ,
        granted: true,
        timestamp: Date.now(),
        context: {
          principalId: 'user-1',
          timestamp: Date.now()
        }
      };

      accessControl.recordAuditLog(entry);
      const logs = accessControl.queryAuditLogs();

      expect(logs).toHaveLength(1);
      expect(logs[0]).toEqual(entry);
    });

    it('应该按 artifactId 查询审计日志', async () => {
      const artifactId1 = 'artifact-1';
      const artifactId2 = 'artifact-2';
      const ownerId = 'user-1';

      accessControl.createACL(artifactId1, ownerId);
      accessControl.createACL(artifactId2, ownerId);

      // 执行访问
      await accessControl.verifyPermission({
        artifactId: artifactId1,
        action: PermissionAction.READ,
        context: { principalId: ownerId, timestamp: Date.now() }
      });

      await accessControl.verifyPermission({
        artifactId: artifactId2,
        action: PermissionAction.READ,
        context: { principalId: ownerId, timestamp: Date.now() }
      });

      // 查询特定 artifact 的日志
      const logs1 = accessControl.queryAuditLogs({ artifactId: artifactId1 });
      const logs2 = accessControl.queryAuditLogs({ artifactId: artifactId2 });

      expect(logs1).toHaveLength(1);
      expect(logs2).toHaveLength(1);
      expect(logs1[0].artifactId).toBe(artifactId1);
      expect(logs2[0].artifactId).toBe(artifactId2);
    });

    it('应该按 principalId 查询审计日志', async () => {
      const artifactId = 'artifact-1';
      const user1 = 'user-1';
      const user2 = 'user-2';

      accessControl.createACL(artifactId, user1);
      accessControl.addPermission(artifactId, {
        principal: user2,
        actions: [PermissionAction.READ]
      });

      // 执行访问
      await accessControl.verifyPermission({
        artifactId,
        action: PermissionAction.READ,
        context: { principalId: user1, timestamp: Date.now() }
      });

      await accessControl.verifyPermission({
        artifactId,
        action: PermissionAction.READ,
        context: { principalId: user2, timestamp: Date.now() }
      });

      // 查询特定用户的日志
      const logs1 = accessControl.queryAuditLogs({ principalId: user1 });
      const logs2 = accessControl.queryAuditLogs({ principalId: user2 });

      expect(logs1).toHaveLength(1);
      expect(logs2).toHaveLength(1);
    });

    it('应该按动作类型查询审计日志', async () => {
      const artifactId = 'artifact-1';
      const ownerId = 'user-1';

      accessControl.createACL(artifactId, ownerId);

      // 执行不同类型的访问
      await accessControl.verifyPermission({
        artifactId,
        action: PermissionAction.READ,
        context: { principalId: ownerId, timestamp: Date.now() }
      });

      await accessControl.verifyPermission({
        artifactId,
        action: PermissionAction.WRITE,
        context: { principalId: ownerId, timestamp: Date.now() }
      });

      // 查询特定动作的日志
      const readLogs = accessControl.queryAuditLogs({ action: PermissionAction.READ });
      const writeLogs = accessControl.queryAuditLogs({ action: PermissionAction.WRITE });

      expect(readLogs).toHaveLength(1);
      expect(writeLogs).toHaveLength(1);
    });

    it('应该按授权状态查询审计日志', async () => {
      const artifactId = 'artifact-1';
      const ownerId = 'user-1';
      const otherUser = 'user-2';

      accessControl.createACL(artifactId, ownerId);

      // 执行授权和未授权的访问
      await accessControl.verifyPermission({
        artifactId,
        action: PermissionAction.READ,
        context: { principalId: ownerId, timestamp: Date.now() }
      });

      await accessControl.verifyPermission({
        artifactId,
        action: PermissionAction.READ,
        context: { principalId: otherUser, timestamp: Date.now() }
      });

      // 查询授权和拒绝的日志
      const grantedLogs = accessControl.queryAuditLogs({ granted: true });
      const deniedLogs = accessControl.queryAuditLogs({ granted: false });

      expect(grantedLogs).toHaveLength(1);
      expect(deniedLogs).toHaveLength(1);
    });

    it('应该支持分页查询', async () => {
      const artifactId = 'artifact-1';
      const ownerId = 'user-1';

      accessControl.createACL(artifactId, ownerId);

      // 执行多次访问
      for (let i = 0; i < 5; i++) {
        await accessControl.verifyPermission({
          artifactId,
          action: PermissionAction.READ,
          context: { principalId: ownerId, timestamp: Date.now() }
        });
      }

      // 分页查询
      const page1 = accessControl.queryAuditLogs({ limit: 2, offset: 0 });
      const page2 = accessControl.queryAuditLogs({ limit: 2, offset: 2 });
      const page3 = accessControl.queryAuditLogs({ limit: 2, offset: 4 });

      expect(page1).toHaveLength(2);
      expect(page2).toHaveLength(2);
      expect(page3).toHaveLength(1);
    });

    it('应该生成审计报告', async () => {
      const artifactId = 'artifact-1';
      const user1 = 'user-1';
      const user2 = 'user-2';

      accessControl.createACL(artifactId, user1);
      accessControl.addPermission(artifactId, {
        principal: user2,
        actions: [PermissionAction.READ]
      });

      // 执行多次访问
      await accessControl.verifyPermission({
        artifactId,
        action: PermissionAction.READ,
        context: { principalId: user1, timestamp: Date.now() }
      });

      await accessControl.verifyPermission({
        artifactId,
        action: PermissionAction.WRITE,
        context: { principalId: user1, timestamp: Date.now() }
      });

      await accessControl.verifyPermission({
        artifactId,
        action: PermissionAction.READ,
        context: { principalId: user2, timestamp: Date.now() }
      });

      // 生成报告
      const report = accessControl.generateAuditReport({ artifactId });

      expect(report.totalAccess).toBe(3);
      expect(report.grantedAccess).toBe(3);
      expect(report.deniedAccess).toBe(0);
      expect(report.accessByPrincipal[user1]).toBe(2);
      expect(report.accessByPrincipal[user2]).toBe(1);
      expect(report.accessByAction[PermissionAction.READ]).toBe(2);
      expect(report.accessByAction[PermissionAction.WRITE]).toBe(1);
    });

    it('应该归档审计日志', async () => {
      const artifactId = 'artifact-1';
      const ownerId = 'user-1';

      accessControl.createACL(artifactId, ownerId);

      // 执行访问
      await accessControl.verifyPermission({
        artifactId,
        action: PermissionAction.READ,
        context: { principalId: ownerId, timestamp: Date.now() }
      });

      // 归档旧日志
      const archiveTimestamp = Date.now() + 1000;
      const archivedCount = await accessControl.archiveAuditLogs(archiveTimestamp);

      expect(archivedCount).toBe(1);

      // 验证日志已归档
      const logs = accessControl.queryAuditLogs();
      expect(logs).toHaveLength(0);
    });

    it('应该清除审计日志', async () => {
      const artifactId = 'artifact-1';
      const ownerId = 'user-1';

      accessControl.createACL(artifactId, ownerId);

      // 执行访问
      await accessControl.verifyPermission({
        artifactId,
        action: PermissionAction.READ,
        context: { principalId: ownerId, timestamp: Date.now() }
      });

      // 清除日志
      accessControl.clearAuditLogs();

      const logs = accessControl.queryAuditLogs();
      expect(logs).toHaveLength(0);
    });
  });

  // ==================== T-009-04: 加密支持测试 ====================

  describe('加密支持 (T-009-04)', () => {
    let mockEncryptionProvider: any;

    beforeEach(() => {
      mockEncryptionProvider = {
        encrypt: mock(() => Promise.resolve({
          algorithm: 'aes-256-gcm',
          iv: Buffer.from('0123456789ab'),
          ciphertext: Buffer.from('encrypted-data'),
          authTag: Buffer.from('auth-tag'),
          timestamp: Date.now()
        })),
        decrypt: mock(() => Promise.resolve(Buffer.from('decrypted-data')))
      };

      accessControl = new ArtifactAccessControl({
        logger: mockLogger,
        encryptionProvider: mockEncryptionProvider
      });
    });

    it('应该生成加密密钥', async () => {
      const { keyId, key } = await accessControl.generateEncryptionKey();

      expect(keyId).toBeDefined();
      expect(key).toBeInstanceOf(Buffer);
      expect(key.length).toBe(32); // AES-256
    });

    it('应该加密工件数据', async () => {
      const artifactId = 'artifact-1';
      const data = Buffer.from('sensitive-data');
      const keyId = 'key-1';
      const key = Buffer.alloc(32, 'key-secret-32-bytes!!');

      const { encryptedData, metadata } = await accessControl.encryptArtifact(
        artifactId,
        data,
        keyId,
        key
      );

      expect(encryptedData).toBeInstanceOf(Buffer);
      expect(metadata.algorithm).toBe('aes-256-gcm');
      expect(metadata.keyId).toBe(keyId);
      expect(metadata.iv).toBeDefined();
      expect(metadata.authTag).toBeDefined();
      expect(accessControl.isArtifactEncrypted(artifactId)).toBe(true);
    });

    it('应该解密工件数据', async () => {
      const artifactId = 'artifact-1';
      const data = Buffer.from('sensitive-data');
      const keyId = 'key-1';
      const key = Buffer.alloc(32, 'key-secret-32-bytes!!');

      // 先加密
      const { encryptedData } = await accessControl.encryptArtifact(
        artifactId,
        data,
        keyId,
        key
      );

      // 再解密
      const decrypted = await accessControl.decryptArtifact(artifactId, encryptedData, key);

      expect(mockEncryptionProvider.decrypt).toHaveBeenCalled();
      expect(decrypted).toBeInstanceOf(Buffer);
    });

    it('应该拒绝解密不存在的工件', async () => {
      const artifactId = 'artifact-1';
      const encryptedData = Buffer.from('encrypted-data');
      const key = Buffer.alloc(32, 'key-secret-32-bytes!!');

      let errorThrown = false;
      try {
        await accessControl.decryptArtifact(artifactId, encryptedData, key);
      } catch (e) {
        errorThrown = true;
        expect(e.message).toContain('Encryption metadata not found');
      }
      expect(errorThrown).toBe(true);
    });

    it('应该在未配置加密提供者时拒绝加密', async () => {
      const noEncryptionAccessControl = new ArtifactAccessControl({
        logger: mockLogger
      });

      const artifactId = 'artifact-1';
      const data = Buffer.from('sensitive-data');
      const keyId = 'key-1';
      const key = Buffer.alloc(32, 'key-secret-32-bytes!!');

      let errorThrown = false;
      try {
        await noEncryptionAccessControl.encryptArtifact(artifactId, data, keyId, key);
      } catch (e) {
        errorThrown = true;
        expect(e.message).toContain('Encryption provider not configured');
      }
      expect(errorThrown).toBe(true);
    });

    it('应该缓存解密数据', () => {
      const artifactId = 'artifact-1';
      const data = Buffer.from('decrypted-data');

      accessControl.cacheDecryptedData(artifactId, data);

      const cached = accessControl.getCachedDecryptedData(artifactId);
      expect(cached).toEqual(data);
    });

    it('应该清除特定工件的缓存', () => {
      const artifactId1 = 'artifact-1';
      const artifactId2 = 'artifact-2';
      const data1 = Buffer.from('data-1');
      const data2 = Buffer.from('data-2');

      accessControl.cacheDecryptedData(artifactId1, data1);
      accessControl.cacheDecryptedData(artifactId2, data2);

      accessControl.clearDecryptionCache(artifactId1);

      expect(accessControl.getCachedDecryptedData(artifactId1)).toBeNull();
      expect(accessControl.getCachedDecryptedData(artifactId2)).toEqual(data2);
    });

    it('应该清除所有缓存', () => {
      const artifactId1 = 'artifact-1';
      const artifactId2 = 'artifact-2';
      const data1 = Buffer.from('data-1');
      const data2 = Buffer.from('data-2');

      accessControl.cacheDecryptedData(artifactId1, data1);
      accessControl.cacheDecryptedData(artifactId2, data2);

      accessControl.clearDecryptionCache();

      expect(accessControl.getCachedDecryptedData(artifactId1)).toBeNull();
      expect(accessControl.getCachedDecryptedData(artifactId2)).toBeNull();
    });

    it('应该获取加密元数据', async () => {
      const artifactId = 'artifact-1';
      const data = Buffer.from('sensitive-data');
      const keyId = 'key-1';
      const key = Buffer.alloc(32, 'key-secret-32-bytes!!');

      await accessControl.encryptArtifact(artifactId, data, keyId, key);

      const metadata = accessControl.getEncryptionMetadata(artifactId);
      expect(metadata).not.toBeNull();
      expect(metadata?.algorithm).toBe('aes-256-gcm');
      expect(metadata?.keyId).toBe(keyId);
    });
  });

  // ==================== 辅助方法测试 ====================

  describe('辅助方法', () => {
    it('应该获取所有 ACL', () => {
      accessControl.createACL('artifact-1', 'user-1');
      accessControl.createACL('artifact-2', 'user-2');

      const allACLs = accessControl.getAllACLs();
      expect(allACLs).toHaveLength(2);
    });

    it('应该获取审计日志统计', async () => {
      const artifactId = 'artifact-1';
      const ownerId = 'user-1';

      accessControl.createACL(artifactId, ownerId);

      await accessControl.verifyPermission({
        artifactId,
        action: PermissionAction.READ,
        context: { principalId: ownerId, timestamp: Date.now() }
      });

      const stats = accessControl.getAuditLogStats();
      expect(stats.totalLogs).toBe(1);
      expect(stats.oldestTimestamp).toBeDefined();
      expect(stats.newestTimestamp).toBeDefined();
    });

    it('应该返回空的审计日志统计', () => {
      const stats = accessControl.getAuditLogStats();
      expect(stats.totalLogs).toBe(0);
      expect(stats.oldestTimestamp).toBeUndefined();
      expect(stats.newestTimestamp).toBeUndefined();
    });
  });

  // ==================== 工厂函数测试 ====================

  describe('工厂函数', () => {
    it('应该创建工件访问控制实例', () => {
      const instance = createArtifactAccessControl({ logger: mockLogger });
      expect(instance).toBeInstanceOf(ArtifactAccessControl);
    });
  });
});
