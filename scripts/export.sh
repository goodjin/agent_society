#!/bin/bash

###############################################################################
# Data Export Script
#
# This script exports AI Society data to a compressed archive.
#
# Usage:
#   ./scripts/export.sh [options]
#
# Options:
#   -o, --output DIR     Output directory (default: auto-generated)
#   --no-database        Skip database export
#   --no-conversations   Skip conversations export
#   --no-workspaces      Skip workspaces export
#   --no-artifacts       Skip artifacts export
#   --agent-id ID        Filter by agent ID
#   --after-date DATE    Filter by date (YYYY-MM-DD)
#   --before-date DATE   Filter by date (YYYY-MM-DD)
#   --format FORMAT      Output format (tar.gz|zip|directory)
#   -h, --help           Show this help message
###############################################################################

set -e

# Default values
OUTPUT=""
INCLUDE_DATABASE="true"
INCLUDE_CONVERSATIONS="true"
INCLUDE_WORKSPACES="true"
INCLUDE_ARTIFACTS="true"
AGENT_ID=""
AFTER_DATE=""
BEFORE_DATE=""
FORMAT="tar.gz"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Parse command line arguments
while [[ $# -gt 0 ]]; do
    case $1 in
        -o|--output)
            OUTPUT="$2"
            shift 2
            ;;
        --no-database)
            INCLUDE_DATABASE="false"
            shift
            ;;
        --no-conversations)
            INCLUDE_CONVERSATIONS="false"
            shift
            ;;
        --no-workspaces)
            INCLUDE_WORKSPACES="false"
            shift
            ;;
        --no-artifacts)
            INCLUDE_ARTIFACTS="false"
            shift
            ;;
        --agent-id)
            AGENT_ID="$2"
            shift 2
            ;;
        --after-date)
            AFTER_DATE="$2"
            shift 2
            ;;
        --before-date)
            BEFORE_DATE="$2"
            shift 2
            ;;
        --format)
            FORMAT="$2"
            shift 2
            ;;
        -h|--help)
            echo "Usage: $0 [options]"
            echo ""
            echo "Options:"
            echo "  -o, --output DIR     Output directory (default: auto-generated)"
            echo "  --no-database        Skip database export"
            echo "  --no-conversations   Skip conversations export"
            echo "  --no-workspaces      Skip workspaces export"
            echo "  --no-artifacts       Skip artifacts export"
            echo "  --agent-id ID        Filter by agent ID"
            echo "  --after-date DATE    Filter by date (YYYY-MM-DD)"
            echo "  --before-date DATE   Filter by date (YYYY-MM-DD)"
            echo "  --format FORMAT      Output format (tar.gz|zip|directory)"
            echo "  -h, --help           Show this help message"
            exit 0
            ;;
        *)
            echo -e "${RED}Unknown option: $1${NC}"
            echo "Use -h or --help for usage information"
            exit 1
            ;;
    esac
done

# Show export info
echo -e "${BLUE}=== AI Society Data Export ===${NC}"
echo ""
echo -e "${YELLOW}Export options:${NC}"
echo "  Database: $INCLUDE_DATABASE"
echo "  Conversations: $INCLUDE_CONVERSATIONS"
echo "  Workspaces: $INCLUDE_WORKSPACES"
echo "  Artifacts: $INCLUDE_ARTIFACTS"
if [ -n "$AGENT_ID" ]; then
    echo "  Agent ID: $AGENT_ID"
fi
if [ -n "$AFTER_DATE" ]; then
    echo "  After date: $AFTER_DATE"
fi
if [ -n "$BEFORE_DATE" ]; then
    echo "  Before date: $BEFORE_DATE"
fi
echo "  Format: $FORMAT"
echo ""

# Run export using TypeScript directly
echo -e "${BLUE}Starting export...${NC}"
echo ""

# Create a temporary TypeScript file to run the export
cat > /tmp/temp_export.ts << 'EOF_EXPORT'
import { exportData } from './src/platform/utils/export/index.js';

const options = {
  output: process.env.OUTPUT || undefined,
  includeDatabase: process.env.INCLUDE_DATABASE !== 'false',
  includeConversations: process.env.INCLUDE_CONVERSATIONS !== 'false',
  includeWorkspaces: process.env.INCLUDE_WORKSPACES !== 'false',
  includeArtifacts: process.env.INCLUDE_ARTIFACTS !== 'false',
  agentId: process.env.AGENT_ID || undefined,
  afterDate: process.env.AFTER_DATE ? new Date(process.env.AFTER_DATE) : undefined,
  beforeDate: process.env.BEFORE_DATE ? new Date(process.env.BEFORE_DATE) : undefined,
  format: (process.env.FORMAT as any) || 'tar.gz',
  showProgress: true,
};

const result = await exportData(options, (progress) => {
  console.log(`[${progress.percentage}%] ${progress.stage}`);
});

console.log(JSON.stringify(result));
EOF_EXPORT

# Set environment variables and run
export OUTPUT="$OUTPUT"
export INCLUDE_DATABASE="$INCLUDE_DATABASE"
export INCLUDE_CONVERSATIONS="$INCLUDE_CONVERSATIONS"
export INCLUDE_WORKSPACES="$INCLUDE_WORKSPACES"
export INCLUDE_ARTIFACTS="$INCLUDE_ARTIFACTS"
export AGENT_ID="$AGENT_ID"
export AFTER_DATE="$AFTER_DATE"
export BEFORE_DATE="$BEFORE_DATE"
export FORMAT="$FORMAT"

# Run the export
RESULT=$(bun run /tmp/temp_export.ts 2>&1)

# Check result
if echo "$RESULT" | grep -q '"success":true'; then
    echo ""
    echo -e "${GREEN}✓ Export completed successfully!${NC}"
    echo ""

    ARCHIVE_PATH=$(echo "$RESULT" | grep -o '"archivePath":"[^"]*"' | cut -d'"' -f4)
    DURATION=$(echo "$RESULT" | grep -o '"duration":[0-9]*' | cut -d':' -f2)

    if [ -n "$ARCHIVE_PATH" ]; then
        echo -e "${YELLOW}Archive location:${NC} $ARCHIVE_PATH"
    fi

    if [ -n "$DURATION" ]; then
        SECONDS=$((DURATION / 1000))
        echo -e "${YELLOW}Duration:${NC} ${SECONDS}s"
    fi

    # Show archive info if exists
    if [ -n "$ARCHIVE_PATH" ] && [ -f "$ARCHIVE_PATH" ]; then
        SIZE=$(du -h "$ARCHIVE_PATH" | cut -f1)
        echo -e "${YELLOW}Archive size:${NC} $SIZE"
    fi

    echo ""
    exit 0
else
    echo ""
    echo -e "${RED}✗ Export failed!${NC}"
    ERROR=$(echo "$RESULT" | grep -o '"error":"[^"]*"' | cut -d'"' -f4 || echo "Unknown error")
    echo -e "${RED}Error: $ERROR${NC}"
    echo ""
    exit 1
fi
