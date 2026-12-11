import React from 'react';
import { Link, useLocation } from 'react-router-dom';

interface LayoutProps {
  children: React.ReactNode;
}

const navigation = [
  { name: '会话', href: '/' },
  { name: '仪表盘', href: '/dashboard' },
  { name: '智能体', href: '/agents' },
  { name: '任务', href: '/tasks' },
  { name: '消息', href: '/messages' },
  { name: '工件', href: '/artifacts' },
  { name: '监控', href: '/monitoring' },
  { name: '设置', href: '/settings' },
];

export const Layout: React.FC<LayoutProps> = ({ children }) => {
  const location = useLocation();

  const isActive = (path: string) => {
    return location.pathname === path;
  };

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
      <header className="sticky top-0 z-50 border-b border-gray-200 bg-white/95 backdrop-blur dark:border-gray-800 dark:bg-gray-950/95">
        <div className="flex h-14 items-center gap-4 px-4 sm:px-6 lg:px-8">
          <Link to="/" className="flex shrink-0 items-center gap-2">
            <div
              className="flex h-8 w-8 items-center justify-center rounded-md text-sm font-bold text-white"
              style={{ background: 'var(--gradient-brand)' }}
            >
              A
            </div>
            <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">
              AgentSociety
            </span>
          </Link>

          <nav className="min-w-0 flex-1 overflow-x-auto">
            <div className="flex items-center gap-1 whitespace-nowrap">
              {navigation.map(item => (
                <Link
                  key={item.name}
                  to={item.href}
                  className={`rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                    isActive(item.href)
                      ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                      : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-300 dark:hover:bg-gray-800 dark:hover:text-gray-100'
                  }`}
                >
                  {item.name}
                </Link>
              ))}
            </div>
          </nav>
        </div>
      </header>

      <main className="p-4 sm:p-6 lg:p-8">{children}</main>
    </div>
  );
};
