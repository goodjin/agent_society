#!/bin/bash
###############################################################################
# Agent Society Rollback Script
#
# Usage:
#   ./scripts/rollback.sh [options]
#
# Options:
#   --backup DIR    Specific backup directory to restore from
#   --list          List available backups
#   --auto          Automatically select the most recent backup
#   --force         Force rollback without confirmation
#   --dry-run       Show what would be done without making changes
#   --verbose       Enable verbose output
#   --help          Show this help message
#
# Examples:
#   ./scripts/rollback.sh --list                    # List available backups
#   ./scripts/rollback.sh --auto                    # Rollback to most recent
#   ./scripts/rollback.sh --backup ./backups/backup_20240131_120000
###############################################################################

set -e  # Exit on error
set -u  # Exit on undefined variable

# Script directory
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
cd "$PROJECT_ROOT"

# Default values
BACKUP_DIR=""
LIST_BACKUPS=false
AUTO_SELECT=false
FORCE=false
DRY_RUN=false
VERBOSE=false
HEALTH_CHECK_TIMEOUT=60
HEALTH_CHECK_RETRIES=12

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
    echo "║          Agent Society Rollback Script                     ║"
    echo "╚════════════════════════════════════════════════════════════╝"
    echo ""
}

print_usage() {
    echo "Usage: $0 [options]"
    echo ""
    echo "Options:"
    echo "  --backup DIR    Specific backup directory to restore from"
    echo "  --list          List available backups"
    echo "  --auto          Automatically select the most recent backup"
    echo "  --force         Force rollback without confirmation"
    echo "  --dry-run       Show what would be done without making changes"
    echo "  --verbose       Enable verbose output"
    echo "  --help          Show this help message"
    echo ""
    echo "Examples:"
    echo "  $0 --list                              # List available backups"
    echo "  $0 --auto                              # Rollback to most recent"
    echo "  $0 --backup ./backups/backup_20240131_120000"
}

print_step() {
    echo ""
    echo -e "${BLUE}▶ $1${NC}"
    echo "────────────────────────────────────────────────────────────────"
}

###############################################################################
# Backup Listing Functions
###############################################################################

list_backups() {
    print_step "Available Backups"

    local backups_dir="$PROJECT_ROOT/backups"

    if [ ! -d "$backups_dir" ]; then
        log_warning "No backups directory found"
        return
    fi

    local backups=($(find "$backups_dir" -maxdepth 1 -type d -name "backup_*" | sort -r))

    if [ ${#backups[@]} -eq 0 ]; then
        log_warning "No backups found"
        return
    fi

    echo ""
    printf "%-40s %-15s %-15s %-20s\n" "Backup Directory" "Version" "Commit" "Timestamp"
    printf "%s\n" "$(printf '%.0s-' {1..90})"

    for backup in "${backups[@]}"; do
        local backup_name=$(basename "$backup")
        local version="unknown"
        local commit="unknown"
        local timestamp="unknown"

        # Read version info if available
        if [ -f "$backup/version.json" ]; then
            version=$(grep '"version"' "$backup/version.json" | sed 's/.*: "\(.*\)".*/\1/')
            commit=$(grep '"commit"' "$backup/version.json" | sed 's/.*: "\(.*\)".*/\1/')
        fi

        if [ -f "$backup/metadata.json" ]; then
            timestamp=$(grep '"backup_created"' "$backup/metadata.json" | sed 's/.*: "\(.*\)".*/\1/')
        fi

        # Format timestamp for display
        local display_timestamp=$(echo "$timestamp" | sed 's/T/ /' | sed 's/\.[0-9]*Z$/ UTC/')

        printf "%-40s %-15s %-15s %-20s\n" "$backup_name" "$version" "$commit" "$display_timestamp"
    done

    echo ""
    log_info "Total backups: ${#backups[@]}"
    echo ""
}

select_most_recent_backup() {
    local backups_dir="$PROJECT_ROOT/backups"

    if [ ! -d "$backups_dir" ]; then
        log_error "No backups directory found"
        exit 1
    fi

    local most_recent=$(find "$backups_dir" -maxdepth 1 -type d -name "backup_*" -printf '%T@ %p\n' | sort -n | tail -1 | cut -d' ' -f2-)

    if [ -z "$most_recent" ]; then
        log_error "No backups found"
        exit 1
    fi

    echo "$most_recent"
}

###############################################################################
# Backup Validation Functions
###############################################################################

validate_backup() {
    local backup_dir="$1"

    log_info "Validating backup at: $backup_dir"

    if [ ! -d "$backup_dir" ]; then
        log_error "Backup directory does not exist: $backup_dir"
        return 1
    fi

    # Check for essential files
    if [ ! -f "$backup_dir/package.json" ]; then
        log_warning "package.json not found in backup"
    fi

    if [ ! -d "$backup_dir/dist" ]; then
        log_warning "dist/ directory not found in backup"
    fi

    if [ ! -d "$backup_dir/config" ]; then
        log_warning "config/ directory not found in backup"
    fi

    log_success "Backup validation complete"
    return 0
}

show_backup_details() {
    local backup_dir="$1"

    print_step "Backup Details"

    echo "Location: $backup_dir"
    echo ""

    if [ -f "$backup_dir/version.json" ]; then
        echo "Version Information:"
        cat "$backup_dir/version.json" | grep -E '(version|commit|branch|timestamp)' || true
    fi

    if [ -f "$backup_dir/metadata.json" ]; then
        echo ""
        echo "Metadata:"
        cat "$backup_dir/metadata.json" || true
    fi

    echo ""
    echo "Contents:"
    ls -lh "$backup_dir" 2>/dev/null || true
    echo ""
}

###############################################################################
# Pre-Rollback Checks
###############################################################################

pre_rollback_checks() {
    print_step "Pre-Rollback Checks"

    # Check if PM2 is installed
    if ! command -v pm2 &> /dev/null; then
        log_error "PM2 is not installed. Please install PM2 first."
        exit 1
    fi

    # Check current service status
    if pm2 describe agent-society &> /dev/null; then
        log_info "PM2 process 'agent-society' is currently running"
    else
        log_warning "PM2 process 'agent-society' is not running"
    fi

    # Confirm rollback unless forced
    if [ "$FORCE" = false ] && [ "$DRY_RUN" = false ]; then
        echo ""
        log_warning "This will rollback the application to a previous version"
        read -p "Are you sure you want to continue? (yes/no) " -r
        echo
        if [[ ! $REPLY =~ ^[Yy][Ee][Ss]$ ]]; then
            log_info "Rollback cancelled"
            exit 0
        fi
    fi

    log_success "Pre-rollback checks passed"
}

###############################################################################
# Rollback Functions
###############################################################################

create_pre_rollback_backup() {
    print_step "Creating Pre-Rollback Backup"

    local timestamp=$(date +%Y%m%d_%H%M%S)
    local pre_rollback_backup="$PROJECT_ROOT/backups/pre_rollback_$timestamp"

    if [ "$DRY_RUN" = true ]; then
        log_info "[DRY RUN] Would create pre-rollback backup at: $pre_rollback_backup"
        return
    fi

    mkdir -p "$pre_rollback_backup"

    # Backup current state
    if [ -d dist ]; then
        log_info "Backing up current dist/"
        cp -r dist "$pre_rollback_backup/"
    fi

    if [ -f package.json ]; then
        cp package.json "$pre_rollback_backup/"
    fi

    if [ -f package-lock.json ]; then
        cp package-lock.json "$pre_rollback_backup/"
    fi

    # Create metadata
    cat > "$pre_rollback_backup/metadata.json" << EOF
{
  "backup_created": "$(date -u +"%Y-%m-%dT%H:%M:%SZ")",
  "backup_type": "pre-rollback",
  "version": "$(grep '"version"' package.json | head -1 | sed 's/.*: "\(.*\)".*/\1/' 2>/dev/null || echo 'unknown')",
  "commit": "$(git rev-parse --short HEAD 2>/dev/null || echo 'unknown')",
  "branch": "$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo 'unknown')"
}
EOF

    log_success "Pre-rollback backup created at: $pre_rollback_backup"
}

stop_service() {
    print_step "Stopping Service"

    if [ "$DRY_RUN" = true ]; then
        log_info "[DRY RUN] Would stop service"
        return
    fi

    if pm2 describe agent-society &> /dev/null; then
        log_info "Stopping PM2 process 'agent-society'..."
        pm2 stop agent-society
        log_success "Service stopped"
    else
        log_warning "Service was not running"
    fi
}

restore_backup() {
    print_step "Restoring from Backup"

    if [ "$DRY_RUN" = true ]; then
        log_info "[DRY RUN] Would restore from: $BACKUP_DIR"
        return
    fi

    log_info "Restoring from backup: $BACKUP_DIR"

    # Restore application code
    if [ -d "$BACKUP_DIR/dist" ]; then
        log_info "Restoring dist/"
        rm -rf dist
        cp -r "$BACKUP_DIR/dist" ./dist
    else
        log_warning "dist/ not found in backup, skipping"
    fi

    # Restore package files
    if [ -f "$BACKUP_DIR/package.json" ]; then
        log_info "Restoring package.json"
        cp "$BACKUP_DIR/package.json" ./package.json
    fi

    if [ -f "$BACKUP_DIR/package-lock.json" ]; then
        log_info "Restoring package-lock.json"
        cp "$BACKUP_DIR/package-lock.json" ./package-lock.json
    fi

    # Restore configuration
    if [ -d "$BACKUP_DIR/config" ]; then
        log_info "Restoring config/"
        rm -rf config
        cp -r "$BACKUP_DIR/config" ./config
    fi

    if [ -f "$BACKUP_DIR/.env.local" ]; then
        log_info "Restoring .env.local"
        cp "$BACKUP_DIR/.env.local" ./.env.local
    fi

    # Restore data (if exists)
    if [ -d "$BACKUP_DIR/data" ]; then
        log_warning "Data directory found in backup"
        log_warning "Skipping data restoration to avoid data loss"
        log_warning "If you need to restore data, do it manually from: $BACKUP_DIR/data"
    fi

    log_success "Backup restored successfully"
}

start_service() {
    print_step "Starting Service"

    if [ "$DRY_RUN" = true ]; then
        log_info "[DRY RUN] Would start service"
        return
    fi

    log_info "Starting service with PM2..."

    # Check if PM2 process exists
    if pm2 describe agent-society &> /dev/null; then
        pm2 start agent-society
    else
        pm2 start ecosystem.config.js
    fi

    # Save PM2 process list
    pm2 save

    log_success "Service started"
}

verify_service_health() {
    print_step "Verifying Service Health"

    local url="http://localhost:3000"
    local timeout=$((HEALTH_CHECK_TIMEOUT / HEALTH_CHECK_RETRIES))

    log_info "Waiting for service to be healthy..."
    log_info "Timeout: ${HEALTH_CHECK_TIMEOUT}s, Retries: $HEALTH_CHECK_RETRIES"

    for i in $(seq 1 $HEALTH_CHECK_RETRIES); do
        if [ "$i" -gt 1 ]; then
            log_info "Attempt $i/$HEALTH_CHECK_RETRIES..."
        fi

        local response=$(curl -s -o /dev/null -w "%{http_code}" --max-time "$timeout" "$url" 2>/dev/null || echo "000")

        if [ "$response" = "200" ] || [ "$response" = "304" ]; then
            log_success "Service is healthy (HTTP $response)"
            return 0
        fi

        if [ "$response" != "000" ]; then
            log_warning "Health check returned HTTP $response"
        fi

        sleep $timeout
    done

    log_error "Service failed health check after $HEALTH_CHECK_RETRIES attempts"
    return 1
}

###############################################################################
# Post-Rollback Actions
###############################################################################

post_rollback_actions() {
    print_step "Post-Rollback Actions"

    # Show PM2 status
    log_info "PM2 Process Status:"
    pm2 list | grep agent-society || true

    echo ""
    log_success "Rollback completed successfully!"
    echo ""
    log_info "Service is running at: http://localhost:3000"
    log_info "Use 'pm2 logs agent-society' to view logs"
    log_info "Use 'pm2 monit' to monitor the process"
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
            --backup)
                BACKUP_DIR="$2"
                shift 2
                ;;
            --list)
                LIST_BACKUPS=true
                shift
                ;;
            --auto)
                AUTO_SELECT=true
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

    # Handle list command
    if [ "$LIST_BACKUPS" = true ]; then
        list_backups
        exit 0
    fi

    # Auto-select most recent backup
    if [ "$AUTO_SELECT" = true ]; then
        BACKUP_DIR=$(select_most_recent_backup)
        log_info "Auto-selected most recent backup: $BACKUP_DIR"
    fi

    # Validate backup directory
    if [ -z "$BACKUP_DIR" ]; then
        log_error "No backup directory specified. Use --backup DIR or --auto"
        print_usage
        exit 1
    fi

    # Convert to absolute path if relative
    if [[ ! "$BACKUP_DIR" = /* ]]; then
        BACKUP_DIR="$PROJECT_ROOT/$BACKUP_DIR"
    fi

    # Show backup details and validate
    show_backup_details "$BACKUP_DIR"
    validate_backup "$BACKUP_DIR" || exit 1

    # Execute rollback process
    pre_rollback_checks
    create_pre_rollback_backup
    stop_service
    restore_backup
    start_service

    # Verify service health
    if ! verify_service_health; then
        log_error "Service health check failed after rollback"
        log_error "Please check logs: pm2 logs agent-society"
        exit 1
    fi

    post_rollback_actions
}

# Run main function
main "$@"
