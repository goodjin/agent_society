import { useCallback, useRef, useState } from 'react';
import { Settings as SettingsIcon } from 'lucide-react';
import { SettingsLayout } from '../components/settings/SettingsLayout';
import { BasicSettings } from '../components/settings/BasicSettings';
import { LLMConfigForm } from '../components/settings/LLMConfigForm';
import { RoleManager } from '../components/settings/RoleManager';
import { SecuritySettings } from '../components/settings/SecuritySettings';
import { AgentSettings } from '../components/settings/AgentSettings';
import { ConcurrencySettings } from '../components/settings/ConcurrencySettings';

type SettingsTab = 'basic' | 'llm' | 'agent-loops' | 'roles' | 'security';

export function Settings() {
  const [activeTab, setActiveTab] = useState<SettingsTab>('basic');
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const llmSaveHandlerRef = useRef<(() => Promise<boolean>) | null>(null);

  const handleTabChange = (tab: string) => {
    if (hasUnsavedChanges) {
      const confirmed = window.confirm('您有未保存的更改，确定要离开吗？');
      if (!confirmed) return;
    }
    setActiveTab(tab as SettingsTab);
    setHasUnsavedChanges(false);
  };

  const registerLlmSaveHandler = useCallback(
    (handler: (() => Promise<boolean>) | null) => {
      llmSaveHandlerRef.current = handler;
    },
    []
  );

  const handleSave = async () => {
    if (activeTab !== 'llm') {
      setHasUnsavedChanges(false);
      return;
    }

    const saveHandler = llmSaveHandlerRef.current;
    if (!saveHandler) return;

    setIsSaving(true);
    const saved = await saveHandler();
    setIsSaving(false);
    if (saved) {
      setHasUnsavedChanges(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* 页面标题 */}
      <div className="flex items-center space-x-3">
        <SettingsIcon className="w-6 h-6 text-blue-600" />
        <h1 className="text-2xl font-bold text-gray-900">系统设置</h1>
      </div>

      {/* 设置布局 */}
      <SettingsLayout
        activeTab={activeTab}
        onTabChange={handleTabChange}
        hasUnsavedChanges={hasUnsavedChanges}
        onSave={handleSave}
        isSaving={isSaving}
      >
        {activeTab === 'basic' && (
          <BasicSettings onChange={() => setHasUnsavedChanges(true)} />
        )}
        {activeTab === 'llm' && (
          <LLMConfigForm
            onChange={() => setHasUnsavedChanges(true)}
            onRegisterSave={registerLlmSaveHandler}
          />
        )}
        {activeTab === 'agent-loops' && (
          <div className="space-y-10">
            <AgentSettings />
            <div className="border-t border-gray-200 pt-8">
              <ConcurrencySettings />
            </div>
          </div>
        )}
        {activeTab === 'roles' && <RoleManager />}
        {activeTab === 'security' && (
          <SecuritySettings onChange={() => setHasUnsavedChanges(true)} />
        )}
      </SettingsLayout>
    </div>
  );
}
