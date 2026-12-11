#!/bin/bash
###############################################################################
# Agent Society Status Check Script
#
# Usage:
#   ./scripts/status.sh [options]
#
# Options:
#   --verbose    Show detailed status
#   --json       Output status as JSON
#   --help       Show this help message
#
# Examples:
#   ./scripts/status.sh               # Show basic status
#   ./scripts/status.sh --verbose     # Show detailed status
#   ./scripts/status.sh --json        # Output as JSON
###############################################################################

set -e  # Exit on error
set -u  # Exit on undefined variable

# Script directory
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"

# Default values
VERBOSE=false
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
    echo -e "${GREEN}[✓]${NC} $1"
}

log_warning() {
    echo -e "${YELLOW}[⚠]${NC} $1"
}

log_error() {
    echo -e "${RED}[✗]${NC} $1"
}

log_detail() {
    echo -e "${CYAN}[→]${NC} $1"
}

print_header() {
    echo ""
    echo "╔════════════════════════════════════════════════════════════╗"
    echo "║          Agent Society Status Check                        ║"
    echo "╚════════════════════════════════════════════════════════════╝"
    echo ""
}

print_usage() {
    echo "Usage: $0 [options]"
    echo ""
    echo "Options:"
    echo "  --verbose    Show detailed status"
    echo "  --json       Output status as JSON"
    echo "  --help       Show this help message"
    echo ""
    echo "Examples:"
    echo "  $0                   # Show basic status"
    echo "  $0 --verbose         # Show detailed status"
    echo "  $0 --json            # Output as JSON"
}

check_pm2_status() {
    if [ "$JSON" = true ]; then
        local status="not_installed"
        local running=false
        local cpu="0"
        local memory="0"

        if command -v pm2 &> /dev/null; then
            status="installed"
            if pm2 describe agent-society &> /dev/null; then
                local pm2_info=$(pm2 jlist 2>/dev/null | grep -A 20 '"name":"agent-society"' || echo "{}")
                running=$(echo "$pm2_info" | grep -o '"pm2.env.status":"' | wc -l | xargs)
                # Extract CPU and memory if available
                cpu=$(echo "$pm2_info" | grep -o '"monit":{"cpu":[0-9.]*' | grep -o '[0-9.]*' || echo "0")
                memory=$(echo "$pm2_info" | grep -o '"monit":{"memory":[0-9.]*' | grep -o '[0-9.]*' || echo "0")
            fi
        fi

        echo "  \"pm2\": {"
        echo "    \"status\": \"$status\","
        echo "    \"running\": $running,"
        echo "    \"cpu\": \"$cpu\","
        echo "    \"memory\": \"$memory\""
        echo "  },"
        return
    fi

    log_info "Checking PM2 status..."

    if ! command -v pm2 &> /dev/null; then
        log_warning "PM2 is not installed"
        return
    fi

    log_success "PM2 is installed"

    if pm2 describe agent-society &> /dev/null; then
        log_success "PM2 process 'agent-society' is running"

        if [ "$VERBOSE" = true ]; then
            pm2 describe agent-society
        fi
    else
        log_warning "PM2 process 'agent-society' is not running"
    fi
}

check_node_processes() {
    if [ "$JSON" = true ]; then
        local pids=$(pgrep -f "node.*start.js" 2>/dev/null || true)
        local count=$(echo "$pids" | grep -c "^" || echo "0")

        echo "  \"node_processes\": {"
        echo "    \"running\": $count,"
        echo "    \"pids\": [$(echo "$pids" | tr '\n' ',' | sed 's/,$//' | sed 's/,/, /g')]"
        echo "  },"
        return
    fi

    log_info "Checking Node.js processes..."

    local pids=$(pgrep -f "node.*start.js" 2>/dev/null || true)

    if [ -z "$pids" ]; then
        log_warning "No Node.js processes found running start.js"
        return
    fi

    local count=$(echo "$pids" | grep -c "^")
    log_success "Found $count Node.js process(es) running"

    if [ "$VERBOSE" = true ]; then
        for pid in $pids; do
            log_detail "PID: $pid"
            ps -p "$pid" -o pid,ppid,cmd,etime,pcpu,pmem 2>/dev/null || true
        done
    fi
}

check_bun_processes() {
    if [ "$JSON" = true ]; then
        local pids=$(pgrep -f "bun.*start.js" 2>/dev/null || true)
        local count=$(echo "$pids" | grep -c "^" || echo "0")

        echo "  \"bun_processes\": {"
        echo "    \"running\": $count,"
        echo "    \"pids\": [$(echo "$pids" | tr '\n' ',' | sed 's/,$//' | sed 's/,/, /g')]"
        echo "  },"
        return
    fi

    log_info "Checking Bun processes..."

    local pids=$(pgrep -f "bun.*start.js" 2>/dev/null || true)

    if [ -z "$pids" ]; then
        log_warning "No Bun processes found running start.js"
        return
    fi

    local count=$(echo "$pids" | grep -c "^")
    log_success "Found $count Bun process(es) running"

    if [ "$VERBOSE" = true ]; then
        for pid in $pids; do
            log_detail "PID: $pid"
            ps -p "$pid" -o pid,ppid,cmd,etime,pcpu,pmem 2>/dev/null || true
        done
    fi
}

check_port_status() {
    local port="${PORT:-3000}"

    if [ "$JSON" = true ]; then
        local in_use=false
        local pids=""

        if lsof -Pi :$port -sTCP:LISTEN -t >/dev/null 2>&1; then
            in_use=true
            pids=$(lsof -Pi :$port -sTCP:LISTEN -t 2>/dev/null | tr '\n' ',' | sed 's/,$//' | sed 's/,/, /g')
        fi

        echo "  \"port_$port\": {"
        echo "    \"in_use\": $in_use,"
        echo "    \"pids\": [$pids]"
        echo "  },"
        return
    fi

    log_info "Checking port $port status..."

    if lsof -Pi :$port -sTCP:LISTEN -t >/dev/null 2>&1; then
        log_success "Port $port is in use"

        if [ "$VERBOSE" = true ]; then
            local pids=$(lsof -Pi :$port -sTCP:LISTEN -t 2>/dev/null)
            log_detail "Process(es) listening on port $port:"
            for pid in $pids; do
                ps -p "$pid" -o pid,ppid,cmd 2>/dev/null || true
            done
        fi
    else
        log_warning "Port $port is not in use"
    fi
}

check_logs() {
    if [ "$JSON" = true ]; then
        local log_dir="$PROJECT_ROOT/logs"
        local log_size=0
        local log_count=0

        if [ -d "$log_dir" ]; then
            log_count=$(find "$log_dir" -type f -name "*.log" 2>/dev/null | wc -l | xargs)
            log_size=$(du -sh "$log_dir" 2>/dev/null | awk '{print $1}')
        fi

        echo "  \"logs\": {"
        echo "    \"directory\": \"$log_dir\","
        echo "    \"file_count\": $log_count,"
        echo "    \"total_size\": \"$log_size\""
        echo "  },"
        return
    fi

    log_info "Checking logs..."

    local log_dir="$PROJECT_ROOT/logs"

    if [ ! -d "$log_dir" ]; then
        log_warning "Log directory not found: $log_dir"
        return
    fi

    local log_count=$(find "$log_dir" -type f -name "*.log" 2>/dev/null | wc -l | xargs)
    local log_size=$(du -sh "$log_dir" 2>/dev/null | awk '{print $1}')

    log_success "Log directory: $log_dir"
    log_detail "Files: $log_count"
    log_detail "Total size: $log_size"

    if [ "$VERBOSE" = true ]; then
        log_detail "Recent log files:"
        ls -lht "$log_dir"/*.log 2>/dev/null | head -5 || true
    fi
}

check_data_directory() {
    if [ "$JSON" = true ]; then
        local data_dir="$PROJECT_ROOT/data"
        local exists=false
        local size="0"

        if [ -d "$data_dir" ]; then
            exists=true
            size=$(du -sh "$data_dir" 2>/dev/null | awk '{print $1}')
        fi

        echo "  \"data_directory\": {"
        echo "    \"path\": \"$data_dir\","
        echo "    \"exists\": $exists,"
        echo "    \"size\": \"$size\""
        echo "  },"
        return
    fi

    log_info "Checking data directory..."

    local data_dir="$PROJECT_ROOT/data"

    if [ ! -d "$data_dir" ]; then
        log_warning "Data directory not found: $data_dir"
        return
    fi

    local size=$(du -sh "$data_dir" 2>/dev/null | awk '{print $1}')
    log_success "Data directory: $data_dir"
    log_detail "Size: $size"

    if [ "$VERBOSE" = true ]; then
        log_detail "Files in data directory:"
        ls -lh "$data_dir" 2>/dev/null || true
    fi
}

check_workspace_directory() {
    if [ "$JSON" = true ]; then
        local workspace_dir="${WORKSPACE_ROOT:-$PROJECT_ROOT/workspaces}"
        local exists=false
        local workspace_count=0

        if [ -d "$workspace_dir" ]; then
            exists=true
            workspace_count=$(find "$workspace_dir" -maxdepth 1 -type d ! -name "$workspace_dir" ! -name ".*" 2>/dev/null | wc -l | xargs)
        fi

        echo "  \"workspace_directory\": {"
        echo "    \"path\": \"$workspace_dir\","
        echo "    \"exists\": $exists,"
        echo "    \"workspace_count\": $workspace_count"
        echo "  },"
        return
    fi

    log_info "Checking workspace directory..."

    local workspace_dir="${WORKSPACE_ROOT:-$PROJECT_ROOT/workspaces}"

    if [ ! -d "$workspace_dir" ]; then
        log_warning "Workspace directory not found: $workspace_dir"
        return
    fi

    local workspace_count=$(find "$workspace_dir" -maxdepth 1 -type d ! -name "$workspace_dir" ! -name ".*" 2>/dev/null | wc -l | xargs)
    log_success "Workspace directory: $workspace_dir"
    log_detail "Workspaces: $workspace_count"

    if [ "$VERBOSE" = true ]; then
        log_detail "Workspaces:"
        ls -l "$workspace_dir" 2>/dev/null || true
    fi
}

check_disk_space() {
    if [ "$JSON" = true ]; then
        local usage=$(df -h "$PROJECT_ROOT" 2>/dev/null | awk 'NR==2 {print $5}' | sed 's/%//')
        local available=$(df -h "$PROJECT_ROOT" 2>/dev/null | awk 'NR==2 {print $4}')

        echo "  \"disk_space\": {"
        echo "    \"usage_percent\": $usage,"
        echo "    \"available\": \"$available\""
        echo "  },"
        return
    fi

    log_info "Checking disk space..."

    local usage=$(df -h "$PROJECT_ROOT" 2>/dev/null | awk 'NR==2 {print $5}')
    local available=$(df -h "$PROJECT_ROOT" 2>/dev/null | awk 'NR==2 {print $4}')

    log_success "Disk usage: $usage"
    log_detail "Available: $available"
}

print_summary() {
    if [ "$JSON" = true ]; then
        return
    fi

    echo ""
    echo "════════════════════════════════════════════════════════════"
    echo "Summary"
    echo "════════════════════════════════════════════════════════════"
    echo ""
    log_info "Project Root: $PROJECT_ROOT"
    log_info "Environment: ${NODE_ENV:-not set}"
    log_info "Port: ${PORT:-3000}"
    echo ""
}

###############################################################################
# Main Script
###############################################################################

main() {
    print_header

    # Parse command line arguments
    while [[ $# -gt 0 ]]; do
        case $1 in
            --verbose)
                VERBOSE=true
                shift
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

    if [ "$JSON" = true ]; then
        echo "{"
        check_pm2_status
        check_node_processes
        check_bun_processes
        check_port_status
        check_logs
        check_data_directory
        check_workspace_directory
        check_disk_space
        echo "  \"timestamp\": \"$(date -u +"%Y-%m-%dT%H:%M:%SZ")\""
        echo "}"
    else
        check_pm2_status
        check_node_processes
        check_bun_processes
        check_port_status
        check_logs
        check_data_directory
        check_workspace_directory
        check_disk_space
        print_summary
    fi
}

# Run main function
main "$@"
