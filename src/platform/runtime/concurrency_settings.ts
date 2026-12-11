/**
 * 子智能体并发设置。
 *
 * 限制同一个上级智能体同时处于"处理中"的子智能体数量，超出的子智能体消息
 * 留在消息总线队列里，等兄弟智能体完成当前处理后再被调度。
 */

export const DEFAULT_MAX_ACTIVE_CHILDREN_PER_AGENT = 5;
export const MIN_MAX_ACTIVE_CHILDREN_PER_AGENT = 1;
export const MAX_MAX_ACTIVE_CHILDREN_PER_AGENT = 100;

export interface ConcurrencySettings {
  /** 同一个上级智能体同时工作的子智能体上限。 */
  maxActiveChildrenPerAgent: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * 校验单个上限值：必须是 1..100 的整数。
 * @throws {Error} invalid_max_active_children_per_agent
 */
export function validateMaxActiveChildrenPerAgent(value: unknown): number {
  const numeric = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (
    typeof numeric !== 'number'
    || !Number.isInteger(numeric)
    || numeric < MIN_MAX_ACTIVE_CHILDREN_PER_AGENT
    || numeric > MAX_MAX_ACTIVE_CHILDREN_PER_AGENT
  ) {
    throw new Error(
      `invalid_max_active_children_per_agent: must be an integer between ${MIN_MAX_ACTIVE_CHILDREN_PER_AGENT} and ${MAX_MAX_ACTIVE_CHILDREN_PER_AGENT}`
    );
  }
  return numeric;
}

/**
 * 归一化配置文件中的并发设置；缺失或非法值回退到默认值。
 */
export function normalizeConcurrencySettings(value: unknown): ConcurrencySettings {
  const raw = isRecord(value) ? value.maxActiveChildrenPerAgent : undefined;
  let maxActiveChildrenPerAgent = DEFAULT_MAX_ACTIVE_CHILDREN_PER_AGENT;
  try {
    maxActiveChildrenPerAgent = validateMaxActiveChildrenPerAgent(raw);
  } catch {
    maxActiveChildrenPerAgent = DEFAULT_MAX_ACTIVE_CHILDREN_PER_AGENT;
  }
  return { maxActiveChildrenPerAgent };
}

/**
 * 从运行时配置读取上限；未配置时使用默认值。
 */
export function resolveMaxActiveChildrenPerAgent(config: unknown): number {
  const concurrency = isRecord(config) ? config.concurrency : undefined;
  return normalizeConcurrencySettings(concurrency).maxActiveChildrenPerAgent;
}
