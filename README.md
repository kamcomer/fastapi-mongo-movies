# FastAPI MongoDB Movies

Full-stack movie application with a FastAPI backend, MongoDB data access via Motor, and a React + TypeScript frontend.

## Demo
**[Try the live app](https://react-mongo-movies-d6ao.onrender.com)**

![Frontend Demo](artifacts/frontend-demo.gif)

The demo above shows navigation across the app, movie search, movie details, and scrolling to the bottom of a movie-details session.

## Current Project State
- Layered backend architecture: `API -> Service -> Repository -> Database`
- Async MongoDB access with connection pooling via Motor
- React frontend with route transitions using Framer Motion
- React Query (TanStack Query) for data caching
- Feature routes for movies, genres, top-rated, recent, and about pages
- Admin API for poster validation jobs and job status management
- Python tests in `backend/tests/` and Playwright tests in `backend/tests/frontend/`

## Tech Stack
- Backend: FastAPI, Motor, Pydantic v2, Uvicorn
- Frontend: React 18, TypeScript, React Router, TanStack Query, Framer Motion, CSS Modules
- Tooling: `uv` for Python dependency/runtime management, `pnpm` for frontend
- Database: MongoDB (`sample_mflix`-style collections)

## Repository Structure
```text
fastapi-mongo-movies/
├── main                      # Bash script to run backend + frontend
├── frontend/                 # React frontend (pnpm)
│   ├── src/
│   │   ├── components/     # Domain + UI components
│   │   ├── styles/        # CSS modules
│   │   ├── services/      # API client layer
│   │   ├── hooks/         # React Query hooks
│   │   └── utils/         # Frontend utilities
│   └── package.json
├── backend/                 # FastAPI backend (uv)
│   ├── pyproject.toml     # Python package config
│   ├── .env               # Environment variables
│   ├── main.py            # FastAPI application entry
│   ├── api/               # FastAPI app + route modules
│   │   └── routes/        # movies, users, comments, admin
│   ├── services/          # Business logic layer
│   ├── repositories/     # Data access layer
│   ├── schemas/           # Pydantic request/response schemas
│   ├── core/              # Config, DB manager, logging, exceptions
│   └── tests/             # Backend tests + Playwright frontend tests
├── Dockerfile.backend
├── .env
└── README.md
```

## Architecture

### Request Flow

```mermaid
sequenceDiagram
    participant Client
    participant FastAPI
    participant Middleware
    participant RateLimiter
    participant Route
    participant Service
    participant Repository
    participant Database
    participant Metrics

    Client->>FastAPI: HTTP Request
    FastAPI->>Middleware: Pass to middleware chain
    Middleware->>Middleware: Extract IP, start timer
    Middleware->>RateLimiter: Forward request
    RateLimiter->>RateLimiter: Check rate limit (100/min)
    alt Rate limited
        RateLimiter-->>Client: 429 Too Many Requests
    else Allowed
        RateLimiter->>Route: Execute route handler
        Route->>Service: Call business logic
        Service->>Repository: Request data
        Repository->>Database: MongoDB query
        Database-->>Repository: Return results
        Repository-->>Service: Return data
        Service-->>Route: Return response
        Route-->>Client: HTTP Response
    end
    Note over Middleware,Metrics: After response: record metrics & log
```

### Layers

| Layer | Responsibility | Location |
|-------|----------------|----------|
| **API** | HTTP handling, request validation, response formatting | `backend/api/routes/` |
| **Service** | Business logic, validation, orchestration | `backend/services/` |
| **Repository** | Data access, query building, MongoDB operations | `backend/repositories/` |
| **Database** | Data persistence (MongoDB via Motor) | `backend/core/database.py` |

### Metrics Tracking

| Component | Tracks |
|-----------|--------|
| **Middleware** (`core/middleware.py`) | HTTP requests: IP, method, path, status, duration |
| **Repository** (`core/metrics.py`) | DB operations: type, collection, duration, success |
| **Rate Limiter** (`core/rate_limiter.py`) | Blocked requests per IP |

### Exception Handling

Exceptions bubble up from lower layers and are handled by global handlers in `backend/api/main.py`:

```python
app.add_exception_handler(NotFoundError, not_found_handler)       # 404
app.add_exception_handler(DuplicateResourceError, duplicate_handler) # 409
app.add_exception_handler(ValidationError, validation_handler)     # 422
app.add_exception_handler(DatabaseError, database_error_handler)   # 500
app.add_exception_handler(Exception, generic_exception_handler)    # 500
```

## When the API Is Asleep or Down

The API and its database run on free plans that shut down when idle. If the API doesn't answer within 4 seconds, the frontend shows a saved selection of about 950 movies from `frontend/public/saved/` and a small notice. It keeps checking the API in the background for several minutes and offers the full catalogue once the API answers. The logic is in `frontend/src/services/dataSource.ts`.

To rebuild the saved files from MongoDB's official sample dataset, see `backend/scripts/export_saved_movies.py`.

## Prerequisites
- Python `3.12+`
- Node.js `16+` (npm)
- MongoDB instance with movie/user/comment data
- `uv` installed

## Setup
```bash
# Install frontend dependencies
cd frontend && pnpm install && cd ..

# Install backend dependencies (uses pyproject.toml in backend/)
cd backend && uv sync && cd ..
```

## Configuration
Create `backend/.env` with required settings:

Required database settings:
```env
DB_HOST=
DB_NAME=
DB_USER=
DB_PASS=
```

Common optional settings:
```env
MONGODB_TLS=true
MONGODB_TLS_ALLOW_INVALID_CERTS=true
MONGODB_CONNECTION_TIMEOUT=10
MONGODB_MAX_POOL_SIZE=10

LOG_LEVEL=INFO
LOG_TO_CONSOLE=true
LOG_TO_FILE=true
```

## Run Locally

Run backend + frontend together (default ports):
```bash
./main
```

Run with custom ports:
```bash
./main -p 9000           # Both on port 9000
./main --backend-port 8080 --frontend-port 8081
```

Run only backend:
```bash
./main -b
```

Run only frontend:
```bash
./main -f
```

Key local URLs:
- Frontend: `http://localhost:3000`
- Backend API: `http://localhost:8000`
- OpenAPI docs: `http://localhost:8000/docs`
- ReDoc: `http://localhost:8000/redoc`
- Health check: `http://localhost:8000/admin/health`

## Testing

Backend tests:
```bash
cd backend && uv run pytest
```

Frontend tests:
```bash
cd frontend && pnpm test
```

## API Surface (Summary)

Movies (`/movies`)
- `GET /movies/`
- `GET /movies/{movie_id}`
- `GET /movies/genres`
- `GET /movies/genres/{movie_genre}`
- `GET /movies/types`
- `GET /movies/types/{movie_type}`
- `GET /movies/year/{year}`
- `GET /movies/rating/{rating}`

Users (`/users`)
- `GET /users/`
- `GET /users/{user_id}`
- `POST /users/`
- `GET /users/email/{email}`
- `GET /users/name/{name}`

Comments (`/comments`)
- `GET /comments/`
- `GET /comments/{comment_id}`
- `GET /comments/movie/{movie_id}`
- `GET /comments/email/{email}`
- `GET /comments/name/{name}`
- `POST /comments/`

Admin (`/admin`) - requires `X-API-Key` header
- `GET /admin/health`
- `POST /admin/movies/validate-posters`
- `GET /admin/movies/validate-posters/{job_id}`
- `GET /admin/movies/validate-posters/statistics`
- `GET /admin/movies/validate-posters/invalid`
- `POST /admin/movies/{movie_id}/validate-poster`
- `POST /admin/movies/validate-posters/revalidate/{movie_id}`
- `DELETE /admin/jobs/{job_id}`
- `GET /admin/db-stats`
- `DELETE /admin/db-stats`
- `GET /admin/request-metrics`
- `DELETE /admin/request-metrics`
- `GET /admin/request-metrics/ip/{ip}`
- `GET /admin/request-metrics/blocked`

For exact schemas and query params, use `http://localhost:8000/docs`.

**Note:** Admin endpoints require `X-API-Key` header with a valid API key.

## Frontend Routes
- `/` home
- `/movies` - browse all movies with filters
- `/movie/:movieId` - movie details
- `/genres` - genre overview
- `/genres/:genre` - movies by genre
- `/top-rated` - filtered view (rating >= 8)
- `/recent` - filtered view (year >= 2000)
- `/about` - about page
- `/debug` - API debug view

Development-only routes (only in development mode):
- `/dev` - development tools
- `/spinners-test` - spinner component testing

## Troubleshooting
- If frontend is unreachable, verify `pnpm --prefix frontend start` is running (or start via `uv run main.py -bf`).
- If API calls fail, confirm backend health at `http://localhost:8000/admin/health`.
- If Mongo connection fails, re-check `DB_HOST`, `DB_NAME`, `DB_USER`, `DB_PASS` and TLS settings in `.env`.
- For logs, inspect `logs/app.log` and `logs/errors.log`.
