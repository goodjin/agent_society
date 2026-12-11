import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Layout } from './components/layout/Layout';
import ToastContainer from './components/ui/ToastContainer';
import { Loading } from './components/Loading';
import { toastStore, type ToastItem } from './store';

// Lazy load all page components
const Dashboard = lazy(() =>
  import('./pages/Dashboard').then(m => ({ default: m.Dashboard }))
);
const Agents = lazy(() =>
  import('./pages/Agents').then(m => ({ default: m.Agents }))
);
const Workspace = lazy(() =>
  import('./pages/Workspace').then(m => ({ default: m.Workspace }))
);
const Home = lazy(() =>
  import('./pages/Home').then(m => ({ default: m.Home }))
);
const Tasks = lazy(() =>
  import('./pages/Tasks').then(m => ({ default: m.Tasks }))
);
const Artifacts = lazy(() =>
  import('./pages/Artifacts').then(m => ({ default: m.Artifacts }))
);
const Monitoring = lazy(() =>
  import('./pages/Monitoring').then(m => ({ default: m.Monitoring }))
);
const Settings = lazy(() =>
  import('./pages/Settings').then(m => ({ default: m.Settings }))
);
const Messages = lazy(() =>
  import('./pages/Messages').then(m => ({ default: m.Messages }))
);
const NotFound = lazy(() =>
  import('./pages/NotFound').then(m => ({ default: m.NotFound }))
);
const Test = lazy(() =>
  import('./pages/Test').then(m => ({ default: m.Test }))
);

// Loading fallback component
const PageLoader = () => (
  <div className="flex items-center justify-center min-h-screen">
    <Loading />
  </div>
);

/**
 * 应用主组件
 * 包含所有路由配置和全局组件
 * 所有页面组件都使用懒加载以提高初始加载性能
 */
function App() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    // Subscribe to toast store updates
    const unsubscribe = toastStore.subscribe(() => {
      setToasts([...toastStore.getState().toasts]);
    });

    // Initialize with current toasts
    setToasts([...toastStore.getState().toasts]);

    return unsubscribe;
  }, []);

  const handleToastClose = (id: string) => {
    toastStore.setState({
      toasts: toastStore.getState().toasts.filter(t => t.id !== id),
    });
  };

  return (
    <>
      {/* Toast 通知容器 */}
      <ToastContainer toasts={toasts} onClose={handleToastClose} />

      {/* 路由配置 */}
      <HashRouter>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            {/* 主要页面路由 - 使用懒加载 */}
            <Route
              path="/"
              element={
                <Layout>
                  <Workspace />
                </Layout>
              }
            />
            <Route
              path="/dashboard"
              element={
                <Layout>
                  <Dashboard />
                </Layout>
              }
            />
            <Route
              path="/home"
              element={
                <Layout>
                  <Home />
                </Layout>
              }
            />
            <Route
              path="/agents"
              element={
                <Layout>
                  <Agents />
                </Layout>
              }
            />
            <Route
              path="/tasks"
              element={
                <Layout>
                  <Tasks />
                </Layout>
              }
            />
            <Route
              path="/artifacts"
              element={
                <Layout>
                  <Artifacts />
                </Layout>
              }
            />
            <Route
              path="/monitoring"
              element={
                <Layout>
                  <Monitoring />
                </Layout>
              }
            />
            <Route
              path="/settings"
              element={
                <Layout>
                  <Settings />
                </Layout>
              }
            />

            {/* 消息中心 */}
            <Route
              path="/messages"
              element={
                <Layout>
                  <Messages />
                </Layout>
              }
            />

            {/* 测试页面 */}
            <Route
              path="/test"
              element={
                <Layout>
                  <Test />
                </Layout>
              }
            />
            <Route
              path="/analytics"
              element={
                <Layout>
                  <div className="flex items-center justify-center h-full">
                    <div className="text-center py-12 text-gray-500">
                      <div className="text-6xl mb-4">📊</div>
                      <h2 className="text-xl font-semibold mb-2">数据分析</h2>
                      <p>功能开发中，敬请期待...</p>
                    </div>
                  </div>
                </Layout>
              }
            />

            {/* 404 页面 - 必须放在最后 */}
            <Route path="/404" element={<NotFound />} />
            <Route path="*" element={<Navigate to="/404" replace />} />
          </Routes>
        </Suspense>
      </HashRouter>
    </>
  );
}

export default App;
