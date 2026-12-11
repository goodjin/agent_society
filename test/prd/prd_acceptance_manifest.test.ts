import { describe, expect, test } from 'bun:test';
import {
  formalPrdAcIds,
  formalPrdFrIds,
  prdAcceptanceManifest,
  type PrdAcceptanceStatus,
} from './prd_acceptance_manifest';

const allowedStatuses = new Set<PrdAcceptanceStatus>(['pass', 'fail', 'pending', 'todo']);

describe('PRD acceptance manifest', () => {
  test('covers every formal FR from FR-001 to FR-011 exactly once', () => {
    const manifestFrIds = prdAcceptanceManifest.functionalRequirements.map((item) => item.id);

    expect(manifestFrIds).toEqual([...formalPrdFrIds]);
    expect(new Set(manifestFrIds).size).toBe(formalPrdFrIds.length);
  });

  test('covers the 21 formal PRD AC items exactly once', () => {
    const manifestAcIds = prdAcceptanceManifest.acceptanceCriteria.map((item) => item.id);

    expect(manifestAcIds).toEqual([...formalPrdAcIds]);
    expect(new Set(manifestAcIds).size).toBe(formalPrdAcIds.length);
    expect(manifestAcIds).toHaveLength(21);
  });

  test('does not include the non-PRD AC-010-02 item', () => {
    const allIds = [
      ...prdAcceptanceManifest.functionalRequirements.map((item) => item.id),
      ...prdAcceptanceManifest.functionalRequirements.flatMap((item) => item.acIds),
      ...prdAcceptanceManifest.acceptanceCriteria.map((item) => item.id),
    ];

    expect(allIds).not.toContain('AC-010-02');
  });

  test('uses only legal statuses and records pending/todo gaps explicitly', () => {
    const allItems = [
      ...prdAcceptanceManifest.functionalRequirements,
      ...prdAcceptanceManifest.acceptanceCriteria,
    ];

    for (const item of allItems) {
      expect(allowedStatuses.has(item.status)).toBe(true);
      expect(item.title.length).toBeGreaterThan(0);
      expect(item.evidence.length).toBeGreaterThan(0);

      if (item.status === 'pending' || item.status === 'todo') {
        expect(item.gap.length).toBeGreaterThan(0);
      }
    }
  });

  test('keeps FR to AC mapping aligned with the formal AC list', () => {
    const mappedAcIds = prdAcceptanceManifest.functionalRequirements.flatMap((item) => item.acIds);

    expect(mappedAcIds).toEqual([...formalPrdAcIds]);
  });
});
