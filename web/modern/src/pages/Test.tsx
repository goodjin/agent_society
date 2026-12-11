import { useState } from 'react'
import { Layout } from '../components/layout/Layout'
import { Button } from '../components/Button'
import { Loading } from '../components/Loading'
import { Modal } from '../components/common/Modal'
import { StatusBadge } from '../components/common/StatusBadge'
import Card from '../components/ui/Card'
import Badge from '../components/ui/Badge'
import Spinner from '../components/ui/Spinner'

/**
 * 测试页面
 * 用于测试各种 UI 组件和功能
 */
export function Test() {
  const [showModal, setShowModal] = useState(false)
  const [isLoading, setIsLoading] = useState(false)

  // Toast 测试函数
  const testToasts = () => {
    // TODO: Implement proper toast notification system
    console.log('Toast test: success')
    console.log('Toast test: error')
    console.log('Toast test: info')
    console.log('Toast test: warning')
  }

  // Loading 测试函数
  const testLoading = () => {
    setIsLoading(true)
    setTimeout(() => setIsLoading(false), 3000)
  }

  // Modal 测试函数
  const testModal = () => {
    setShowModal(true)
  }

  return (
    <Layout>
      <div className="container mx-auto px-4 py-8">
        <div className="mb-8">
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-2">
            组件测试页面
          </h1>
          <p className="text-gray-600 dark:text-gray-400">
            用于测试各种 UI 组件和功能
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          {/* Toast 测试 */}
          <Card title="Toast 通知" className="p-6">
            <div className="space-y-4">
              <p className="text-sm text-gray-600 dark:text-gray-400">
                测试 Toast 通知组件的各种状态
              </p>
              <div className="flex flex-wrap gap-2">
                <Button onClick={testToasts}>显示所有 Toast</Button>
              </div>
            </div>
          </Card>

          {/* Loading 测试 */}
          <Card title="Loading 加载" className="p-6">
            <div className="space-y-4">
              <p className="text-sm text-gray-600 dark:text-gray-400">
                测试 Loading 加载组件
              </p>
              <div className="flex flex-wrap gap-2">
                <Button onClick={testLoading}>显示 Loading (3秒)</Button>
              </div>
              {isLoading && <Loading />}
            </div>
          </Card>

          {/* Modal 测试 */}
          <Card title="Modal 模态框" className="p-6">
            <div className="space-y-4">
              <p className="text-sm text-gray-600 dark:text-gray-400">
                测试 Modal 模态框组件
              </p>
              <div className="flex flex-wrap gap-2">
                <Button onClick={testModal}>打开模态框</Button>
              </div>
            </div>
          </Card>

          {/* Badge 测试 */}
          <Card title="Badge 徽章" className="p-6">
            <div className="space-y-4">
              <p className="text-sm text-gray-600 dark:text-gray-400">
                测试 Badge 徽章组件
              </p>
              <div className="flex flex-wrap gap-2">
                <Badge variant="default">Default</Badge>
                <Badge variant="success">Success</Badge>
                <Badge variant="warning">Warning</Badge>
                <Badge variant="error">Error</Badge>
                <Badge variant="info">Info</Badge>
              </div>
            </div>
          </Card>

          {/* StatusBadge 测试 */}
          <Card title="StatusBadge 状态徽章" className="p-6">
            <div className="space-y-4">
              <p className="text-sm text-gray-600 dark:text-gray-400">
                测试 StatusBadge 状态徽章组件
              </p>
              <div className="flex flex-wrap gap-2">
                <StatusBadge status="active" />
                <StatusBadge status="idle" />
                <StatusBadge status="error" />
                <StatusBadge status="offline" />
              </div>
            </div>
          </Card>

          {/* Spinner 测试 */}
          <Card title="Spinner 加载指示器" className="p-6">
            <div className="space-y-4">
              <p className="text-sm text-gray-600 dark:text-gray-400">
                测试 Spinner 加载指示器组件
              </p>
              <div className="flex flex-wrap gap-4 items-center">
                <Spinner size="sm" />
                <Spinner size="md" />
                <Spinner size="lg" />
              </div>
            </div>
          </Card>

          {/* Button 测试 */}
          <Card title="Button 按钮" className="p-6">
            <div className="space-y-4">
              <p className="text-sm text-gray-600 dark:text-gray-400">
                测试 Button 按钮组件
              </p>
              <div className="flex flex-wrap gap-2">
                <Button variant="primary">Primary</Button>
                <Button variant="secondary">Secondary</Button>
                <Button variant="danger">Danger</Button>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm">Small</Button>
                <Button size="md">Medium</Button>
                <Button size="lg">Large</Button>
              </div>
            </div>
          </Card>

          {/* 主题切换测试 */}
          <Card title="主题切换" className="p-6">
            <div className="space-y-4">
              <p className="text-sm text-gray-600 dark:text-gray-400">
                测试主题切换功能（在顶部导航栏）
              </p>
              <div className="text-sm text-gray-500 dark:text-gray-400">
                点击右上角的主题切换按钮来测试明暗主题
              </div>
            </div>
          </Card>
        </div>

        {/* 测试模态框 */}
        <Modal
          isOpen={showModal}
          onClose={() => setShowModal(false)}
          title="测试模态框"
        >
          <div className="space-y-4">
            <p className="text-gray-700 dark:text-gray-300">
              这是一个测试模态框，用于验证 Modal 组件的功能。
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setShowModal(false)}>
                取消
              </Button>
              <Button variant="primary" onClick={() => setShowModal(false)}>
                确认
              </Button>
            </div>
          </div>
        </Modal>
      </div>
    </Layout>
  )
}

export default Test
