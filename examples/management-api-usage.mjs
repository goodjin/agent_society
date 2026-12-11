/**
 * 任务管理和工件管理 API 使用示例
 *
 * 演示如何使用新实现的管理 API
 */

// ============================================
// 1. 集成到 HTTP 服务器
// ============================================

console.log('=== 管理 API 集成示例 ===\n');

// 示例：在 start.js 中扩展 HTTP 服务器
console.log('1. 在 HTTP 服务器启动时扩展：');
console.log(`
  import { addManagementAPIToServer } from './src/platform/services/http/management_api_extension.js';

  // 在创建 HTTP 服务器后
  const server = new HTTPServer({
    port: 6000,
    society: society
  });

  // 添加管理 API 支持
  const { cleanup } = addManagementAPIToServer(server);

  // 正常启动服务器
  await server.start();

  // 服务器关闭时清理
  process.on('SIGTERM', async () => {
    cleanup();
    await server.stop();
  });
`);

// ============================================
// 2. API 端点
// ============================================

console.log('\n2. 可用的 API 端点：');
console.log('\n任务管理 API:');
console.log('  GET    /api/v1/tasks                    - 获取任务列表');
console.log('  GET    /api/v1/tasks/:taskId              - 获取任务详情');
console.log('  POST   /api/v1/tasks/:taskId/resend       - 重新发送任务');
console.log('  POST   /api/v1/tasks/:taskId/cancel      - 取消任务');

console.log('\n工件管理 API:');
console.log('  GET    /api/v1/artifacts                - 获取工件列表');
console.log('  GET    /api/v1/artifacts/:artifactId     - 获取工件详情');
console.log('  GET    /api/v1/artifacts/:artifactId/download   - 下载工件');
console.log('  GET    /api/v1/artifacts/:artifactId/preview   - 获取工件预览');
console.log('  POST   /api/v1/artifacts                - 创建工件');
console.log('  PUT    /api/v1/artifacts/:artifactId     - 更新工件');
console.log('  DELETE /api/v1/artifacts/:artifactId     - 删除工件');

// ============================================
// 3. API 使用示例
// ============================================

console.log('\n3. API 使用示例：');

console.log('\n获取任务列表（分页）:');
console.log(`
  curl -X GET "http://localhost:6000/api/v1/tasks?page=1&pageSize=20&sort=-createdAt"
`);

console.log('\n过滤任务（按状态）:');
console.log(`
  curl -X GET "http://localhost:6000/api/v1/tasks?filter=status:eq:running"
`);

console.log('\n获取任务详情:');
console.log(`
  curl -X GET "http://localhost:6000/api/v1/tasks/task_xxx"
`);

console.log('\n重新发送任务:');
console.log(`
  curl -X POST "http://localhost:6000/api/v1/tasks/task_xxx/resend" \\
    -H "Content-Type: application/json" \\
    -d '{"reason": "修复后重试", "resetState": true}'
`);

console.log('\n取消任务:');
console.log(`
  curl -X POST "http://localhost:6000/api/v1/tasks/task_xxx/cancel" \\
    -H "Content-Type: application/json" \\
    -d '{"reason": "不再需要"}'
`);

console.log('\n获取工件列表:');
console.log(`
  curl -X GET "http://localhost:6000/api/v1/artifacts?page=1&pageSize=20"
`);

console.log('\n创建工件:');
console.log(`
  curl -X POST "http://localhost:6000/api/v1/artifacts" \\
    -H "Content-Type: application/json" \\
    -d '{
      "name": "example.ts",
      "type": "code",
      "content": "export function example() { return true; }",
      "description": "示例文件",
      "tags": ["typescript", "example"]
    }'
`);

console.log('\n下载工件:');
console.log(`
  curl -X GET "http://localhost:6000/api/v1/artifacts/artifact_xxx/download" \\
    --output downloaded-file.ts
`);

console.log('\n更新工件:');
console.log(`
  curl -X PUT "http://localhost:6000/api/v1/artifacts/artifact_xxx" \\
    -H "Content-Type: application/json" \\
    -d '{
      "name": "updated-name.ts",
      "description": "更新后的描述"
    }'
`);

console.log('\n删除工件:');
console.log(`
  curl -X DELETE "http://localhost:6000/api/v1/artifacts/artifact_xxx"
`);

// ============================================
// 4. 响应格式
// ============================================

console.log('\n4. 响应格式示例：');

console.log('\n成功响应:');
console.log(`
{
  "success": true,
  "data": {
    // 响应数据
  },
  "meta": {
    "timestamp": "2026-02-13T10:00:00.000Z",
    "requestId": "req_1234567890_abc123"
  }
}
`);

console.log('\n错误响应:');
console.log(`
{
  "success": false,
  "error": {
    "code": "NOT_FOUND",
    "message": "Task not found",
    "timestamp": "2026-02-13T10:00:00.000Z"
  },
  "meta": {
    "timestamp": "2026-02-13T10:00:00.000Z",
    "requestId": "req_1234567890_abc123"
  }
}
`);

console.log('\n分页响应:');
console.log(`
{
  "success": true,
  "data": {
    "items": [],
    "page": 1,
    "pageSize": 20,
    "totalPages": 5,
    "totalItems": 100
  }
}
`);

// ============================================
// 5. 过滤和排序
// ============================================

console.log('\n5. 过滤和排序示例：');

console.log('\n任务过滤:');
console.log('  status:eq:running    - 只显示运行中的任务');
console.log('  type:programming     - 只显示编程任务');
console.log('  ownerId:agent123      - 只显示指定所有者的任务');

console.log('\n工件过滤:');
console.log('  type:code            - 只显示代码类型工件');
console.log('  taskId:task123       - 只显示指定任务的工件');
console.log('  tags:tag1,tag2      - 只显示包含指定标签的工件');

console.log('\n排序:');
console.log('  -createdAt            - 按创建时间降序（默认）');
console.log('  createdAt             - 按创建时间升序');
console.log('  -name                 - 按名称降序');

console.log('\n✅ 示例加载完成！');
console.log('\n📝 更多信息请参考:');
console.log('  - 文档: src/platform/services/http/README_MANAGEMENT_API.md');
console.log('  - 实现报告: docs/tasks/IMPLEMENTATION_REPORT_11-04_11-05.md');
