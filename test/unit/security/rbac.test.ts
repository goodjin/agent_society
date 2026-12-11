/**
 * RBAC 权限控制系统测试
 */

import { describe, it, expect, beforeEach } from 'bun:test';
import {
  RoleManager,
  PermissionChecker,
  PolicyEngine,
  AuditLogger,
  InMemoryAuditEventStorage,
  ResourceType,
  ActionType,
  AuditEventType,
  ComplianceReportType,
  PolicyCombination,
  PolicyEffect
} from '@/platform/services/security/rbac';
import { RBACMiddleware } from '@/platform/services/security/middleware/rbac_middleware';

describe('RoleManager', () => {
  let roleManager: RoleManager;

  beforeEach(() => {
    roleManager = new RoleManager();
  });

  describe('System Roles', () => {
    it('should create predefined system roles', () => {
      const superAdmin = roleManager.getRole('role:super_admin');
      const admin = roleManager.getRole('role:admin');
      const user = roleManager.getRole('role:user');
      const guest = roleManager.getRole('role:guest');

      expect(superAdmin).toBeDefined();
      expect(admin).toBeDefined();
      expect(user).toBeDefined();
      expect(guest).toBeDefined();
    });

    it('should mark system roles correctly', () => {
      const superAdmin = roleManager.getRole('role:super_admin');
      expect(superAdmin?.isSystem).toBe(true);
    });
  });

  describe('Role Management', () => {
    it('should create a custom role', () => {
      const role = roleManager.createRole({
        id: 'role:custom',
        name: 'Custom Role',
        description: 'A custom role',
        permissions: [],
        isSystem: false,
        enabled: true
      });

      expect(role.id).toBe('role:custom');
      expect(role.name).toBe('Custom Role');
    });

    it('should update a role', () => {
      roleManager.createRole({
        id: 'role:test',
        name: 'Test Role',
        permissions: [],
        isSystem: false,
        enabled: true
      });

      const updated = roleManager.updateRole('role:test', {
        name: 'Updated Test Role'
      });

      expect(updated?.name).toBe('Updated Test Role');
    });

    it('should delete a custom role', () => {
      roleManager.createRole({
        id: 'role:temp',
        name: 'Temp Role',
        permissions: [],
        isSystem: false,
        enabled: true
      });

      const deleted = roleManager.deleteRole('role:temp');
      expect(deleted).toBe(true);
      expect(roleManager.getRole('role:temp')).toBeUndefined();
    });

    it('should not delete system roles', () => {
      expect(() => {
        roleManager.deleteRole('role:super_admin');
      }).toThrow('Cannot delete system role');
    });
  });

  describe('Role Assignment', () => {
    it('should assign role to user', () => {
      const assignment = roleManager.assignRoleToUser('user1', 'role:user', 'admin');

      expect(assignment.userId).toBe('user1');
      expect(assignment.roleId).toBe('role:user');
      expect(roleManager.userHasRole('user1', 'role:user')).toBe(true);
    });

    it('should revoke role from user', () => {
      roleManager.assignRoleToUser('user1', 'role:user', 'admin');
      const revoked = roleManager.revokeRoleFromUser('user1', 'role:user', 'admin');

      expect(revoked).toBe(true);
      expect(roleManager.userHasRole('user1', 'role:user')).toBe(false);
    });

    it('should get user roles', () => {
      roleManager.assignRoleToUser('user1', 'role:user', 'admin');
      roleManager.assignRoleToUser('user1', 'role:admin', 'admin');

      const roles = roleManager.getUserRoles('user1');
      expect(roles.length).toBeGreaterThan(0);
      expect(roles.some(r => r.id === 'role:user')).toBe(true);
    });

    it('should support role inheritance', () => {
      const parentRole = roleManager.createRole({
        id: 'role:parent',
        name: 'Parent Role',
        permissions: [],
        inheritsFrom: ['role:admin'],
        isSystem: false,
        enabled: true
      });

      const permissions = roleManager.getRolePermissions('role:parent');
      expect(permissions.length).toBeGreaterThan(0);
    });
  });

  describe('Permission Management', () => {
    it('should add permission to role', () => {
      const permission = {
        id: 'perm:test',
        resourceType: ResourceType.AGENT,
        resourceId: '*',
        actions: [ActionType.READ],
        enabled: true,
        createdAt: Date.now(),
        updatedAt: Date.now()
      };

      const added = roleManager.addPermissionToRole('role:user', permission);
      expect(added).toBe(true);
    });

    it('should remove permission from role', () => {
      const permission = {
        id: 'perm:test2',
        resourceType: ResourceType.AGENT,
        resourceId: '*',
        actions: [ActionType.READ],
        enabled: true,
        createdAt: Date.now(),
        updatedAt: Date.now()
      };

      roleManager.addPermissionToRole('role:user', permission);
      const removed = roleManager.removePermissionFromRole('role:user', 'perm:test2');
      expect(removed).toBe(true);
    });
  });
});

describe('PermissionChecker', () => {
  let roleManager: RoleManager;
  let permissionChecker: PermissionChecker;

  beforeEach(() => {
    roleManager = new RoleManager();
    permissionChecker = new PermissionChecker(roleManager);
  });

  describe('Permission Checking', () => {
    it('should grant access with valid role and permission', async () => {
      roleManager.assignRoleToUser('user1', 'role:super_admin', 'admin');

      const hasPermission = await permissionChecker.checkPermission(
        'user1',
        ResourceType.AGENT,
        ActionType.CREATE
      );

      expect(hasPermission).toBe(true);
    });

    it('should deny access without proper role', async () => {
      const hasPermission = await permissionChecker.checkPermission(
        'user1',
        ResourceType.AGENT,
        ActionType.CREATE
      );

      expect(hasPermission).toBe(false);
    });

    it('should check permissions for specific resource', async () => {
      roleManager.assignRoleToUser('user1', 'role:user', 'admin');

      // When resourceId is the user's own ID, it should match 'own' permission
      const hasPermission = await permissionChecker.checkPermission(
        'user1',
        ResourceType.AGENT,
        ActionType.READ,
        'user1'  // Using user's own ID as resourceId
      );

      // user1 should have read permission on own agents
      expect(hasPermission).toBe(true);
    });

    it('should batch check permissions', async () => {
      roleManager.assignRoleToUser('user1', 'role:super_admin', 'admin');

      const results = await permissionChecker.checkPermissions([
        { userId: 'user1', resourceType: ResourceType.AGENT, action: ActionType.CREATE },
        { userId: 'user1', resourceType: ResourceType.CONVERSATION, action: ActionType.READ }
      ]);

      expect(results).toHaveLength(2);
      expect(results.every(r => r === true)).toBe(true);
    });
  });

  describe('Caching', () => {
    it('should cache permission decisions', async () => {
      roleManager.assignRoleToUser('user1', 'role:super_admin', 'admin');

      await permissionChecker.checkPermission(
        'user1',
        ResourceType.AGENT,
        ActionType.CREATE
      );

      const stats = permissionChecker.getCacheStats();
      expect(stats.size).toBeGreaterThan(0);
    });

    it('should clear cache for specific user', () => {
      permissionChecker.clearCache('user1');
      const stats = permissionChecker.getCacheStats();
      // Cache should be cleared
    });
  });
});

describe('PolicyEngine', () => {
  let policyEngine: PolicyEngine;

  beforeEach(() => {
    policyEngine = new PolicyEngine();
  });

  describe('Policy Management', () => {
    it('should create a policy', () => {
      const policy = policyEngine.createPolicy({
        id: 'policy:test',
        name: 'Test Policy',
        description: 'A test policy',
        effect: PolicyEffect.ALLOW,
        principals: {
          users: ['user1']
        },
        resources: {
          type: ResourceType.AGENT,
          ids: ['*']
        },
        actions: [ActionType.READ],
        priority: 10,
        enabled: true
      });

      expect(policy.id).toBe('policy:test');
      expect(policy.effect).toBe(PolicyEffect.ALLOW);
    });

    it('should update a policy', () => {
      policyEngine.createPolicy({
        id: 'policy:test2',
        name: 'Test Policy 2',
        effect: PolicyEffect.ALLOW,
        principals: { users: ['user1'] },
        resources: { type: ResourceType.AGENT },
        actions: [ActionType.READ],
        priority: 10,
        enabled: true
      });

      const updated = policyEngine.updatePolicy('policy:test2', {
        name: 'Updated Policy'
      });

      expect(updated?.name).toBe('Updated Policy');
    });

    it('should delete a policy', () => {
      policyEngine.createPolicy({
        id: 'policy:temp',
        name: 'Temp Policy',
        effect: PolicyEffect.ALLOW,
        principals: { users: ['user1'] },
        resources: { type: ResourceType.AGENT },
        actions: [ActionType.READ],
        priority: 10,
        enabled: true
      });

      const deleted = policyEngine.deletePolicy('policy:temp');
      expect(deleted).toBe(true);
    });
  });

  describe('Policy Evaluation', () => {
    it('should evaluate access request', async () => {
      const request = {
        requestId: 'req1',
        userId: 'user1',
        roles: ['role:admin'],
        resourceType: ResourceType.AGENT,
        resourceId: 'agent1',
        action: ActionType.READ,
        context: {
          timestamp: Date.now()
        }
      };

      const decision = await policyEngine.evaluate(request);
      expect(decision).toBeDefined();
      expect(typeof decision.allowed).toBe('boolean');
    });

    it('should apply deny overrides combination', async () => {
      policyEngine = new PolicyEngine({
        combinationAlgorithm: PolicyCombination.DENY_OVERRIDES
      });

      // Create conflicting policies
      policyEngine.createPolicy({
        id: 'policy:allow',
        name: 'Allow Policy',
        effect: PolicyEffect.ALLOW,
        principals: { users: ['user1'] },
        resources: { type: ResourceType.AGENT, ids: ['*'] },
        actions: [ActionType.READ],
        priority: 10,
        enabled: true
      });

      policyEngine.createPolicy({
        id: 'policy:deny',
        name: 'Deny Policy',
        effect: PolicyEffect.DENY,
        principals: { users: ['user1'] },
        resources: { type: ResourceType.AGENT, ids: ['*'] },
        actions: [ActionType.READ],
        priority: 20,
        enabled: true
      });

      const request = {
        requestId: 'req1',
        userId: 'user1',
        roles: [],
        resourceType: ResourceType.AGENT,
        resourceId: 'agent1',
        action: ActionType.READ,
        context: { timestamp: Date.now() }
      };

      const decision = await policyEngine.evaluate(request);
      // Deny should override
      expect(decision.allowed).toBe(false);
    });
  });

  describe('Policy Conflicts', () => {
    it('should detect policy conflicts', () => {
      policyEngine.createPolicy({
        id: 'policy:allow',
        name: 'Allow Policy',
        effect: PolicyEffect.ALLOW,
        principals: { users: ['user1'] },
        resources: { type: ResourceType.AGENT, ids: ['*'] },
        actions: [ActionType.READ],
        priority: 10,
        enabled: true
      });

      policyEngine.createPolicy({
        id: 'policy:deny',
        name: 'Deny Policy',
        effect: PolicyEffect.DENY,
        principals: { users: ['user1'] },
        resources: { type: ResourceType.AGENT, ids: ['*'] },
        actions: [ActionType.READ],
        priority: 10,
        enabled: true
      });

      const conflicts = policyEngine.getPolicyConflicts();
      expect(conflicts.length).toBeGreaterThan(0);
    });
  });
});

describe('AuditLogger', () => {
  let auditLogger: AuditLogger;

  beforeEach(() => {
    const storage = new InMemoryAuditEventStorage();
    auditLogger = new AuditLogger(storage);
  });

  describe('Event Logging', () => {
    it('should log audit event', async () => {
      const event = await auditLogger.logEvent({
        type: AuditEventType.PERMISSION_CHECK,
        userId: 'user1',
        resource: {
          type: ResourceType.AGENT,
          id: 'agent1'
        },
        action: ActionType.READ,
        success: true,
        ipAddress: '127.0.0.1'
      });

      expect(event.id).toBeDefined();
      expect(event.type).toBe(AuditEventType.PERMISSION_CHECK);
      expect(event.success).toBe(true);
    });

    it('should query audit events', async () => {
      await auditLogger.logEvent({
        type: AuditEventType.PERMISSION_CHECK,
        userId: 'user1',
        resource: { type: ResourceType.AGENT, id: 'agent1' },
        action: ActionType.READ,
        success: true
      });

      const events = await auditLogger.queryEvents({
        userId: 'user1'
      });

      expect(events.length).toBeGreaterThan(0);
    });

    it('should count events', async () => {
      await auditLogger.logEvent({
        type: AuditEventType.PERMISSION_CHECK,
        userId: 'user1',
        resource: { type: ResourceType.AGENT, id: 'agent1' },
        action: ActionType.READ,
        success: true
      });

      const count = await auditLogger.countEvents({
        userId: 'user1'
      });

      expect(count).toBeGreaterThan(0);
    });
  });

  describe('Compliance Reports', () => {
    it('should generate permissions overview report', async () => {
      await auditLogger.logEvent({
        type: AuditEventType.PERMISSION_CHECK,
        userId: 'user1',
        resource: { type: ResourceType.AGENT, id: 'agent1' },
        action: ActionType.READ,
        success: true
      });

      const report = await auditLogger.generateComplianceReport(
        ComplianceReportType.PERMISSIONS_OVERVIEW,
        'admin',
        { start: Date.now() - 3600000, end: Date.now() }
      );

      expect(report.type).toBe(ComplianceReportType.PERMISSIONS_OVERVIEW);
      expect(report.data).toBeDefined();
    });

    it('should generate role assignments report', async () => {
      await auditLogger.logEvent({
        type: AuditEventType.ROLE_ASSIGN,
        userId: 'admin',
        targetUserId: 'user1',
        resource: { type: ResourceType.ROLE, id: 'role:user' },
        action: ActionType.GRANT,
        success: true,
        metadata: { roleId: 'role:user' }
      });

      const report = await auditLogger.generateComplianceReport(
        ComplianceReportType.ROLE_ASSIGNMENTS,
        'admin',
        { start: Date.now() - 3600000, end: Date.now() }
      );

      expect(report.type).toBe(ComplianceReportType.ROLE_ASSIGNMENTS);
      expect(report.data.totalAssignments).toBeGreaterThan(0);
    });

    it('should generate access history report', async () => {
      await auditLogger.logEvent({
        type: AuditEventType.PERMISSION_CHECK,
        userId: 'user1',
        resource: { type: ResourceType.AGENT, id: 'agent1' },
        action: ActionType.READ,
        success: true
      });

      const report = await auditLogger.generateComplianceReport(
        ComplianceReportType.ACCESS_HISTORY,
        'admin',
        { start: Date.now() - 3600000, end: Date.now() }
      );

      expect(report.type).toBe(ComplianceReportType.ACCESS_HISTORY);
      expect(report.data.totalChecks).toBeGreaterThan(0);
    });

    it('should generate policy violations report', async () => {
      await auditLogger.logEvent({
        type: AuditEventType.PERMISSION_CHECK,
        userId: 'user1',
        resource: { type: ResourceType.AGENT, id: 'agent1' },
        action: ActionType.DELETE,
        success: false,
        error: 'Permission denied'
      });

      const report = await auditLogger.generateComplianceReport(
        ComplianceReportType.POLICY_VIOLATIONS,
        'admin',
        { start: Date.now() - 3600000, end: Date.now() }
      );

      expect(report.type).toBe(ComplianceReportType.POLICY_VIOLATIONS);
      expect(report.data.totalViolations).toBeGreaterThan(0);
    });
  });

  describe('Event Notifications', () => {
    it('should notify event listeners', async () => {
      let notified = false;
      auditLogger.addEventListener('test', () => {
        notified = true;
      });

      auditLogger.updateConfig({ enableNotifications: true });

      await auditLogger.logEvent({
        type: AuditEventType.PERMISSION_CHECK,
        userId: 'user1',
        resource: { type: ResourceType.AGENT, id: 'agent1' },
        action: ActionType.READ,
        success: true
      });

      // Note: Notification may not be synchronous in all implementations
      expect(notified).toBe(true);
    });
  });
});

describe('RBACMiddleware', () => {
  let roleManager: RoleManager;
  let permissionChecker: PermissionChecker;
  let middleware: RBACMiddleware;

  beforeEach(() => {
    roleManager = new RoleManager();
    permissionChecker = new PermissionChecker(roleManager);
    middleware = new RBACMiddleware(permissionChecker);
  });

  describe('Permission Middleware', () => {
    it('should create permission middleware', async () => {
      const fn = middleware.createMiddleware(
        ResourceType.AGENT,
        ActionType.CREATE
      );

      expect(typeof fn).toBe('function');
    });

    it('should grant access with valid permission', async () => {
      roleManager.assignRoleToUser('user1', 'role:super_admin', 'admin');

      const fn = middleware.createMiddleware(
        ResourceType.AGENT,
        ActionType.CREATE
      );

      const result = await fn(
        {},
        { userId: 'user1', roles: ['role:super_admin'] }
      );

      expect(result.allowed).toBe(true);
    });

    it('should deny access without permission', async () => {
      const fn = middleware.createMiddleware(
        ResourceType.AGENT,
        ActionType.CREATE
      );

      const result = await fn(
        {},
        { userId: 'user1', roles: [] }
      );

      expect(result.allowed).toBe(false);
      expect(result.error).toBeDefined();
    });
  });

  describe('Role Middleware', () => {
    it('should require specific role', async () => {
      const fn = middleware.requireRole('role:admin');

      const result = await fn(
        {},
        { userId: 'user1', roles: ['role:admin'] }
      );

      expect(result.allowed).toBe(true);
    });

    it('should deny without required role', async () => {
      const fn = middleware.requireRole('role:admin');

      const result = await fn(
        {},
        { userId: 'user1', roles: ['role:user'] }
      );

      expect(result.allowed).toBe(false);
    });

    it('should require any of specified roles', async () => {
      const fn = middleware.requireAnyRole('role:admin', 'role:super_admin');

      const result = await fn(
        {},
        { userId: 'user1', roles: ['role:admin'] }
      );

      expect(result.allowed).toBe(true);
    });

    it('should require all specified roles', async () => {
      const fn = middleware.requireAllRoles('role:user', 'role:admin');

      const result = await fn(
        {},
        { userId: 'user1', roles: ['role:user', 'role:admin'] }
      );

      expect(result.allowed).toBe(true);
    });
  });
});
