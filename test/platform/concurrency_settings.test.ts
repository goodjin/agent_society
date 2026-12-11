import { describe, expect, test } from 'vitest';
import {
  DEFAULT_MAX_ACTIVE_CHILDREN_PER_AGENT,
  normalizeConcurrencySettings,
  resolveMaxActiveChildrenPerAgent,
  validateMaxActiveChildrenPerAgent,
} from '../../src/platform/runtime/concurrency_settings.js';

describe('concurrency settings', () => {
  test('defaults to 5 active children per parent', () => {
    expect(DEFAULT_MAX_ACTIVE_CHILDREN_PER_AGENT).toBe(5);
    expect(normalizeConcurrencySettings(undefined)).toEqual({ maxActiveChildrenPerAgent: 5 });
    expect(normalizeConcurrencySettings({})).toEqual({ maxActiveChildrenPerAgent: 5 });
    expect(resolveMaxActiveChildrenPerAgent({})).toBe(5);
    expect(resolveMaxActiveChildrenPerAgent(null)).toBe(5);
  });

  test('keeps a valid configured value', () => {
    expect(normalizeConcurrencySettings({ maxActiveChildrenPerAgent: 3 })).toEqual({
      maxActiveChildrenPerAgent: 3,
    });
    expect(resolveMaxActiveChildrenPerAgent({ concurrency: { maxActiveChildrenPerAgent: 8 } })).toBe(8);
  });

  test('falls back to the default for invalid values', () => {
    for (const bad of [0, -1, 1.5, 101, 'abc', null, true]) {
      expect(normalizeConcurrencySettings({ maxActiveChildrenPerAgent: bad })).toEqual({
        maxActiveChildrenPerAgent: 5,
      });
    }
  });

  test('validate accepts integers in range (including numeric strings) and rejects the rest', () => {
    expect(validateMaxActiveChildrenPerAgent(1)).toBe(1);
    expect(validateMaxActiveChildrenPerAgent(100)).toBe(100);
    expect(validateMaxActiveChildrenPerAgent('7')).toBe(7);
    for (const bad of [0, 101, 2.5, '', 'x', undefined, null]) {
      expect(() => validateMaxActiveChildrenPerAgent(bad)).toThrow(
        /invalid_max_active_children_per_agent/
      );
    }
  });
});
