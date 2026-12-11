import { useEffect, useState } from 'react';
import { CheckCircle2, Users } from 'lucide-react';
import { concurrencyApi, type ConcurrencySettingsPayload } from '../../services/api';

const FALLBACK_LIMITS = { min: 1, max: 100, default: 5 };

export function ConcurrencySettings() {
  const [payload, setPayload] = useState<ConcurrencySettingsPayload | null>(
    null
  );
  const [value, setValue] = useState<number>(FALLBACK_LIMITS.default);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const response = await concurrencyApi.get();
      if (cancelled) return;
      if (response.success && response.data) {
        setPayload(response.data);
        setValue(response.data.concurrency.maxActiveChildrenPerAgent);
      } else {
        setError(response.error || '并发设置加载失败');
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const limits = payload?.limits ?? FALLBACK_LIMITS;
  const current = payload?.concurrency.maxActiveChildrenPerAgent;
  const valid =
    Number.isInteger(value) && value >= limits.min && value <= limits.max;

  const save = async () => {
    if (!valid) {
      setError(`取值必须是 ${limits.min} 到 ${limits.max} 之间的整数`);
      return;
    }
    setSaving(true);
    setError(null);
    setMessage(null);
    const response = await concurrencyApi.save(value);
    if (response.success && response.data) {
      const saved = response.data.concurrency;
      setPayload(prev =>
        prev ? { ...prev, concurrency: saved, source: 'local' } : prev
      );
      setValue(saved.maxActiveChildrenPerAgent);
      setMessage(
        `已保存：每个上级最多 ${saved.maxActiveChildrenPerAgent} 个子智能体同时工作，立即生效。`
      );
    } else {
      setError(response.error || '并发设置保存失败');
    }
    setSaving(false);
  };

  if (loading) {
    return (
      <div className="py-4 text-center text-gray-500">正在加载并发设置…</div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h3 className="flex items-center text-lg font-semibold text-gray-900">
          <Users className="mr-2 h-5 w-5 text-blue-600" />
          子智能体并发
        </h3>
        <p className="mt-1 text-sm text-gray-500">
          同一个上级智能体同时工作的子智能体上限。超出上限的子智能体任务会排队，等兄弟智能体完成后再开始。
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {message && (
        <div className="flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-700">
          <CheckCircle2 className="h-4 w-4" />
          {message}
        </div>
      )}

      <label className="block max-w-xs">
        <span className="text-sm font-medium text-gray-700">
          每个上级最多同时工作的子智能体数
        </span>
        <input
          type="number"
          min={limits.min}
          max={limits.max}
          step={1}
          value={Number.isFinite(value) ? value : ''}
          onChange={e => setValue(Number(e.target.value))}
          aria-label="每个上级最多同时工作的子智能体数"
          className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <span className="mt-1 block text-xs text-gray-500">
          范围 {limits.min}–{limits.max}，默认 {limits.default}
          {typeof current === 'number' ? `，当前生效 ${current}` : ''}
        </span>
      </label>

      <button
        disabled={saving || !valid || value === current}
        onClick={() => void save()}
        className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
      >
        {saving ? '保存中…' : '保存并发设置'}
      </button>
    </div>
  );
}
