#!/bin/bash
###############################################################################
# Agent Society Deployment Verification Script
#
# This script verifies that all deployment components are properly configured.
#
# Usage:
#   ./scripts/verify-deployment.sh
###############################################################################

set -e  # Exit on error

# Script directory
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Counters
total_checks=0
passed_checks=0
failed_checks=0
warnings=0

check() {
    local description="$1"
    local command="$2"
    local expected="$3"

    ((total_checks++))

    echo -n "[$total_checks] $description... "

    if eval "$command"; then
        echo -e "${GREEN}PASS${NC}"
        ((passed_checks++))
        return 0
    else
        echo -e "${RED}FAIL${NC}"
        ((failed_checks++))
        return 1
    fi
}

warn() {
    ((warnings++))
    echo -e "${YELLOW}[WARN]${NC} $1"
}

info() {
    echo -e "${BLUE}[INFO]${NC} $1"
}

print_header() {
    echo ""
    echo "╔════════════════════════════════════════════════════════════╗"
    echo "║     Agent Society Deployment Verification                  ║"
    echo "╚════════════════════════════════════════════════════════════╝"
    echo ""
    echo "Project Root: $PROJECT_ROOT"
    echo ""
}

print_summary() {
    echo ""
    echo "════════════════════════════════════════════════════════════"
    echo "Verification Summary"
    echo "════════════════════════════════════════════════════════════"
    echo "Total Checks: $total_checks"
    echo -e "Passed: ${GREEN}$passed_checks${NC}"
    echo -e "Failed: ${RED}$failed_checks${NC}"
    echo -e "Warnings: ${YELLOW}$warnings${NC}"
    echo ""

    if [ "$failed_checks" -eq 0 ]; then
        echo -e "${GREEN}✓ All checks passed!${NC}"
        return 0
    else
        echo -e "${RED}✗ Some checks failed${NC}"
        return 1
    fi
}

main() {
    print_header

    # Change to project root
    cd "$PROJECT_ROOT"

    echo "Checking configuration files..."
    echo ""

    # Check environment configuration files
    check "Environment example file exists" "test -f .env.example"
    check "Environment local file exists" "test -f .env.local"

    # Check PM2 configuration
    check "PM2 ecosystem config exists" "test -f ecosystem.config.js"

    # Check startup scripts
    check "Start script exists and is executable" "test -x scripts/start.sh"
    check "Stop script exists and is executable" "test -x scripts/stop.sh"
    check "Status script exists and is executable" "test -x scripts/status.sh"

    # Check monitoring scripts
    check "Health check script exists" "test -x scripts/health-check.sh"
    check "Monitor script exists" "test -x scripts/monitor.sh"
    check "Log rotation script exists" "test -x scripts/log-rotate.sh"

    # Check development configuration
    check "Nodemon configuration exists" "test -f nodemon.json"
    check "VSCode launch configuration exists" "test -f .vscode/launch.json"
    check "VSCode settings exist" "test -f .vscode/settings.json"

    echo ""
    echo "Checking package.json scripts..."
    echo ""

    # Check npm scripts
    check "Package.json contains pm2:start script" "grep -q '\"pm2:start\"' package.json"
    check "Package.json contains pm2:stop script" "grep -q '\"pm2:stop\"' package.json"
    check "Package.json contains pm2:restart script" "grep -q '\"pm2:restart\"' package.json"
    check "Package.json contains deploy:start script" "grep -q '\"deploy:start\"' package.json"
    check "Package.json contains deploy:stop script" "grep -q '\"deploy:stop\"' package.json"
    check "Package.json contains deploy:status script" "grep -q '\"deploy:status\"' package.json"
    check "Package.json contains deploy:health script" "grep -q '\"deploy:health\"' package.json"
    check "Package.json contains deploy:monitor script" "grep -q '\"deploy:monitor\"' package.json"
    check "Package.json contains logs:rotate script" "grep -q '\"logs:rotate\"' package.json"

    echo ""
    echo "Checking dependencies..."
    echo ""

    # Check if Node.js is available
    if command -v node &> /dev/null; then
        local node_version=$(node --version)
        info "Node.js is installed: $node_version"
        ((passed_checks++))
        ((total_checks++))
    else
        warn "Node.js is not installed"
        ((warnings++))
    fi

    # Check if npm is available
    if command -v npm &> /dev/null; then
        local npm_version=$(npm --version)
        info "npm is installed: $npm_version"
        ((passed_checks++))
        ((total_checks++))
    else
        warn "npm is not installed"
        ((warnings++))
    fi

    # Check if Bun is available
    if command -v bun &> /dev/null; then
        local bun_version=$(bun --version)
        info "Bun is installed: $bun_version"
    else
        info "Bun is not installed (optional)"
    fi

    # Check if PM2 is installed
    if command -v pm2 &> /dev/null; then
        local pm2_version=$(pm2 --version)
        info "PM2 is installed: $pm2_version"
        ((passed_checks++))
        ((total_checks++))
    else
        warn "PM2 is not installed (required for production deployment)"
        ((warnings++))
    fi

    echo ""
    echo "Checking directory structure..."
    echo ""

    # Check required directories
    check "Logs directory exists" "test -d logs"
    check "Config directory exists" "test -d config"
    check "Scripts directory exists" "test -d scripts"
    check "Src directory exists" "test -d src"

    echo ""
    echo "Checking documentation..."
    echo ""

    # Check documentation
    if [ -f docs/deployment/DEPLOYMENT.md ]; then
        info "Deployment documentation exists: docs/deployment/DEPLOYMENT.md"
        ((passed_checks++))
        ((total_checks++))
    else
        warn "Deployment documentation not found"
        ((warnings++))
    fi

    echo ""
    echo "Checking .gitignore configuration..."
    echo ""

    # Check .gitignore
    check ".env.local is ignored" "grep -q '.env.local' .gitignore"
    check "logs/ is ignored" "grep -q '^logs/' .gitignore"

    echo ""
    echo "Checking file permissions..."
    echo ""

    # Check script permissions
    for script in scripts/start.sh scripts/stop.sh scripts/status.sh scripts/health-check.sh scripts/monitor.sh scripts/log-rotate.sh; do
        if [ -f "$script" ]; then
            if [ -x "$script" ]; then
                info "$script is executable"
            else
                warn "$script is not executable"
                ((warnings++))
            fi
        fi
    done

    print_summary
}

# Run main function
main "$@"
