import type { Task } from '../../types';
import { TaskProgress } from './TaskProgress';
import {
  X,
  Clock,
  User,
  AlertCircle,
  FileText,
  MessageSquare,
  Users,
  RefreshCw,
  Copy,
  CheckCircle2,
  Pause,
  Play,
  Ban,
} from 'lucide-react';
import { useState, useEffect } from 'react';
import { tasksApi } from '../../services/api';

interface TaskDetailModalProps {
  task: Task;
  onClose: () => void;
}

const statusConfig = {
  pending: {
    label: 'Pending',
    bgColor: 'bg-yellow-100',
    textColor: 'text-yellow-800',
    icon: Clock,
  },
  running: {
    label: 'Running',
    bgColor: 'bg-blue-100',
    textColor: 'text-blue-800',
    icon: Clock,
  },
  active: {
    label: 'Active',
    bgColor: 'bg-blue-100',
    textColor: 'text-blue-800',
    icon: Clock,
  },
  waiting: {
    label: 'Waiting',
    bgColor: 'bg-purple-100',
    textColor: 'text-purple-800',
    icon: Clock,
  },
  paused: {
    label: 'Paused',
    bgColor: 'bg-purple-100',
    textColor: 'text-purple-800',
    icon: Clock,
  },
  completed: {
    label: 'Completed',
    bgColor: 'bg-green-100',
    textColor: 'text-green-800',
    icon: User,
  },
  failed: {
    label: 'Failed',
    bgColor: 'bg-red-100',
    textColor: 'text-red-800',
    icon: AlertCircle,
  },
  cancelled: {
    label: 'Cancelled',
    bgColor: 'bg-gray-100',
    textColor: 'text-gray-800',
    icon: AlertCircle,
  },
  timeout: {
    label: 'Timeout',
    bgColor: 'bg-orange-100',
    textColor: 'text-orange-800',
    icon: AlertCircle,
  },
  terminated: {
    label: 'Terminated',
    bgColor: 'bg-gray-100',
    textColor: 'text-gray-800',
    icon: AlertCircle,
  },
};

export function TaskDetailModal({ task, onClose }: TaskDetailModalProps) {
  const [detailedTask, setDetailedTask] = useState<Task | null>(null);
  const [loading, setLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [additionalPrompt, setAdditionalPrompt] = useState('');
  const [resending, setResending] = useState(false);
  const [copySuccess, setCopySuccess] = useState(false);
  const [controlAction, setControlAction] = useState<string | null>(null);
  const [controlError, setControlError] = useState<string | null>(null);
  const [controlMessage, setControlMessage] = useState<string | null>(null);

  // Load detailed task information
  const loadTaskDetail = async () => {
    setLoading(true);
    setDetailError(null);
    try {
      const response = await tasksApi.getById(task.id);
      if (response.success && response.data) {
        setDetailedTask(response.data);
      } else {
        setDetailError(response.error || 'Failed to load task details');
      }
    } catch (error) {
      console.error('Failed to load task details:', error);
      setDetailError(
        error instanceof Error ? error.message : 'Failed to load task details'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTaskDetail();
  }, [task.id]);

  // Use detailed task if available, otherwise use basic task
  const displayTask = detailedTask || task;
  const config =
    statusConfig[displayTask.status as keyof typeof statusConfig] ||
    statusConfig.pending;
  const StatusIcon = config.icon;

  const formatDate = (date: Date | string) => {
    return new Date(date).toLocaleString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const handleResend = async () => {
    setResending(true);
    setControlError(null);
    try {
      const response = await tasksApi.resend(task.id, additionalPrompt);
      if (response.success) {
        setAdditionalPrompt('');
        setControlMessage('任务已重新发送。');
        await loadTaskDetail();
      } else {
        setControlError(response.error || '任务重新发送失败');
      }
    } catch (error) {
      console.error('Failed to resend task:', error);
      setControlError(
        error instanceof Error ? error.message : '任务重新发送失败'
      );
    } finally {
      setResending(false);
    }
  };

  const availableActions = new Set(displayTask.availableActions || []);

  const runTaskControl = async (
    action: 'cancel' | 'pause' | 'resume' | 'retry'
  ) => {
    const labels = {
      cancel: '取消',
      pause: '暂停',
      resume: '恢复',
      retry: '重试',
    };
    if (!availableActions.has(action)) {
      setControlError(`当前任务状态不允许${labels[action]}。`);
      return;
    }
    if (!window.confirm(`确认${labels[action]}任务 ${displayTask.id}？`)) {
      return;
    }
    setControlAction(action);
    setControlError(null);
    setControlMessage(null);
    try {
      const response = await tasksApi[action](displayTask.id);
      if (!response.success || !response.data?.task) {
        setControlError(response.error || `任务${labels[action]}失败`);
        return;
      }
      setDetailedTask(response.data.task);
      setControlMessage(response.data.message || `任务已${labels[action]}。`);
    } catch (error) {
      setControlError(
        error instanceof Error ? error.message : `任务${labels[action]}失败`
      );
    } finally {
      setControlAction(null);
    }
  };

  const handleCopyTaskInfo = () => {
    const info = `
Task: ${displayTask.name}
Status: ${config.label}
Created: ${formatDate(displayTask.createdAt)}
${displayTask.objective ? `Objective: ${displayTask.objective}` : ''}
${displayTask.description ? `Description: ${displayTask.description}` : ''}
${displayTask.agentName ? `Agent: ${displayTask.agentName}` : ''}
${displayTask.artifactsCount ? `Artifacts: ${displayTask.artifactsCount}` : ''}
    `.trim();

    navigator.clipboard.writeText(info).then(() => {
      setCopySuccess(true);
      setTimeout(() => setCopySuccess(false), 2000);
    });
  };

  const handleOpenArtifact = (artifact: any) => {
    const artifactId = artifact.id || artifact.reference?.id;
    if (!artifactId) return;
    const params = new URLSearchParams({ artifactId });
    const version = artifact.reference?.version || artifact.version;
    if (version) {
      params.set('expectedVersion', String(version));
    }
    window.location.href = `/artifacts?${params.toString()}`;
  };

  const handleAgentClick = (agentId: string) => {
    // Navigate to agent chat/conversation
    window.location.href = `/agents/${agentId}`;
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-xl shadow-xl max-w-4xl w-full max-h-[90vh] overflow-hidden flex flex-col">
        {/* Header */}
        <div
          className={`${config.bgColor} px-6 py-4 border-b ${config.textColor} flex items-center justify-between flex-shrink-0`}
        >
          <div className="flex items-center gap-3">
            <StatusIcon className="w-5 h-5" />
            <span className="text-lg font-semibold">{config.label}</span>
          </div>
          <button
            onClick={onClose}
            className="p-1 hover:bg-black/10 rounded transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto flex-1">
          {loading ? (
            <div className="flex items-center justify-center py-12">
              <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
            </div>
          ) : (
            <>
              {detailError && (
                <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                  任务详情加载失败：{detailError}
                </div>
              )}
              {controlError && (
                <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                  操作失败：{controlError}
                </div>
              )}
              {controlMessage && !controlError && (
                <div className="mb-4 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-700">
                  {controlMessage}
                </div>
              )}

              {/* Task ID */}
              <div className="mb-4">
                <span className="text-sm text-gray-500">
                  Task ID: {displayTask.id}
                </span>
              </div>

              {/* Title */}
              <h2 className="text-2xl font-bold text-gray-900 mb-4">
                {displayTask.name}
              </h2>

              {/* Description/Objective */}
              <div className="mb-6">
                <h3 className="text-sm font-semibold text-gray-700 mb-2">
                  Description
                </h3>
                <p className="text-gray-600 whitespace-pre-wrap">
                  {displayTask.description ||
                    displayTask.objective ||
                    'No description available'}
                </p>
              </div>

              {/* Progress */}
              {displayTask.progress?.percentage !== undefined && (
                <div className="mb-6">
                  <h3 className="text-sm font-semibold text-gray-700 mb-2">
                    Progress
                  </h3>
                  <TaskProgress
                    progress={displayTask.progress.percentage}
                    status={displayTask.status}
                    showLabel
                  />
                  {displayTask.progress.currentItem && (
                    <p className="text-sm text-gray-600 mt-2">
                      Current: {displayTask.progress.currentItem}
                    </p>
                  )}
                  {displayTask.progress.totalItems && (
                    <p className="text-sm text-gray-600">
                      Completed: {displayTask.progress.completedItems || 0} /{' '}
                      {displayTask.progress.totalItems}
                    </p>
                  )}
                </div>
              )}

              {/* Agent Information */}
              {displayTask.agentId && (
                <div className="mb-6">
                  <h3 className="text-sm font-semibold text-gray-700 mb-2">
                    Assigned Agent
                  </h3>
                  <div
                    className="flex items-center gap-3 p-3 bg-gray-50 rounded-lg cursor-pointer hover:bg-gray-100 transition-colors"
                    onClick={() => handleAgentClick(displayTask.agentId!)}
                  >
                    <div className="w-10 h-10 bg-gradient-to-br from-blue-500 to-purple-600 rounded-full flex items-center justify-center">
                      <span className="text-white font-medium">
                        {displayTask.agentName?.slice(-2).toUpperCase() ||
                          displayTask.agentId.slice(-2).toUpperCase()}
                      </span>
                    </div>
                    <div className="flex-1">
                      <div className="font-medium text-gray-900">
                        {displayTask.agentName || displayTask.agentId}
                      </div>
                      {displayTask.roleName && (
                        <div className="text-sm text-gray-600">
                          {displayTask.roleName}
                        </div>
                      )}
                    </div>
                    <Users className="w-4 h-4 text-gray-400" />
                  </div>
                </div>
              )}

              {/* Owner Chain */}
              {(displayTask.ownerChain?.length || displayTask.ownerAgentId) && (
                <div className="mb-6">
                  <h3 className="text-sm font-semibold text-gray-700 mb-2">
                    Owner Chain
                  </h3>
                  <div className="space-y-2">
                    {(displayTask.ownerChain &&
                    displayTask.ownerChain.length > 0
                      ? displayTask.ownerChain
                      : [
                          {
                            agentId: displayTask.ownerAgentId || 'root',
                            roleId: displayTask.ownerRoleId,
                            roleName: displayTask.roleName,
                            strategy: displayTask.ownerStrategy,
                          },
                        ]
                    ).map((owner, index) => (
                      <div
                        key={`${owner.agentId}-${index}`}
                        className="flex items-center gap-3 rounded-lg bg-gray-50 p-3"
                      >
                        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-blue-100 text-sm font-semibold text-blue-800">
                          {index + 1}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="font-medium text-gray-900">
                            {owner.agentId}
                          </div>
                          <div className="text-sm text-gray-600">
                            {[owner.roleName || owner.roleId, owner.strategy]
                              .filter(Boolean)
                              .join(' · ') || 'No role metadata'}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Result Summary */}
              {displayTask.resultSummary && (
                <div className="mb-6">
                  <h3 className="text-sm font-semibold text-gray-700 mb-2">
                    Result Summary
                  </h3>
                  <div className="rounded-lg bg-green-50 border border-green-100 p-3 text-sm text-green-900 whitespace-pre-wrap">
                    {displayTask.resultSummary}
                  </div>
                </div>
              )}

              {/* Workspace Information */}
              {displayTask.workspacePath && (
                <div className="mb-6">
                  <h3 className="text-sm font-semibold text-gray-700 mb-2">
                    Workspace
                  </h3>
                  <div className="p-3 bg-gray-50 rounded-lg">
                    <p className="text-sm text-gray-600 font-mono">
                      {displayTask.workspacePath}
                    </p>
                  </div>
                </div>
              )}

              {/* Artifacts */}
              {displayTask.artifacts && displayTask.artifacts.length > 0 && (
                <div className="mb-6">
                  <h3 className="text-sm font-semibold text-gray-700 mb-2">
                    Artifacts ({displayTask.artifacts.length})
                  </h3>
                  <div className="space-y-2">
                    {displayTask.artifacts.map(artifact => (
                      <div
                        key={artifact.id}
                        className="flex items-center gap-3 p-3 bg-gray-50 rounded-lg hover:bg-gray-100 transition-colors cursor-pointer"
                        onClick={() => handleOpenArtifact(artifact)}
                      >
                        <FileText className="w-5 h-5 text-gray-400" />
                        <div className="flex-1">
                          <div className="font-medium text-gray-900">
                            {artifact.name}
                          </div>
                          <div className="text-sm text-gray-600">
                            {artifact.type}
                          </div>
                        </div>
                        <button className="text-blue-600 hover:text-blue-800 text-sm font-medium">
                          Open
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Messages */}
              <div className="mb-6">
                <h3 className="text-sm font-semibold text-gray-700 mb-2">
                  Recent Messages ({displayTask.messages?.length || 0})
                </h3>
                {displayTask.messages && displayTask.messages.length > 0 ? (
                  <div className="space-y-2 max-h-60 overflow-y-auto">
                    {displayTask.messages
                      .sort(
                        (a, b) =>
                          new Date(b.timestamp).getTime() -
                          new Date(a.timestamp).getTime()
                      )
                      .map(message => (
                        <div
                          key={message.id}
                          className="p-3 bg-gray-50 rounded-lg"
                        >
                          <div className="flex items-center gap-2 mb-1">
                            <MessageSquare className="w-4 h-4 text-gray-400" />
                            <span className="text-sm font-medium text-gray-900">
                              {message.agentId}
                            </span>
                            <span className="text-xs text-gray-500">
                              {new Date(message.timestamp).toLocaleString()}
                            </span>
                          </div>
                          <p className="text-sm text-gray-700 line-clamp-2">
                            {message.content}
                          </p>
                        </div>
                      ))}
                  </div>
                ) : (
                  <div className="rounded-lg bg-gray-50 p-3 text-sm text-gray-500">
                    暂无可展示的任务消息。
                  </div>
                )}
              </div>

              {/* Task Brief */}
              {displayTask.taskBrief && (
                <div className="mb-6">
                  <h3 className="text-sm font-semibold text-gray-700 mb-2">
                    Task Brief
                  </h3>
                  <div className="p-4 bg-gray-50 rounded-lg space-y-2">
                    {displayTask.taskBrief.objective && (
                      <div>
                        <div className="text-sm font-medium text-gray-700 mb-1">
                          Objective:
                        </div>
                        <p className="text-sm text-gray-600">
                          {displayTask.taskBrief.objective}
                        </p>
                      </div>
                    )}
                    {displayTask.taskBrief.constraints &&
                      displayTask.taskBrief.constraints.length > 0 && (
                        <div>
                          <div className="text-sm font-medium text-gray-700 mb-1">
                            Constraints:
                          </div>
                          <ul className="list-disc list-inside text-sm text-gray-600">
                            {displayTask.taskBrief.constraints.map(
                              (constraint, idx) => (
                                <li key={idx}>{constraint}</li>
                              )
                            )}
                          </ul>
                        </div>
                      )}
                    {displayTask.taskBrief.inputs && (
                      <div>
                        <div className="text-sm font-medium text-gray-700 mb-1">
                          Inputs:
                        </div>
                        <p className="text-sm text-gray-600">
                          {displayTask.taskBrief.inputs}
                        </p>
                      </div>
                    )}
                    {displayTask.taskBrief.outputs && (
                      <div>
                        <div className="text-sm font-medium text-gray-700 mb-1">
                          Outputs:
                        </div>
                        <p className="text-sm text-gray-600">
                          {displayTask.taskBrief.outputs}
                        </p>
                      </div>
                    )}
                    {displayTask.taskBrief.completion_criteria && (
                      <div>
                        <div className="text-sm font-medium text-gray-700 mb-1">
                          Completion Criteria:
                        </div>
                        <p className="text-sm text-gray-600">
                          {displayTask.taskBrief.completion_criteria}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Timestamps */}
              <div className="mb-6">
                <h3 className="text-sm font-semibold text-gray-700 mb-2">
                  Timeline
                </h3>
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-sm">
                    <Clock className="w-4 h-4 text-gray-400" />
                    <span className="text-gray-600">Created:</span>
                    <span className="text-gray-900 font-medium">
                      {formatDate(displayTask.createdAt)}
                    </span>
                  </div>
                  {displayTask.updatedAt !== displayTask.createdAt && (
                    <div className="flex items-center gap-2 text-sm">
                      <Clock className="w-4 h-4 text-gray-400" />
                      <span className="text-gray-600">Last Updated:</span>
                      <span className="text-gray-900 font-medium">
                        {formatDate(displayTask.updatedAt)}
                      </span>
                    </div>
                  )}
                  {displayTask.completedAt && (
                    <div className="flex items-center gap-2 text-sm">
                      <CheckCircle2 className="w-4 h-4 text-green-500" />
                      <span className="text-gray-600">Completed:</span>
                      <span className="text-gray-900 font-medium">
                        {formatDate(displayTask.completedAt)}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Additional Prompt */}
              <div className="mb-6">
                <h3 className="text-sm font-semibold text-gray-700 mb-2">
                  Resend with Additional Instructions
                </h3>
                <textarea
                  value={additionalPrompt}
                  onChange={e => setAdditionalPrompt(e.target.value)}
                  placeholder="Enter additional instructions to add when resending this task..."
                  className="w-full p-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent resize-none"
                  rows={3}
                />
              </div>

              {/* Actions */}
              <div className="flex gap-3 pt-4 border-t">
                <button
                  onClick={handleResend}
                  disabled={resending}
                  className="flex-1 bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 transition-colors font-medium disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                  {resending ? (
                    <>
                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
                      Sending...
                    </>
                  ) : (
                    <>
                      <RefreshCw className="w-4 h-4" />
                      Resend Task
                    </>
                  )}
                </button>
                <button
                  onClick={() => runTaskControl('pause')}
                  disabled={
                    !availableActions.has('pause') || controlAction !== null
                  }
                  title={
                    availableActions.has('pause')
                      ? '暂停任务'
                      : '当前任务状态不可暂停'
                  }
                  className="flex-1 bg-purple-100 text-purple-700 px-4 py-2 rounded-lg hover:bg-purple-200 transition-colors font-medium disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                  <Pause className="w-4 h-4" />
                  Pause
                </button>
                <button
                  onClick={() => runTaskControl('resume')}
                  disabled={
                    !availableActions.has('resume') || controlAction !== null
                  }
                  title={
                    availableActions.has('resume')
                      ? '恢复任务'
                      : '当前任务状态不可恢复'
                  }
                  className="flex-1 bg-green-100 text-green-700 px-4 py-2 rounded-lg hover:bg-green-200 transition-colors font-medium disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                  <Play className="w-4 h-4" />
                  Resume
                </button>
                <button
                  onClick={() => runTaskControl('retry')}
                  disabled={
                    !availableActions.has('retry') || controlAction !== null
                  }
                  title={
                    availableActions.has('retry')
                      ? '重试任务'
                      : '当前任务状态不可重试'
                  }
                  className="flex-1 bg-orange-100 text-orange-700 px-4 py-2 rounded-lg hover:bg-orange-200 transition-colors font-medium disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                  <RefreshCw className="w-4 h-4" />
                  Retry
                </button>
                <button
                  onClick={handleCopyTaskInfo}
                  className="flex-1 bg-gray-200 text-gray-700 px-4 py-2 rounded-lg hover:bg-gray-300 transition-colors font-medium flex items-center justify-center gap-2"
                >
                  {copySuccess ? (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-green-600" />
                      Copied!
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      Copy Info
                    </>
                  )}
                </button>
                <button
                  onClick={() => runTaskControl('cancel')}
                  disabled={
                    !availableActions.has('cancel') || controlAction !== null
                  }
                  title={
                    availableActions.has('cancel')
                      ? '取消任务'
                      : '当前任务状态不可取消'
                  }
                  className="flex-1 bg-red-100 text-red-700 px-4 py-2 rounded-lg hover:bg-red-200 transition-colors font-medium disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                  <Ban className="w-4 h-4" />
                  Cancel
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
