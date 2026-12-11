import { useState, useEffect } from 'react';
import { Lock, Key, Eye, EyeOff } from 'lucide-react';

interface SecuritySettingsProps {
  onChange: () => void;
}

interface SecurityConfig {
  passwordPolicy: {
    minLength: number;
    requireUppercase: boolean;
    requireLowercase: boolean;
    requireNumbers: boolean;
    requireSpecialChars: boolean;
  };
  sessionTimeout: number;
  twoFactorAuth: boolean;
  apiRateLimit: {
    enabled: boolean;
    requestsPerMinute: number;
  };
  ipWhitelist: string[];
  encryptionKey: string;
}

export function SecuritySettings({ onChange }: SecuritySettingsProps) {
  const [config, setConfig] = useState<SecurityConfig>({
    passwordPolicy: {
      minLength: 8,
      requireUppercase: true,
      requireLowercase: true,
      requireNumbers: true,
      requireSpecialChars: true,
    },
    sessionTimeout: 30,
    twoFactorAuth: false,
    apiRateLimit: {
      enabled: true,
      requestsPerMinute: 60,
    },
    ipWhitelist: [],
    encryptionKey: '',
  });

  const [showEncryptionKey, setShowEncryptionKey] = useState(false);
  const [newIpWhitelist, setNewIpWhitelist] = useState('');

  useEffect(() => {
    // TODO: 从 API 加载安全配置
    // fetchSecurityConfig();
  }, []);

  const handleChange = (
    section: keyof SecurityConfig | 'passwordPolicy' | 'apiRateLimit',
    field: string,
    value: string | number | boolean
  ) => {
    if (section === 'passwordPolicy') {
      setConfig({
        ...config,
        passwordPolicy: {
          ...config.passwordPolicy,
          [field]: value,
        },
      });
    } else if (section === 'apiRateLimit') {
      setConfig({
        ...config,
        apiRateLimit: {
          ...config.apiRateLimit,
          [field]: value,
        },
      });
    } else {
      setConfig({
        ...config,
        [field]: value,
      });
    }
    onChange();
  };

  const handleAddIpWhitelist = () => {
    if (newIpWhitelist.trim()) {
      setConfig({
        ...config,
        ipWhitelist: [...config.ipWhitelist, newIpWhitelist.trim()],
      });
      setNewIpWhitelist('');
      onChange();
    }
  };

  const handleRemoveIpWhitelist = (ip: string) => {
    setConfig({
      ...config,
      ipWhitelist: config.ipWhitelist.filter((i) => i !== ip),
    });
    onChange();
  };

  const handleSave = async () => {
    try {
      // TODO: 保存到 API
      console.log('Saving security config:', config);
      alert('安全设置已保存');
    } catch (error) {
      alert('保存失败，请重试');
    }
  };

  return (
    <div className="space-y-8">
      {/* 密码策略 */}
      <section>
        <h3 className="text-lg font-semibold text-gray-900 mb-4 flex items-center">
          <Lock className="w-5 h-5 mr-2 text-blue-600" />
          密码策略
        </h3>
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              最小密码长度
            </label>
            <input
              type="number"
              value={config.passwordPolicy.minLength}
              onChange={(e) =>
                handleChange(
                  'passwordPolicy',
                  'minLength',
                  parseInt(e.target.value)
                )
              }
              className="w-32 px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              min="6"
              max="32"
            />
          </div>
          <div className="space-y-2">
            <label className="flex items-center space-x-3">
              <input
                type="checkbox"
                checked={config.passwordPolicy.requireUppercase}
                onChange={(e) =>
                  handleChange(
                    'passwordPolicy',
                    'requireUppercase',
                    e.target.checked
                  )
                }
                className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
              />
              <span className="text-sm text-gray-700">要求大写字母</span>
            </label>
            <label className="flex items-center space-x-3">
              <input
                type="checkbox"
                checked={config.passwordPolicy.requireLowercase}
                onChange={(e) =>
                  handleChange(
                    'passwordPolicy',
                    'requireLowercase',
                    e.target.checked
                  )
                }
                className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
              />
              <span className="text-sm text-gray-700">要求小写字母</span>
            </label>
            <label className="flex items-center space-x-3">
              <input
                type="checkbox"
                checked={config.passwordPolicy.requireNumbers}
                onChange={(e) =>
                  handleChange('passwordPolicy', 'requireNumbers', e.target.checked)
                }
                className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
              />
              <span className="text-sm text-gray-700">要求数字</span>
            </label>
            <label className="flex items-center space-x-3">
              <input
                type="checkbox"
                checked={config.passwordPolicy.requireSpecialChars}
                onChange={(e) =>
                  handleChange(
                    'passwordPolicy',
                    'requireSpecialChars',
                    e.target.checked
                  )
                }
                className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
              />
              <span className="text-sm text-gray-700">要求特殊字符</span>
            </label>
          </div>
        </div>
      </section>

      {/* 会话设置 */}
      <section>
        <h3 className="text-lg font-semibold text-gray-900 mb-4">会话设置</h3>
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              会话超时时间（分钟）
            </label>
            <input
              type="number"
              value={config.sessionTimeout}
              onChange={(e) =>
                handleChange('sessionTimeout', 'sessionTimeout', parseInt(e.target.value))
              }
              className="w-32 px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              min="5"
              max="1440"
            />
            <p className="text-xs text-gray-500 mt-1">
              用户在指定时间无操作后将自动登出
            </p>
          </div>
          <label className="flex items-center space-x-3">
            <input
              type="checkbox"
              checked={config.twoFactorAuth}
              onChange={(e) =>
                handleChange('twoFactorAuth', 'twoFactorAuth', e.target.checked)
              }
              className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
            />
            <div>
              <span className="text-sm text-gray-700">启用双因素认证</span>
              <p className="text-xs text-gray-500">
                要求用户使用手机应用或邮箱验证码进行二次验证
              </p>
            </div>
          </label>
        </div>
      </section>

      {/* API 限流 */}
      <section>
        <h3 className="text-lg font-semibold text-gray-900 mb-4">API 限流</h3>
        <div className="space-y-4">
          <label className="flex items-center space-x-3">
            <input
              type="checkbox"
              checked={config.apiRateLimit.enabled}
              onChange={(e) =>
                handleChange('apiRateLimit', 'enabled', e.target.checked)
              }
              className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
            />
            <span className="text-sm text-gray-700">启用 API 请求限流</span>
          </label>
          {config.apiRateLimit.enabled && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                每分钟最大请求数
              </label>
              <input
                type="number"
                value={config.apiRateLimit.requestsPerMinute}
                onChange={(e) =>
                  handleChange(
                    'apiRateLimit',
                    'requestsPerMinute',
                    parseInt(e.target.value)
                  )
                }
                className="w-32 px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                min="1"
                max="1000"
              />
            </div>
          )}
        </div>
      </section>

      {/* IP 白名单 */}
      <section>
        <h3 className="text-lg font-semibold text-gray-900 mb-4">IP 白名单</h3>
        <div className="space-y-3">
          <div className="flex space-x-2">
            <input
              type="text"
              value={newIpWhitelist}
              onChange={(e) => setNewIpWhitelist(e.target.value)}
              onKeyPress={(e) => e.key === 'Enter' && handleAddIpWhitelist()}
              className="flex-1 px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              placeholder="输入 IP 地址或 CIDR (如: 192.168.1.0/24)"
            />
            <button
              onClick={handleAddIpWhitelist}
              className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
            >
              添加
            </button>
          </div>
          {config.ipWhitelist.length > 0 ? (
            <div className="space-y-2">
              {config.ipWhitelist.map((ip, index) => (
                <div
                  key={index}
                  className="flex items-center justify-between bg-gray-50 px-3 py-2 rounded-lg"
                >
                  <span className="text-sm text-gray-700 font-mono">{ip}</span>
                  <button
                    onClick={() => handleRemoveIpWhitelist(ip)}
                    className="text-red-600 hover:text-red-800 text-sm"
                  >
                    移除
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-gray-500">暂无 IP 白名单</p>
          )}
        </div>
      </section>

      {/* 加密密钥 */}
      <section>
        <h3 className="text-lg font-semibold text-gray-900 mb-4 flex items-center">
          <Key className="w-5 h-5 mr-2 text-blue-600" />
          加密密钥
        </h3>
        <div className="space-y-3">
          <div className="relative">
            <input
              type={showEncryptionKey ? 'text' : 'password'}
              value={config.encryptionKey}
              onChange={(e) =>
                handleChange('encryptionKey', 'encryptionKey', e.target.value)
              }
              className="w-full px-3 py-2 pr-10 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              placeholder="输入用于数据加密的密钥"
            />
            <button
              type="button"
              onClick={() => setShowEncryptionKey(!showEncryptionKey)}
              className="absolute right-2 top-2 text-gray-500 hover:text-gray-700"
            >
              {showEncryptionKey ? (
                <EyeOff className="w-5 h-5" />
              ) : (
                <Eye className="w-5 h-5" />
              )}
            </button>
          </div>
          <p className="text-xs text-gray-500">
            此密钥用于加密敏感数据，请妥善保管。修改密钥可能导致已加密数据无法解密。
          </p>
        </div>
      </section>

      {/* 保存按钮 */}
      <div className="pt-4 border-t border-gray-200">
        <button
          onClick={handleSave}
          className="px-6 py-2 bg-blue-600 text-white font-medium rounded-lg hover:bg-blue-700 transition-colors"
        >
          保存设置
        </button>
      </div>
    </div>
  );
}
