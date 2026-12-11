#!/bin/bash

# Production deployment script for Agent Society Web

set -e

echo "🚀 Starting deployment process..."

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Function to print colored messages
print_message() {
    local color=$1
    local message=$2
    echo -e "${color}${message}${NC}"
}

# Check if Docker is installed
if ! command -v docker &> /dev/null; then
    print_message "$RED" "❌ Docker is not installed. Please install Docker first."
    exit 1
fi

# Check if Docker Compose is installed
if ! command -v docker-compose &> /dev/null; then
    print_message "$RED" "❌ Docker Compose is not installed. Please install Docker Compose first."
    exit 1
fi

# Build the application
print_message "$YELLOW" "📦 Building the application..."
npm run build

if [ $? -ne 0 ]; then
    print_message "$RED" "❌ Build failed. Please fix the errors and try again."
    exit 1
fi

print_message "$GREEN" "✅ Build successful!"

# Build Docker image
print_message "$YELLOW" "🐳 Building Docker image..."
docker-compose build

if [ $? -ne 0 ]; then
    print_message "$RED" "❌ Docker build failed."
    exit 1
fi

print_message "$GREEN" "✅ Docker image built successfully!"

# Stop existing containers
print_message "$YELLOW" "🛑 Stopping existing containers..."
docker-compose down

# Start new containers
print_message "$YELLOW" "🚀 Starting containers..."
docker-compose up -d

if [ $? -ne 0 ]; then
    print_message "$RED" "❌ Failed to start containers."
    exit 1
fi

print_message "$GREEN" "✅ Deployment successful!"
print_message "$GREEN" "🎉 Application is now running at http://localhost:8080"

# Show logs
print_message "$YELLOW" "📋 Showing logs (Press Ctrl+C to exit)..."
docker-compose logs -f
