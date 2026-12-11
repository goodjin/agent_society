#!/bin/bash
###############################################################################
# Agent Society Health Check Script
#
# Usage:
#   ./scripts/health-check.sh [options] [check_type]
#
# Check Types:
#   startup      Check if service has started successfully (default)
#   readiness    Check if service is ready to accept traffic
#   liveness     Check if service is alive and running
#   all          Run all health checks
#
# Options:
#   --url URL           Custom URL to check (default: http://localhost:3000)
#   --timeout SECONDS   Timeout in seconds (default: 5)
#   --retries COUNT     Number of retries (default: 1)
#   --delay SECONDS     Delay between retries (default: 2)
#   --json              Output as JSON
#   --verbose           Enable verbose output
#   --help              Show this help message
#
# Examples:
#   ./scripts/health-check.sh                          # Basic health check
#   ./scripts/health-check.sh startup                  # Startup health check
#   ./scripts/health-check.sh readiness                # Readiness check
#   ./scripts/health-check.sh --url http://localhost:3001
#   ./scripts/health-check.sh --retries 3 --delay 5
#   ./scripts/health-check.sh --json
###############################################################################

set -e  # Exit on error
set -u  # Exit on undefined variable

# Default values
URL="${1:-http://localhost:3000}"
TIMEOUT=5
RETRIES=1
DELAY=2
JSON=false
VERBOSE=false
CHECK_TYPE="${2:-startup}"

# Load configuration if exists
CONFIG_FILE="./config/update.json"
if [ -f "$CONFIG_FILE" ]; then
    # Read health check configuration from JSON
    if command -v jq &> /dev/null; then
        CONFIG_TIMEOUT=$(jq -r '.health_checks.startup.timeout // empty' "$CONFIG_FILE" 2>/dev/null)
        CONFIG_RETRIES=$(jq -r '.health_checks.startup.retry_delay // empty' "$CONFIG_FILE" 2>/dev/null)
        if [ -n "$CONFIG_TIMEOUT" ] && [ "$CONFIG_TIMEOUT" != "null" ]; then
            TIMEOUT=$CONFIG_TIMEOUT
        fi
        if [ -n "$CONFIG_RETRIES" ] && [ "$CONFIG_RETRIES" != "null" ]; then
            DELAY=$CONFIG_RETRIES
        fi
    fi
fi

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Parse command line arguments
shift || true
while [[ $# -gt 0 ]]; do
    case $1 in
        --url)
            URL="$2"
            shift 2
            ;;
        --timeout)
            TIMEOUT="$2"
            shift 2
            ;;
        --retries)
            RETRIES="$2"
            shift 2
            ;;
        --delay)
            DELAY="$2"
            shift 2
            ;;
        --json)
            JSON=true
            shift
            ;;
        --verbose)
            VERBOSE=true
            shift
            ;;
        startup|readiness|liveness|all)
            CHECK_TYPE="$1"
            shift
            ;;
        --help)
            echo "Usage: $0 [options] [check_type]"
            echo ""
            echo "Check Types:"
            echo "  startup      Check if service has started successfully (default)"
            echo "  readiness    Check if service is ready to accept traffic"
            echo "  liveness     Check if service is alive and running"
            echo "  all          Run all health checks"
            echo ""
            echo "Options:"
            echo "  --url URL           Custom URL to check (default: http://localhost:3000)"
            echo "  --timeout SECONDS   Timeout in seconds (default: 5)"
            echo "  --retries COUNT     Number of retries (default: 1)"
            echo "  --delay SECONDS     Delay between retries (default: 2)"
            echo "  --json              Output as JSON"
            echo "  --verbose           Enable verbose output"
            echo "  --help              Show this help message"
            echo ""
            echo "Examples:"
            echo "  $0                                          # Basic health check"
            echo "  $0 startup                                  # Startup health check"
            echo "  $0 readiness                                # Readiness check"
            echo "  $0 --url http://localhost:3001              # Check custom URL"
            echo "  $0 --retries 3 --delay 5                    # Retry with delays"
            echo "  $0 --json                                   # JSON output"
            echo "  $0 all                                      # Run all checks"
            exit 0
            ;;
        *)
            echo "Unknown option: $1"
            exit 1
            ;;
    esac
done

# Helper functions for different check types

check_startup() {
    local url="$1"
    local timeout="$2"
    local retries="$3"
    local delay="$4"

    local check_name="Startup Health Check"
    local expected_statuses="200 304"

    if [ "$VERBOSE" = true ]; then
        echo "Running $check_name..."
        echo "  URL: $url"
        echo "  Timeout: ${timeout}s"
        echo "  Retries: $retries"
        echo "  Delay: ${delay}s"
        echo "  Expected statuses: $expected_statuses"
    fi

    perform_health_check "$url" "$timeout" "$retries" "$delay" "$check_name" "$expected_statuses"
}

check_readiness() {
    local url="$1"
    local timeout="${2:-5}"
    local retries="${3:-1}"
    local delay="${4:-1}"

    local check_name="Readiness Check"
    local expected_statuses="200"

    # Use /ready endpoint if available, otherwise use /health
    local ready_url="${url%/health}/ready"
    if ! curl -s -o /dev/null -w "%{http_code}" --max-time 2 "$ready_url" >/dev/null 2>&1; then
        ready_url="$url"
    fi

    if [ "$VERBOSE" = true ]; then
        echo "Running $check_name..."
        echo "  URL: $ready_url"
        echo "  Timeout: ${timeout}s"
        echo "  Retries: $retries"
    fi

    perform_health_check "$ready_url" "$timeout" "$retries" "$delay" "$check_name" "$expected_statuses"
}

check_liveness() {
    local url="$1"
    local timeout="${2:-5}"
    local retries="${3:-1}"
    local delay="${4:-1}"

    local check_name="Liveness Check"
    local expected_statuses="200"

    if [ "$VERBOSE" = true ]; then
        echo "Running $check_name..."
        echo "  URL: $url"
        echo "  Timeout: ${timeout}s"
        echo "  Retries: $retries"
    fi

    perform_health_check "$url" "$timeout" "$retries" "$delay" "$check_name" "$expected_statuses"
}

perform_health_check() {
    local url="$1"
    local timeout="$2"
    local retries="$3"
    local delay="$4"
    local check_name="$5"
    local expected_statuses="$6"

    local status="down"
    local status_code=0
    local response_time=0
    local message=""
    local timestamp=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
    local attempts=0
    local total_response_time=0

    for ((i=1; i<=retries; i++)); do
        attempts=$i

        if [ "$VERBOSE" = true ] && [ $i -gt 1 ]; then
            echo "Attempt $i/$retries..."
        fi

        response=$(curl -s -o /dev/null -w "%{http_code}" --max-time "$timeout" "$url" 2>/dev/null || echo "000")
        response_time=$(curl -s -o /dev/null -w "%{time_total}" --max-time "$timeout" "$url" 2>/dev/null || echo "0")
        total_response_time=$(echo "$total_response_time + $response_time" | bc 2>/dev/null || echo "$response_time")

        if [[ " $expected_statuses " =~ " $response " ]]; then
            status="healthy"
            status_code=$response
            message="Service is healthy"
            break
        elif [ "$response" != "000" ]; then
            status="unhealthy"
            status_code=$response
            message="Service returned HTTP $response"
        else
            status="down"
            status_code=0
            message="Service is unreachable"
        fi

        if [ $i -lt $retries ]; then
            sleep "$delay"
        fi
    done

    local avg_response_time=$(echo "scale=3; $total_response_time / $attempts" | bc 2>/dev/null || echo "$response_time")

    if [ "$JSON" = true ]; then
        echo "{"
        echo "  \"check_type\": \"$check_name\","
        echo "  \"status\": \"$status\","
        echo "  \"status_code\": $status_code,"
        echo "  \"response_time\": \"$avg_response_time\","
        echo "  \"attempts\": $attempts,"
        echo "  \"url\": \"$url\","
        echo "  \"message\": \"$message\","
        echo "  \"timestamp\": \"$timestamp\""
        echo "}"
        [ "$status" = "healthy" ] && return 0 || return 1
    fi

    echo ""
    echo "╔════════════════════════════════════════════════════════════╗"
    echo "║          $check_name"
    echo "╚════════════════════════════════════════════════════════════╝"
    echo ""
    echo "URL: $url"
    echo "Timeout: ${timeout}s | Attempts: $attempts/$retries"
    echo ""

    if [ "$status" = "healthy" ]; then
        echo -e "${GREEN}✓ HEALTHY${NC}"
        echo ""
        echo "Status Code: $status_code"
        echo "Response Time: ${avg_response_time}s"
        echo "Timestamp: $timestamp"
        echo ""
        echo -e "${GREEN}✓${NC} $message"
        return 0
    elif [ "$status" = "down" ]; then
        echo -e "${RED}✗ DOWN${NC}"
        echo ""
        echo -e "${RED}✗${NC} $message"
        echo "Possible reasons:"
        echo "  - Service is not running"
        echo "  - Port is not accessible"
        echo "  - Network issue"
        return 1
    else
        echo -e "${YELLOW}⚠ UNHEALTHY${NC}"
        echo ""
        echo "Status Code: $status_code"
        echo "Response Time: ${avg_response_time}s"
        echo ""
        echo -e "${YELLOW}⚠${NC} $message"
        return 1
    fi
}

run_all_checks() {
    local all_healthy=true
    local results=()

    if [ "$JSON" = true ]; then
        echo "["
    fi

    # Run startup check
    if [ "$JSON" = false ]; then
        check_startup "$URL" "$TIMEOUT" "$RETRIES" "$DELAY" || all_healthy=false
    else
        check_startup "$URL" "$TIMEOUT" "$RETRIES" "$DELAY" > /tmp/startup_check.json || all_healthy=false
        results+=("$(cat /tmp/startup_check.json)")
    fi

    # Run readiness check
    if [ "$JSON" = false ]; then
        check_readiness "$URL" "$TIMEOUT" "$RETRIES" "$DELAY" || all_healthy=false
    else
        check_readiness "$URL" "$TIMEOUT" "$RETRIES" "$DELAY" > /tmp/readiness_check.json || all_healthy=false
        results+=("$(cat /tmp/readiness_check.json)")
    fi

    # Run liveness check
    if [ "$JSON" = false ]; then
        check_liveness "$URL" "$TIMEOUT" "$RETRIES" "$DELAY" || all_healthy=false
    else
        check_liveness "$URL" "$TIMEOUT" "$RETRIES" "$DELAY" > /tmp/liveness_check.json || all_healthy=false
        results+=("$(cat /tmp/liveness_check.json)")
    fi

    if [ "$JSON" = true ]; then
        local first=true
        for result in "${results[@]}"; do
            if [ "$first" = true ]; then
                first=false
            else
                echo ","
            fi
            echo "  $result" | sed '2,$s/^/  /'
        done
        echo ""
        echo "]"
    fi

    echo ""
    if [ "$all_healthy" = true ]; then
        echo -e "${GREEN}✓ All health checks passed${NC}"
        return 0
    else
        echo -e "${RED}✗ Some health checks failed${NC}"
        return 1
    fi
}

# Main execution
case "$CHECK_TYPE" in
    startup)
        check_startup "$URL" "$TIMEOUT" "$RETRIES" "$DELAY"
        ;;
    readiness)
        check_readiness "$URL" "$TIMEOUT" "$RETRIES" "$DELAY"
        ;;
    liveness)
        check_liveness "$URL" "$TIMEOUT" "$RETRIES" "$DELAY"
        ;;
    all)
        run_all_checks
        ;;
    *)
        echo "Unknown check type: $CHECK_TYPE"
        exit 1
        ;;
esac
