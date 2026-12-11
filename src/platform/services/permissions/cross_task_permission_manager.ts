/**
 * 跨任务通信权限管理器
 *
 * 负责管理智能体跨任务通信的权限申请、审批、检查和撤销
 */

import { randomUUID } from 'node:crypto';
import type {
  CrossTaskPermission,
  CrossTaskPermissionRequest,
  CrossTaskPermissionConfig
} from '../../../types/agent.js';

export class CrossTaskPermissionManager {
  private org: any;
  private rbac: any;
  private audit: any;
  private config: CrossTaskPermissionConfig;

  constructor(options: {
    org: any;
    rbac?: any;
    audit?: any;
    config?: Partial<CrossTaskPermissionConfig>;
  }) {
    this.org = options.org;
    this.rbac = options.rbac;
    this.audit = options.audit;
    this.config = {
      defaultRequestExpiration: options.config?.defaultRequestExpiration ?? 86400,
      maxPermissionsPerAgent: options.config?.maxPermissionsPerAgent ?? 100,
      maxPendingRequests: options.config?.maxPendingRequests ?? 10,
      cleanupInterval: options.config?.cleanupInterval ?? 3600000
    };
  }

  /**
   * 创建权限请求
   */
  async createPermissionRequest(request: {
    requesterAgentId: string;
    targetAgentId: string;
    reason: string;
    expectedMessageTypes?: string[];
    expiresIn?: number;
  }): Promise<CrossTaskPermissionRequest> {
    const { requesterAgentId, targetAgentId, reason, expectedMessageTypes, expiresIn } = request;

    // 验证请求
    await this.validateRequest({ requesterAgentId, targetAgentId, reason });

    // 获取请求者和目标信息
    const requester = this.org.getAgent(requesterAgentId);
    const target = this.org.getAgent(targetAgentId);

    if (!requester || !target) {
      throw new Error('智能体不存在');
    }

    // 检查请求数量限制
    const pendingRequests = await this.getRequests();
    const myPendingRequests = pendingRequests.filter(
      r => r.requesterAgentId === requesterAgentId && r.status === 'pending'
    );
    if (myPendingRequests.length >= this.config.maxPendingRequests) {
      throw new Error('待审批请求数量已达上限');
    }

    // 创建请求记录
    const permissionRequest: CrossTaskPermissionRequest = {
      requestId: `req-${randomUUID()}`,
      requesterAgentId,
      requesterTaskId: requester.taskId ?? null,
      targetAgentId,
      targetTaskId: target.taskId ?? null,
      reason,
      expectedMessageTypes: expectedMessageTypes ?? [],
      status: 'pending',
      requestedAt: Date.now(),
      expiresAt: Date.now() + (expiresIn ?? this.config.defaultRequestExpiration) * 1000
    };

    // 持久化
    await this.saveRequest(permissionRequest);

    // 记录审计日志
    if (this.audit) {
      await this.audit.log({
        type: 'cross_task_permission_requested',
        actor: { agentId: requesterAgentId },
        resource: { type: 'cross_task_permission', id: permissionRequest.requestId },
        result: 'success'
      }).catch(() => {});
    }

    return permissionRequest;
  }

  /**
   * 审批权限请求
   */
  async approveRequest(request: {
    requestId: string;
    approveBy: string;
    approve: boolean;
    scope?: 'unilateral' | 'bidirectional';
    allowedMessageTypes?: string[];
    expiresIn?: number;
    denialReason?: string;
  }): Promise<{ success: boolean; permissionId?: string; message: string }> {
    const { requestId, approveBy, approve, scope, allowedMessageTypes, expiresIn, denialReason } = request;

    // 查找请求
    const permissionRequest = await this.getRequest(requestId);
    if (!permissionRequest) {
      return { success: false, message: '请求不存在' };
    }

    // 检查请求是否已过期
    if (permissionRequest.expiresAt < Date.now()) {
      permissionRequest.status = 'expired';
      await this.saveRequest(permissionRequest);
      return { success: false, message: '请求已过期' };
    }

    // 验证审批权限
    const hasApprovalPermission = await this.verifyApprovalPermission(approveBy, permissionRequest);
    if (!hasApprovalPermission) {
      return { success: false, message: '无审批权限' };
    }

    if (approve) {
      // 创建权限
      const permission = await this.grantPermission({
        grantorAgentId: approveBy,
        grantedAgentId: permissionRequest.requesterAgentId,
        targetTaskId: permissionRequest.targetTaskId,
        scope: scope ?? 'unilateral',
        allowedMessageTypes: allowedMessageTypes ?? permissionRequest.expectedMessageTypes ?? [],
        expiresIn: expiresIn ?? 0,
        relatedRequestId: requestId
      });

      // 更新请求状态
      permissionRequest.status = 'approved';
      permissionRequest.approvedBy = approveBy;
      permissionRequest.approvedAt = Date.now();

      await this.saveRequest(permissionRequest);

      return {
        success: true,
        permissionId: permission.permissionId,
        message: '权限已授予'
      };
    } else {
      // 拒绝请求
      permissionRequest.status = 'denied';
      permissionRequest.denialReason = denialReason ?? '未提供原因';

      await this.saveRequest(permissionRequest);

      return { success: true, message: '请求已拒绝' };
    }
  }

  /**
   * 检查通信权限
   */
  async checkPermission(senderId: string, recipientId: string): Promise<{
    allowed: boolean;
    reason?: string;
    permissionId?: string;
  }> {
    const sender = this.org.getAgent(senderId);
    const recipient = this.org.getAgent(recipientId);

    if (!sender || !recipient) {
      return { allowed: false, reason: '智能体不存在' };
    }

    // 同一任务，允许
    if (sender.taskId === recipient.taskId && sender.taskId !== null) {
      return { allowed: true };
    }

    // root/user，允许
    if (senderId === 'root' || senderId === 'user' || recipientId === 'root') {
      return { allowed: true };
    }

    // 直接父子关系，允许：上级派任务与下级汇报不应被任务归属差异拦截
    if (sender.parentAgentId === recipientId || recipient.parentAgentId === senderId) {
      return { allowed: true, reason: '父子智能体' };
    }

    // 检查是否有有效权限
    const permissions = await this.getPermissions();
    const validPermission = permissions.find(p =>
      p.status === 'active' &&
      p.grantedAgentId === senderId &&
      p.targetTaskId === recipient.taskId &&
      (p.expiresAt === 0 || p.expiresAt > Date.now())
    );

    if (validPermission) {
      return {
        allowed: true,
        permissionId: validPermission.permissionId
      };
    }

    return {
      allowed: false,
      reason: '无跨任务通信权限'
    };
  }

  /**
   * 撤销权限
   */
  async revokePermission(
    permissionId: string,
    revokedBy: string,
    reason?: string
  ): Promise<boolean> {
    const currentPermissions = this.org.getCrossTaskPermissions();
    const permission = currentPermissions.find(p => p.permissionId === permissionId);

    if (!permission) {
      return false;
    }

    // 验证撤销权限
    if (!await this.verifyRevokePermission(revokedBy, permission)) {
      return false;
    }

    // 更新权限状态
    const updatedPermissions = currentPermissions.map(p =>
      p.permissionId === permissionId ? { ...p, status: 'revoked' as const } : p
    );
    await this.org.saveCrossTaskPermissions(updatedPermissions);

    // 记录审计日志
    if (this.audit) {
      await this.audit.log({
        type: 'cross_task_permission_revoked',
        actor: { agentId: revokedBy },
        resource: { type: 'cross_task_permission', id: permissionId },
        result: 'success',
        context: { reason }
      }).catch(() => {});
    }

    return true;
  }

  /**
   * 列出权限和请求
   */
  async list(agentId: string, filter?: {
    status?: 'active' | 'revoked' | 'expired';
    role?: 'granted' | 'requested';
  }): Promise<{
    permissions: CrossTaskPermission[];
    requests: CrossTaskPermissionRequest[];
  }> {
    const allPermissions = await this.getPermissions();
    const allRequests = await this.getRequests();

    let permissions = allPermissions;
    let requests = allRequests;

    if (filter?.role === 'granted') {
      // 我授予的权限
      permissions = permissions.filter(p => p.grantorAgentId === agentId);
      requests = requests.filter(r => r.targetAgentId === agentId);
    } else if (filter?.role === 'requested') {
      // 我申请的权限
      permissions = permissions.filter(p => p.grantedAgentId === agentId);
      requests = requests.filter(r => r.requesterAgentId === agentId);
    }

    if (filter?.status) {
      permissions = permissions.filter(p => p.status === filter.status);
      requests = requests.filter(r => r.status === filter.status);
    }

    return { permissions, requests };
  }

  // ===== 私有辅助方法 =====

  private async validateRequest(request: {
    requesterAgentId: string;
    targetAgentId: string;
    reason: string;
  }): Promise<void> {
    const requester = this.org.getAgent(request.requesterAgentId);
    const target = this.org.getAgent(request.targetAgentId);

    if (!requester || !target) {
      throw new Error('智能体不存在');
    }

    if (!requester.taskId || !target.taskId) {
      throw new Error('智能体未绑定任务');
    }

    if (requester.taskId === target.taskId) {
      throw new Error('同一任务的智能体无需申请权限');
    }

    if (!request.reason || request.reason.trim().length === 0) {
      throw new Error('请提供申请原因');
    }
  }

  private async verifyApprovalPermission(
    approverId: string,
    request: CrossTaskPermissionRequest
  ): Promise<boolean> {
    // root 可以审批所有请求
    if (approverId === 'root') {
      return true;
    }

    const approver = this.org.getAgent(approverId);
    if (!approver) {
      return false;
    }

    // 目标任务的智能体可以审批
    if (approver.taskId === request.targetTaskId) {
      return true;
    }

    return false;
  }

  private async verifyRevokePermission(
    revokerId: string,
    permission: CrossTaskPermission
  ): Promise<boolean> {
    // 只有授权者或 root 可以撤销
    return revokerId === 'root' || revokerId === permission.grantorAgentId;
  }

  private async grantPermission(grant: {
    grantorAgentId: string;
    grantedAgentId: string;
    targetTaskId: string;
    scope: 'unilateral' | 'bidirectional';
    allowedMessageTypes: string[];
    expiresIn: number;
    relatedRequestId?: string;
  }): Promise<CrossTaskPermission> {
    // 直接获取内部数组的副本，避免引用问题
    const currentPermissions = this.org.getCrossTaskPermissions();

    // 检查权限数量限制
    const agentPermissions = currentPermissions.filter(
      p => p.grantedAgentId === grant.grantedAgentId && p.status === 'active'
    );
    if (agentPermissions.length >= this.config.maxPermissionsPerAgent) {
      throw new Error('权限数量已达上限');
    }

    const permission: CrossTaskPermission = {
      permissionId: `ctp-${randomUUID()}`,
      grantorAgentId: grant.grantorAgentId,
      grantedAgentId: grant.grantedAgentId,
      targetTaskId: grant.targetTaskId,
      allowedMessageTypes: grant.allowedMessageTypes,
      status: 'active',
      createdAt: Date.now(),
      expiresAt: grant.expiresIn === 0 ? 0 : Date.now() + grant.expiresIn * 1000,
      scope: grant.scope,
      relatedRequestId: grant.relatedRequestId
    };

    // 创建新数组并保存
    const updatedPermissions = [...currentPermissions, permission];
    await this.org.saveCrossTaskPermissions(updatedPermissions);

    // 记录审计日志
    if (this.audit) {
      await this.audit.log({
        type: 'cross_task_permission_granted',
        actor: { agentId: grant.grantorAgentId },
        resource: {
          type: 'cross_task_permission',
          id: permission.permissionId
        },
        result: 'success',
        context: {
          grantedAgentId: grant.grantedAgentId,
          targetTaskId: grant.targetTaskId,
          scope: grant.scope
        }
      }).catch(() => {});
    }

    return permission;
  }

  private async saveRequest(request: CrossTaskPermissionRequest): Promise<void> {
    const currentRequests = this.org.getCrossTaskPermissionRequests();
    const index = currentRequests.findIndex(r => r.requestId === request.requestId);

    let updatedRequests;
    if (index >= 0) {
      // 更新现有请求
      updatedRequests = [...currentRequests];
      updatedRequests[index] = request;
    } else {
      // 添加新请求
      updatedRequests = [...currentRequests, request];
    }
    await this.org.saveCrossTaskPermissionRequests(updatedRequests);
  }

  private async getPermissions(): Promise<CrossTaskPermission[]> {
    return this.org.getCrossTaskPermissions() ?? [];
  }

  private async getRequests(): Promise<CrossTaskPermissionRequest[]> {
    return this.org.getCrossTaskPermissionRequests() ?? [];
  }

  private async getRequest(requestId: string): Promise<CrossTaskPermissionRequest | null> {
    const requests = await this.getRequests();
    return requests.find(r => r.requestId === requestId) ?? null;
  }
}
