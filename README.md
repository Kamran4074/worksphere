# WorkSphere

Multi-tenant project management and workflow automation platform: organizations plan projects,
assign work, collaborate and track delivery. Each organization only ever sees its own data.

> Learner project for the Orion LMS technical assessment. Synthetic data only.
> Progress and scope per assessment: [PROJECT_PLAN.md](PROJECT_PLAN.md) · reports: [docs/assessments](docs/assessments).

## Architecture (current)

```
Browser ──► Next.js (3000) ──/api/* rewrite──► Express API (4000) ──► PostgreSQL (5432)
   ▲         Server Components call               │   │                (system of record)
   │         the API with the user's cookies      │   └─ X-API-Key ──► FastAPI analytics (8000)
   │                                              │                     uses python-package
   └──── Socket.IO (/api/socket.io, same proxy) ──┤
                                                  ▼
                                   Redis (6379): BullMQ queues + analytics cache
                                                  ▲
                                   BullMQ workers (notifications, reminders, analytics refresh, email)
                                   inside the API process (RUN_WORKER=true) or `npm run worker`
                                     └─ SMTP ──► Mailpit (1025, inbox UI 8025)

Browser ──presigned PUT/GET──► MinIO (9000, console 9001)    Git provider ──signed webhook──► Express
```

| Folder | What |
|---|---|
| `frontend/` | Next.js App Router + TypeScript + Tailwind, TanStack Query |
| `backend/` | Express + TypeScript + Prisma (PostgreSQL), Zod validation, pino logs; Socket.IO + BullMQ workers |
| `analytics-service/` | FastAPI analytics (project health, workload, cycle time, delivery); stateless, API-key protected |
| `python-package/` | `worksphere_reports`: streaming processor for activity exports (CSV/JSON reports, CLI) |
| `infra/` | Database init script (later: deployment and backup scripts) |
| `docs/` | Assessment reports and design notes |

## Prerequisites

- Node.js 22+ (developed on 24)
- Docker Desktop (PostgreSQL, Redis, Mailpit, MinIO)
- Python 3.11 (for `python-package/`)

## Local setup

```bash
# 1. Start PostgreSQL, Redis, Mailpit and MinIO (also creates the worksphere_test database)
docker compose up -d

# 2. Backend
cd backend
cp .env.example .env          # then set JWT_ACCESS_SECRET to a long random string
npm install                   # also generates the Prisma client
npm run db:deploy             # apply migrations
npm run db:seed               # demo organizations and users
npm run dev                   # http://localhost:4000 (also runs the background workers)

# 3. Frontend (new terminal)
cd frontend
cp .env.example .env.local
npm install
npm run dev                   # http://localhost:3000
```

On Windows PowerShell use `Copy-Item .env.example .env` instead of `cp`.

Background jobs need Redis (started by `docker compose`). The API runs the workers itself when `RUN_WORKER=true`
(the default in `.env.example`). To run them as a separate process instead: set `RUN_WORKER=false` and start
`npm run worker` in a second terminal.

Local sandboxes: emails land in Mailpit (http://localhost:8025), attachments in MinIO (http://localhost:9001,
login `worksphere` / `worksphere-dev-secret`). Nothing is sent to real people. To try the signed webhook:
`cd backend; npm run webhook:send -- <orgId> <taskId>` (needs `WEBHOOK_GIT_SECRET` in `backend/.env`).

Python package: see [python-package/README.md](python-package/README.md).
Analytics service: see [analytics-service/README.md](analytics-service/README.md). Put the same `ANALYTICS_API_KEY`
in `analytics-service/.env` and `backend/.env`.

## Demo accounts (seed data)

All passwords: `Password123!`

| Email | Role |
|---|---|
| admin@worksphere.test | Platform administrator |
| owner@acme.test | Owner — Acme Corp |
| pm@acme.test | Project manager — Acme Corp |
| member@acme.test | Team member — Acme Corp |
| auditor@acme.test | Auditor — Acme Corp |
| owner@globex.test | Owner — Globex Inc |
| multi@worksphere.test | Member in Acme, Project manager in Globex (org switcher) |

## Tests

```bash
cd backend && npm test        # API tests against real PostgreSQL, Redis, Mailpit and MinIO (docker compose up -d)
cd frontend && npm test       # component and unit tests (no backend needed)
cd python-package && .venv\Scripts\python -m pytest   # Python package tests
cd analytics-service && .venv\Scripts\python -m pytest   # FastAPI service tests
```

Other checks: `npm run typecheck` and (frontend) `npm run lint`.

## API conventions

- Base path `/api/v1`; organization data under `/api/v1/orgs/:orgId/...`
- Success: `{ "data": ... }`, lists add `"meta": { page, pageSize, total }`
- Real-time: Socket.IO at `/api/socket.io`, events carry ids only (`activity`, `notification`)
- Errors: `{ "error": { code, message, details?, requestId } }` — never stack traces
- Every response carries `X-Request-Id`; `GET /health` (liveness) and `GET /ready` (database required → 503 if down; Redis optional → `degraded`)

## Known limitations

See [PROJECT_PLAN.md §9](PROJECT_PLAN.md#9-known-limitations--mocks-fill-in-as-we-go).
