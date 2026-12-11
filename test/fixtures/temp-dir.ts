/**
 * Test fixture for temporary directory management
 *
 * @module test/fixtures/temp-dir
 */

import { promises as fs } from 'fs';
import * as path from 'path';
import { tmpdir } from 'os';

export const tempDir = {
  async create(): Promise<string> {
    const tempPath = path.join(tmpdir(), `test-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    await fs.mkdir(tempPath, { recursive: true });
    return tempPath;
  },

  async cleanup(tempPath: string): Promise<void> {
    try {
      await fs.rm(tempPath, { recursive: true, force: true });
    } catch (error) {
      // Ignore cleanup errors
    }
  },
};
