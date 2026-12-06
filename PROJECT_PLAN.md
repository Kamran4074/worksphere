# WorkSphere — Project Plan

> Single source of truth for building WorkSphere.
> **If something needs to change, update this file first, then the code.**

---

## 0. Working rules (read before every session)

1. **Basic, working functionality first. No overkill.**
   Build the simplest version that meets the assessment's acceptance criteria.
   Every piece must be something I can explain line by line and modify during the live review.
   Nice-to-haves go to "Optional later" and are **not** built unless there is spare time.
2. **One assessment at a time.** Work only on the current assessment. The next one starts
   only after the current one is committed, merged, tagged and submitted on Orion LMS.
3. **Who does what.**
   - AI assistant: writes the code for the current assessment, explains it, gives suggested commit messages,
     writes the assessment report and demo script.
   - Me: review the code, run it locally, commit, push, open/merge the PR, tag, record the video, submit.
   - The AI assistant may create **local** commits on the assessment branch when asked; it never pushes, merges or tags.
4. **No surprise changes.** No new libraries, folders or patterns outside this plan without discussing first.
5. **Honesty.** Anything mocked, sandboxed or incomplete is listed in §9 *Known limitations* and in that
   assessment's report. Never present a mock as a production integration.
6. **No secrets in Git.** Only `.env.example` with placeholder values is committed. `.env` is git-ignored.
7. **Every assessment ends with evidence:** tests passing, report (PDF), demo video, git tag.
8. **No AI attribution in Git.** Commit messages and PR descriptions must **never** contain
   `Co-Authored-By: Claude …`, "Generated with Claude Code" or any other AI co-author/attribution line.
   Commits show only me as author. (History was rewritten on 2026-12-04 to remove such lines.)

---

## 1. What the evaluator expects (from the brief + Orion LMS)

- One product (WorkSphere), assessed from **15 angles**. One public GitHub repo for all of it.
- Orion LMS unlocks assessments **in order** (01 → 15). Each submission needs:
  - **Upload files (required):** PDF/DOCX, up to 2 → the assessment report.
  - **Loom/YouTube video link (required):** 3–5 min demo.
  - **GitHub public repo link (required):** `https://github.com/<me>/worksphere`
  - Project URL (optional): live URL once deployed.
  - Description (optional): short summary + link to the git tag for that assessment.
- Each assessment is scored /100: functional 30, architecture 25, code quality 15, tests 15, docs/demo 15.
- **Live review:** trace one journey browser → API → DB → back; change a requirement live; separate real vs mocked.
- **Capstone challenge:** two users edit the same task at the same time →
  no silent overwrite, full activity history, no duplicate notifications on job retry.

---

## 2. Submission workflow (same for every assessment)

```bash
# 1. start
git checkout main
git pull
git checkout -b feat/aNN-short-name          # e.g. feat/a01-frontend

# 2. work — several small commits, not one giant commit
git add .
git commit -m "feat(auth): add login page with validation"
git push -u origin feat/aNN-short-name

# 3. on GitHub: "Compare & pull request" → fill PR template → Merge

# 4. back locally
git checkout main
git pull
git tag assessment-NN
git push --tags
```

Then:
1. Export `docs/assessments/NN-*.md` to PDF → upload.
2. Record video following the demo script in that report → paste link.
3. Paste repo link. Description: summary + `https://github.com/<me>/worksphere/tree/assessment-NN`.
4. Submit. Only then start the next assessment.

**Commit message style** (Conventional Commits): `feat(scope): ...`, `fix(scope): ...`, `test(scope): ...`,
`docs: ...`, `chore: ...`. Never "update" or "fix stuff".

**Before `git add .`:** check `git status` — `.env`, `node_modules`, `.venv`, build output must never appear.

---

## 3. Fixed decisions (do not change without updating this file)

### 3.1 Stack

| Layer | Choice | Why |
|---|---|---|
| Frontend | Next.js (App Router) + TypeScript + **plain Tailwind CSS** | Required; plain Tailwind = less generated code to explain |
| Frontend data | TanStack Query; forms with react-hook-form + Zod | No Redux — not needed |
| Backend | Node.js + Express + TypeScript | Required |
| ORM | **Prisma** | Typed queries, simple migrations, easy to explain |
| Validation | Zod (Node), Pydantic (Python) | Same schema style on both sides |
| Database | PostgreSQL 16 | System of record |
| Cache / jobs | Redis + BullMQ | Required; simple retry/backoff built in |
| Real-time | Socket.IO (one room per project) | Easy to explain |
| Python | Python 3.11, FastAPI, Pydantic, pytest | Required |
| Tests | Vitest + React Testing Library (web), **Vitest** + Supertest (API), pytest + HTTPX (Python), Playwright (E2E) | Brief allows Jest or Vitest; one runner for both TS apps, native ESM support |
| Email (sandbox) | Mailpit (local SMTP inbox) | Real SMTP, no real emails sent |
| Object storage | MinIO (S3-compatible API) | Real S3 API, runs locally |
| Logging | pino (JSON logs with request ID) | Structured logs |
| API docs | OpenAPI/Swagger (Node + FastAPI auto-docs), Postman collection | Required |
| Containers | Docker, Docker Compose | Required |
| CI/CD | GitHub Actions | Required |
| Package manager | npm, one `package.json` per app (no workspaces) | Simplest |

### 3.2 Repository layout

```
worksphere/
├── frontend/              # Next.js app (port 3000)
├── backend/               # Express API + BullMQ worker (port 4000)
│   ├── prisma/            # schema.prisma, migrations, seed
│   ├── src/
│   │   ├── modules/<name>/   # <name>.routes / .controller / .service / .repository / .schema
│   │   ├── middleware/       # auth, tenant, error handler, request id, validate
│   │   ├── lib/              # prisma client, logger, redis, errors
│   │   ├── config/           # env loading + validation
│   │   ├── app.ts            # builds the Express app (used by tests)
│   │   └── server.ts         # starts HTTP server
│   └── tests/
├── analytics-service/     # FastAPI (port 8000)
├── python-package/        # worksphere_reports — streaming report package
├── docs/
│   ├── assessments/       # 01-frontend.md ... 15-architecture-incidents.md (→ PDF)
│   ├── architecture.md
│   └── decisions.md
├── infra/                 # prod-like compose, render.yaml, backup/restore scripts (later)
├── .github/               # workflows, PR template, CODEOWNERS (later)
├── docker-compose.yml     # dev: postgres, redis (+ mailpit, minio later)
├── .env.example
├── .gitignore
├── PROJECT_PLAN.md
└── README.md
```

**Dev mode:** Postgres/Redis/Mailpit/MinIO run in Docker; frontend, backend and analytics run locally with hot reload.
**Production-like mode (A09+):** everything runs in Docker Compose.

### 3.3 API conventions (Express)

- Base path: **`/api/v1`**.
- Tenant-scoped routes put the org in the URL: **`/api/v1/orgs/:orgId/projects/...`**.
  A `requireMembership` middleware loads the caller's membership for `:orgId`; every query also filters by `organizationId`.
- Success response: `{ "data": ... }`; lists: `{ "data": [...], "meta": { "page": 1, "pageSize": 20, "total": 57 } }`.
- Error response (always the same shape, never a stack trace):
  ```json
  { "error": { "code": "VALIDATION_ERROR", "message": "Invalid request", "details": [...], "requestId": "..." } }
  ```
  Codes: `VALIDATION_ERROR` 400, `UNAUTHENTICATED` 401, `FORBIDDEN` 403, `NOT_FOUND` 404, `CONFLICT` 409,
  `RATE_LIMITED` 429, `INTERNAL_ERROR` 500.
- Cross-tenant access returns **404** (don't reveal the resource exists).
- Pagination: `?page=1&pageSize=20` (max 100). Filtering via simple query params (`?status=TODO`).
- Every request gets an `X-Request-Id` (generated if missing), included in logs and error bodies.
- Health: `GET /health` (process alive), `GET /ready` (DB reachable → 200; Redis down → 200 "degraded"; DB down → 503).

### 3.4 Authentication

- Login with email + password (bcrypt hash).
- **Access token:** JWT, 15 min, in an httpOnly cookie (`access_token`). `Authorization: Bearer` also accepted (Postman/tests).
- **Refresh token:** random string, 7 days, httpOnly cookie scoped to `/api/v1/auth`; only its **hash** is stored in DB.
- **Rotation:** every refresh issues a new refresh token and revokes the old one. Reuse of a revoked token revokes
  the whole token family (A04).
- **Logout:** revokes the refresh token and clears cookies.
- **Same-origin trick:** Next.js rewrites `/api/*` → Express, so the browser only talks to one origin.
  Cookies stay first-party (works on Render subdomains too) and no CORS setup is needed for the browser.
- Cookies: `httpOnly`, `SameSite=Lax`, `Secure` in production.

### 3.5 Roles

| Role | Where stored | Can |
|---|---|---|
| Platform admin | `User.isPlatformAdmin = true` | See all organizations (platform view only) |
| Organization owner | `Membership.role = OWNER` | Everything in their org: members, invitations, teams, projects, settings |
| Project manager | `Membership.role = PROJECT_MANAGER` | Create/edit projects, milestones, tasks; assign work |
| Team member | `Membership.role = MEMBER` | View projects; create/edit tasks; comment; update own assigned tasks |
| Auditor | `Membership.role = AUDITOR` | Read-only access + audit log; cannot change anything |

A user can belong to several orgs with a different role in each (many-to-many via `Membership`).
**All permission checks happen in the backend.** The frontend only hides buttons for a nicer UI.

### 3.6 Data ownership

- **Express + PostgreSQL own all business data.** Nothing else writes to the database.
- **FastAPI is stateless compute:** Express sends it the data, FastAPI returns analytics. It never reads the DB.
- **python-package** is a pure library (no network, no DB), used by FastAPI and by a CLI.
- **Redis** holds only queues, cache and Socket.IO messages — nothing that can't be rebuilt.

### 3.7 Concurrency & idempotency (capstone)

- `Task.version` (int). `PATCH` requires the `version` the client last saw.
  Update is `UPDATE ... WHERE id = ? AND organization_id = ? AND version = ?` with `version = version + 1`.
  0 rows updated → **409 CONFLICT** with the current task, so the UI can show "someone else changed this".
- The task update and its `ActivityLog` row are written **in one transaction** — history is never lost.
- Notifications: job ID = `activity-<activityLogId>` (BullMQ dedupes) **and** DB unique constraint on
  `(userId, dedupeKey)` with `dedupeKey = "activity:<id>"` — a retried job cannot create a duplicate notification.
- Webhooks: `WebhookEvent` table with unique `(provider, eventId)` — duplicates are acknowledged and skipped.

### 3.8 Hosting — **Render (free tier)** ✅ decided

| Component | On Render |
|---|---|
| Next.js | Web Service (proxies `/api/*` to Express via rewrites) |
| Express API + Socket.IO | Web Service; BullMQ worker runs **inside the API process** (`RUN_WORKER=true`) — free tier has no background workers |
| FastAPI | Web Service, protected by service API key |
| PostgreSQL | Render Postgres (free); apps use the internal URL; external access restricted to my IP |
| Redis | Render Key Value (free, non-persistent) |
| Email | Mailtrap sandbox SMTP (local dev: Mailpit) — same code, only env vars change |
| Object storage | S3-compatible provider (Supabase Storage or Backblaze B2; local dev: MinIO) — only env vars change |

- HTTPS + domain: automatic `*.onrender.com`. Reverse proxy: Render edge + Next.js rewrites.
- Deploys: GitHub Actions builds images → GHCR → Render deploy hook. Production behind GitHub environment approval.
  Rollback = redeploy previous image tag.
- Backups: `pg_dump` script + restore into local Docker Postgres + row-count verification (evidence in A14 report).
- Monitoring: Render logs/metrics, health check on `/ready`, UptimeRobot on `/health` (low frequency to save free hours).
- **Code must stay host-agnostic:** everything configured through env vars; the same Docker images run locally.

---

## 4. Data model (target — built up gradually)

| Entity | Key fields | Introduced in |
|---|---|---|
| User | id, email (unique), name, passwordHash, isPlatformAdmin | A01 |
| Organization | id, name, slug (unique) | A01 |
| Membership | userId, organizationId, role — unique (userId, organizationId) | A01 |
| RefreshToken | id, userId, tokenHash, familyId, expiresAt, revokedAt | A01 (rotation in A04) |
| Invitation | organizationId, email, role, tokenHash, expiresAt, acceptedAt | A02 |
| Team / TeamMember | organizationId, name / teamId, userId | A02 |
| Project | organizationId, name, description, status | A02 |
| Milestone | projectId, organizationId, title, dueDate, status | A02 |
| Task | projectId, organizationId, milestoneId?, parentTaskId? (subtasks), assigneeId?, title, status, priority, dueDate, **version** | A02 |
| Comment | taskId, organizationId, authorId, body | A02 |
| ActivityLog | organizationId, actorId, entityType, entityId, action, changes (JSON), createdAt | A02 |
| Attachment | taskId, organizationId, uploaderId, objectKey (unique), fileName, size, mimeType, status (PENDING \| READY), uploadedAt | A08 |
| Notification | organizationId, userId, type, dedupeKey, taskId?, title, readAt — unique (userId, dedupeKey) | A07 |
| WorkflowRule | organizationId, projectId?, name, toStatus, action (NOTIFY_USER \| ASSIGN_USER), targetUserId, enabled | A07 |
| FailedJob | queue, jobId — unique (queue, jobId), name, data (JSON), error, attempts, retriedAt | A07 |
| WebhookEvent | provider, eventId — unique (provider, eventId), type, organizationId?, payload, status (PROCESSED \| IGNORED), receivedAt | A08 |
| AuditEvent | organizationId?, actorId, action, targetType, targetId, ip, createdAt | A04 |

Every tenant-owned table carries `organizationId` + index. Subtasks = tasks with `parentTaskId` (one table, simpler).

---

## 5. Assessment roadmap (minimum scope)

> Build order follows submission order. A01 includes the minimum backend it needs (login + roles);
> later assessments extend the same code — no rewrites.

| # | Assessment | Minimum scope (basic, working) | Done when |
|---|---|---|---|
| 01 | Frontend architecture | Next.js shell, login/register, protected routes, role-specific layouts & nav (admin / owner / PM / member / auditor), minimal auth backend | Each role sees its own layout; unauthenticated users redirected; tests pass |
| 02 | Express core API | CRUD for orgs, invitations, teams, projects, milestones, tasks (+subtasks), comments, activity history; routes/controllers/services/repositories split; pagination & filters | All endpoints work via Postman; Supertest suite passes |
| 03 | PostgreSQL data model | Final schema, FKs, unique constraints, indexes, migrations, seed, ER diagram, modeling notes; transaction for task update + activity | Migrations run clean; DB integration tests pass |
| 04 | Auth & authorization | Refresh rotation + reuse detection, logout revocation, RBAC permission map, tenant checks on every record, rate limit on login, audit events | Cross-tenant & role tests pass |
| 05 | Python processing | `worksphere_reports` package: stream CSV/JSONL activity export, productivity metrics, overdue tasks, CSV/JSON output, CLI, validation, small benchmark | pytest passes; large sample file processed with flat memory |
| 06 | FastAPI analytics | Project health, workload, cycle time, delivery endpoints using the package; service API key auth; `/health`, `/ready`; Express calls it with timeout | pytest + HTTPX pass; Express → FastAPI demo works |
| 07 | Real-time & jobs | Socket.IO task/project updates; BullMQ jobs: notifications, due-date reminders, analytics refresh; retries with backoff, idempotency, failed-job list + retry endpoint; simple workflow rule | Retry creates no duplicate notification; worker restart safe |
| 08 | Integrations | Email via Mailpit (invites, notifications), attachments via MinIO (presigned URLs), signed inbound webhook (HMAC) with dedupe. **No payments** (no plans in scope) | Signature + duplicate tests pass |
| 09 | Docker & environments | Multi-stage Dockerfiles, non-root users, healthchecks, volumes, internal network; compose for dev and prod-like; env templates | `docker compose up` runs the full stack |
| 10 | Git & collaboration | CODEOWNERS, branch protection (CI must pass), PR template/checklist, issues, one documented conflict resolution, readable history | Screenshots of settings, PRs, issues |
| 11 | CI/CD | Lint, typecheck, tests (with Postgres/Redis services), dependency scan, Docker build + push to GHCR, staging deploy, manual-approval production deploy, rollback by image tag | Green workflow runs |
| 12 | Testing strategy | Fill gaps: component tests, API tests, DB integration, Python tests, Playwright E2E; explicit tests for tenant isolation, concurrent edits, permissions, job retries, failure paths | All suites green; test report |
| 13 | API documentation | OpenAPI for Express (auth, examples, errors, pagination, webhooks, rate limits, versioning) + FastAPI docs; Postman collection | Swagger UI served; collection runs |
| 14 | Production deployment | Live deployment with HTTPS, reverse proxy, restricted DB, secrets, backup + restore test, health checks, logs, basic monitoring | Live URL works; backup/restore evidence |
| 15 | Architecture & incidents | Architecture, ER, data-flow diagrams; drills: DB latency, Redis outage, duplicate jobs, email failure, stale task update, cross-tenant attempt — each with RCA + fix + regression test | Drill reports with evidence |

**Optional later (only if time remains):** dark mode, drag-and-drop board, advanced charts, multiple workflow
rule types, calendar integration, payments.

---

## 6. Assessment 01 — detailed plan (current)

**Branch:** `feat/a01-frontend`  **Tag:** `assessment-01`

### 6.1 Project setup (first commits)
- `.gitignore`, `.env.example`, root `README.md` (setup steps), `docker-compose.yml` (Postgres + Redis only).
- `backend/`: Express + TypeScript, Prisma, pino logger, request ID, error handler, env validation.
- `frontend/`: Next.js App Router + TypeScript + Tailwind, TanStack Query.

### 6.2 Minimal backend (only what A01 needs)
- Prisma models: `User`, `Organization`, `Membership`, `RefreshToken` + first migration + seed.
- Seed: 1 platform admin; 2 orgs (Acme, Globex); in Acme one user per role (owner, PM, member, auditor);
  1 owner in Globex. Password for all seed users documented in README (synthetic data only).
- Endpoints:
  - `POST /api/v1/auth/register` — creates user + organization, user becomes OWNER.
  - `POST /api/v1/auth/login` — sets access + refresh cookies.
  - `POST /api/v1/auth/refresh` — new access token (simple rotation; hardened in A04).
  - `POST /api/v1/auth/logout` — revokes refresh token, clears cookies.
  - `GET  /api/v1/auth/me` — current user + memberships (orgId, orgName, role).
  - `GET  /api/v1/admin/organizations` — platform admin only (proves backend role check).
  - `GET  /api/v1/orgs/:orgId/members` — members of the org (proves tenant check).
  - `GET  /health`.

### 6.3 Frontend
- Routes:
  - `/login`, `/register` (public)
  - `/` → redirects to the user's first org dashboard (or `/admin` for platform admin)
  - `/admin` — platform admin layout: organization list
  - `/orgs/[orgId]/dashboard` — org layout; nav depends on role
  - `/orgs/[orgId]/projects` — placeholder list with empty state (real data in A02)
  - `/orgs/[orgId]/members` — owner + project manager (real data; PMs need it to assign work)
  - `/orgs/[orgId]/audit` — auditor & owner (placeholder until A04)
  - `/forbidden`, `not-found`
- `middleware.ts`: no auth cookie → redirect to `/login`.
- Server components for layouts and static shells; client components for forms and anything using TanStack Query.
- Reusable form pieces: `FormField`, `SubmitButton`, Zod schemas shared by login/register.
- Accessibility: semantic `<nav>`, labels on inputs, visible errors, keyboard focus states, skip link.
- Responsive: sidebar on desktop, collapsible menu on mobile.
- Loading / empty / error states on every data page.
- Org switcher if the user belongs to multiple orgs.

### 6.4 Tests
- **Frontend (Vitest + RTL):** login form — valid submit, invalid input shows errors, server 401 shows safe
  message; role nav — correct items per role; protected-route redirect logic.
- **Backend (Vitest + Supertest):** login success; wrong password 401; invalid body 400; `/me` without cookie 401;
  `/admin/organizations` as member 403; `/orgs/:otherOrg/members` → 404; DB down → safe 500/503.

### 6.5 Evidence for submission
- `docs/assessments/01-frontend.md` → PDF: what was built, setup, design decisions (server vs client components,
  route groups, same-origin proxy), screenshots per role, test output, limitations,
  **"How it works / how to change X / likely review questions"**.
- Demo script (3–5 min): login as each role → different layouts; member opens `/admin` → blocked by backend;
  logout → protected page redirects; run tests.

---

## 7. Per-assessment report template (`docs/assessments/NN-name.md`)

1. Objective (from the brief)
2. What I built (bullet list) — and what is mocked/sandboxed
3. How to run it (commands)
4. Design decisions & trade-offs
5. Tests: what is covered + captured test output
6. Screenshots / logs
7. Known limitations
8. How it works / how to change it / likely review questions
9. Demo video script

---

## 8. Ports & local services

| Service | Port |
|---|---|
| Next.js | 3000 |
| Express API | 4000 |
| FastAPI | 8000 |
| PostgreSQL | 5432 |
| Redis | 6379 |
| Mailpit (SMTP / UI) | 1025 / 8025 (A08) |
| MinIO (API / console) | 9000 / 9001 (A08) |

---

## 9. Known limitations / mocks (fill in as we go)

| Area | Status | Notes |
|---|---|---|
| Payments | Not implemented | Brief requires it only "if plans are included"; WorkSphere has no paid plans |
| Email | Sandbox (Mailpit local, Mailtrap in production) | Real SMTP protocol; no real delivery |
| Object storage | MinIO locally (Chainguard build), S3-compatible provider in production | Switched by env vars only; the official `minio/minio` image is no longer published, so compose uses `cgr.dev/chainguard/minio:latest` (free tier offers only `latest`) |
| Email delivery | At-least-once | A crash between "SMTP accepted" and "sent timestamp saved" can send a second copy (same Message-ID); invitation email jobs keep the one-time token in Redis until sent, redacted in `failed_jobs` |
| Pending uploads | Not cleaned up automatically | A requested-but-never-uploaded attachment stays PENDING (invisible); in production add a bucket lifecycle rule + a cleanup job |
| Webhook secret | One per provider (platform-level) | Not per organization; the payload's organization must own the task, so a valid event cannot write across tenants, but a leaked secret affects all orgs |
| Login rate limiting | In-memory store | Resets on restart, per instance; still in-memory after A07 (one API instance on Render) — move to Redis store if scaled out |
| Access-token revocation | Not immediate | Valid up to 15 min after logout (no deny-list); refresh token is revoked at once |
| npm audit | Dev-only advisory | Prisma CLI dev dependency (`effect`); not in production image; recheck in A11 |
| Event timestamps | `timestamp(3)` UTC | Prisma default, not `timestamptz`; always written in UTC |
| Analytics | Cached in Redis (15 min), refreshed by a job | Max 50k tasks per request; one shared service key; cache invalidation uses `KEYS` (fine at this scale) |
| Job enqueue | After commit, no outbox | If Redis is down at that exact moment the notification job is lost (the change itself is saved and logged) |
| Live notifications | Same-process only | Pushed live when the worker runs inside the API process; a separate `npm run worker` saves them but cannot push (no Socket.IO Redis adapter) |
| Socket session | Checked at connect | An open socket is not cut when the access token expires; it is cut when the member is removed |
| Hosting | Render free tier | Services sleep when idle (cold start 30–60 s); worker runs inside API process; Redis non-persistent; free Postgres expires after ~30 days |

---

## 10. Open decisions

| Decision | Status |
|---|---|
| Hosting | ✅ Render free tier (see §3.8) — create account early |
| Production storage provider (Supabase vs Backblaze) | Pending — decide at A14; the code only needs S3 env vars (tested against MinIO) |
| Disclose AI assistance in README | Pending — check cohort policy |
| Video format | Screen + voice (default) |

---

## 11. Progress

| # | Assessment | Status | Tag |
|---|---|---|---|
| 01 | Frontend architecture | ✅ Done — ready to submit | assessment-01 |
| 02 | Express core API | ✅ Done — ready to submit | assessment-02 |
| 03 | PostgreSQL data model | ✅ Done — ready to submit | assessment-03 |
| 04 | Auth & authorization | ✅ Done — ready to submit | assessment-04 |
| 05 | Python processing | ✅ Done — ready to submit | assessment-05 |
| 06 | FastAPI analytics | ✅ Done — ready to submit | assessment-06 |
| 07 | Real-time & jobs | ✅ Done — ready to submit | assessment-07 |
| 08 | Integrations | ✅ Done — ready to submit | assessment-08 |
| 09 | Docker & environments | | |
| 10 | Git & collaboration | | |
| 11 | CI/CD | | |
| 12 | Testing strategy | | |
| 13 | API documentation | | |
| 14 | Production deployment | | |
| 15 | Architecture & incidents | | |

---

## 12. Change log

| Date | Change |
|---|---|
| 2026-12-01 | Initial plan agreed |
| 2026-12-01 | Hosting decided: Render free tier |
| 2026-12-04 | Backend tests use Vitest (not Jest); members page open to owner + PM; `/forbidden` instead of `/403` |
| 2026-12-04 | A04: separate `audit_events` table; refresh reuse grace window 10 s; rate limit per IP+email; CSRF via Origin check (`APP_ORIGINS`) |
| 2026-12-04 | Rule 8: no AI co-author/attribution lines in commits or PRs; AI may make local commits only |
| 2026-12-06 | A06: Express → FastAPI via `/v1/analytics/summary`; `analytics:read` = owner, PM, auditor; upstream 4xx → 502, timeout/5xx → 503 |
| 2026-12-06 | A07: Notification uses `dedupeKey` instead of `(activityId, userId)` (also covers reminders/rules); WorkflowRule uses typed columns instead of JSON; new `failed_jobs` dead-letter table; Socket.IO path `/api/socket.io` with `addTrailingSlash: false` (Next.js proxy); `/ready` = DB required, Redis → degraded |
| 2026-12-06 | A08: email via a BullMQ `email` queue (invitations + notifications) with sent timestamps; attachments via presigned PUT/GET with signed Content-Type + Content-Length and a HeadObject check; Git provider webhook `commit.pushed` (HMAC over `t.rawBody`, 5-min window, dedupe in the same transaction); MinIO image from Chainguard |
