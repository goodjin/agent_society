/**
 * Immutable data structure type definitions
 */

import type { Role } from '../../types/agent.js';

/**
 * Immutable role interface - all properties are readonly
 */
export interface ImmutableRole {
  readonly id: string;
  readonly name: string;
  readonly roleType: Role['roleType'];
  readonly rolePrompt: string;
  readonly createdBy: string | null;
  readonly createdAt: string;
  readonly updatedAt: string | undefined;
  readonly status: 'active' | 'deleted';
  readonly llmServiceId: string | null;
  readonly toolGroups: string[] | null;
  readonly deletedAt: string | undefined;
  readonly deletedBy: string | undefined;
  readonly deleteReason: string | null;
}

/**
 * Immutable agent metadata interface
 */
export interface ImmutableAgentMetadata {
  readonly id: string;
  readonly roleId: string;
  readonly parentAgentId: string;
  readonly taskId: string | null;
  readonly createdAt: string;
  readonly lastActiveAt: string;
  readonly terminatedAt: string | undefined;
  readonly status: 'active' | 'terminated';
}

/**
 * Immutable contact entry interface
 */
export interface ImmutableContactEntry {
  readonly id: string;
  readonly role: string | undefined;
  readonly source: string;
  readonly addedAt: string | undefined;
  readonly description: string | undefined;
  readonly interfaceSpec: Record<string, unknown> | undefined;
  readonly introducedBy: string | undefined;
}

/**
 * Immutable context interface
 */
export interface ImmutableContext {
  readonly id: string;
  readonly name: string;
  readonly data: Readonly<Record<string, unknown>>;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly status: 'active' | 'archived' | 'deleted';
  readonly parentId: string | null | undefined;
  readonly metadata: Readonly<Record<string, unknown>> | undefined;
}

/**
 * Immutable task brief interface
 */
export interface ImmutableTaskBrief {
  readonly taskId: string;
  readonly objective: string;
  readonly context: string | undefined;
  readonly constraints: ReadonlyArray<string> | undefined;
  readonly deliverables: ReadonlyArray<string> | undefined;
}

/**
 * Deep readonly type helper - makes all nested properties readonly
 */
export type DeepReadonly<T> = {
  readonly [P in keyof T]: T[P] extends object ? DeepReadonly<T[P]> : T[P];
};

/**
 * Immutable update result type
 */
export interface ImmutableUpdateResult<T> {
  readonly previous: T;
  readonly current: T;
  readonly changes: ReadonlyArray<{
    readonly path: string;
    readonly oldValue: unknown;
    readonly newValue: unknown;
  }>;
}
