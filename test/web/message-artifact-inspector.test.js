import { describe, expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { normalizeMessage } from '../../web/modern/src/services/api.ts';
import { normalizeArtifact } from '../../web/modern/src/services/artifacts.ts';
import { buildArtifactPreviewFailure } from '../../web/modern/src/pages/Artifacts.tsx';

const apiPath = 'web/modern/src/services/api.ts';
const artifactsServicePath = 'web/modern/src/services/artifacts.ts';
const messagesPagePath = 'web/modern/src/pages/Messages.tsx';
const artifactsPagePath = 'web/modern/src/pages/Artifacts.tsx';
const artifactPreviewPath = 'web/modern/src/components/artifacts/ArtifactPreview.tsx';
const taskDetailPath = 'web/modern/src/components/tasks/TaskDetailModal.tsx';

describe('M1-004 message artifact inspector web flow', () => {
  test('normalizes inspector messages with content, filters, and artifact references', () => {
    const message = normalizeMessage({
      id: 'msg-1',
      from: 'agent-a',
      to: 'root',
      taskId: 'task-1',
      type: 'agent',
      payload: { content: '已完成' },
      timestamp: '2026-07-04T02:00:00.000Z',
      artifactReferences: [
        {
          kind: 'artifact_reference',
          id: 'artifact-1',
          ref: 'artifact:artifact-1',
          name: 'result.md',
        },
      ],
    });

    expect(message).toMatchObject({
      id: 'msg-1',
      agentId: 'agent-a',
      from: 'agent-a',
      to: 'root',
      taskId: 'task-1',
      type: 'agent',
      content: '已完成',
    });
    expect(message.artifactReferences).toHaveLength(1);
    expect(message.timestamp).toBeInstanceOf(Date);
  });

  test('message normalization uses safe content previews instead of stringifying raw payloads', () => {
    const message = normalizeMessage({
      id: 'msg-raw-payload',
      from: 'agent-a',
      to: 'root',
      type: 'agent',
      payload: {
        artifact: {
          kind: 'artifact_reference',
          id: 'artifact-1',
          content: 'FULL_ARTIFACT_CONTENT',
        },
      },
      artifactReferences: [
        {
          kind: 'artifact_reference',
          id: 'artifact-1',
          ref: 'artifact:artifact-1',
          name: 'result.md',
        },
      ],
    });

    expect(message.content).toBe('');
    expect(message.contentPreview).toBe('');
    expect(JSON.stringify(message)).not.toContain('FULL_ARTIFACT_CONTENT');
  });

  test('normalizes artifact references, preview status, and metadata', () => {
    const artifact = normalizeArtifact({
      id: 'artifact-1',
      name: 'result.md',
      type: 'text/markdown',
      reference: {
        kind: 'artifact_reference',
        id: 'artifact-1',
        ref: 'artifact:artifact-1',
        name: 'result.md',
        taskId: 'task-1',
        ownerId: 'agent-a',
        version: '1.0.0',
        size: 8,
      },
      preview: {
        status: 'available',
        content: '# Result',
        encoding: 'utf8',
      },
      metadata: { messageId: 'msg-1' },
    });

    expect(artifact).toMatchObject({
      id: 'artifact-1',
      name: 'result.md',
      taskId: 'task-1',
      agentId: 'agent-a',
      size: 8,
      content: '# Result',
      preview: { status: 'available' },
    });
  });

  test('artifact preview failure keeps forbidden, missing, and conflict status on existing list items', () => {
    const existing = {
      id: 'artifact-1',
      name: 'result.md',
      type: 'text/markdown',
      category: 'document',
      thumbnail: 'doc',
      reference: {
        kind: 'artifact_reference',
        id: 'artifact-1',
        ref: 'artifact:artifact-1',
        type: 'text/markdown',
        name: 'result.md',
        version: '1.0.0',
      },
    };

    expect(
      buildArtifactPreviewFailure(
        'artifact-1',
        existing,
        {
          error: 'artifact_forbidden',
          message: '当前主体没有读取该工件的权限',
          preview: { status: 'forbidden', reason: 'read_acl_denied' },
        },
        '工件预览加载失败'
      )
    ).toMatchObject({
      id: 'artifact-1',
      name: 'result.md',
      preview: { status: 'forbidden', reason: 'read_acl_denied' },
    });

    expect(
      buildArtifactPreviewFailure(
        'artifact-1',
        existing,
        {
          error: 'artifact_version_conflict',
          preview: { status: 'conflict', reason: 'version_mismatch' },
        },
        '工件预览加载失败'
      ).preview
    ).toMatchObject({ status: 'conflict', reason: 'version_mismatch' });

    expect(
      buildArtifactPreviewFailure(
        'missing-artifact',
        undefined,
        {
          error: 'artifact_not_found',
          preview: { status: 'missing', reason: 'artifact_file_missing' },
        },
        '工件预览加载失败'
      )
    ).toMatchObject({
      id: 'missing-artifact',
      preview: { status: 'missing', reason: 'artifact_file_missing' },
    });
  });

  test('messages page uses real API filters and has no mock fallback path', async () => {
    const source = await readFile(messagesPagePath, 'utf8');

    expect(source).toContain('messagesApi.getStructured({');
    expect(source).toContain('filterTaskId.trim()');
    expect(source).toContain('filterAgentId.trim()');
    expect(source).toContain('filterType || undefined');
    expect(source).toContain('全部类型');
    expect(source).toContain('消息数据加载失败');
    expect(source).not.toContain('mockMessages');
  });

  test('artifact page and preview expose real service loading, reference metadata, and error states', async () => {
    const [page, preview, service] = await Promise.all([
      readFile(artifactsPagePath, 'utf8'),
      readFile(artifactPreviewPath, 'utf8'),
      readFile(artifactsServicePath, 'utf8'),
    ]);

    expect(page).toContain('artifactsApi.getAll()');
    expect(page).toContain('openArtifactPreview');
    expect(page).toContain('expectedVersion');
    expect(page).not.toContain("fetch('/api/artifacts')");
    expect(service).toContain('normalizeArtifact');
    expect(service).toContain('expectedVersion');
    expect(preview).toContain('无法预览该工件');
    expect(preview).toContain('工件缺失');
    expect(preview).toContain('版本冲突');
    expect(preview).toContain('Reference');
    expect(preview).toContain('Message');
  });

  test('task detail links artifact references to the artifact inspector page', async () => {
    const source = await readFile(taskDetailPath, 'utf8');

    expect(source).toContain('artifactId');
    expect(source).toContain('expectedVersion');
    expect(source).toContain('window.location.href = `/artifacts?');
  });

  test('message API exposes unified query endpoint normalization', async () => {
    const source = await readFile(apiPath, 'utf8');

    expect(source).toContain('normalizeMessage');
    expect(source).toContain('buildQuery');
    expect(source).toContain('`/messages${buildQuery(filters || {})}`');
    expect(source).toContain("view: 'structured'");
  });
});
