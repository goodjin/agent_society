import type { ReactNode } from 'react';
import {
  Settings,
  Cpu,
  Users,
  Shield,
  Save,
  AlertCircle,
  Bot,
} from 'lucide-react';

interface SettingsLayoutProps {
  activeTab: string;
  onTabChange: (tab: string) => void;
  hasUnsavedChanges: boolean;
  onSave: () => void | Promise<void>;
  isSaving?: boolean;
  children: ReactNode;
}

const tabs = [
  { id: 'basic', label: '基本设置', icon: Settings },
  { id: 'llm', label: 'LLM 配置', icon: Cpu },
  { id: 'agent-loops', label: 'Agent 列表', icon: Bot },
  { id: 'roles', label: '角色管理', icon: Users },
  { id: 'security', label: '安全设置', icon: Shield },
];

export function SettingsLayout({
  activeTab,
  onTabChange,
  hasUnsavedChanges,
  onSave,
  isSaving = false,
  children,
}: SettingsLayoutProps) {
  return (
    <div className="flex flex-col md:flex-row gap-6">
      {/* 左侧导航 */}
      <div className="w-full md:w-56 flex-shrink-0">
        <div className="bg-white dark:bg-gray-800 rounded-md shadow-sm border border-gray-200 dark:border-gray-700 p-2">
          <nav className="space-y-1">
            {tabs.map(tab => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => onTabChange(tab.id)}
                  className={`w-full flex items-center space-x-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-400'
                      : 'text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </div>

      {/* 右侧内容 */}
      <div className="flex-1 min-w-0">
        <div className="bg-white dark:bg-gray-800 rounded-md shadow-sm border border-gray-200 dark:border-gray-700">
          {/* 顶部操作栏 */}
          {hasUnsavedChanges && (
            <div className="px-6 py-3 border-b border-gray-200 dark:border-gray-700 bg-yellow-50 dark:bg-yellow-900/20 flex items-center justify-between">
              <div className="flex items-center space-x-2 text-yellow-800 dark:text-yellow-200">
                <AlertCircle className="w-4 h-4" />
                <span className="text-sm">您有未保存的更改</span>
              </div>
              <button
                onClick={() => void onSave()}
                disabled={isSaving}
                className="flex items-center space-x-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 dark:bg-blue-700 dark:hover:bg-blue-600 text-white text-sm font-medium rounded-lg transition-colors disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>{isSaving ? '保存中...' : '保存更改'}</span>
              </button>
            </div>
          )}

          {/* 内容区域 */}
          <div className="p-6">{children}</div>
        </div>
      </div>
    </div>
  );
}
