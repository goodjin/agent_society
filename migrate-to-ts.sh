#!/bin/bash
# 批量将 JavaScript 文件重命名为 TypeScript
# 这个脚本不会添加类型注解，只是重命名文件

set -e

echo "开始批量重命名 JavaScript 文件为 TypeScript..."

# 查找所有 .js 文件（排除 node_modules 和 dist）
find /Users/cat/gitee/agent_society/src -name "*.js" -type f | while read -r file; do
  # 跳过 node_modules 和 dist
  if [[ "$file" == *"node_modules"* ]] || [[ "$file" == *"dist"* ]]; then
    continue
  fi

  # 计算对应的 .ts 文件名
  ts_file="${file%.js}.ts"

  # 如果 .ts 文件不存在，重命名
  if [ ! -f "$ts_file" ]; then
    echo "重命名: $file -> $ts_file"
    mv "$file" "$ts_file"
  fi
done

echo "批量重命名完成！"
echo "注意：这只是重命名文件，没有添加类型注解。"
echo "你需要手动为每个文件添加类型注解。"
