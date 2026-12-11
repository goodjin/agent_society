import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import { ThemeProvider } from './providers/ThemeProvider'
import { ErrorBoundary } from './providers/ErrorBoundary'

// 获取根元素
const rootElement = document.getElementById('root')
if (!rootElement) {
  throw new Error('Failed to find the root element')
}

// 创建根节点
const root = createRoot(rootElement)

// 渲染应用
root.render(
  <StrictMode>
    <ErrorBoundary>
      <ThemeProvider>
        <App />
      </ThemeProvider>
    </ErrorBoundary>
  </StrictMode>
)

// 开发环境下的热模块替换
if (import.meta.hot) {
  import.meta.hot.accept()
}
