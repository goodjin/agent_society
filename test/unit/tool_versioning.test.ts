// @ts-nocheck
/**
 * 工具版本管理单元测试
 */

import { describe, it, expect, beforeEach } from 'bun:test';
import {
  parseVersion,
  compareVersions,
  VersionComparison,
  stringifyVersion,
  isPreRelease,
  VersionRange,
  ToolVersioning,
  VersionConflictType
} from '../../src/platform/versioning/tool_versioning';

describe('ToolVersioning', () => {
  describe('parseVersion', () => {
    it('should parse simple version', () => {
      const version = parseVersion('1.2.3');
      expect(version).toEqual({
        major: 1,
        minor: 2,
        patch: 3
      });
    });

    it('should parse version with pre-release', () => {
      const version = parseVersion('1.2.3-alpha.1');
      expect(version).toEqual({
        major: 1,
        minor: 2,
        patch: 3,
        preRelease: 'alpha.1'
      });
    });

    it('should parse version with build metadata', () => {
      const version = parseVersion('1.2.3+001');
      expect(version).toEqual({
        major: 1,
        minor: 2,
        patch: 3,
        build: '001'
      });
    });

    it('should parse complete version', () => {
      const version = parseVersion('1.2.3-alpha.1+001');
      expect(version).toEqual({
        major: 1,
        minor: 2,
        patch: 3,
        preRelease: 'alpha.1',
        build: '001'
      });
    });

    it('should throw on invalid version', () => {
      expect(() => parseVersion('invalid')).toThrow();
    });
  });

  describe('compareVersions', () => {
    it('should compare major versions', () => {
      const v1 = parseVersion('2.0.0');
      const v2 = parseVersion('1.0.0');
      expect(compareVersions(v1, v2)).toBe(VersionComparison.GREATER);
      expect(compareVersions(v2, v1)).toBe(VersionComparison.LESS);
    });

    it('should compare minor versions', () => {
      const v1 = parseVersion('1.2.0');
      const v2 = parseVersion('1.1.0');
      expect(compareVersions(v1, v2)).toBe(VersionComparison.GREATER);
    });

    it('should compare patch versions', () => {
      const v1 = parseVersion('1.1.2');
      const v2 = parseVersion('1.1.1');
      expect(compareVersions(v1, v2)).toBe(VersionComparison.GREATER);
    });

    it('should consider pre-release versions as lower', () => {
      const v1 = parseVersion('1.0.0');
      const v2 = parseVersion('1.0.0-alpha');
      expect(compareVersions(v1, v2)).toBe(VersionComparison.GREATER);
    });

    it('should compare equal versions', () => {
      const v1 = parseVersion('1.2.3');
      const v2 = parseVersion('1.2.3');
      expect(compareVersions(v1, v2)).toBe(VersionComparison.EQUAL);
    });

    it('should compare pre-release versions', () => {
      const v1 = parseVersion('1.0.0-alpha.1');
      const v2 = parseVersion('1.0.0-alpha.2');
      expect(compareVersions(v1, v2)).toBe(VersionComparison.LESS);
    });

    it('should consider no pre-release as higher than pre-release', () => {
      const v1 = parseVersion('1.0.0');
      const v2 = parseVersion('1.0.0-beta');
      expect(compareVersions(v1, v2)).toBe(VersionComparison.GREATER);
    });
  });

  describe('stringifyVersion', () => {
    it('should stringify simple version', () => {
      const version: any = { major: 1, minor: 2, patch: 3 };
      expect(stringifyVersion(version)).toBe('1.2.3');
    });

    it('should stringify version with pre-release', () => {
      const version: any = { major: 1, minor: 2, patch: 3, preRelease: 'alpha.1' };
      expect(stringifyVersion(version)).toBe('1.2.3-alpha.1');
    });

    it('should stringify version with build', () => {
      const version: any = { major: 1, minor: 2, patch: 3, build: '001' };
      expect(stringifyVersion(version)).toBe('1.2.3+001');
    });

    it('should stringify complete version', () => {
      const version: any = {
        major: 1,
        minor: 2,
        patch: 3,
        preRelease: 'alpha.1',
        build: '001'
      };
      expect(stringifyVersion(version)).toBe('1.2.3-alpha.1+001');
    });
  });

  describe('isPreRelease', () => {
    it('should return true for pre-release versions', () => {
      const version = parseVersion('1.0.0-alpha');
      expect(isPreRelease(version)).toBe(true);
    });

    it('should return false for stable versions', () => {
      const version = parseVersion('1.0.0');
      expect(isPreRelease(version)).toBe(false);
    });
  });

  describe('beforeEach', () => {
    it('should define beforeEach', () => {
      expect(beforeEach).toBeDefined();
    });
  });

  describe('VersionRange', () => {
    describe('exact version matching', () => {
      it('should match exact version', () => {
        const range = new VersionRange('1.2.3');
        const version = parseVersion('1.2.3');
        expect(range.matches(version)).toBe(true);
      });

      it('should not match different version', () => {
        const range = new VersionRange('1.2.3');
        const version = parseVersion('1.2.4');
        expect(range.matches(version)).toBe(false);
      });
    });

    describe('caret range (^)', () => {
      it('should match compatible versions', () => {
        const range = new VersionRange('^1.2.3');
        expect(range.matches(parseVersion('1.2.3'))).toBe(true);
        expect(range.matches(parseVersion('1.2.4'))).toBe(true);
        expect(range.matches(parseVersion('1.3.0'))).toBe(true);
      });

      it('should not match incompatible major version', () => {
        const range = new VersionRange('^1.2.3');
        expect(range.matches(parseVersion('2.0.0'))).toBe(false);
      });
    });

    describe('tilde range (~)', () => {
      it('should match patch versions', () => {
        const range = new VersionRange('~1.2.3');
        expect(range.matches(parseVersion('1.2.3'))).toBe(true);
        expect(range.matches(parseVersion('1.2.4'))).toBe(true);
      });

      it('should not match different minor version', () => {
        const range = new VersionRange('~1.2.3');
        expect(range.matches(parseVersion('1.3.0'))).toBe(false);
      });
    });
  });

  describe('ToolVersioning', () => {
    let versioning: ToolVersioning;

    beforeEach(() => {
      versioning = new ToolVersioning();
    });

    describe('registerVersion', () => {
      it('should register tool version', () => {
        const version = parseVersion('1.0.0');
        const result = versioning.registerVersion('test_tool', version);
        expect(result).toBe(true);
      });

      it('should reject duplicate version in strict mode', () => {
        versioning = new ToolVersioning({ strict: true });
        const version = parseVersion('1.0.0');

        versioning.registerVersion('test_tool', version);
        expect(() => {
          versioning.registerVersion('test_tool', version);
        }).toThrow();
      });

      it('should reject duplicate version in non-strict mode', () => {
        const version = parseVersion('1.0.0');

        versioning.registerVersion('test_tool', version);
        const result = versioning.registerVersion('test_tool', version);
        expect(result).toBe(false);
      });
    });

    describe('getVersions', () => {
      it('should return empty array for non-existent tool', () => {
        const versions = versioning.getVersions('non_existent');
        expect(versions).toEqual([]);
      });

      it('should return all versions sorted descending', () => {
        const v1 = parseVersion('1.0.0');
        const v2 = parseVersion('2.0.0');
        const v3 = parseVersion('1.5.0');

        versioning.registerVersion('test_tool', v1);
        versioning.registerVersion('test_tool', v2);
        versioning.registerVersion('test_tool', v3);

        const versions = versioning.getVersions('test_tool');
        expect(versions.map(v => stringifyVersion(v))).toEqual(['2.0.0', '1.5.0', '1.0.0']);
      });
    });

    describe('selectVersion', () => {
      beforeEach(() => {
        versioning.registerVersion('test_tool', parseVersion('1.0.0'));
        versioning.registerVersion('test_tool', parseVersion('2.0.0'));
        versioning.registerVersion('test_tool', parseVersion('1.5.0'));
        versioning.registerVersion('test_tool', parseVersion('2.0.0-beta'));
      });

      it('should select latest version', () => {
        const version = versioning.selectVersion('test_tool', 'latest');
        expect(stringifyVersion(version!)).toBe('2.0.0');
      });

      it('should select stable version', () => {
        const version = versioning.selectVersion('test_tool', 'stable');
        expect(stringifyVersion(version!)).toBe('2.0.0');
      });

      it('should select exact version', () => {
        const version = versioning.selectVersion('test_tool', '1.5.0');
        expect(stringifyVersion(version!)).toBe('1.5.0');
      });

      it('should return null for non-existent version', () => {
        const version = versioning.selectVersion('test_tool', '3.0.0');
        expect(version).toBeNull();
      });

      it('should return null for non-existent tool', () => {
        const version = versioning.selectVersion('non_existent', 'latest');
        expect(version).toBeNull();
      });
    });

    describe('getLatestVersion', () => {
      it('should return latest version', () => {
        versioning.registerVersion('test_tool', parseVersion('1.0.0'));
        versioning.registerVersion('test_tool', parseVersion('2.0.0'));

        const version = versioning.getLatestVersion('test_tool');
        expect(stringifyVersion(version!)).toBe('2.0.0');
      });

      it('should return null for non-existent tool', () => {
        const version = versioning.getLatestVersion('non_existent');
        expect(version).toBeNull();
      });
    });

    describe('getStableVersion', () => {
      it('should return latest stable version', () => {
        versioning.registerVersion('test_tool', parseVersion('1.0.0'));
        versioning.registerVersion('test_tool', parseVersion('2.0.0-beta'));
        versioning.registerVersion('test_tool', parseVersion('1.5.0'));

        const version = versioning.getStableVersion('test_tool');
        expect(stringifyVersion(version!)).toBe('1.5.0');
      });

      it('should return latest version if no stable version', () => {
        versioning.registerVersion('test_tool', parseVersion('1.0.0-alpha'));
        versioning.registerVersion('test_tool', parseVersion('2.0.0-beta'));

        const version = versioning.getStableVersion('test_tool');
        expect(stringifyVersion(version!)).toBe('2.0.0-beta');
      });
    });

    describe('hasTool', () => {
      it('should return true for existing tool', () => {
        versioning.registerVersion('test_tool', parseVersion('1.0.0'));
        expect(versioning.hasTool('test_tool')).toBe(true);
      });

      it('should return false for non-existent tool', () => {
        expect(versioning.hasTool('non_existent')).toBe(false);
      });
    });

    describe('detectConflicts', () => {
      it('should detect duplicate version', () => {
        const version = parseVersion('1.0.0');
        versioning.registerVersion('test_tool', version);

        const conflicts = versioning.detectConflicts('test_tool', version);
        expect(conflicts).toHaveLength(1);
        expect(conflicts[0].type).toBe(VersionConflictType.DUPLICATE_VERSION);
      });

      it('should return empty array when no conflicts', () => {
        const version = parseVersion('1.0.0');
        const conflicts = versioning.detectConflicts('test_tool', version);
        expect(conflicts).toHaveLength(0);
      });
    });

    describe('getStats', () => {
      it('should return stats', () => {
        versioning.registerVersion('tool1', parseVersion('1.0.0'));
        versioning.registerVersion('tool1', parseVersion('2.0.0'));
        versioning.registerVersion('tool2', parseVersion('1.0.0'));

        const stats = versioning.getStats();
        expect(stats.toolCount).toBe(2);
        expect(stats.totalVersions).toBe(3);
      });

      it('should return empty stats', () => {
        const stats = versioning.getStats();
        expect(stats.toolCount).toBe(0);
        expect(stats.totalVersions).toBe(0);
      });
    });

    describe('clear', () => {
      it('should clear all versions', () => {
        versioning.registerVersion('test_tool', parseVersion('1.0.0'));
        versioning.clear();

        expect(versioning.hasTool('test_tool')).toBe(false);
        const stats = versioning.getStats();
        expect(stats.toolCount).toBe(0);
      });
    });
  });
});
