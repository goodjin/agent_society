#!/bin/bash
###############################################################################
# Agent Society Stop Script
#
# Usage:
#   ./scripts/stop.sh [options]
#
# Options:
#   --force      Force stop all processes
#   --graceful   Graceful shutdown (wait for connections to close)
#   --help       Show this help message
#
# Examples:
#   ./scripts/stop.sh                 # Graceful stop
#   ./scripts/stop.sh --force         # Force stop
###############################################################################

set -e  # Exit on error
set -u  # Exit on undefined variable

# Script directory
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"

# Default values
FORCE=false
GRACEFUL=true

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
    echo "║          Agent Society Stop Script                         ║"
    echo "╚════════════════════════════════════════════════════════════╝"
    echo ""
}

print_usage() {
    echo "Usage: $0 [options]"
    echo ""
    echo "Options:"
    echo "  --force      Force stop all processes (no graceful shutdown)"
    echo "  --graceful   Graceful shutdown (wait for connections to close)"
    echo "  --help       Show this help message"
    echo ""
    echo "Examples:"
    echo "  $0                   # Graceful stop"
    echo "  $0 --force           # Force stop"
}

stop_pm2_process() {
    log_info "Stopping PM2 process 'agent-society'..."

    # Check if PM2 is installed
    if ! command -v pm2 &> /dev/null; then
        log_warning "PM2 is not installed"
        return 1
    fi

    # Check if process exists
    if ! pm2 describe agent-society &> /dev/null; then
        log_warning "No PM2 process named 'agent-society' found"
        return 1
    fi

    # Stop the process
    if [ "$FORCE" = true ]; then
        log_info "Force stopping PM2 process..."
        pm2 delete agent-society
    else
        log_info "Gracefully stopping PM2 process..."
        pm2 stop agent-society
        pm2 delete agent-society
    fi

    # Save PM2 process list
    pm2 save

    log_success "PM2 process stopped"
}

stop_node_processes() {
    log_info "Checking for Node.js processes..."

    # Find Node.js processes running start.js
    local pids=$(pgrep -f "node.*start.js" || true)

    if [ -z "$pids" ]; then
        log_info "No Node.js processes found running start.js"
        return 0
    fi

    log_info "Found running processes: $pids"

    if [ "$FORCE" = true ]; then
        log_info "Force killing processes..."
        echo "$pids" | xargs kill -9
    else
        log_info "Gracefully stopping processes..."
        echo "$pids" | xargs kill -TERM
        sleep 5

        # Check if processes are still running
        local remaining=$(pgrep -f "node.*start.js" || true)
        if [ -n "$remaining" ]; then
            log_warning "Some processes are still running, force killing..."
            echo "$remaining" | xargs kill -9
        fi
    fi

    log_success "Node.js processes stopped"
}

stop_bun_processes() {
    log_info "Checking for Bun processes..."

    # Find Bun processes running start.js
    local pids=$(pgrep -f "bun.*start.js" || true)

    if [ -z "$pids" ]; then
        log_info "No Bun processes found running start.js"
        return 0
    fi

    log_info "Found running processes: $pids"

    if [ "$FORCE" = true ]; then
        log_info "Force killing processes..."
        echo "$pids" | xargs kill -9
    else
        log_info "Gracefully stopping processes..."
        echo "$pids" | xargs kill -TERM
        sleep 5

        # Check if processes are still running
        local remaining=$(pgrep -f "bun.*start.js" || true)
        if [ -n "$remaining" ]; then
            log_warning "Some processes are still running, force killing..."
            echo "$remaining" | xargs kill -9
        fi
    fi

    log_success "Bun processes stopped"
}

stop_port_listeners() {
    local port="${PORT:-3000}"
    log_info "Checking for processes listening on port $port..."

    # Find processes listening on the port
    if command -v lsof &> /dev/null; then
        local pids=$(lsof -ti:$port 2>/dev/null || true)

        if [ -z "$pids" ]; then
            log_info "No processes found listening on port $port"
            return 0
        fi

        log_info "Found processes listening on port $port: $pids"

        if [ "$FORCE" = true ]; then
            log_info "Force killing processes..."
            echo "$pids" | xargs kill -9
        else
            log_info "Gracefully stopping processes..."
            echo "$pids" | xargs kill -TERM
            sleep 2

            # Check if processes are still running
            local remaining=$(lsof -ti:$port 2>/dev/null || true)
            if [ -n "$remaining" ]; then
                log_warning "Some processes are still listening, force killing..."
                echo "$remaining" | xargs kill -9
            fi
        fi

        log_success "Port $port listeners stopped"
    else
        log_warning "lsof not available, skipping port check"
    fi
}

cleanup() {
    log_info "Performing cleanup..."

    # Remove temporary files if any
    find /tmp -name "agent-society-*" -type f -mtime +1 -delete 2>/dev/null || true

    log_success "Cleanup complete"
}

show_status() {
    echo ""
    log_info "Verifying shutdown..."

    # Check if PM2 processes are still running
    if command -v pm2 &> /dev/null; then
        if pm2 describe agent-society &> /dev/null; then
            log_warning "PM2 process still running"
        else
            log_success "No PM2 processes running"
        fi
    fi

    # Check if Node.js processes are still running
    if pgrep -f "node.*start.js" > /dev/null 2>&1; then
        log_warning "Node.js processes still running"
    else
        log_success "No Node.js processes running"
    fi

    # Check if port is still in use
    local port="${PORT:-3000}"
    if lsof -Pi :$port -sTCP:LISTEN -t >/dev/null 2>&1; then
        log_warning "Port $port still in use"
    else
        log_success "Port $port is free"
    fi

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
            --force)
                FORCE=true
                GRACEFUL=false
                shift
                ;;
            --graceful)
                GRACEFUL=true
                FORCE=false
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

    log_info "Force Stop: $FORCE"
    log_info "Graceful: $GRACEFUL"

    # Execute stop steps
    stop_pm2_process || true
    stop_node_processes || true
    stop_bun_processes || true
    stop_port_listeners || true
    cleanup || true

    show_status

    log_success "Agent Society stopped successfully"
}

# Run main function
main "$@"
