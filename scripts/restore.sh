#!/bin/bash

###############################################################################
# Data Restore Script
#
# This script restores AI Society data from an export archive.
#
# Usage:
#   ./scripts/restore.sh <archive-file> [options]
#
# Arguments:
#   <archive-file>       Path to the export archive file
#
# Options:
#   -p, --preview        Preview mode (show content without importing)
#   -y, --yes            Overwrite existing data without confirmation
#   --no-database        Skip database restore
#   --no-conversations   Skip conversations restore
#   --no-workspaces      Skip workspaces restore
#   --no-artifacts       Skip artifacts restore
#   --conflict MODE      Conflict resolution (overwrite|skip|backup)
#   --backup             Create backup before restore
#   -h, --help           Show this help message
###############################################################################

set -e

# Default values
INPUT=""
PREVIEW="false"
OVERWRITE="false"
INCLUDE_DATABASE="true"
INCLUDE_CONVERSATIONS="true"
INCLUDE_WORKSPACES="true"
INCLUDE_ARTIFACTS="true"
CONFLICT_RESOLUTION="backup"
BACKUP_BEFORE_RESTORE="false"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Parse command line arguments
while [[ $# -gt 0 ]]; do
    case $1 in
        -p|--preview)
            PREVIEW="true"
            shift
            ;;
        -y|--yes|--overwrite)
            OVERWRITE="true"
            shift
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
        --conflict)
            CONFLICT_RESOLUTION="$2"
            shift 2
            ;;
        --backup)
            BACKUP_BEFORE_RESTORE="true"
            shift
            ;;
        -h|--help)
            echo "Usage: $0 <archive-file> [options]"
            echo ""
            echo "Arguments:"
            echo "  <archive-file>       Path to the export archive file"
            echo ""
            echo "Options:"
            echo "  -p, --preview        Preview mode (show content without importing)"
            echo "  -y, --yes            Overwrite existing data without confirmation"
            echo "  --no-database        Skip database restore"
            echo "  --no-conversations   Skip conversations restore"
            echo "  --no-workspaces      Skip workspaces restore"
            echo "  --no-artifacts       Skip artifacts restore"
            echo "  --conflict MODE      Conflict resolution (overwrite|skip|backup)"
            echo "  --backup             Create backup before restore"
            echo "  -h, --help           Show this help message"
            exit 0
            ;;
        -*)
            echo -e "${RED}Unknown option: $1${NC}"
            echo "Use -h or --help for usage information"
            exit 1
            ;;
        *)
            if [ -z "$INPUT" ]; then
                INPUT="$1"
            else
                echo -e "${RED}Multiple input files specified${NC}"
                exit 1
            fi
            shift
            ;;
    esac
done

# Check if input file is specified
if [ -z "$INPUT" ]; then
    echo -e "${RED}Error: No input file specified${NC}"
    echo "Usage: $0 <archive-file> [options]"
    echo "Use -h or --help for usage information"
    exit 1
fi

# Check if input file exists
if [ ! -f "$INPUT" ]; then
    echo -e "${RED}Error: File not found: $INPUT${NC}"
    exit 1
fi

# Show restore info
echo -e "${BLUE}=== AI Society Data Restore ===${NC}"
echo ""
echo -e "${YELLOW}Input file:${NC} $INPUT"
echo -e "${YELLOW}Restore options:${NC}"
echo "  Preview: $PREVIEW"
echo "  Overwrite: $OVERWRITE"
echo "  Database: $INCLUDE_DATABASE"
echo "  Conversations: $INCLUDE_CONVERSATIONS"
echo "  Workspaces: $INCLUDE_WORKSPACES"
echo "  Artifacts: $INCLUDE_ARTIFACTS"
echo "  Conflict resolution: $CONFLICT_RESOLUTION"
echo "  Backup before restore: $BACKUP_BEFORE_RESTORE"
echo ""

# Check if preview mode
if [ "$PREVIEW" = "true" ]; then
    echo -e "${BLUE}Running in preview mode...${NC}"
    echo ""
else
    echo -e "${YELLOW}Warning: This will restore data from the archive and may overwrite existing data.${NC}"
    if [ "$OVERWRITE" = "false" ]; then
        echo -e "${YELLOW}Press Enter to continue or Ctrl+C to cancel...${NC}"
        read
    fi
    echo ""
    echo -e "${BLUE}Starting restore...${NC}"
    echo ""
fi

# Create a temporary TypeScript file to run the restore
cat > /tmp/temp_restore.ts << 'EOF_RESTORE'
import { restoreData } from './src/platform/utils/export/index.js';

const options = {
  input: process.env.INPUT!,
  preview: process.env.PREVIEW === 'true',
  overwrite: process.env.OVERWRITE === 'true',
  selective: {
    database: process.env.INCLUDE_DATABASE !== 'false',
    conversations: process.env.INCLUDE_CONVERSATIONS !== 'false',
    workspaces: process.env.INCLUDE_WORKSPACES !== 'false',
    artifacts: process.env.INCLUDE_ARTIFACTS !== 'false',
  },
  conflictResolution: (process.env.CONFLICT_RESOLUTION as any) || 'backup',
  backupBeforeRestore: process.env.BACKUP_BEFORE_RESTORE === 'true',
  showProgress: true,
};

const result = await restoreData(options, (progress) => {
  console.log(`[${progress.percentage}%] ${progress.stage}`);
});

console.log(JSON.stringify(result));
EOF_RESTORE

# Set environment variables and run
export INPUT="$INPUT"
export PREVIEW="$PREVIEW"
export OVERWRITE="$OVERWRITE"
export INCLUDE_DATABASE="$INCLUDE_DATABASE"
export INCLUDE_CONVERSATIONS="$INCLUDE_CONVERSATIONS"
export INCLUDE_WORKSPACES="$INCLUDE_WORKSPACES"
export INCLUDE_ARTIFACTS="$INCLUDE_ARTIFACTS"
export CONFLICT_RESOLUTION="$CONFLICT_RESOLUTION"
export BACKUP_BEFORE_RESTORE="$BACKUP_BEFORE_RESTORE"

# Run the restore
RESULT=$(bun run /tmp/temp_restore.ts 2>&1)

# Check result
if echo "$RESULT" | grep -q '"success":true'; then
    echo ""
    echo -e "${GREEN}✓ Restore completed successfully!${NC}"
    echo ""

    CONVERSATIONS=$(echo "$RESULT" | grep -o '"conversations":[0-9]*' | cut -d':' -f2 | head -1)
    WORKSPACES=$(echo "$RESULT" | grep -o '"workspaces":[0-9]*' | cut -d':' -f2 | head -1)
    ARTIFACTS=$(echo "$RESULT" | grep -o '"artifacts":[0-9]*' | cut -d':' -f2 | head -1)
    DURATION=$(echo "$RESULT" | grep -o '"duration":[0-9]*' | cut -d':' -f2)

    echo -e "${YELLOW}Items restored:${NC}"
    echo "  Conversations: ${CONVERSATIONS:-0}"
    echo "  Workspaces: ${WORKSPACES:-0}"
    echo "  Artifacts: ${ARTIFACTS:-0}"
    echo ""

    if [ -n "$DURATION" ]; then
        SECONDS=$((DURATION / 1000))
        echo -e "${YELLOW}Duration:${NC} ${SECONDS}s"
    fi

    echo ""
    exit 0
else
    echo ""
    echo -e "${RED}✗ Restore failed!${NC}"
    ERROR=$(echo "$RESULT" | grep -o '"error":"[^"]*"' | cut -d'"' -f4 || echo "Unknown error")
    echo -e "${RED}Error: $ERROR${NC}"
    echo ""
    exit 1
fi
