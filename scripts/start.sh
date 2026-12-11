#!/bin/bash
###############################################################################
# Agent Society Startup Script
#
# Usage:
#   ./scripts/start.sh [environment] [options]
#
# Environments:
#   production   (default) Production mode with PM2
#   development  Development mode with hot reload
#   local        Local mode without PM2
#
# Options:
#   --no-pm2     Run without PM2 (for development)
#   --port PORT  Specify custom port
#   --verbose    Enable verbose output
#
# Examples:
#   ./scripts/start.sh                    # Start in production mode with PM2
#   ./scripts/start.sh development        # Start in development mode
#   ./scripts/start.sh local --no-pm2     # Start locally without PM2
#   ./scripts/start.sh production --port 3001
###############################################################################

set -e  # Exit on error
set -u  # Exit on undefined variable

# Script directory
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"

# Default values
ENVIRONMENT="${1:-production}"
USE_PM2=true
VERBOSE=false
CUSTOM_PORT=""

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
    echo "║          Agent Society Startup Script                      ║"
    echo "╚════════════════════════════════════════════════════════════╝"
    echo ""
}

print_usage() {
    echo "Usage: $0 [environment] [options]"
    echo ""
    echo "Environments:"
    echo "  production   (default) Production mode with PM2"
    echo "  development  Development mode with hot reload"
    echo "  local        Local mode without PM2"
    echo ""
    echo "Options:"
    echo "  --no-pm2     Run without PM2 (for development)"
    echo "  --port PORT  Specify custom port"
    echo "  --verbose    Enable verbose output"
    echo "  --help       Show this help message"
    echo ""
    echo "Examples:"
    echo "  $0                           # Start in production mode"
    echo "  $0 development               # Start in development mode"
    echo "  $0 local --no-pm2            # Start locally without PM2"
    echo "  $0 production --port 3001"
}

check_dependencies() {
    log_info "Checking dependencies..."

    # Check if Node.js is installed
    if ! command -v node &> /dev/null; then
        log_error "Node.js is not installed. Please install Node.js first."
        exit 1
    fi

    # Check if npm is installed
    if ! command -v npm &> /dev/null; then
        log_error "npm is not installed. Please install npm first."
        exit 1
    fi

    # Check if PM2 is installed (if using PM2)
    if [ "$USE_PM2" = true ]; then
        if ! command -v pm2 &> /dev/null; then
            log_warning "PM2 is not installed. Installing PM2..."
            npm install -g pm2
        fi
    fi

    log_success "Dependencies check passed"
}

setup_environment() {
    log_info "Setting up environment..."

    # Change to project root
    cd "$PROJECT_ROOT"

    # Create necessary directories
    mkdir -p logs data workspaces backups

    # Check if .env.local exists, if not copy from example
    if [ ! -f .env.local ]; then
        if [ -f .env.example ]; then
            log_warning ".env.local not found, creating from .env.example..."
            cp .env.example .env.local
            log_info "Please edit .env.local with your configuration"
        fi
    fi

    # Load environment variables
    if [ -f .env.local ]; then
        export $(cat .env.local | grep -v '^#' | xargs)
    fi

    # Set NODE_ENV
    export NODE_ENV="$ENVIRONMENT"

    # Override port if specified
    if [ -n "$CUSTOM_PORT" ]; then
        export PORT="$CUSTOM_PORT"
    fi

    log_success "Environment setup complete"
}

check_port() {
    local port="${PORT:-3000}"
    log_info "Checking if port $port is available..."

    if lsof -Pi :$port -sTCP:LISTEN -t >/dev/null 2>&1; then
        log_warning "Port $port is already in use"
        read -p "Do you want to stop the existing process and continue? (y/n) " -n 1 -r
        echo
        if [[ $REPLY =~ ^[Yy]$ ]]; then
            log_info "Stopping existing process..."
            lsof -ti:$port | xargs kill -9 2>/dev/null || true
            sleep 2
        else
            log_error "Cannot start. Port $port is in use."
            exit 1
        fi
    fi

    log_success "Port $port is available"
}

build_project() {
    log_info "Building project..."

    # Check if package.json exists
    if [ ! -f package.json ]; then
        log_error "package.json not found!"
        exit 1
    fi

    # Install dependencies if node_modules doesn't exist
    if [ ! -d node_modules ]; then
        log_info "Installing dependencies..."
        npm install
    fi

    # Build TypeScript if needed
    if [ -f tsconfig.json ]; then
        log_info "Building TypeScript..."
        npm run build || log_warning "TypeScript build failed, continuing anyway..."
    fi

    log_success "Project build complete"
}

start_with_pm2() {
    log_info "Starting Agent Society with PM2..."

    # Check if PM2 process already exists
    if pm2 describe agent-society &> /dev/null; then
        log_warning "PM2 process 'agent-society' already exists"
        read -p "Do you want to restart it? (y/n) " -n 1 -r
        echo
        if [[ $REPLY =~ ^[Yy]$ ]]; then
            log_info "Restarting PM2 process..."
            pm2 restart agent-society
        else
            log_info "Leaving existing process running"
            return
        fi
    else
        # Start with PM2
        if [ "$ENVIRONMENT" = "development" ]; then
            pm2 start ecosystem.config.js --env development
        else
            pm2 start ecosystem.config.js
        fi
    fi

    # Save PM2 process list
    pm2 save

    log_success "Agent Society started with PM2"
    log_info "Use 'pm2 logs agent-society' to view logs"
    log_info "Use 'pm2 monit' to monitor the process"
}

start_without_pm2() {
    log_info "Starting Agent Society without PM2..."

    # Check if port is available
    check_port

    # Build project
    build_project

    # Start directly with node
    local node_cmd="node"
    if command -v bun &> /dev/null; then
        node_cmd="bun"
        log_info "Using bun as runtime"
    fi

    local start_cmd="$node_cmd start.js"

    if [ -n "$CUSTOM_PORT" ]; then
        start_cmd="$start_cmd --port $CUSTOM_PORT"
    fi

    log_info "Running: $start_cmd"
    log_success "Agent Society starting..."
    log_info "Press Ctrl+C to stop"

    exec $start_cmd
}

show_status() {
    if [ "$USE_PM2" = true ]; then
        log_info "Process Status:"
        pm2 list
    fi

    local port="${PORT:-3000}"
    echo ""
    log_success "Agent Society is running!"
    log_info "Dashboard: http://localhost:$port/web/"
    echo ""
}

###############################################################################
# Main Script
###############################################################################

main() {
    print_header

    # Parse command line arguments
    shift || true
    while [[ $# -gt 0 ]]; do
        case $1 in
            --no-pm2)
                USE_PM2=false
                shift
                ;;
            --port)
                CUSTOM_PORT="$2"
                shift 2
                ;;
            --verbose)
                VERBOSE=true
                set -x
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

    # Validate environment
    if [[ ! "$ENVIRONMENT" =~ ^(production|development|local)$ ]]; then
        log_error "Invalid environment: $ENVIRONMENT"
        print_usage
        exit 1
    fi

    log_info "Environment: $ENVIRONMENT"
    log_info "PM2 Enabled: $USE_PM2"

    # Execute startup steps
    check_dependencies
    setup_environment

    if [ "$USE_PM2" = true ]; then
        build_project
        start_with_pm2
        show_status
    else
        start_without_pm2
    fi
}

# Run main function
main "$@"
