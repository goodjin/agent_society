/**
 * 管理功能测试脚本
 *
 * 用于验证任务管理和工件管理 API 的基本功能
 */

// 测试导入
console.log('Testing module imports...');

try {
  // 测试类型导入
  const taskTypes = await import('./src/platform/services/http/types/task.types.js');
  console.log('✓ Task types imported successfully');

  const artifactTypes = await import('./src/platform/services/http/types/artifact.types.js');
  console.log('✓ Artifact types imported successfully');

  // 测试服务导入
  const { TasksService } = await import('./src/platform/services/http/services/tasks_service.js');
  console.log('✓ TasksService imported successfully');

  const { ArtifactsService } = await import('./src/platform/services/http/services/artifacts_service.js');
  console.log('✓ ArtifactsService imported successfully');

  // 测试控制器导入
  const { TasksController } = await import('./src/platform/services/http/controllers/tasks_controller.js');
  console.log('✓ TasksController imported successfully');

  const { ArtifactsController } = await import('./src/platform/services/http/controllers/artifacts_controller.js');
  console.log('✓ ArtifactsController imported successfully');

  // 测试扩展导入
  const { addManagementAPIToServer } = await import('./src/platform/services/http/management_api_extension.js');
  console.log('✓ Management API extension imported successfully');

  // 测试路由导入
  const { registerTasksRoutes } = await import('./src/platform/routes/tasks.js');
  console.log('✓ Tasks routes imported successfully');

  const { registerArtifactsRoutes } = await import('./src/platform/routes/artifacts.js');
  console.log('✓ Artifacts routes imported successfully');

  console.log('\n✅ All modules imported successfully!');
  console.log('\n📋 Summary:');
  console.log('  - Task types: ✓');
  console.log('  - Artifact types: ✓');
  console.log('  - Tasks Service: ✓');
  console.log('  - Artifacts Service: ✓');
  console.log('  - Tasks Controller: ✓');
  console.log('  - Artifacts Controller: ✓');
  console.log('  - Management API Extension: ✓');
  console.log('  - Task Routes: ✓');
  console.log('  - Artifact Routes: ✓');

  console.log('\n📝 Next steps:');
  console.log('  1. Build the project: bun run build');
  console.log('  2. Run tests: bun test');
  console.log('  3. Start the server: bun start');
  console.log('  4. Test the APIs:');
  console.log('     - Tasks: GET http://localhost:6000/api/v1/tasks');
  console.log('     - Artifacts: GET http://localhost:6000/api/v1/artifacts');

} catch (error) {
  console.error('❌ Import failed:', error.message);
  console.error('\nStack trace:', error.stack);
  process.exit(1);
}
