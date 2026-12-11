# Production Deployment Guide

This guide covers deploying the Agent Society Web application to production.

## Prerequisites

- Node.js 18+ and npm 9+
- Docker and Docker Compose (for containerized deployment)
- Nginx (for manual deployment)

## Build for Production

### Local Build

```bash
# Install dependencies
npm install

# Build for production
npm run build

# Preview production build
npm run preview
```

### Production Build Options

```bash
# Standard build
npm run build

# Build with bundle analysis
npm run build:analyze
```

## Docker Deployment

### Using Docker Compose (Recommended)

```bash
# Build and start the container
docker-compose up -d

# View logs
docker-compose logs -f

# Stop the container
docker-compose down
```

### Using Docker Directly

```bash
# Build the image
docker build -t agent-society-web:latest .

# Run the container
docker run -d -p 8080:8080 --name agent-society-web agent-society-web:latest

# View logs
docker logs -f agent-society-web

# Stop the container
docker stop agent-society-web
```

### Using Deploy Script

```bash
# Make the script executable
chmod +x deploy.sh

# Run deployment
./deploy.sh
```

## Manual Deployment with Nginx

### 1. Build the Application

```bash
npm run build
```

### 2. Copy Files to Server

```bash
# Copy build output
scp -r dist/* user@server:/var/www/agent-society/

# Copy service worker and offline page
scp public/sw.js user@server:/var/www/agent-society/
scp public/offline.html user@server:/var/www/agent-society/
```

### 3. Configure Nginx

Use the provided `nginx.conf` or add to your existing Nginx configuration:

```nginx
server {
    listen 80;
    server_name your-domain.com;
    root /var/www/agent-society;
    index index.html;

    # Gzip compression
    gzip on;
    gzip_vary on;
    gzip_min_length 1024;
    gzip_types text/plain text/css application/json application/javascript text/xml;

    # SPA fallback
    location / {
        try_files $uri $uri/ /index.html;
    }

    # Static assets caching
    location ~* \.(js|css|png|jpg|jpeg|gif|ico|svg|woff|woff2|ttf|eot)$ {
        expires 1y;
        add_header Cache-Control "public, immutable";
    }

    # Service worker
    location = /sw.js {
        add_header Cache-Control "no-cache, no-store, must-revalidate";
    }
}
```

### 4. Restart Nginx

```bash
sudo nginx -t
sudo systemctl reload nginx
```

## Environment Variables

Create a `.env.production` file:

```env
VITE_API_URL=https://api.your-domain.com
VITE_WS_URL=wss://api.your-domain.com
VITE_APP_NAME=Agent Society
VITE_ENABLE_ANALYTICS=true
```

## Performance Optimization

### 1. Enable HTTP/2

In Nginx:

```nginx
server {
    listen 443 ssl http2;
    # ... other config
}
```

### 2. Enable CDN

Configure your CDN to cache static assets:

- CSS and JS files
- Images and fonts
- Use long cache headers (1 year)

### 3. Enable Brotli Compression

In Nginx:

```nginx
gzip on;
gzip_types text/plain text/css application/json application/javascript text/xml;

# Brotli (if module is available)
brotli on;
brotli_types text/plain text/css application/json application/javascript text/xml;
```

## Monitoring

### Health Check

```bash
curl http://localhost:8080/health
```

### Application Monitoring

The application includes built-in monitoring:

- Performance metrics
- Error tracking
- User analytics

## Security

### 1. HTTPS

Use Certbot for Let's Encrypt certificates:

```bash
sudo certbot --nginx -d your-domain.com
```

### 2. Security Headers

The application includes security headers:

- X-Frame-Options
- X-Content-Type-Options
- X-XSS-Protection
- Strict-Transport-Security

### 3. CSP Headers

Add to Nginx config:

```nginx
add_header Content-Security-Policy "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline';";
```

## Troubleshooting

### Build Issues

```bash
# Clear cache and rebuild
rm -rf node_modules dist
npm install
npm run build
```

### Docker Issues

```bash
# Remove all containers and images
docker-compose down -v
docker system prune -a

# Rebuild
docker-compose build --no-cache
docker-compose up -d
```

### Nginx Issues

```bash
# Check configuration
sudo nginx -t

# Check logs
sudo tail -f /var/log/nginx/error.log

# Reload configuration
sudo systemctl reload nginx
```

## Scaling

### Horizontal Scaling

Use a load balancer (nginx, HAProxy):

```nginx
upstream backend {
    server app1:8080;
    server app2:8080;
    server app3:8080;
}

server {
    location / {
        proxy_pass http://backend;
    }
}
```

### Kubernetes Deployment

Create `deployment.yaml`:

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: agent-society-web
spec:
  replicas: 3
  selector:
    matchLabels:
      app: agent-society-web
  template:
    metadata:
      labels:
        app: agent-society-web
    spec:
      containers:
      - name: web
        image: agent-society-web:latest
        ports:
        - containerPort: 8080
        livenessProbe:
          httpGet:
            path: /health
            port: 8080
          initialDelaySeconds: 30
          periodSeconds: 10
```

## Backup and Recovery

### Backup

```bash
# Backup build output
tar -czf backup-$(date +%Y%m%d).tar.gz dist/

# Backup Docker volumes
docker run --rm -v agent_society_data:/data -v $(pwd):/backup alpine tar -czf /backup/agent-society-backup.tar.gz /data
```

### Recovery

```bash
# Extract backup
tar -xzf backup-YYYYMMDD.tar.gz

# Restore Docker volumes
docker run --rm -v agent_society_data:/data -v $(pwd):/backup alpine tar -xzf /backup/agent-society-backup.tar.gz -C /
```

## Maintenance

### Updates

```bash
# Pull latest code
git pull

# Update dependencies
npm update

# Rebuild and deploy
npm run build
docker-compose up -d --build
```

### Rollback

```bash
# Stop current version
docker-compose down

# Start previous version
docker-compose up -d
```

## Support

For issues and questions:
- GitHub Issues: [Project Repository]
- Documentation: [Docs Link]
- Email: support@example.com
