import { describe, expect, test } from 'bun:test';
import path from 'node:path';
import { rm } from 'node:fs/promises';
import { createArtifactManager } from '../../src/platform/services/artifact/artifact_manager.js';
import { PermissionAction } from '../../src/platform/services/artifact/access_control.js';

describe('GAP-008 artifact reference acceptance', () => {
  test('artifact references carry metadata without full content and can be resolved by an authorized receiver', async () => {
    const tempDir = path.resolve(
      process.cwd(),
      `test/.tmp/prd_artifact_reference_${Date.now()}_${Math.random().toString(36).slice(2)}`
    );
    const manager = createArtifactManager({
      artifactsDir: tempDir,
      versionsDir: path.join(tempDir, 'versions'),
    });

    try {
      await manager.initialize();
      const content = 'large report content should remain in artifact storage';
      const artifactId = await manager.createArtifact({
        name: 'handoff-report.txt',
        type: 'text/plain',
        content,
        meta: { ownerId: 'writer-agent', taskId: 'task-008' },
      });
      await manager.setPermissions(artifactId, {
        permissions: [
          {
            principal: 'reviewer-agent',
            actions: [PermissionAction.READ],
          },
        ],
      });

      const messagePayload = await manager.serializeArtifactReferenceForMessage(artifactId);

      expect(messagePayload?.type).toBe('artifact_reference');
      expect(messagePayload?.artifactRef.kind).toBe('artifact_reference');
      expect(messagePayload?.artifactRef.ref).toBe(`artifact:${artifactId}`);
      expect(messagePayload?.artifactRef.content).toBeUndefined();
      expect(JSON.stringify(messagePayload)).not.toContain(content);
      expect(messagePayload?.artifactRef.contentType).toBe('text/plain');
      expect(messagePayload?.artifactRef.size).toBe(Buffer.byteLength(content));
      expect(messagePayload?.artifactRef.ownerId).toBe('writer-agent');
      expect(messagePayload?.artifactRef.taskId).toBe('task-008');

      const resolved = await manager.resolveArtifactReference(messagePayload!.artifactRef, {
        principalId: 'reviewer-agent',
      });
      expect(resolved.content).toBe(content);
    } finally {
      await manager.close();
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  test('artifact references reject missing, unauthorized, and version-conflict reads with explicit errors', async () => {
    const tempDir = path.resolve(
      process.cwd(),
      `test/.tmp/prd_artifact_reference_failures_${Date.now()}_${Math.random().toString(36).slice(2)}`
    );
    const manager = createArtifactManager({
      artifactsDir: tempDir,
      versionsDir: path.join(tempDir, 'versions'),
    });

    try {
      await manager.initialize();
      expect(await manager.getArtifactReference('artifact:missing')).toBeNull();
      await expect(
        manager.resolveArtifactReference('artifact:missing', {
          principalId: 'unauthorized-agent',
        })
      ).resolves.toBeNull();

      const artifactId = await manager.createArtifact({
        name: 'private.json',
        type: 'application/json',
        content: { secret: true },
      });
      const messagePayload = await manager.serializeArtifactReferenceForMessage(artifactId);

      await expect(
        manager.resolveArtifactReference(messagePayload!.artifactRef, {
          principalId: 'unauthorized-agent',
        })
      ).rejects.toThrow('访问被拒绝');

      await expect(
        manager.resolveArtifactReference(
          { ...messagePayload!.artifactRef, version: '2.0.0' },
          { principalId: 'system' }
        )
      ).rejects.toThrow('artifact_version_conflict');
    } finally {
      await manager.close();
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});
