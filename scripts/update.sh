#!/bin/bash
###############################################################################
# Agent Society Update Script with Zero-Downtime Deployment
#
# Usage:
#   ./scripts/update.sh [options]
#
# Options:
#   --branch BRANCH    Git branch to pull from (default: current branch)
#   --skip-backup      Skip backup creation (not recommended)
#   --skip-tests       Skip pre-update tests
#   --force            Force update even if health check fails
#   --dry-run          Show what would be done without making changes
#   --verbose          Enable verbose output
#   --help             Show this help message
#
# Examples:
#   ./scripts/update.sh                      # Standard update
#   ./scripts/update.sh --branch develop     # Update from develop branch
#   ./scripts/update.sh --dry-run            # Preview changes
###############################################################################

set -e  # Exit on error
set -u  # Exit on undefined variable

# Script directory
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
cd "$PROJECT_ROOT"

# Default values
BRANCH=""
SKIP_BACKUP=false
SKIP_TESTS=false
FORCE=false
DRY_RUN=false
VERBOSE=false
HEALTH_CHECK_TIMEOUT=30
HEALTH_CHECK_RETRIES=6
BACKUP_DIR=""
UPDATE_LOG_FILE="logs/update.log"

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
    log_to_file "INFO: $1"
}

log_success() {
    echo -e "${GREEN}[SUCCESS]${NC} $1"
    log_to_file "SUCCESS: $1"
}

log_warning() {
    echo -e "${YELLOW}[WARNING]${NC} $1"
    log_to_file "WARNING: $1"
}

log_error() {
    echo -e "${RED}[ERROR]${NC} $1"
    log_to_file "ERROR: $1"
}

log_to_file() {
    local log_dir="$(dirname "$UPDATE_LOG_FILE")"
    mkdir -p "$log_dir"
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1" >> "$UPDATE_LOG_FILE"
}

print_header() {
    echo ""
    echo "╔════════════════════════════════════════════════════════════╗"
    echo "║          Agent Society Rolling Update                      ║"
    echo "╚════════════════════════════════════════════════════════════╝"
    echo ""
}

print_usage() {
    echo "Usage: $0 [options]"
    echo ""
    echo "Options:"
    echo "  --branch BRANCH    Git branch to pull from (default: current branch)"
    echo "  --skip-backup      Skip backup creation (not recommended)"
    echo "  --skip-tests       Skip pre-update tests"
    echo "  --force            Force update even if health check fails"
    echo "  --dry-run          Show what would be done without making changes"
    echo "  --verbose          Enable verbose output"
    echo "  --help             Show this help message"
    echo ""
    echo "Examples:"
    echo "  $0                              # Standard update"
    echo "  $0 --branch develop             # Update from develop branch"
    echo "  $0 --dry-run                    # Preview changes"
}

print_step() {
    echo ""
    echo -e "${BLUE}▶ $1${NC}"
    echo "────────────────────────────────────────────────────────────────"
}

###############################################################################
# Version Management Functions
###############################################################################

get_current_version() {
    if [ -f package.json ]; then
        version=$(grep '"version"' package.json | head -1 | sed 's/.*: "\(.*\)".*/\1/')
        echo "$version"
    else
        echo "unknown"
    fi
}

get_current_commit() {
    git rev-parse --short HEAD 2>/dev/null || echo "unknown"
}

get_current_branch() {
    git rev-parse --abbrev-ref HEAD 2>/dev/null || echo "unknown"
}

save_version_info() {
    local backup_dir="$1"
    cat > "$backup_dir/version.json" << EOF
{
  "version": "$(get_current_version)",
  "commit": "$(get_current_commit)",
  "branch": "$(get_current_branch)",
  "timestamp": "$(date -u +"%Y-%m-%dT%H:%M:%SZ")",
  "backup_path": "$backup_dir"
}
EOF
    log_info "Version info saved to $backup_dir/version.json"
}

###############################################################################
# Backup Functions
###############################################################################

create_backup() {
    print_step "Creating Backup"

    if [ "$SKIP_BACKUP" = true ]; then
        log_warning "Backup skipped as requested"
        return
    fi

    local timestamp=$(date +%Y%m%d_%H%M%S)
    BACKUP_DIR="$PROJECT_ROOT/backups/backup_$timestamp"
    mkdir -p "$BACKUP_DIR"

    log_info "Creating backup at: $BACKUP_DIR"

    # Backup application code
    if [ -d dist ]; then
        log_info "Backing up dist/"
        if [ "$DRY_RUN" = false ]; then
            cp -r dist "$BACKUP_DIR/"
        fi
    fi

    # Backup node_modules (optional, can be large)
    if [ "$DRY_RUN" = false ]; then
        log_info "Creating package list for node_modules restoration"
        npm list -g --depth=0 > "$BACKUP_DIR/global_packages.txt" 2>/dev/null || true
    fi

    # Backup configuration files
    log_info "Backing up configuration files"
    if [ "$DRY_RUN" = false ]; then
        cp -r config "$BACKUP_DIR/" 2>/dev/null || true
        cp .env.local "$BACKUP_DIR/" 2>/dev/null || true
        cp package.json "$BACKUP_DIR/" 2>/dev/null || true
        cp package-lock.json "$BACKUP_DIR/" 2>/dev/null || true
    fi

    # Backup data directories
    log_info "Backing up data directories"
    if [ "$DRY_RUN" = false ]; then
        cp -r data "$BACKUP_DIR/" 2>/dev/null || true
    fi

    # Save version information
    save_version_info "$BACKUP_DIR"

    # Create backup metadata
    cat > "$BACKUP_DIR/metadata.json" << EOF
{
  "backup_created": "$(date -u +"%Y-%m-%dT%H:%M:%SZ")",
  "version": "$(get_current_version)",
  "commit": "$(get_current_commit)",
  "branch": "$(get_current_branch)",
  "backup_type": "pre-update"
}
EOF

    log_success "Backup created successfully at $BACKUP_DIR"
}

###############################################################################
# Health Check Functions
###############################################################################

check_health() {
    local url="${1:-http://localhost:3000}"
    local timeout="${2:-5}"
    local max_retries="${3:-1}"

    log_info "Checking health at $url (timeout: ${timeout}s, retries: $max_retries)"

    for i in $(seq 1 $max_retries); do
        if [ "$i" -gt 1 ]; then
            log_info "Retry $i/$max_retries..."
            sleep 2
        fi

        local response=$(curl -s -o /dev/null -w "%{http_code}" --max-time "$timeout" "$url" 2>/dev/null || echo "000")

        if [ "$response" = "200" ] || [ "$response" = "304" ]; then
            log_success "Health check passed (HTTP $response)"
            return 0
        fi

        if [ "$response" != "000" ]; then
            log_warning "Health check returned HTTP $response"
        fi
    done

    log_error "Health check failed after $max_retries attempts"
    return 1
}

wait_for_health() {
    local url="${1:-http://localhost:3000}"
    local timeout="${2:-$HEALTH_CHECK_TIMEOUT}"
    local retries="${3:-$HEALTH_CHECK_RETRIES}"

    local retry_delay=$((timeout / retries))

    log_info "Waiting for service to be healthy..."
    log_info "Timeout: ${timeout}s, Retries: $retries, Delay: ${retry_delay}s"

    for i in $(seq 1 $retries); do
        if check_health "$url" "$retry_delay" 1; then
            return 0
        fi
        log_warning "Attempt $i/$retries failed, waiting ${retry_delay}s before retry..."
    done

    return 1
}

###############################################################################
# Pre-Update Checks
###############################################################################

pre_update_checks() {
    print_step "Pre-Update Checks"

    # Check if PM2 is installed
    if ! command -v pm2 &> /dev/null; then
        log_error "PM2 is not installed. Please install PM2 first."
        exit 1
    fi

    # Check if service is running
    if ! pm2 describe agent-society &> /dev/null; then
        log_warning "PM2 process 'agent-society' is not running"
        if [ "$FORCE" = false ]; then
            log_error "Cannot perform rolling update on stopped service. Use --force to override."
            exit 1
        fi
    else
        # Check current health
        log_info "Checking current service health..."
        if ! check_health "http://localhost:3000" 5 2; then
            log_warning "Current service health check failed"
            if [ "$FORCE" = false ]; then
                log_error "Cannot update unhealthy service. Use --force to override."
                exit 1
            fi
            log_warning "Continuing with update due to --force flag"
        fi
    fi

    # Check disk space
    local available_space=$(df -BG "$PROJECT_ROOT" | tail -1 | awk '{print $4}' | sed 's/G//')
    if [ "$available_space" -lt 2 ]; then
        log_error "Insufficient disk space: ${available_space}G available, 2G required"
        exit 1
    fi

    # Check git status
    if [ "$DRY_RUN" = false ]; then
        if [ -n "$(git status --porcelain)" ]; then
            log_warning "You have uncommitted changes"
            git status --short
            if [ "$FORCE" = false ]; then
                log_error "Please commit or stash changes before updating. Use --force to override."
                exit 1
            fi
            log_warning "Continuing with update due to --force flag"
        fi
    fi

    log_success "Pre-update checks passed"
}

###############################################################################
# Update Functions
###############################################################################

pull_updates() {
    print_step "Pulling Updates"

    if [ "$DRY_RUN" = true ]; then
        log_info "[DRY RUN] Would pull updates from branch: ${BRANCH:-current}"
        return
    fi

    # Fetch latest changes
    log_info "Fetching latest changes from remote..."
    git fetch origin

    # Determine branch to pull
    if [ -n "$BRANCH" ]; then
        log_info "Switching to branch: $BRANCH"
        git checkout "$BRANCH"
        git pull origin "$BRANCH"
    else
        local current_branch=$(get_current_branch)
        log_info "Pulling latest changes from branch: $current_branch"
        git pull origin "$current_branch"
    fi

    log_success "Updates pulled successfully"
    log_info "New version: $(get_current_version)"
    log_info "New commit: $(get_current_commit)"
}

install_dependencies() {
    print_step "Installing Dependencies"

    if [ "$DRY_RUN" = true ]; then
        log_info "[DRY RUN] Would install dependencies"
        return
    fi

    log_info "Installing/updating dependencies..."
    npm ci --prefer-offline --no-audit || npm install

    log_success "Dependencies installed successfully"
}

build_application() {
    print_step "Building Application"

    if [ "$DRY_RUN" = true ]; then
        log_info "[DRY RUN] Would build application"
        return
    fi

    if [ -f tsconfig.json ]; then
        log_info "Building TypeScript..."
        npm run build
    else
        log_info "No build step required"
    fi

    log_success "Application built successfully"
}

run_tests() {
    if [ "$SKIP_TESTS" = true ]; then
        log_warning "Tests skipped as requested"
        return
    fi

    print_step "Running Tests"

    if [ "$DRY_RUN" = true ]; then
        log_info "[DRY RUN] Would run tests"
        return
    fi

    if grep -q '"test"' package.json; then
        log_info "Running test suite..."
        if npm test; then
            log_success "All tests passed"
        else
            log_error "Tests failed. Use --skip-tests to bypass."
            exit 1
        fi
    else
        log_info "No test script found, skipping tests"
    fi
}

###############################################################################
# Rolling Update Functions
###############################################################################

perform_rolling_update() {
    print_step "Performing Rolling Update with PM2"

    if [ "$DRY_RUN" = true ]; then
        log_info "[DRY RUN] Would perform PM2 reload"
        return
    fi

    # Check if PM2 process exists
    if ! pm2 describe agent-society &> /dev/null; then
        log_warning "PM2 process not found, starting fresh..."
        pm2 start ecosystem.config.js
        pm2 save
        log_success "Service started with PM2"
        return
    fi

    log_info "Performing zero-downtime reload..."
    log_info "This will restart all processes one by one without downtime"

    # Perform graceful reload
    pm2 reload agent-society

    # Save PM2 process list
    pm2 save

    log_success "Rolling update completed"
}

###############################################################################
# Post-Update Checks
###############################################################################

post_update_checks() {
    print_step "Post-Update Verification"

    # Wait for service to be healthy
    log_info "Waiting for service to be healthy..."
    if ! wait_for_health "http://localhost:3000" "$HEALTH_CHECK_TIMEOUT" "$HEALTH_CHECK_RETRIES"; then
        log_error "Service failed health check after update"

        if [ "$FORCE" = false ] && [ -n "$BACKUP_DIR" ]; then
            log_warning "Initiating automatic rollback..."
            perform_rollback
            exit 1
        fi

        log_error "Service is unhealthy after update"
        exit 1
    fi

    log_success "Service is healthy after update"

    # Show PM2 status
    log_info "PM2 Process Status:"
    pm2 list | grep agent-society || true
}

###############################################################################
# Rollback Functions
###############################################################################

perform_rollback() {
    print_step "Performing Rollback"

    if [ -z "$BACKUP_DIR" ]; then
        log_error "No backup directory found for rollback"
        exit 1
    fi

    if [ ! -d "$BACKUP_DIR" ]; then
        log_error "Backup directory not found: $BACKUP_DIR"
        exit 1
    fi

    log_warning "Rolling back to backup: $BACKUP_DIR"

    # Stop current service
    log_info "Stopping current service..."
    pm2 stop agent-society || true

    # Restore backup
    log_info "Restoring from backup..."

    if [ -d "$BACKUP_DIR/dist" ]; then
        rm -rf dist
        cp -r "$BACKUP_DIR/dist" ./dist
    fi

    if [ -f "$BACKUP_DIR/package.json" ]; then
        cp "$BACKUP_DIR/package.json" ./package.json
    fi

    if [ -f "$BACKUP_DIR/package-lock.json" ]; then
        cp "$BACKUP_DIR/package-lock.json" ./package-lock.json
    fi

    # Restart service
    log_info "Restarting service..."
    pm2 start agent-society || pm2 start ecosystem.config.js

    # Wait for service to be healthy
    log_info "Waiting for service to recover..."
    if wait_for_health "http://localhost:3000" 60 12; then
        log_success "Rollback completed successfully"
    else
        log_error "Service failed to recover after rollback"
        exit 1
    fi
}

###############################################################################
# Update Logging
###############################################################################

log_update_summary() {
    local status="$1"

    cat >> "$UPDATE_LOG_FILE" << EOF

════════════════════════════════════════════════════════════
Update Summary
════════════════════════════════════════════════════════════
Status: $status
Timestamp: $(date -u +"%Y-%m-%dT%H:%M:%SZ")
Version: $(get_current_version)
Commit: $(get_current_commit)
Branch: $(get_current_branch)
Backup: $BACKUP_DIR
Dry Run: $DRY_RUN
════════════════════════════════════════════════════════════

EOF

    if [ "$status" = "SUCCESS" ]; then
        log_success "Update completed successfully!"
        log_info "Update log: $UPDATE_LOG_FILE"
        if [ -n "$BACKUP_DIR" ]; then
            log_info "Backup: $BACKUP_DIR"
        fi
    else
        log_error "Update failed!"
        log_info "Check logs: $UPDATE_LOG_FILE"
    fi
}

###############################################################################
# Cleanup Functions
###############################################################################

cleanup_old_backups() {
    print_step "Cleaning Up Old Backups"

    local backups_dir="$PROJECT_ROOT/backups"
    local max_backups=10

    if [ ! -d "$backups_dir" ]; then
        return
    fi

    local backup_count=$(find "$backups_dir" -maxdepth 1 -type d -name "backup_*" | wc -l | tr -d ' ')

    if [ "$backup_count" -gt "$max_backups" ]; then
        log_info "Found $backup_count backups, keeping last $max_backups"
        local to_delete=$((backup_count - max_backups))

        if [ "$DRY_RUN" = false ]; then
            find "$backups_dir" -maxdepth 1 -type d -name "backup_*" -printf '%T@ %p\n' | \
                sort -n | head -n "$to_delete" | cut -d' ' -f2- | \
                xargs -r rm -rf
            log_success "Removed $to_delete old backup(s)"
        else
            log_info "[DRY RUN] Would remove $to_delete old backup(s)"
        fi
    else
        log_info "Backup count ($backup_count) within limit ($max_backups)"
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
            --branch)
                BRANCH="$2"
                shift 2
                ;;
            --skip-backup)
                SKIP_BACKUP=true
                shift
                ;;
            --skip-tests)
                SKIP_TESTS=true
                shift
                ;;
            --force)
                FORCE=true
                shift
                ;;
            --dry-run)
                DRY_RUN=true
                shift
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

    if [ "$DRY_RUN" = true ]; then
        log_warning "DRY RUN MODE: No changes will be made"
    fi

    # Execute update process
    pre_update_checks
    create_backup
    pull_updates
    install_dependencies
    build_application
    run_tests
    perform_rolling_update
    post_update_checks
    cleanup_old_backups

    # Log summary
    log_update_summary "SUCCESS"

    echo ""
    log_success "Update completed successfully!"
    echo ""
    log_info "Service is running at: http://localhost:3000"
    log_info "Use 'pm2 logs agent-society' to view logs"
    log_info "Use 'pm2 monit' to monitor the process"
    echo ""
}

# Error handler
trap 'log_error "Update failed at line $LINENO"; log_update_summary "FAILED"; exit 1' ERR

# Run main function
main "$@"
