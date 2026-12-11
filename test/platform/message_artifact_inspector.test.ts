import { describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { HTTPServer } from '../../src/platform/services/http/http_server.ts';
import { ArtifactStore } from '../../src/platform/services/artifact/artifact_store.ts';

function createReq(url: string) {
  return {
    url,
    headers: { host: 'localhost:3000' },
  } as any;
}

function createRes() {
  let statusCode = 0;
  let payload = '';
  return {
    setHeader() {},
    writeHead(code: number) {
      statusCode = code;
    },
    end(chunk: string) {
      payload = chunk;
    },
    json() {
      return JSON.parse(payload);
    },
    get statusCode() {
      return statusCode;
    },
  } as any;
}

describe('M1-004 message artifact inspector API', () => {
  test('GET /api/messages filters real stored messages by task, agent, and type', async () => {
    const server = new HTTPServer();
    await (server as any)._storeMessage({
      id: 'msg-user-1',
      from: 'user',
      to: 'root',
      taskId: 'task-1',
      payload: { text: '请分析这个任务' },
      createdAt: '2026-07-04T02:00:00.000Z',
    });
    await (server as any)._storeMessage({
      id: 'msg-agent-1',
      from: 'agent-a',
      to: 'root',
      taskId: 'task-1',
      payload: {
        content: '已生成结果',
        artifact: {
          kind: 'artifact_reference',
          id: 'artifact-1',
          ref: 'artifact:artifact-1',
          name: 'result.md',
          version: '1.0.0',
        },
      },
      createdAt: '2026-07-04T02:01:00.000Z',
    });
    await (server as any)._storeMessage({
      id: 'msg-agent-2',
      from: 'agent-b',
      to: 'root',
      taskId: 'task-2',
      payload: { content: '其他任务' },
      createdAt: '2026-07-04T02:02:00.000Z',
    });

    const res = createRes();
    await (server as any)._handleGetMessageInspector(
      createReq('/api/messages?taskId=task-1&agentId=agent-a&type=agent'),
      res
    );

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      total: 1,
      filters: { taskId: 'task-1', agentId: 'agent-a', type: 'agent' },
      messages: [
        {
          id: 'msg-agent-1',
          agentId: 'agent-a',
          taskId: 'task-1',
          type: 'agent',
          artifactReferences: [{ id: 'artifact-1', ref: 'artifact:artifact-1' }],
        },
      ],
    });
  });

  test('GET /api/messages redacts artifact payload bodies and does not stringify full payloads', async () => {
    const server = new HTTPServer();
    await (server as any)._storeMessage({
      id: 'msg-leaky-artifact',
      from: 'agent-a',
      to: 'root',
      taskId: 'task-1',
      payload: {
        artifact: {
          kind: 'artifact_reference',
          id: 'artifact-1',
          ref: 'artifact:artifact-1',
          name: 'result.md',
          content: 'FULL_ARTIFACT_CONTENT',
          blob: 'BLOB_CONTENT',
          base64: 'BASE64_CONTENT',
        },
        data: { raw: 'RAW_CONTENT' },
        metadata: { safe: 'summary' },
      },
      createdAt: '2026-07-04T02:03:00.000Z',
    });

    const res = createRes();
    await (server as any)._handleGetMessageInspector(
      createReq('/api/messages?taskId=task-1&agentId=agent-a&type=agent'),
      res
    );

    expect(res.statusCode).toBe(200);
    const body = res.json();
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain('FULL_ARTIFACT_CONTENT');
    expect(serialized).not.toContain('BLOB_CONTENT');
    expect(serialized).not.toContain('BASE64_CONTENT');
    expect(serialized).not.toContain('RAW_CONTENT');
    expect(body.messages[0]).toMatchObject({
      id: 'msg-leaky-artifact',
      content: '',
      contentPreview: '',
      payload: {
        artifact: {
          kind: 'artifact_reference',
          id: 'artifact-1',
          content: '[redacted]',
          blob: '[redacted]',
          base64: '[redacted]',
        },
        data: '[redacted]',
        metadata: { safe: 'summary' },
      },
      artifactReferences: [{ id: 'artifact-1', ref: 'artifact:artifact-1' }],
    });
  });

  test('artifact detail returns preview, reference metadata, forbidden, missing, and version conflict states', async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'agent-society-m1-004-'));
    try {
      const artifactsDir = path.join(tempDir, 'artifacts');
      const store = new ArtifactStore({ artifactsDir });
      const artifactId = await store.putArtifact({
        name: 'result.md',
        type: 'text/markdown',
        content: '# Result',
        messageId: 'msg-agent-1',
        meta: {
          taskId: 'task-1',
          agentId: 'agent-a',
          acl: { read: ['agent-a'], write: [], delete: [] },
        },
      });

      const server = new HTTPServer({ artifactsDir });
      const okRes = createRes();
      (server as any)._handleGetArtifact(
        artifactId,
        okRes,
        createReq(`/api/artifacts/${artifactId}?principalId=agent-a&expectedVersion=1.0.0`)
      );

      expect(okRes.statusCode).toBe(200);
      expect(okRes.json()).toMatchObject({
        id: artifactId,
        content: '# Result',
        reference: {
          id: artifactId,
          ref: `artifact:${artifactId}`,
          taskId: 'task-1',
          ownerId: 'agent-a',
          metadata: { messageId: 'msg-agent-1' },
        },
        preview: { status: 'available', encoding: 'utf8' },
      });

      const forbiddenRes = createRes();
      (server as any)._handleGetArtifact(
        artifactId,
        forbiddenRes,
        createReq(`/api/artifacts/${artifactId}?principalId=user`)
      );
      expect(forbiddenRes.statusCode).toBe(403);
      expect(forbiddenRes.json()).toMatchObject({
        error: 'artifact_forbidden',
        preview: { status: 'forbidden' },
      });

      const conflictRes = createRes();
      (server as any)._handleGetArtifact(
        artifactId,
        conflictRes,
        createReq(`/api/artifacts/${artifactId}?principalId=agent-a&expectedVersion=0.9.0`)
      );
      expect(conflictRes.statusCode).toBe(409);
      expect(conflictRes.json()).toMatchObject({
        error: 'artifact_version_conflict',
        expectedVersion: '0.9.0',
        actualVersion: '1.0.0',
        preview: { status: 'conflict' },
      });

      const missingRes = createRes();
      (server as any)._handleGetArtifact(
        'missing-artifact',
        missingRes,
        createReq('/api/artifacts/missing-artifact')
      );
      expect(missingRes.statusCode).toBe(404);
      expect(missingRes.json()).toMatchObject({
        error: 'artifact_not_found',
        preview: { status: 'missing' },
      });
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});
