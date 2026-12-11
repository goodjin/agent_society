/**
 * Manual test for export functionality
 *
 * Run with: bun run test/manual/export.test.ts
 */

import { exportData, restoreData } from '../../src/platform/utils/export/index.js';
import { promises as fs } from 'fs';
import * as path from 'path';

async function testExport() {
  console.log('=== Testing Export Functionality ===\n');

  // Test 1: Basic export
  console.log('Test 1: Basic export to directory');
  const result1 = await exportData({
    output: './test-export-basic',
    format: 'directory',
    includeConversations: false,
    includeWorkspaces: false,
    includeArtifacts: false,
  });

  console.log('Success:', result1.success);
  console.log('Archive path:', result1.archivePath);
  console.log('Duration:', result1.duration, 'ms');
  console.log('Metadata:', JSON.stringify(result1.metadata, null, 2));

  if (result1.success) {
    console.log('\n✓ Test 1 passed\n');

    // Check metadata file exists
    const metadataPath = path.join(result1.archivePath, 'metadata.json');
    const exists = await fs.access(metadataPath).then(() => true).catch(() => false);
    console.log('Metadata file exists:', exists);

    // Cleanup
    await fs.rm(result1.archivePath, { recursive: true, force: true });
  } else {
    console.log('\n✗ Test 1 failed:', result1.error);
  }

  // Test 2: Export with tar.gz
  console.log('\nTest 2: Export to tar.gz');
  const result2 = await exportData({
    output: './test-export-compressed',
    format: 'tar.gz',
    includeConversations: false,
    includeWorkspaces: false,
    includeArtifacts: false,
  });

  console.log('Success:', result2.success);
  console.log('Archive path:', result2.archivePath);
  console.log('Duration:', result2.duration, 'ms');

  if (result2.success) {
    console.log('\n✓ Test 2 passed\n');

    // Check archive exists
    const exists = await fs.access(result2.archivePath).then(() => true).catch(() => false);
    console.log('Archive file exists:', exists);

    // Get file size
    const stats = await fs.stat(result2.archivePath);
    console.log('Archive size:', stats.size, 'bytes');

    // Test 3: Preview the export
    console.log('\nTest 3: Preview export');
    const result3 = await restoreData({
      input: result2.archivePath,
      preview: true,
    });

    console.log('Preview success:', result3.success);
    if (result3.success) {
      console.log('\n✓ Test 3 passed\n');
    }

    // Cleanup
    await fs.rm(result2.archivePath, { force: true });
  } else {
    console.log('\n✗ Test 2 failed:', result2.error);
  }

  console.log('\n=== All Tests Complete ===');
}

// Run tests
testExport().catch(console.error);
