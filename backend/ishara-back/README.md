## Running the Application

### Prerequisites
- Install Docker Desktop: https://www.docker.com/products/docker-desktop

### Start Everything
```bash
docker-compose up -d
```

### View Logs
```bash
docker-compose logs -f
```

### Stop Everything
```bash
docker-compose down
```

### Rebuild After Code Changes
```bash
docker-compose up -d --build
```

### Access
- Backend: http://localhost:8080
- Database: localhost:5432