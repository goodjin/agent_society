/**
 * 跨任务通信权限管理器测试
 *
 * 测试 CrossTaskPermissionManager 的核心功能：
 * - 创建权限请求
 * - 审批权限请求
 * - 检查通信权限
 * - 撤销权限
 * - 列出权限和请求
 */

import { describe, expect, test, beforeEach } from "bun:test";
import path from "node:path";
import { mkdir, rm } from "node:fs/promises";

describe("CrossTaskPermissionManager", () => {
  let org;
  let permissionManager;
  let testDataDir;

  beforeEach(async () => {
    testDataDir = path.resolve(process.cwd(), `test/.tmp/ctp_test_${Date.now()}_${Math.random().toString(36).slice(2)}`);
    await rm(testDataDir, { recursive: true, force: true });
    await mkdir(testDataDir, { recursive: true });

    // 创建简化的 org 原语
    const { OrgPrimitives } = await import("../../src/platform/core/org_primitives.js");
    org = new OrgPrimitives({
      runtimeDir: testDataDir,
      logger: null
    });
    await org.ensureReady();

    // 创建测试角色和智能体
    await org.createRole({
      name: "worker",
      rolePrompt: "工作者角色"
    });

    const role = org.findRoleByName("worker");

    // 创建不同任务的智能体
    await org.createAgent({
      roleId: role.id,
      parentAgentId: "root",
      taskId: "task-001"
    });

    await org.createAgent({
      roleId: role.id,
      parentAgentId: "root",
      taskId: "task-002"
    });

    // 加载智能体元数据
    const agents = Array.from(org._agents.values());
    const agent1 = agents.find(a => a.taskId === "task-001");
    const agent2 = agents.find(a => a.taskId === "task-002");

    // 初始化权限管理器
    const { CrossTaskPermissionManager } = await import("../../src/platform/services/permissions/cross_task_permission_manager.js");
    permissionManager = new CrossTaskPermissionManager({
      org: org,
      rbac: null,
      audit: null
    });
  });

  test("应该成功创建跨任务权限请求", async () => {
    const agents = Array.from(org._agents.values());
    const agent1 = agents.find(a => a.taskId === "task-001");
    const agent2 = agents.find(a => a.taskId === "task-002");

    const result = await permissionManager.createPermissionRequest({
      requesterAgentId: agent1.id,
      targetAgentId: agent2.id,
      reason: "需要共享数据进行协作"
    });

    expect(result.requestId).toBeDefined();
    expect(result.status).toBe("pending");
    expect(result.requesterAgentId).toBe(agent1.id);
    expect(result.targetAgentId).toBe(agent2.id);
    expect(result.requesterTaskId).toBe("task-001");
    expect(result.targetTaskId).toBe("task-002");
  });

  test("同一任务的智能体不应创建权限请求", async () => {
    const agents = Array.from(org._agents.values());
    const agent1 = agents.find(a => a.taskId === "task-001");

    await expect(permissionManager.createPermissionRequest({
      requesterAgentId: agent1.id,
      targetAgentId: agent1.id,
      reason: "不应该成功"
    })).rejects.toThrow("同一任务的智能体无需申请权限");
  });

  test("应该成功审批权限请求", async () => {
    const agents = Array.from(org._agents.values());
    const agent1 = agents.find(a => a.taskId === "task-001");
    const agent2 = agents.find(a => a.taskId === "task-002");

    // 创建请求
    const request = await permissionManager.createPermissionRequest({
      requesterAgentId: agent1.id,
      targetAgentId: agent2.id,
      reason: "需要共享数据"
    });

    // 由目标任务智能体审批
    const result = await permissionManager.approveRequest({
      requestId: request.requestId,
      approveBy: agent2.id,
      approve: true,
      scope: "unilateral"
    });

    expect(result.success).toBe(true);
    expect(result.permissionId).toBeDefined();
    expect(result.message).toBe("权限已授予");
  });

  test("应该拒绝无权限的审批者", async () => {
    const agents = Array.from(org._agents.values());
    const agent1 = agents.find(a => a.taskId === "task-001");
    const agent2 = agents.find(a => a.taskId === "task-002");

    // 创建请求
    const request = await permissionManager.createPermissionRequest({
      requesterAgentId: agent1.id,
      targetAgentId: agent2.id,
      reason: "需要共享数据"
    });

    // 由请求者自己审批（应该失败）
    const result = await permissionManager.approveRequest({
      requestId: request.requestId,
      approveBy: agent1.id,
      approve: true
    });

    expect(result.success).toBe(false);
    expect(result.message).toBe("无审批权限");
  });

  test("应该正确检查跨任务通信权限", async () => {
    const agents = Array.from(org._agents.values());
    const agent1 = agents.find(a => a.taskId === "task-001");
    const agent2 = agents.find(a => a.taskId === "task-002");

    // 无权限时应该拒绝
    const check1 = await permissionManager.checkPermission(agent1.id, agent2.id);
    expect(check1.allowed).toBe(false);

    // 创建并审批权限
    const request = await permissionManager.createPermissionRequest({
      requesterAgentId: agent1.id,
      targetAgentId: agent2.id,
      reason: "需要共享数据"
    });

    await permissionManager.approveRequest({
      requestId: request.requestId,
      approveBy: agent2.id,
      approve: true
    });

    // 有权限时应该允许
    const check2 = await permissionManager.checkPermission(agent1.id, agent2.id);
    expect(check2.allowed).toBe(true);
    expect(check2.permissionId).toBeDefined();
  });

  test("直接父子智能体即使任务不同也无需权限", async () => {
    const role = org.findRoleByName("worker");
    const agents = Array.from(org._agents.values());
    const parent = agents.find(a => a.taskId === "task-001");
    const stranger = agents.find(a => a.taskId === "task-002");

    const child = await org.createAgent({
      roleId: role.id,
      parentAgentId: parent.id,
      taskId: "task-999"
    });

    expect((await permissionManager.checkPermission(parent.id, child.id)).allowed).toBe(true);
    expect((await permissionManager.checkPermission(child.id, parent.id)).allowed).toBe(true);
    expect((await permissionManager.checkPermission(stranger.id, child.id)).allowed).toBe(false);
  });

  test("同一任务内通信不需要权限", async () => {
    const agents = Array.from(org._agents.values());
    const agent1 = agents.find(a => a.taskId === "task-001");

    // 创建同一任务的另一个智能体
    const role = org.findRoleByName("worker");
    await org.createAgent({
      roleId: role.id,
      parentAgentId: agent1.id,
      taskId: "task-001"
    });

    const newAgents = Array.from(org._agents.values());
    const agent3 = newAgents.find(a => a.parentAgentId === agent1.id);

    const check = await permissionManager.checkPermission(agent1.id, agent3.id);
    expect(check.allowed).toBe(true);
  });

  test("应该成功撤销权限", async () => {
    const agents = Array.from(org._agents.values());
    const agent1 = agents.find(a => a.taskId === "task-001");
    const agent2 = agents.find(a => a.taskId === "task-002");

    // 创建并审批权限
    const request = await permissionManager.createPermissionRequest({
      requesterAgentId: agent1.id,
      targetAgentId: agent2.id,
      reason: "需要共享数据"
    });

    const approveResult = await permissionManager.approveRequest({
      requestId: request.requestId,
      approveBy: agent2.id,
      approve: true
    });

    // 撤销权限
    const revoked = await permissionManager.revokePermission(
      approveResult.permissionId,
      agent2.id,
      "不再需要"
    );

    expect(revoked).toBe(true);

    // 撤销后无权限
    const check = await permissionManager.checkPermission(agent1.id, agent2.id);
    expect(check.allowed).toBe(false);
  });

  test("应该正确列出权限和请求", async () => {
    const agents = Array.from(org._agents.values());
    const agent1 = agents.find(a => a.taskId === "task-001");
    const agent2 = agents.find(a => a.taskId === "task-002");

    // 创建请求
    const request = await permissionManager.createPermissionRequest({
      requesterAgentId: agent1.id,
      targetAgentId: agent2.id,
      reason: "需要共享数据"
    });

    // 列出请求者相关的权限
    const result = await permissionManager.list(agent1.id, {
      role: "requested"
    });

    expect(result.requests).toBeDefined();
    expect(result.requests.length).toBeGreaterThan(0);
    expect(result.requests[0].requestId).toBe(request.requestId);
  });

  test("应该正确持久化权限数据", async () => {
    const agents = Array.from(org._agents.values());
    const agent1 = agents.find(a => a.taskId === "task-001");
    const agent2 = agents.find(a => a.taskId === "task-002");

    // 创建并审批权限
    const request = await permissionManager.createPermissionRequest({
      requesterAgentId: agent1.id,
      targetAgentId: agent2.id,
      reason: "需要共享数据"
    });

    await permissionManager.approveRequest({
      requestId: request.requestId,
      approveBy: agent2.id,
      approve: true
    });

    // 验证数据已保存到 org
    const permissions = org.getCrossTaskPermissions();
    expect(permissions.length).toBeGreaterThan(0);

    const savedRequests = org.getCrossTaskPermissionRequests();
    expect(savedRequests.length).toBeGreaterThan(0);
    expect(savedRequests[0].status).toBe("approved");
  });
});
