import { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Download,
  Search,
} from 'lucide-react';
import { Modal } from '../common/Modal';
import {
  configApi,
  type ExternalModelCandidate,
} from '../../services/api';

/**
 * 扫描并导入外部模型配置。
 * 「模型配置」页和「Agent 列表」页共用同一套扫描/导入交互：导入一个模型服务，
 * 就是往 Agent 列表里加一项（DSH 的每个模型各自成一项）。
 */
const getCandidateKey = (
  candidate: Pick<ExternalModelCandidate, 'source' | 'id'>
) => `${candidate.source}:${candidate.id}`;

export interface ExternalModelImportPanelProps {
  /** 导入成功后由调用方刷新自己的列表。 */
  onImported?: () => void | Promise<void>;
  /** 按钮与标题文案，默认沿用「模型配置」页的说法。 */
  title?: string;
  description?: string;
}

export function ExternalModelImportPanel({
  onImported,
  title = '外部配置候选项',
  description = '扫描本机的 Codex / Grok / Claude / DSH 配置，导入后每个模型会成为一个可选 Agent。',
}: ExternalModelImportPanelProps) {
  const [scanCandidates, setScanCandidates] = useState<
    ExternalModelCandidate[]
  >([]);
  const [scanErrors, setScanErrors] = useState<string[]>([]);
  const [selectedCandidateKeys, setSelectedCandidateKeys] = useState<
    Set<string>
  >(new Set());
  const [isScanning, setIsScanning] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isCopying, setIsCopying] = useState(false);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const [copyMessage, setCopyMessage] = useState<string | null>(null);

  const selectedCandidates = useMemo(
    () =>
      scanCandidates.filter(candidate =>
        selectedCandidateKeys.has(getCandidateKey(candidate))
      ),
    [scanCandidates, selectedCandidateKeys]
  );

  const handleScanExternalConfigs = async () => {
    setIsScanning(true);
    setImportMessage(null);
    setCopyMessage(null);
    setScanErrors([]);
    const response = await configApi.scanExternalModelConfigs();
    if (response.success) {
      const candidates = response.data?.candidates || [];
      setScanCandidates(candidates);
      setScanErrors(response.data?.errors || []);
      setSelectedCandidateKeys(new Set());
    } else {
      setScanCandidates([]);
      setScanErrors([response.error || '扫描外部配置失败']);
    }
    setIsScanning(false);
  };

  const toggleCandidate = (candidate: ExternalModelCandidate) => {
    if (!candidate.importable || candidate.existingServiceId) return;
    const key = getCandidateKey(candidate);
    const next = new Set(selectedCandidateKeys);
    if (next.has(key)) {
      next.delete(key);
    } else {
      next.add(key);
    }
    setSelectedCandidateKeys(next);
  };

  const handleImportSelected = () => {
    if (selectedCandidates.length === 0) return;
    setIsConfirmOpen(true);
  };

  const copyTextToClipboard = async (text: string) => {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }

    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand('copy');
    document.body.removeChild(textarea);
  };

  const handleCopySelectedConfig = async () => {
    if (selectedCandidates.length === 0) return;

    setIsCopying(true);
    try {
      const response = await configApi.copyExternalModelConfigs(
        selectedCandidates.map(candidate => ({
          source: candidate.source,
          id: candidate.id,
        }))
      );

      if (!response.success || !response.data?.config) {
        setCopyMessage(response.error || '复制完整配置失败');
        return;
      }

      await copyTextToClipboard(JSON.stringify(response.data.config, null, 2));
      const copiedCount = response.data.config.services.length;
      const errorCount = response.data.errors?.length || 0;
      setCopyMessage(
        `已复制 ${copiedCount} 个完整模型配置${errorCount > 0 ? `，${errorCount} 个候选项失败` : ''}`
      );
    } catch (error) {
      setCopyMessage(
        error instanceof Error ? error.message : '复制完整配置失败'
      );
    } finally {
      setIsCopying(false);
    }
  };

  const handleConfirmImport = async () => {
    setIsImporting(true);
    const response = await configApi.importExternalModelConfigs(
      selectedCandidates.map(candidate => ({
        source: candidate.source,
        id: candidate.id,
      }))
    );
    if (response.success) {
      const importedCount = response.data?.imported?.length || 0;
      const skippedCount = response.data?.skipped?.length || 0;
      const errorCount = response.data?.errors?.length || 0;
      setImportMessage(
        `导入完成：新增 ${importedCount}，跳过 ${skippedCount}，失败 ${errorCount}`
      );
      setSelectedCandidateKeys(new Set());
      setIsConfirmOpen(false);
      await handleScanExternalConfigs();
      await onImported?.();
    } else {
      setImportMessage(response.error || '导入失败');
    }
    setIsImporting(false);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gray-500">{description}</p>
        <button
          onClick={() => void handleScanExternalConfigs()}
          disabled={isScanning}
          className="inline-flex items-center gap-2 px-4 py-2 border border-blue-200 rounded-lg text-sm font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-50"
        >
          <Search className={`w-4 h-4 ${isScanning ? 'animate-spin' : ''}`} />
          {isScanning ? '扫描中...' : '扫描并导入'}
        </button>
      </div>

      {(scanCandidates.length > 0 || scanErrors.length > 0 || importMessage) && (
        <div className="border border-gray-200 rounded-lg p-4 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-base font-semibold text-gray-900">{title}</h3>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => void handleCopySelectedConfig()}
                disabled={selectedCandidates.length === 0 || isCopying}
                className="inline-flex items-center gap-2 px-3 py-2 border border-gray-300 text-gray-700 rounded-lg text-sm hover:bg-gray-50 disabled:opacity-50"
              >
                <Copy className="w-4 h-4" />
                {isCopying ? '复制中...' : '复制完整配置'}
              </button>
              <button
                onClick={handleImportSelected}
                disabled={selectedCandidates.length === 0}
                className="inline-flex items-center gap-2 px-3 py-2 bg-blue-600 text-white rounded-lg text-sm hover:bg-blue-700 disabled:opacity-50"
              >
                <Download className="w-4 h-4" />
                导入选中
              </button>
            </div>
          </div>

          {copyMessage && (
            <div className="flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-700">
              <Copy className="w-4 h-4" />
              {copyMessage}
            </div>
          )}

          {importMessage && (
            <div className="flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">
              <CheckCircle2 className="w-4 h-4" />
              {importMessage}
            </div>
          )}

          {scanErrors.map(error => (
            <div
              key={error}
              className="flex items-center gap-2 rounded-lg border border-yellow-200 bg-yellow-50 px-3 py-2 text-sm text-yellow-800"
            >
              <AlertCircle className="w-4 h-4" />
              {error}
            </div>
          ))}

          <div className="space-y-3">
            {scanCandidates.map(candidate => {
              const disabled =
                !candidate.importable || Boolean(candidate.existingServiceId);
              const checked = selectedCandidateKeys.has(
                getCandidateKey(candidate)
              );
              return (
                <label
                  key={getCandidateKey(candidate)}
                  className={`block border rounded-lg p-3 ${disabled ? 'bg-gray-50 border-gray-200' : 'border-gray-200 hover:bg-gray-50'}`}
                >
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={disabled}
                      onChange={() => toggleCandidate(candidate)}
                      className="mt-1 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                    />
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-gray-900">
                          {candidate.name}
                        </span>
                        <span className="px-2 py-1 rounded bg-blue-50 text-xs text-blue-700">
                          {candidate.sourceLabel}
                        </span>
                        {candidate.existingServiceId && (
                          <span className="px-2 py-1 rounded bg-gray-100 text-xs text-gray-600">
                            已存在
                          </span>
                        )}
                        {!candidate.importable && (
                          <span className="px-2 py-1 rounded bg-yellow-50 text-xs text-yellow-800">
                            需补全
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-sm text-gray-600">
                        <div>模型：{candidate.model || '-'}</div>
                        <div>
                          Transport：
                          {candidate.transport || 'openai-compatible'}
                        </div>
                        <div>
                          {candidate.transport === 'openai-compatible'
                            ? `Base URL：${candidate.baseURL || '-'}`
                            : `Executable：${candidate.executable || '-'}`}
                        </div>
                        <div>Provider：{candidate.provider || '-'}</div>
                        {candidate.transport === 'openai-compatible' ? (
                          <div>
                            密钥：
                            {candidate.hasApiKey
                              ? candidate.apiKeyPreview
                              : '未发现'}
                          </div>
                        ) : (
                          <>
                            <div>版本：{candidate.cliVersion || '未检测'}</div>
                            <div>
                              认证：
                              {candidate.authenticated
                                ? '检测到本地登录'
                                : '启动时确认'}
                            </div>
                          </>
                        )}
                      </div>
                      {candidate.description && (
                        <div className="text-xs text-gray-600">
                          来源能力说明：{candidate.description}
                        </div>
                      )}
                      {candidate.warnings.length > 0 && (
                        <div className="text-xs text-yellow-800">
                          {candidate.warnings.join('；')}
                        </div>
                      )}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        </div>
      )}

      <Modal
        isOpen={isConfirmOpen}
        onClose={() => setIsConfirmOpen(false)}
        title="确认导入模型配置"
        size="lg"
      >
        <div className="space-y-4">
          <div className="space-y-3">
            {selectedCandidates.map(candidate => (
              <div
                key={getCandidateKey(candidate)}
                className="border border-gray-200 rounded-lg p-3"
              >
                <div className="font-medium text-gray-900">
                  {candidate.name}
                </div>
                <div className="mt-2 grid grid-cols-1 md:grid-cols-2 gap-2 text-sm text-gray-600">
                  <div>服务 ID：{candidate.id}</div>
                  <div>来源：{candidate.sourceLabel}</div>
                  <div>模型：{candidate.model}</div>
                  <div>Base URL：{candidate.baseURL || '-'}</div>
                  <div>
                    密钥：
                    {candidate.hasApiKey ? candidate.apiKeyPreview : '导入为空'}
                  </div>
                  <div>处理：新增到当前系统</div>
                </div>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap justify-end gap-3">
            <button
              onClick={() => void handleCopySelectedConfig()}
              disabled={isCopying}
              className="inline-flex items-center gap-2 px-4 py-2 border border-gray-300 rounded-lg text-sm text-gray-700 hover:bg-gray-50"
            >
              <Copy className="w-4 h-4" />
              {isCopying ? '复制中...' : '复制完整配置'}
            </button>
            <button
              onClick={() => setIsConfirmOpen(false)}
              className="px-4 py-2 border border-gray-300 rounded-lg text-sm text-gray-700 hover:bg-gray-50"
            >
              取消
            </button>
            <button
              onClick={() => void handleConfirmImport()}
              disabled={isImporting}
              className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm hover:bg-blue-700 disabled:opacity-50"
            >
              {isImporting ? '导入中...' : '确认导入'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
