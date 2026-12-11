#!/bin/bash
###############################################################################
# Agent Society Log Rotation Script
#
# Usage:
#   ./scripts/log-rotate.sh [options]
#
# Options:
#   --dry-run    Show what would be done without actually doing it
#   --force      Force rotation even if size limit not reached
#   --compress   Compress old logs with gzip
#   --help       Show this help message
#
# Examples:
#   ./scripts/log-rotate.sh                    # Rotate logs based on configuration
#   ./scripts/log-rotate.sh --dry-run          # Preview what would be rotated
#   ./scripts/log-rotate.sh --force --compress # Force rotate and compress
###############################################################################

set -e  # Exit on error
set -u  # Exit on undefined variable

# Script directory
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"

# Default values
DRY_RUN=false
FORCE=false
COMPRESS=false

# Configuration
LOG_DIR="$PROJECT_ROOT/logs"
MAX_SIZE="${LOG_MAX_SIZE:-100M}"  # Default 100MB
RETENTION="${LOG_RETENTION:-30d}"  # Default 30 days

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

###############################################################################
# Helper Functions
###############################################################################

log_info() {
    echo -e "${BLUE}[INFO]${NC} $1"
}

log_success() {
    echo -e "${GREEN}[SUCCESS]${NC} $1"
}

log_warning() {
    echo -e "${YELLOW}[WARNING]${NC} $1"
}

log_error() {
    echo -e "${RED}[ERROR]${NC} $1"
}

print_header() {
    echo ""
    echo "╔════════════════════════════════════════════════════════════╗"
    echo "║          Agent Society Log Rotation                       ║"
    echo "╚════════════════════════════════════════════════════════════╝"
    echo ""
}

print_usage() {
    echo "Usage: $0 [options]"
    echo ""
    echo "Options:"
    echo "  --dry-run    Show what would be done without actually doing it"
    echo "  --force      Force rotation even if size limit not reached"
    echo "  --compress   Compress old logs with gzip"
    echo "  --help       Show this help message"
    echo ""
    echo "Examples:"
    echo "  $0                           # Rotate logs based on configuration"
    echo "  $0 --dry-run                 # Preview what would be rotated"
    echo "  $0 --force --compress        # Force rotate and compress"
}

parse_size() {
    local size="$1"
    local num=$(echo "$size" | grep -o '[0-9]*' | head -1)
    local unit=$(echo "$size" | grep -o '[A-Za-z]*' | head -1)

    case "$unit" in
        KB|kb)
            echo $((num * 1024))
            ;;
        MB|mb|m)
            echo $((num * 1024 * 1024))
            ;;
        GB|gb|g)
            echo $((num * 1024 * 1024 * 1024))
            ;;
        *)
            echo "$num"
            ;;
    esac
}

get_file_size() {
    if [ "$(uname)" = "Darwin" ]; then
        stat -f%z "$1" 2>/dev/null || echo 0
    else
        stat -c%s "$1" 2>/dev/null || echo 0
    fi
}

rotate_log() {
    local log_file="$1"
    local file_size=$(get_file_size "$log_file")
    local max_size_bytes=$(parse_size "$MAX_SIZE")

    if [ "$file_size" -eq 0 ]; then
        return
    fi

    # Check if rotation is needed
    if [ "$FORCE" = false ] && [ "$file_size" -lt "$max_size_bytes" ]; then
        return
    fi

    log_info "Rotating log: $log_file"

    # Get current timestamp
    local timestamp=$(date +"%Y%m%d_%H%M%S")
    local base_name=$(basename "$log_file")
    local dir_name=$(dirname "$log_file")
    local rotated_file="${dir_name}/${base_name}.${timestamp}"

    # Compress existing rotated file if it exists and compress is enabled
    if [ "$COMPRESS" = true ] && [ -f "$rotated_file" ]; then
        log_info "Compressing old rotated file: $rotated_file"
        if [ "$DRY_RUN" = false ]; then
            gzip "$rotated_file"
        fi
    fi

    # Rotate the log file
    if [ "$DRY_RUN" = false ]; then
        # Move current log to rotated file
        mv "$log_file" "$rotated_file"

        # Create new log file
        touch "$log_file"

        # Compress if enabled
        if [ "$COMPRESS" = true ]; then
            gzip "$rotated_file"
            log_success "Rotated and compressed: $rotated_file.gz"
        else
            log_success "Rotated: $rotated_file"
        fi
    else
        log_info "[DRY RUN] Would rotate: $log_file -> $rotated_file"
    fi
}

cleanup_old_logs() {
    log_info "Cleaning up old logs (older than $RETENTION)..."

    # Parse retention period
    local retention_days=$(echo "$RETENTION" | grep -o '[0-9]*' | head -1)

    if [ "$retention_days" -le 0 ]; then
        log_warning "Invalid retention period: $RETENTION"
        return
    fi

    # Find and remove old log files
    if [ "$DRY_RUN" = false ]; then
        find "$LOG_DIR" -type f -name "*.log.*" -mtime +$retention_days -delete
        find "$LOG_DIR" -type f -name "*.log.*.gz" -mtime +$retention_days -delete
        log_success "Cleaned up logs older than $retention_days days"
    else
        local old_files=$(find "$LOG_DIR" -type f -name "*.log.*" -mtime +$retention_days 2>/dev/null || true)
        if [ -n "$old_files" ]; then
            log_info "[DRY RUN] Would delete these old logs:"
            echo "$old_files"
        else
            log_info "[DRY RUN] No old logs to delete"
        fi
    fi
}

rotate_all_logs() {
    log_info "Scanning log directory: $LOG_DIR"

    if [ ! -d "$LOG_DIR" ]; then
        log_error "Log directory not found: $LOG_DIR"
        return 1
    fi

    # Find all log files
    local log_files=$(find "$LOG_DIR" -maxdepth 1 -type f -name "*.log" ! -name "*.log.*" 2>/dev/null || true)

    if [ -z "$log_files" ]; then
        log_warning "No log files found in $LOG_DIR"
        return 0
    fi

    local count=0
    while IFS= read -r log_file; do
        if [ -f "$log_file" ]; then
            rotate_log "$log_file"
            ((count++))
        fi
    done <<< "$log_files"

    log_success "Processed $count log file(s)"
}

print_summary() {
    echo ""
    log_info "Log rotation complete"
    log_info "Log directory: $LOG_DIR"
    log_info "Max size: $MAX_SIZE"
    log_info "Retention: $RETENTION"
    echo ""

    # Show disk usage
    if [ -d "$LOG_DIR" ]; then
        local disk_usage=$(du -sh "$LOG_DIR" 2>/dev/null | awk '{print $1}')
        local file_count=$(find "$LOG_DIR" -type f | wc -l | xargs)
        log_info "Total size: $disk_usage"
        log_info "File count: $file_count"
    fi
}

###############################################################################
# Main Script
###############################################################################

main() {
    print_header

    # Parse command line arguments
    while [[ $# -gt 0 ]]; do
        case $1 in
            --dry-run)
                DRY_RUN=true
                shift
                ;;
            --force)
                FORCE=true
                shift
                ;;
            --compress)
                COMPRESS=true
                shift
                ;;
            --help)
                print_usage
                exit 0
                ;;
            *)
                log_error "Unknown option: $1"
                print_usage
                exit 1
                ;;
        esac
    done

    log_info "Dry Run: $DRY_RUN"
    log_info "Force Rotation: $FORCE"
    log_info "Compress: $COMPRESS"
    echo ""

    # Execute rotation
    rotate_all_logs
    cleanup_old_logs

    print_summary
}

# Run main function
main "$@"
