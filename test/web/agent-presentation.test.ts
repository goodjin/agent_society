import { expect, test } from 'vitest';
import { normalizeAgent } from '../../web/modern/src/services/api';
import { latestSessionForAgent, roundIndicator } from '../../web/modern/src/utils/agentPresentation';

test('主标题用姓名，角色只作辅助信息，缺失姓名不会冒用角色', () => {
  expect(normalizeAgent({ id: 'a', roleName: '分析师', agentName: '苏一诺' })).toMatchObject({ name: '苏一诺', role: '分析师' });
  expect(normalizeAgent({ id: 'a', roleName: '分析师', agentName: '苏一诺', customName: '小苏' }).name).toBe('小苏');
  expect(normalizeAgent({ id: 'a', roleName: '分析师' }).name).toBe('未命名智能体 · a');
});

test('终止/暂停/失败优先于残留的运行状态', () => {
  const session = { sessionId: 's', agentId: 'a', serviceId: 'svc', phase: 'creating' };
  expect(roundIndicator(normalizeAgent({ id: 'a', status: 'terminated', computeStatus: 'waiting_llm' }), session)?.label).toBe('已终止');
  expect(roundIndicator(normalizeAgent({ id: 'a', lifecycleStatus: 'paused' }), session)?.label).toBe('已暂停');
  expect(roundIndicator(normalizeAgent({ id: 'a', computeStatus: 'waiting_llm' }), { ...session, lastOutcome: 'failed' })?.label).toBe('请求失败');
  expect(roundIndicator(normalizeAgent({ id: 'a', computeStatus: 'waiting_llm' }), { ...session, phase: 'idle', lastOutcome: 'completed' })).toBeNull();
  expect(roundIndicator(normalizeAgent({ id: 'a' }), session)?.label).toBe('进行中');
});

test('切换服务之后选最新会话，不按数组顺序选旧的失败/运行状态', () => {
  const latest = { sessionId: 'new', agentId: 'a', serviceId: 'new', phase: 'idle', updatedAt: 200 };
  const old = { sessionId: 'old', agentId: 'a', serviceId: 'old', phase: 'prompting', updatedAt: 100 };
  expect(latestSessionForAgent([latest, old], 'a')).toBe(latest);
});
