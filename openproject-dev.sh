#!/bin/bash

# OpenProject Testing Environment Setup
# This script helps you set up and manage a local OpenProject instance for testing

OPENPROJECT_URL="http://localhost:8080"
ADMIN_USER="admin"
ADMIN_PASS="admin"

echo "🚀 OpenProject VSCode Extension - Testing Environment"
echo "=================================================="
echo ""

# Check if Docker is running
if ! docker info > /dev/null 2>&1; then
    echo "❌ Error: Docker is not running. Please start Docker Desktop first."
    exit 1
fi

# Function to start OpenProject
start_openproject() {
    echo "📦 Starting OpenProject containers..."
    docker-compose up -d
    
    echo ""
    echo "⏳ Waiting for OpenProject to initialize (this may take 2-3 minutes on first run)..."
    sleep 10
    
    # Wait for OpenProject to be ready
    for i in {1..30}; do
        if curl -s -f "$OPENPROJECT_URL" > /dev/null 2>&1; then
            echo "✅ OpenProject is ready!"
            break
        fi
        echo "   Still waiting... ($i/30)"
        sleep 10
    done
    
    echo ""
    echo "🎉 OpenProject is running!"
    echo "=================================================="
    echo "📍 URL:      $OPENPROJECT_URL"
    echo "👤 Username: $ADMIN_USER"
    echo "🔑 Password: $ADMIN_PASS"
    echo "=================================================="
    echo ""
    echo "Next steps:"
    echo "1. Open $OPENPROJECT_URL in your browser"
    echo "2. Login with admin/admin"
    echo "3. Go to: My Account → Access Tokens"
    echo "4. Create a new API token"
    echo "5. Copy the token and use it in the VSCode extension"
    echo ""
}

# Function to stop OpenProject
stop_openproject() {
    echo "🛑 Stopping OpenProject containers..."
    docker-compose down
    echo "✅ Containers stopped"
}

# Function to reset OpenProject (delete all data)
reset_openproject() {
    echo "⚠️  WARNING: This will delete all OpenProject data!"
    read -p "Are you sure? (yes/no): " confirm
    if [ "$confirm" = "yes" ]; then
        echo "🗑️  Stopping and removing containers and volumes..."
        docker-compose down -v
        echo "✅ OpenProject reset complete"
    else
        echo "❌ Reset cancelled"
    fi
}

# Function to show logs
show_logs() {
    echo "📋 Showing OpenProject logs (Ctrl+C to exit)..."
    docker-compose logs -f web
}

# Function to show status
show_status() {
    echo "📊 OpenProject Status:"
    echo "=================================================="
    docker-compose ps
    echo ""
    if curl -s -f "$OPENPROJECT_URL" > /dev/null 2>&1; then
        echo "✅ OpenProject is accessible at $OPENPROJECT_URL"
    else
        echo "❌ OpenProject is not responding"
    fi
}

# Function to create sample data
create_sample_data() {
    echo "📝 Creating sample project and work packages..."
    echo ""
    echo "This requires the API token. Please:"
    echo "1. Login to OpenProject at $OPENPROJECT_URL"
    echo "2. Go to: My Account → Access Tokens"
    echo "3. Create a new token"
    read -p "Enter your API token: " API_TOKEN
    
    if [ -z "$API_TOKEN" ]; then
        echo "❌ No token provided"
        exit 1
    fi
    
    # Create a demo project
    echo "Creating demo project..."
    curl -X POST "$OPENPROJECT_URL/api/v3/projects" \
        -H "Authorization: Bearer $API_TOKEN" \
        -H "Content-Type: application/json" \
        -d '{
            "name": "VSCode Extension Demo",
            "identifier": "vscode-demo",
            "description": { "raw": "Demo project for testing the OpenProject VSCode extension" }
        }' 2>/dev/null
    
    echo ""
    echo "✅ Sample data creation attempted"
    echo "Check OpenProject to verify the project was created"
}

# Main menu
case "${1:-}" in
    start)
        start_openproject
        ;;
    stop)
        stop_openproject
        ;;
    restart)
        stop_openproject
        sleep 2
        start_openproject
        ;;
    reset)
        reset_openproject
        ;;
    logs)
        show_logs
        ;;
    status)
        show_status
        ;;
    sample)
        create_sample_data
        ;;
    *)
        echo "Usage: $0 {start|stop|restart|reset|logs|status|sample}"
        echo ""
        echo "Commands:"
        echo "  start   - Start OpenProject containers"
        echo "  stop    - Stop OpenProject containers"
        echo "  restart - Restart OpenProject"
        echo "  reset   - Delete all data and reset OpenProject"
        echo "  logs    - Show container logs"
        echo "  status  - Show current status"
        echo "  sample  - Create sample project data"
        exit 1
        ;;
esac
