#!/bin/bash

# Multimodal 模块快速配置脚本
# 使用方法: ./setup-multimodal.sh <provider> <apiKey>

set -e

PROVIDER=$1
API_KEY=$2

# 检查参数
if [ -z "$PROVIDER" ] || [ -z "$API_KEY" ]; then
    echo "❌ 使用方法: $0 <provider> <apiKey>"
    echo ""
    echo "支持的提供商:"
    echo "  - bigmodel-cogview-4     (智谱AI 文生图)"
    echo "  - bigmodel-glm-image     (智谱AI 图生图)"
    echo "  - bigmodel-glm-4v-flash  (智谱AI 图片解读)"
    echo "  - minimax-token-plan     (MiniMax Token Plan: 图片、视频、TTS)"
    echo ""
    echo "示例:"
    echo "  $0 bigmodel-cogview-4 your-api-key-here"
    echo "  $0 minimax-token-plan your-token-plan-key"
    exit 1
fi

# 配置文件路径
CONFIG_FILE="$HOME/.agent-society/multimodal_services.json"

# 确保配置目录存在
mkdir -p "$HOME/.agent-society"

# 根据提供商生成配置
case $PROVIDER in
    bigmodel-cogview-4)
        SERVICE_CONFIG='{
          "id": "bigmodel-cogview-4",
          "name": "BigModel CogView-4",
          "provider": "bigmodel",
          "weight": 100,
          "type": "text_to_image",
          "apiKey": "'$API_KEY'",
          "baseURL": "https://open.bigmodel.cn/api/paas/v4/images/generations",
          "model": "cogview-4",
          "capabilities": ["text_to_image"],
          "description": "智谱AI文生图模型"
        }'
        ;;

    bigmodel-glm-image)
        SERVICE_CONFIG='{
          "id": "bigmodel-glm-image",
          "name": "BigModel GLM-Image",
          "provider": "bigmodel",
          "weight": 100,
          "type": "text_to_image",
          "apiKey": "'$API_KEY'",
          "baseURL": "https://open.bigmodel.cn/api/paas/v4/images/generations",
          "model": "glm-image",
          "capabilities": ["text_to_image", "image_to_image"],
          "description": "智谱新一代图像生成模型"
        }'
        ;;

    bigmodel-glm-4v-flash)
        SERVICE_CONFIG='{
          "id": "bigmodel-glm-4v-flash",
          "name": "BigModel GLM-4V-Flash",
          "provider": "bigmodel",
          "weight": 100,
          "type": "image_understanding",
          "apiKey": "'$API_KEY'",
          "baseURL": "https://open.bigmodel.cn/api/paas/v4/chat/completions",
          "model": "glm-4v-flash",
          "capabilities": ["image_understanding"],
          "description": "智谱免费视觉理解模型"
        }'
        ;;

    minimax-token-plan)
        SERVICE_CONFIG='{
          "id": "minimaxi-txt2img-v1",
          "weight": 100,
          "apiKey": "'$API_KEY'",
          "baseURL": "https://api.minimaxi.com/v1",
          "groupId": ""
        },
        {
          "id": "minimaxi-img2img-v1",
          "weight": 100,
          "apiKey": "'$API_KEY'",
          "baseURL": "https://api.minimaxi.com/v1",
          "groupId": ""
        },
        {
          "id": "minimaxi-image-understanding",
          "weight": 100,
          "apiKey": "'$API_KEY'",
          "baseURL": "https://api.minimaxi.com/v1",
          "groupId": ""
        },
        {
          "id": "minimaxi-txt2vid-v1",
          "weight": 100,
          "apiKey": "'$API_KEY'",
          "baseURL": "https://api.minimaxi.com/v1",
          "groupId": ""
        },
        {
          "id": "minimaxi-img2vid-v1",
          "weight": 100,
          "apiKey": "'$API_KEY'",
          "baseURL": "https://api.minimaxi.com/v1",
          "groupId": ""
        },
        {
          "id": "minimaxi-vid-understanding",
          "weight": 100,
          "apiKey": "'$API_KEY'",
          "baseURL": "https://api.minimaxi.com/v1",
          "groupId": ""
        },
        {
          "id": "minimaxi-tts-v1",
          "weight": 100,
          "apiKey": "'$API_KEY'",
          "baseURL": "https://api.minimaxi.com/v1",
          "groupId": ""
        }'
        ;;

    *)
        echo "❌ 不支持的提供商: $PROVIDER"
        echo "支持的提供商: bigmodel-cogview-4, bigmodel-glm-image, bigmodel-glm-4v-flash, minimax-token-plan"
        exit 1
        ;;
esac

# 写入配置文件
cat > "$CONFIG_FILE" << EOF
{
  "version": "1.0",
  "description": "多模态服务本地配置 - API Keys 在此处配置",
  "services": [
    $SERVICE_CONFIG
  ]
}
EOF

echo "✅ 配置已写入: $CONFIG_FILE"
echo ""
echo "服务配置:"
printf '{"services":[%s]}\n' "$SERVICE_CONFIG" | jq '.services'
echo ""
echo "📝 下一步:"
echo "  1. 重启 Agent Society"
echo "  2. 检查日志确认模块加载成功"
echo "  3. 测试图片生成功能"
