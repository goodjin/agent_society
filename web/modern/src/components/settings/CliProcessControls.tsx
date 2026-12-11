import { Power, PowerOff } from 'lucide-react';
import type { LlmServiceConfig } from '../../services/api';

export type CliRuntimeHealth = NonNullable<LlmServiceConfig['runtimeHealth']>;

const STATUS_LABELS: Record<string, string> = {
  ready: '运行中',
  starting: '启动中',
  degraded: '降级',
  failed: '启动失败',
  stopped: '已停止',
  'not-started': '未启动',
  'api-configured': 'API 已配置',
};

export function formatCliProcessStatus(status?: string | null): string {
  if (!status) return '未启动';
  return STATUS_LABELS[status] || '未启动';
}

export function isCliProcessRunning(status?: string | null): boolean {
  return status === 'ready' || status === 'starting' || status === 'degraded';
}

interface CliProcessControlsProps {
  serviceId: string | null;
  available: boolean;
  health?: CliRuntimeHealth | null;
  busy: boolean;
  onStart: () => void;
  onStop: () => void;
}

export function CliProcessControls({
  serviceId,
  available,
  health,
  busy,
  onStart,
  onStop,
}: CliProcessControlsProps) {
  const status = health?.status;
  const running = isCliProcessRunning(status);
  const canControl = Boolean(available && serviceId);

  return (
    <div className="mt-3 space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-xs text-gray-600">
        <span
          className={`rounded px-2 py-1 ${
            running
              ? 'bg-green-100 text-green-800'
              : status === 'failed'
                ? 'bg-red-100 text-red-800'
                : 'bg-gray-100 text-gray-700'
          }`}
        >
          {formatCliProcessStatus(status)}
        </span>
        {health?.pid ? <span>PID {health.pid}</span> : null}
        {health?.cliVersion ? <span>{health.cliVersion}</span> : null}
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={!canControl || busy || running}
          onClick={event => {
            event.preventDefault();
            event.stopPropagation();
            onStart();
          }}
          className="inline-flex items-center gap-1 rounded-lg border border-green-200 bg-green-50 px-2.5 py-1 text-xs font-medium text-green-800 hover:bg-green-100 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Power className="h-3.5 w-3.5" />
          {busy && !running ? '启动中…' : '启动'}
        </button>
        <button
          type="button"
          disabled={!canControl || busy || !running}
          onClick={event => {
            event.preventDefault();
            event.stopPropagation();
            onStop();
          }}
          className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <PowerOff className="h-3.5 w-3.5" />
          {busy && running ? '关闭中…' : '关闭'}
        </button>
      </div>
    </div>
  );
}
