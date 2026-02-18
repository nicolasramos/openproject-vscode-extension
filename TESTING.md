# Testing with Local OpenProject

This directory contains a Docker Compose setup for running a local OpenProject instance for testing the VSCode extension.

## Quick Start

### 1. Start OpenProject

```bash
./openproject-dev.sh start
```

This will:
- Start PostgreSQL, Redis, and OpenProject containers
- Initialize the database (takes 2-3 minutes on first run)
- Make OpenProject available at http://localhost:8080

### 2. Login and Get API Token

1. Open http://localhost:8080 in your browser
2. Login with credentials:
   - **Username:** `admin`
   - **Password:** `admin`
3. Click on your avatar (top right) → **My account**
4. Go to **Access tokens** tab
5. Click **+ API token**
6. Give it a name (e.g., "VSCode Extension")
7. Click **Generate**
8. **Copy the token** (you won't see it again!)

### 3. Configure the Extension

In VSCode:
1. Press `F5` to start the extension
2. In the Extension Development Host window:
   - Press `Cmd+Shift+P`
   - Type: `OpenProject: Authenticate`
   - Enter URL: `http://localhost:8080`
   - Paste your API token

### 4. Test the Extension

- View your projects in the sidebar
- Create work packages
- Add comments
- Change statuses

## Available Commands

```bash
./openproject-dev.sh start    # Start OpenProject
./openproject-dev.sh stop     # Stop OpenProject
./openproject-dev.sh restart  # Restart OpenProject
./openproject-dev.sh reset    # Delete all data (fresh start)
./openproject-dev.sh logs     # View logs
./openproject-dev.sh status   # Check status
./openproject-dev.sh sample   # Create demo project (requires API token)
```

## Docker Compose Commands

If you prefer using Docker Compose directly:

```bash
# Start
docker-compose up -d

# Stop
docker-compose down

# View logs
docker-compose logs -f web

# Complete reset (deletes all data)
docker-compose down -v
```

## Troubleshooting

### OpenProject won't start
- Make sure Docker Desktop is running
- Check if port 8080 is available: `lsof -i :8080`
- View logs: `./openproject-dev.sh logs`

### Can't login
- Default credentials are `admin/admin`
- Wait 2-3 minutes after first start for initialization
- Check container status: `docker-compose ps`

### Extension can't connect
- Verify OpenProject is running: http://localhost:8080
- Check API token is correct
- Ensure URL is `http://localhost:8080` (no trailing slash)

## Data Persistence

Data is stored in Docker volumes:
- `pgdata` - PostgreSQL database
- `opdata` - OpenProject assets

To completely reset:
```bash
./openproject-dev.sh reset
```

## Stopping When Done

```bash
./openproject-dev.sh stop
```

This keeps the data. Next time you start, all your projects and work packages will still be there.
