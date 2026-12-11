// @ts-nocheck
/**
 * 工件管理模块
 *
 * 提供完整的工件管理功能，包括：
 * - 版本控制：版本历史追踪、版本回滚、依赖管理
 * - 存储优化：增量存储和去重
 * - 语义化版本查询
 * - 访问控制：基于权限的访问控制（ACL）、审计日志、数据加密
 * - 统一管理器：ArtifactManager 集成所有功能
 */

// 统一管理器
export { ArtifactManager } from "./artifact_manager.js";

// 版本控制
export { ArtifactVersionControl } from "./version_control.ts";
export { DependencyGraph } from "./dependency_graph.ts";
export { DeltaStorage } from "./delta_storage.ts";
export { VersionQuery, SemverRange } from "./version_query.ts";

// 访问控制
export { ArtifactAccessControl, createArtifactAccessControl, PermissionAction } from "./access_control.ts";

export type {
  ArtifactVersion,
  SemanticVersion,
  Dependency,
  VersionMetadata,
  VersionIndex
} from "./version_control.ts";

export type {
  CreateArtifactInput,
  UpdateArtifactInput,
  ArtifactFilter,
  ArtifactListResponse,
  ArtifactQueryOptions,
  CreateVersionInput,
  RollbackOptions,
  PermissionsInput,
  DependencyInput
} from "./artifact_manager.js";

export type {
  DependencyTreeNode,
  DependencyTree,
  ConflictResolution
} from "./dependency_graph.ts";

export type {
  Delta,
  DiffOperation,
  RefCount
} from "./delta_storage.ts";

export type {
  PermissionCondition,
  AccessContext,
  Permission,
  AccessControlList,
  AccessRequest,
  AccessResult,
  AuditLogEntry,
  AuditQueryOptions,
  AuditReport,
  EncryptionMetadata
} from "./access_control.ts";
