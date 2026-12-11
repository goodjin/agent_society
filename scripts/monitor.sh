#!/bin/bash
###############################################################################
# Agent Society Monitoring Script
#
# Usage:
#   ./scripts/monitor.sh [options]
#
# Options:
#   --interval N  Check interval in seconds (default: 5)
#   --count N     Number of checks (default: 0 = infinite)
#   --alert       Send alerts on failure (requires alert configuration)
#   --json        Output as JSON
#   --help        Show this help message
#
# Examples:
#   ./scripts/monitor.sh                    # Monitor with 5s interval
#   ./scripts/monitor.sh --interval 10      # Monitor with 10s interval
#   ./scripts/monitor.sh --count 12         # Monitor for 12 checks (1 minute)
###############################################################################

set -e  # Exit on error

# Default values
INTERVAL=5
COUNT=0
ALERT=false
JSON=false
PORT="${PORT:-3000}"
URL="http://localhost:$PORT"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Parse command line arguments
while [[ $# -gt 0 ]]; do
    case $1 in
        --interval)
            INTERVAL="$2"
            shift 2
            ;;
        --count)
            COUNT="$2"
            shift 2
            ;;
        --alert)
            ALERT=true
            shift
            ;;
        --json)
            JSON=true
            shift
            ;;
        --port)
            PORT="$2"
            URL="http://localhost:$PORT"
            shift 2
            ;;
        --help)
            echo "Usage: $0 [options]"
            echo ""
            echo "Options:"
            echo "  --interval N  Check interval in seconds (default: 5)"
            echo "  --count N     Number of checks (default: 0 = infinite)"
            echo "  --alert       Send alerts on failure"
            echo "  --json        Output as JSON"
            echo "  --port PORT   Port to monitor (default: 3000)"
            echo "  --help        Show this help message"
            echo ""
            echo "Examples:"
            echo "  $0                                   # Monitor with 5s interval"
            echo "  $0 --interval 10                     # Monitor with 10s interval"
            echo "  $0 --count 12                        # Monitor for 12 checks"
            exit 0
            ;;
        *)
            echo "Unknown option: $1"
            exit 1
            ;;
    esac
done

check_count=0
failed_count=0
passed_count=0

print_header() {
    if [ "$JSON" = false ]; then
        echo "╔════════════════════════════════════════════════════════════╗"
        echo "║          Agent Society Monitoring                        ║"
        echo "╚════════════════════════════════════════════════════════════╝"
        echo ""
        echo "URL: $URL"
        echo "Interval: ${INTERVAL}s"
        if [ "$COUNT" -gt 0 ]; then
            echo "Count: $COUNT"
        else
            echo "Count: Infinite (Ctrl+C to stop)"
        fi
        echo ""
        echo "Press Ctrl+C to stop monitoring"
        echo ""
    fi

    if [ "$JSON" = true ]; then
        echo "["
    fi
}

check_health() {
    local timestamp=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
    local response=$(curl -s -o /dev/null -w "%{http_code}" --max-time 5 "$URL" 2>/dev/null || echo "000")
    local response_time=$(curl -s -o /dev/null -w "%{time_total}" --max-time 5 "$URL" 2>/dev/null || echo "0")

    local status
    if [ "$response" = "200" ] || [ "$response" = "304" ]; then
        status="healthy"
        ((passed_count++))
    elif [ "$response" = "000" ]; then
        status="down"
        ((failed_count++))
    else
        status="unhealthy"
        ((failed_count++))
    fi

    ((check_count++))

    if [ "$JSON" = true ]; then
        local comma=""
        if [ "$check_count" -gt 1 ]; then
            comma=","
        fi

        echo "$comma"
        echo "  {"
        echo "    \"check\": $check_count,"
        echo "    \"timestamp\": \"$timestamp\","
        echo "    \"status\": \"$status\","
        echo "    \"status_code\": \"$response\","
        echo "    \"response_time\": \"$response_time\","
        echo "    \"url\": \"$URL\""
        echo -n "  }"
    else
        local status_color
        if [ "$status" = "healthy" ]; then
            status_color="${GREEN}"
        elif [ "$status" = "down" ]; then
            status_color="${RED}"
        else
            status_color="${YELLOW}"
        fi

        echo -e "[$check_count] ${timestamp} - Status: ${status_color}${status}${NC} (${response}) - ${response_time}s"

        # Send alert if enabled and failed
        if [ "$ALERT" = true ] && [ "$status" != "healthy" ]; then
            # TODO: Implement alert mechanism (email, webhook, etc.)
            echo -e "  ${RED}ALERT: Service is ${status}!${NC}"
        fi
    fi
}

print_summary() {
    if [ "$JSON" = true ]; then
        echo ""
        echo "]"
    else
        echo ""
        echo "════════════════════════════════════════════════════════════"
        echo "Summary"
        echo "════════════════════════════════════════════════════════════"
        echo "Total Checks: $check_count"
        echo -e "Passed: ${GREEN}$passed_count${NC}"
        echo -e "Failed: ${RED}$failed_count${NC}"

        if [ "$check_count" -gt 0 ]; then
            local success_rate=$((passed_count * 100 / check_count))
            echo "Success Rate: ${success_rate}%"
        fi
        echo ""
    fi
}

# Trap Ctrl+C and print summary
trap 'print_summary; exit 0' INT

# Main monitoring loop
print_header

while true; do
    check_health

    if [ "$COUNT" -gt 0 ] && [ "$check_count" -ge "$COUNT" ]; then
        print_summary
        exit 0
    fi

    sleep "$INTERVAL"
done
