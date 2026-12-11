#!/bin/bash
# 开发环境启动脚本
#
# 功能：
# - 运行代码检查
# - 运行测试
# - 构建项目
# - 启动开发服务器
#
# 使用方法：
# ./scripts/dev.sh [--skip-lint] [--skip-test] [--skip-build]

set -e

# 颜色定义
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# 参数解析
SKIP_LINT=false
SKIP_TEST=false
SKIP_BUILD=false

for arg in "$@"; do
  case $arg in
    --skip-lint)
      SKIP_LINT=true
      shift
      ;;
    --skip-test)
      SKIP_TEST=true
      shift
      ;;
    --skip-build)
      SKIP_BUILD=true
      shift
      ;;
    *)
      # Unknown option
      ;;
  esac
done

echo -e "${BLUE}========================================${NC}"
echo -e "${BLUE}🚀 Starting Development Environment${NC}"
echo -e "${BLUE}========================================${NC}"
echo ""

# 1. 代码检查
if [ "$SKIP_LINT" = false ]; then
  echo -e "${YELLOW}📝 Running linters...${NC}"
  if npm run lint; then
    echo -e "${GREEN}✅ Linting passed${NC}"
  else
    echo -e "${RED}❌ Linting failed${NC}"
    echo -e "${YELLOW}Run 'npm run lint:fix' to auto-fix issues${NC}"
    exit 1
  fi
  echo ""
else
  echo -e "${YELLOW}⏭️  Skipping linting${NC}"
  echo ""
fi

# 2. 类型检查
echo -e "${YELLOW}🔍 Running TypeScript type check...${NC}"
if npm run type-check; then
  echo -e "${GREEN}✅ Type check passed${NC}"
else
  echo -e "${RED}❌ Type check failed${NC}"
  exit 1
fi
echo ""

# 3. 运行测试
if [ "$SKIP_TEST" = false ]; then
  echo -e "${YELLOW}🧪 Running tests...${NC}"
  if npm run test; then
    echo -e "${GREEN}✅ Tests passed${NC}"
  else
    echo -e "${RED}❌ Tests failed${NC}"
    exit 1
  fi
  echo ""
else
  echo -e "${YELLOW}⏭️  Skipping tests${NC}"
  echo ""
fi

# 4. 构建项目
if [ "$SKIP_BUILD" = false ]; then
  echo -e "${YELLOW}📦 Building project...${NC}"
  if npm run build; then
    echo -e "${GREEN}✅ Build completed${NC}"
  else
    echo -e "${RED}❌ Build failed${NC}"
    exit 1
  fi
  echo ""
else
  echo -e "${YELLOW}⏭️  Skipping build${NC}"
  echo ""
fi

# 5. 启动开发服务器
echo -e "${BLUE}========================================${NC}"
echo -e "${GREEN}🎉 Starting development server...${NC}"
echo -e "${BLUE}========================================${NC}"
echo ""

npm run dev
