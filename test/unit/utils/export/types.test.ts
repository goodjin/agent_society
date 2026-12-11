/**
 * Tests for export/import types
 *
 * @module test/unit/utils/export/types.test
 */

import { describe, it, expect } from 'bun:test';
import { ExportError, ExportErrorType } from '../../../src/platform/utils/export/types.js';

describe('Export Types', () => {
  describe('ExportError', () => {
    it('should create error with type and message', () => {
      const error = new ExportError(ExportErrorType.FILE_NOT_FOUND, 'File not found');
      expect(error).toBeInstanceOf(Error);
      expect(error.type).toBe(ExportErrorType.FILE_NOT_FOUND);
      expect(error.message).toBe('File not found');
      expect(error.name).toBe('ExportError');
    });

    it('should create error with details', () => {
      const details = { path: '/test/path', code: 'ENOENT' };
      const error = new ExportError(ExportErrorType.FILE_NOT_FOUND, 'File not found', details);
      expect(error.details).toEqual(details);
    });

    it('should support all error types', () => {
      const types = [
        ExportErrorType.FILE_NOT_FOUND,
        ExportErrorType.PERMISSION_DENIED,
        ExportErrorType.DISK_FULL,
        ExportErrorType.DATA_CORRUPTED,
        ExportErrorType.INVALID_FORMAT,
        ExportErrorType.VERSION_MISMATCH,
        ExportErrorType.CHECKSUM_MISMATCH,
        ExportErrorType.UNKNOWN,
      ];

      types.forEach(type => {
        const error = new ExportError(type, 'Test error');
        expect(error.type).toBe(type);
      });
    });
  });
});
