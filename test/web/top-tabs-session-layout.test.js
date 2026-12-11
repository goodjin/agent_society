import { describe, expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';

const layoutPath = 'web/modern/src/components/layout/Layout.tsx';
const workspacePath = 'web/modern/src/pages/Workspace.tsx';

describe('top tabs session layout', () => {
  test('layout uses top tabs instead of the previous sidebar shell', async () => {
    const source = await readFile(layoutPath, 'utf8');

    expect(source).toContain("name: '会话', href: '/'");
    expect(source).toContain('overflow-x-auto');
    expect(source).toContain('sticky top-0');
    expect(source).not.toContain('<aside');
    expect(source).not.toContain('sidebarOpen');
    expect(source).not.toContain('ml-64');
    expect(source).not.toContain('ml-16');
  });

  test('workspace presents the default entry as a session page', async () => {
    const source = await readFile(workspacePath, 'utf8');

    expect(source).toContain('会话');
    expect(source).toContain('智能体会话');
    expect(source).toContain('root 会话');
    expect(source).toContain('左侧选择智能体会话，右侧查看历史并继续输入');
    expect(source).not.toContain('工作台');
    expect(source).not.toContain('智能体列表与 Root 会话');
  });
});
