import { useState, useEffect } from 'react';
import { Mail, Bell, Globe } from 'lucide-react';

interface BasicSettingsProps {
  onChange: () => void;
}

interface Settings {
  siteName: string;
  siteUrl: string;
  adminEmail: string;
  language: string;
  timezone: string;
  notifications: {
    email: boolean;
    browser: boolean;
    system: boolean;
  };
}

export function BasicSettings({ onChange }: BasicSettingsProps) {
  const [settings, setSettings] = useState<Settings>({
    siteName: 'Agent Society',
    siteUrl: 'https://example.com',
    adminEmail: 'admin@example.com',
    language: 'zh-CN',
    timezone: 'Asia/Shanghai',
    notifications: {
      email: true,
      browser: true,
      system: false,
    },
  });

  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    // TODO: 从 API 加载设置
    // fetchSettings();
  }, []);

  const handleChange = (
    section: keyof Settings | 'notifications',
    field: string,
    value: string | boolean
  ) => {
    if (section === 'notifications') {
      setSettings((prev) => ({
        ...prev,
        notifications: {
          ...prev.notifications,
          [field]: value,
        },
      }));
    } else {
      setSettings((prev) => ({
        ...prev,
        [field]: value,
      }));
    }
    onChange();
  };

  const handleSave = async () => {
    try {
      setIsLoading(true);
      // TODO: 保存到 API
      // await fetch('/api/settings/basic', {
      //   method: 'POST',
      //   body: JSON.stringify(settings),
      // });
      console.log('Saving basic settings:', settings);
    } catch (error) {
      console.error('Failed to save settings:', error);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* 网站设置 */}
      <section>
        <h3 className="text-lg font-semibold text-gray-900 mb-4 flex items-center">
          <Globe className="w-5 h-5 mr-2 text-blue-600" />
          网站设置
        </h3>
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              网站名称
            </label>
            <input
              type="text"
              value={settings.siteName}
              onChange={(e) => handleChange('siteName', 'siteName', e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              placeholder="输入网站名称"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              网站 URL
            </label>
            <input
              type="url"
              value={settings.siteUrl}
              onChange={(e) => handleChange('siteUrl', 'siteUrl', e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              placeholder="https://example.com"
            />
          </div>
        </div>
      </section>

      {/* 邮件设置 */}
      <section>
        <h3 className="text-lg font-semibold text-gray-900 mb-4 flex items-center">
          <Mail className="w-5 h-5 mr-2 text-blue-600" />
          邮件设置
        </h3>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            管理员邮箱
          </label>
          <input
            type="email"
            value={settings.adminEmail}
            onChange={(e) => handleChange('adminEmail', 'adminEmail', e.target.value)}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            placeholder="admin@example.com"
          />
        </div>
      </section>

      {/* 本地化设置 */}
      <section>
        <h3 className="text-lg font-semibold text-gray-900 mb-4">本地化</h3>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              语言
            </label>
            <select
              value={settings.language}
              onChange={(e) => handleChange('language', 'language', e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            >
              <option value="zh-CN">简体中文</option>
              <option value="zh-TW">繁體中文</option>
              <option value="en-US">English (US)</option>
              <option value="ja-JP">日本語</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              时区
            </label>
            <select
              value={settings.timezone}
              onChange={(e) => handleChange('timezone', 'timezone', e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            >
              <option value="Asia/Shanghai">亚洲/上海 (GMT+8)</option>
              <option value="Asia/Tokyo">亚洲/东京 (GMT+9)</option>
              <option value="America/New_York">美洲/纽约 (GMT-5)</option>
              <option value="Europe/London">欧洲/伦敦 (GMT+0)</option>
            </select>
          </div>
        </div>
      </section>

      {/* 通知设置 */}
      <section>
        <h3 className="text-lg font-semibold text-gray-900 mb-4 flex items-center">
          <Bell className="w-5 h-5 mr-2 text-blue-600" />
          通知设置
        </h3>
        <div className="space-y-3">
          <label className="flex items-center space-x-3">
            <input
              type="checkbox"
              checked={settings.notifications.email}
              onChange={(e) =>
                handleChange('notifications', 'email', e.target.checked)
              }
              className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
            />
            <span className="text-sm text-gray-700">启用邮件通知</span>
          </label>
          <label className="flex items-center space-x-3">
            <input
              type="checkbox"
              checked={settings.notifications.browser}
              onChange={(e) =>
                handleChange('notifications', 'browser', e.target.checked)
              }
              className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
            />
            <span className="text-sm text-gray-700">启用浏览器通知</span>
          </label>
          <label className="flex items-center space-x-3">
            <input
              type="checkbox"
              checked={settings.notifications.system}
              onChange={(e) =>
                handleChange('notifications', 'system', e.target.checked)
              }
              className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
            />
            <span className="text-sm text-gray-700">启用系统通知</span>
          </label>
        </div>
      </section>

      {/* 保存按钮 */}
      <div className="pt-4 border-t border-gray-200">
        <button
          onClick={handleSave}
          disabled={isLoading}
          className="px-6 py-2 bg-blue-600 text-white font-medium rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          {isLoading ? '保存中...' : '保存设置'}
        </button>
      </div>
    </div>
  );
}
