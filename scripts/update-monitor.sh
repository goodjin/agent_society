#!/bin/bash
###############################################################################
# Agent Society Update Monitor Script
#
# Usage:
#   ./scripts/update-monitor.sh [command] [options]
#
# Commands:
#   start         Start monitoring updates
#   stop          Stop monitoring
#   status        Show monitoring status
#   report        Generate update report
#   logs          Show update logs
#
# Options:
#   --watch       Watch logs in real-time
#   --since       Show logs since timestamp
#   --tail N      Show last N lines
#   --json        Output as JSON
#   --help        Show this help message
#
# Examples:
#   ./scripts/update-monitor.sh start              # Start monitoring
#   ./scripts/update-monitor.sh status             # Show status
#   ./scripts/update-monitor.sh report             # Generate report
#   ./scripts/update-monitor.sh logs --watch       # Watch logs
###############################################################################

set -e  # Exit on error
set -u  # Exit on undefined variable

# Script directory
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
cd "$PROJECT_ROOT"

# Default values
MONITOR_PID_FILE="$PROJECT_ROOT/logs/update-monitor.pid"
MONITOR_LOG_FILE="$PROJECT_ROOT/logs/update-monitor.log"
UPDATE_LOG_FILE="$PROJECT_ROOT/logs/update.log"
REPORTS_DIR="$PROJECT_ROOT/logs/reports"
WATCH=false
SINCE=""
TAIL_LINES=100
JSON=false

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
CYAN='\033[0;36m'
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
    echo "║          Agent Society Update Monitor                     ║"
    echo "╚════════════════════════════════════════════════════════════╝"
    echo ""
}

print_usage() {
    echo "Usage: $0 [command] [options]"
    echo ""
    echo "Commands:"
    echo "  start         Start monitoring updates"
    echo "  stop          Stop monitoring"
    echo "  status        Show monitoring status"
    echo "  report        Generate update report"
    echo "  logs          Show update logs"
    echo ""
    echo "Options:"
    echo "  --watch       Watch logs in real-time"
    echo "  --since       Show logs since timestamp"
    echo "  --tail N      Show last N lines (default: 100)"
    echo "  --json        Output as JSON"
    echo "  --help        Show this help message"
    echo ""
    echo "Examples:"
    echo "  $0 start                           # Start monitoring"
    echo "  $0 status                          # Show status"
    echo "  $0 report                          # Generate report"
    echo "  $0 logs --watch                    # Watch logs"
    echo "  $0 logs --tail 50                  # Show last 50 lines"
}

###############################################################################
# Monitoring Functions
###############################################################################

start_monitoring() {
    print_header

    # Create necessary directories
    mkdir -p "$(dirname "$MONITOR_PID_FILE")"
    mkdir -p "$(dirname "$MONITOR_LOG_FILE")"
    mkdir -p "$REPORTS_DIR"

    # Check if already monitoring
    if [ -f "$MONITOR_PID_FILE" ]; then
        local pid=$(cat "$MONITOR_PID_FILE")
        if ps -p "$pid" > /dev/null 2>&1; then
            log_warning "Monitoring is already running (PID: $pid)"
            return
        else
            log_warning "Removing stale PID file"
            rm -f "$MONITOR_PID_FILE"
        fi
    fi

    log_info "Starting update monitoring..."

    # Start monitoring in background
    (
        while true; do
            # Check for update activity
            if [ -f "$UPDATE_LOG_FILE" ]; then
                # Monitor PM2 process status
                if command -v pm2 &> /dev/null; then
                    pm2 list | grep agent-society >> "$MONITOR_LOG_FILE" 2>/dev/null || true
                fi

                # Check system resources
                if command -v free &> /dev/null; then
                    free -h >> "$MONITOR_LOG_FILE" 2>/dev/null || true
                fi

                # Add timestamp
                echo "[$(date '+%Y-%m-%d %H:%M:%S')] Monitoring checkpoint" >> "$MONITOR_LOG_FILE"
            fi

            # Sleep for 60 seconds
            sleep 60
        done
    ) &

    local monitor_pid=$!
    echo "$monitor_pid" > "$MONITOR_PID_FILE"

    log_success "Update monitoring started (PID: $monitor_pid)"
    log_info "Monitor log: $MONITOR_LOG_FILE"
    log_info "Use '$0 status' to check monitoring status"
    log_info "Use '$0 stop' to stop monitoring"
}

stop_monitoring() {
    print_header

    if [ ! -f "$MONITOR_PID_FILE" ]; then
        log_warning "Monitoring is not running"
        return
    fi

    local pid=$(cat "$MONITOR_PID_FILE")

    if ! ps -p "$pid" > /dev/null 2>&1; then
        log_warning "Monitor process not found (PID: $pid)"
        rm -f "$MONITOR_PID_FILE"
        return
    fi

    log_info "Stopping update monitoring (PID: $pid)..."
    kill "$pid"
    rm -f "$MONITOR_PID_FILE"

    log_success "Update monitoring stopped"
}

show_status() {
    print_header

    echo "Monitoring Status:"
    echo ""

    if [ -f "$MONITOR_PID_FILE" ]; then
        local pid=$(cat "$MONITOR_PID_FILE")
        if ps -p "$pid" > /dev/null 2>&1; then
            echo -e "  Status: ${GREEN}Running${NC}"
            echo "  PID: $pid"
            echo "  Monitor Log: $MONITOR_LOG_FILE"
            echo "  Update Log: $UPDATE_LOG_FILE"

            # Show log file size
            if [ -f "$MONITOR_LOG_FILE" ]; then
                local size=$(du -h "$MONITOR_LOG_FILE" | cut -f1)
                echo "  Monitor Log Size: $size"
            fi

            if [ -f "$UPDATE_LOG_FILE" ]; then
                local size=$(du -h "$UPDATE_LOG_FILE" | cut -f1)
                echo "  Update Log Size: $size"
            fi
        else
            echo -e "  Status: ${RED}Stopped${NC}"
            echo "  Note: Stale PID file found"
        fi
    else
        echo -e "  Status: ${YELLOW}Not Running${NC}"
    fi

    echo ""

    # Show PM2 status if available
    if command -v pm2 &> /dev/null; then
        echo "PM2 Process Status:"
        pm2 list | grep agent-society || echo "  No PM2 process found"
    fi

    echo ""

    # Show recent backups
    if [ -d "$PROJECT_ROOT/backups" ]; then
        local backup_count=$(find "$PROJECT_ROOT/backups" -maxdepth 1 -type d -name "backup_*" 2>/dev/null | wc -l | tr -d ' ')
        echo "Backups: $backup_count"
    fi
}

show_logs() {
    if [ "$WATCH" = true ]; then
        if [ -n "$SINCE" ]; then
            tail -f "$UPDATE_LOG_FILE" | grep --since="$SINCE" || tail -f "$UPDATE_LOG_FILE"
        else
            tail -f "$UPDATE_LOG_FILE"
        fi
    else
        if [ -n "$SINCE" ]; then
            grep --since="$SINCE" "$UPDATE_LOG_FILE" || tail -n "$TAIL_LINES" "$UPDATE_LOG_FILE"
        else
            tail -n "$TAIL_LINES" "$UPDATE_LOG_FILE"
        fi
    fi
}

###############################################################################
# Report Generation
###############################################################################

generate_report() {
    print_header

    mkdir -p "$REPORTS_DIR"

    local timestamp=$(date +%Y%m%d_%H%M%S)
    local report_file="$REPORTS_DIR/update_report_$timestamp.txt"
    local report_json="$REPORTS_DIR/update_report_$timestamp.json"

    log_info "Generating update report..."

    # Collect update statistics
    local total_updates=0
    local successful_updates=0
    local failed_updates=0
    local rollback_count=0
    local last_update=""
    local last_update_status=""

    if [ -f "$UPDATE_LOG_FILE" ]; then
        total_updates=$(grep -c "Update Summary" "$UPDATE_LOG_FILE" 2>/dev/null || echo "0")
        successful_updates=$(grep -c "Status: SUCCESS" "$UPDATE_LOG_FILE" 2>/dev/null || echo "0")
        failed_updates=$(grep -c "Status: FAILED" "$UPDATE_LOG_FILE" 2>/dev/null || echo "0")
        rollback_count=$(grep -c "Rollback" "$UPDATE_LOG_FILE" 2>/dev/null || echo "0")

        last_update=$(grep "Update Summary" "$UPDATE_LOG_FILE" | tail -1 | grep -oP '\d{4}-\d{2}-\d{2}.*' || echo "N/A")
        last_update_status=$(grep "Update Summary" "$UPDATE_LOG_FILE" -A 1 | tail -1 | grep -oP 'Status: \K\w+' || echo "unknown")
    fi

    # Get backup information
    local backup_count=0
    local latest_backup=""
    if [ -d "$PROJECT_ROOT/backups" ]; then
        backup_count=$(find "$PROJECT_ROOT/backups" -maxdepth 1 -type d -name "backup_*" 2>/dev/null | wc -l | tr -d ' ')
        latest_backup=$(find "$PROJECT_ROOT/backups" -maxdepth 1 -type d -name "backup_*" -printf '%T@ %p\n' 2>/dev/null | sort -n | tail -1 | cut -d' ' -f2- || echo "")
    fi

    # Get PM2 process information
    local pm2_status="not running"
    local pm2_uptime="N/A"
    local pm2_restarts="N/A"

    if command -v pm2 &> /dev/null; then
        if pm2 describe agent-society &> /dev/null; then
            pm2_status="running"
            pm2_uptime=$(pm2 describe agent-society | grep "restart time" | awk '{print $4, $5, $6, $7, $8}' || echo "N/A")
            pm2_restarts=$(pm2 describe agent-society | grep "restart time" | awk '{print $3}' || echo "N/A")
        fi
    fi

    # Get version information
    local current_version="unknown"
    local current_commit="unknown"
    local current_branch="unknown"

    if [ -f package.json ]; then
        current_version=$(grep '"version"' package.json | head -1 | sed 's/.*: "\(.*\)".*/\1/')
    fi

    if command -v git &> /dev/null; then
        current_commit=$(git rev-parse --short HEAD 2>/dev/null || echo "unknown")
        current_branch=$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo "unknown")
    fi

    # Generate text report
    cat > "$report_file" << EOF
╔════════════════════════════════════════════════════════════╗
║          Agent Society Update Report                      ║
╚════════════════════════════════════════════════════════════╝

Report Generated: $(date -u +"%Y-%m-%d %H:%M:%S UTC")

════════════════════════════════════════════════════════════
UPDATE STATISTICS
════════════════════════════════════════════════════════════

Total Updates:          $total_updates
Successful Updates:     $successful_updates
Failed Updates:         $failed_updates
Rollbacks Performed:    $rollback_count
Last Update:            $last_update
Last Update Status:     $last_update_status

════════════════════════════════════════════════════════════
VERSION INFORMATION
════════════════════════════════════════════════════════════

Current Version:        $current_version
Current Commit:         $current_commit
Current Branch:         $current_branch

════════════════════════════════════════════════════════════
BACKUP INFORMATION
════════════════════════════════════════════════════════════

Total Backups:          $backup_count
Latest Backup:          $latest_backup

════════════════════════════════════════════════════════════
SERVICE STATUS
════════════════════════════════════════════════════════════

PM2 Status:             $pm2_status
PM2 Restarts:           $pm2_restarts
PM2 Uptime:             $pm2_uptime

════════════════════════════════════════════════════════════
RECENT UPDATE HISTORY
════════════════════════════════════════════════════════════

EOF

    if [ -f "$UPDATE_LOG_FILE" ]; then
        grep -A 10 "Update Summary" "$UPDATE_LOG_FILE" | tail -50 >> "$report_file"
    else
        echo "No update log found" >> "$report_file"
    fi

    # Generate JSON report
    cat > "$report_json" << EOF
{
  "report_generated": "$(date -u +"%Y-%m-%dT%H:%M:%SZ")",
  "update_statistics": {
    "total_updates": $total_updates,
    "successful_updates": $successful_updates,
    "failed_updates": $failed_updates,
    "rollback_count": $rollback_count,
    "last_update": "$last_update",
    "last_update_status": "$last_update_status"
  },
  "version_information": {
    "current_version": "$current_version",
    "current_commit": "$current_commit",
    "current_branch": "$current_branch"
  },
  "backup_information": {
    "total_backups": $backup_count,
    "latest_backup": "$latest_backup"
  },
  "service_status": {
    "pm2_status": "$pm2_status",
    "pm2_restarts": "$pm2_restarts",
    "pm2_uptime": "$pm2_uptime"
  }
}
EOF

    if [ "$JSON" = true ]; then
        cat "$report_json"
    else
        cat "$report_file"
    fi

    log_success "Update report generated"
    log_info "Text report: $report_file"
    log_info "JSON report: $report_json"
}

###############################################################################
# Main Script
###############################################################################

main() {
    local command="${1:-status}"
    shift || true

    # Parse command line arguments
    while [[ $# -gt 0 ]]; do
        case $1 in
            --watch)
                WATCH=true
                shift
                ;;
            --since)
                SINCE="$2"
                shift 2
                ;;
            --tail)
                TAIL_LINES="$2"
                shift 2
                ;;
            --json)
                JSON=true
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

    case "$command" in
        start)
            start_monitoring
            ;;
        stop)
            stop_monitoring
            ;;
        status)
            show_status
            ;;
        report)
            generate_report
            ;;
        logs)
            show_logs
            ;;
        *)
            log_error "Unknown command: $command"
            print_usage
            exit 1
            ;;
    esac
}

# Run main function
main "$@"
