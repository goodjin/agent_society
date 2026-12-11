import { afterEach, expect, test } from 'vitest';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { OrgPrimitives } from '../../src/platform/core/org_primitives';

const dirs: string[] = [];
afterEach(async () => { await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true }))); });

test('姓名在终止、持久化和重新加载之后仍保留', async () => {
  const runtimeDir = await mkdtemp(path.join(os.tmpdir(), 'agent-names-'));
  dirs.push(runtimeDir);
  const org = new OrgPrimitives({ runtimeDir });
  const role = await org.createRole({ name: '分析师', rolePrompt: '分析' });
  const agent = await org.createAgent({ roleId: role.id, parentAgentId: 'root', agentName: '苏一诺' });
  await org.recordTermination(agent.id, 'root', '结束');
  const restored = new OrgPrimitives({ runtimeDir });
  expect((await restored.loadIfExists()).loaded).toBe(true);
  expect(restored.getAgent(agent.id)).toMatchObject({ status: 'terminated', agentName: '苏一诺' });
});

test('旧的已终止智能体从身份档案恢复原姓名并保存；没有姓名时不使用角色名', async () => {
  const runtimeDir = await mkdtemp(path.join(os.tmpdir(), 'agent-names-'));
  dirs.push(runtimeDir);
  const org = new OrgPrimitives({ runtimeDir });
  const role = await org.createRole({ name: '分析师', rolePrompt: '分析' });
  const agent = await org.createAgent({ roleId: role.id, parentAgentId: 'root' });
  const unnamed = await org.createAgent({ roleId: role.id, parentAgentId: 'root' });
  await org.recordTermination(agent.id, 'root', '旧版本终止');
  const profile = path.join(runtimeDir, 'agents', agent.id, 'profile');
  await mkdir(profile, { recursive: true });
  await writeFile(path.join(profile, 'identity.md'), '# 身份档案\n- **姓名**: 陈宇轩\n- **角色**: 分析师\n');
  const restored = new OrgPrimitives({ runtimeDir });
  await restored.loadIfExists();
  expect(restored.getAgent(agent.id)?.agentName).toBe('陈宇轩');
  expect(restored.getAgent(unnamed.id)?.agentName).toBeUndefined();
  await restored.persist();
  const saved = JSON.parse(await readFile(path.join(runtimeDir, 'org.json'), 'utf8'));
  expect(saved.agents.find((a: any) => a.id === agent.id).agentName).toBe('陈宇轩');
});
