# Assessment 07: Real-time Updates and Background Jobs

**Branch:** `feat/a07-realtime-jobs` · **Tag:** `assessment-07`

## 1. Objective

Push task and project changes to open screens with Socket.IO. Run notifications, due-date reminders and analytics
refresh as BullMQ jobs with retries, backoff, idempotency, a dead-letter list and a controlled retry. Add a simple
workflow rule. A retried job must never create a duplicate notification, and a worker restart must be safe.

## 2. What I built

```
PATCH /tasks/:id ──► transaction: UPDATE ... WHERE version = ?  +  activity_logs row   ──► COMMIT
                                                                                            │
                     publishActivity(activity)  (after commit, fire-and-forget) ◄───────────┘
                       ├─ Socket.IO  room project:<id>  → "activity" {action, taskId, version, actorId, at}
                       ├─ BullMQ  notifications   jobId activity-<activityId>   (5 attempts, exp. backoff 2 s)
                       ├─ Redis   analytics cache invalidate
                       └─ BullMQ  analytics-refresh jobId analytics-<projectId>  (delayed 5 s, collapses bursts)

Worker (in the API process, or `npm run worker`)
  notifications job ─► notifications rows  (INSERT ... ON CONFLICT (user_id, dedupe_key) DO NOTHING)
                    ├─► Socket.IO room user:<id> → "notification"  (only rows really inserted)
                    └─► workflow rules (NOTIFY_USER / ASSIGN_USER)
  reminders (hourly scheduler) ─► TASK_DUE_SOON notifications, dedupe key due:<taskId>:<date>
  every final failure ─► failed_jobs (PostgreSQL)  ─► admin list + retry endpoint
```

| Part | Where |
|---|---|
| Queues, default job options (attempts, backoff, retention), enqueue helpers | `backend/src/jobs/queues.ts` |
| After-commit fan-out: socket event, notification job, cache invalidation, refresh job | `backend/src/jobs/publish.ts` |
| Notification processor + workflow rules | `backend/src/jobs/processors/notifications.ts` |
| Due-date reminders · analytics refresh | `backend/src/jobs/processors/reminders.ts` · `analytics-refresh.ts` |
| Workers, hourly scheduler, dead-letter recording | `backend/src/jobs/worker.ts` · `failed-jobs.ts` |
| Separate worker entry point (`npm run worker`) | `backend/src/worker.ts` |
| Socket.IO: cookie/JWT auth, origin check, tenant-checked rooms | `backend/src/realtime/socket.ts` |
| HTTP server + Socket.IO + workers + graceful shutdown | `backend/src/server.ts` |
| Redis connections and readiness ping | `backend/src/lib/redis.ts` |
| Analytics cache (15 min TTL, invalidated on every change) | `backend/src/modules/analytics/analytics.cache.ts` |
| Notifications API · workflow rules API · admin jobs API | `backend/src/modules/notifications/` · `workflow-rules/` · `admin/` |
| Schema: `notifications`, `workflow_rules`, `failed_jobs` | migration `20261206120000_notifications_workflow_failed_jobs` |
| Frontend: projects list, live project board, analytics panel, notification bell | `frontend/src/components/projects/`, `components/notifications/` |
| Frontend socket (one connection, refresh on `UNAUTHENTICATED`) + live hooks | `frontend/src/lib/socket.ts` · `lib/live.ts` |

## 3. How to run

```powershell
docker compose up -d                   # PostgreSQL + Redis
cd backend; npm run db:deploy          # applies the A07 migration
npm run dev                            # API + Socket.IO + workers (RUN_WORKER=true)
cd ../frontend; npm run dev            # http://localhost:3000
```

Open the same project in two browsers (e.g. `pm@acme.test` and `member@acme.test`). A change in one appears in
the other within a second; assigning a task to the member makes the bell show a new notification.

Workers as a separate process: `RUN_WORKER=false` in `backend/.env`, then `npm run worker` in a second terminal.
REST Client requests 20–32 in `backend/requests.http` cover notifications, workflow rules and the admin job list.

## 4. Design decisions

1. **PostgreSQL is the truth; Redis is rebuildable.** Notifications, rules and the dead-letter list live in
   PostgreSQL. Redis holds only queues and cache. If Redis is wiped, failed jobs can still be retried from
   `failed_jobs` (tested).
2. **Idempotency in two layers.** The job id `activity-<activityId>` makes BullMQ ignore a second enqueue of the
   same activity. The real guarantee is the database: unique `(user_id, dedupe_key)` with `ON CONFLICT DO NOTHING`.
   A job that runs twice, runs on two workers at once or is retried by an admin creates exactly one notification.
3. **Publish after commit.** Events and jobs are sent only after the transaction commits, so nobody is told about a
   change that was rolled back. Publishing is fire-and-forget: a Redis problem never fails the user's request.
   The trade-off (no outbox) is listed in §7.
4. **Events carry ids, not content.** The socket event says *what* changed (task id, version, action). The browser
   refetches through the normal API, which applies permissions. A socket can never leak data the user could not
   read anyway.
5. **Rooms are tenant-checked.** `project:join` verifies the user is a member of the organization *and* the project
   belongs to it; failures return `NOT_FOUND` (same as the REST API). Connections require the access-token cookie
   and an allowed `Origin` (protection against cross-site WebSocket hijacking). Removing a member disconnects their
   sockets.
6. **Retries with exponential backoff, then dead-letter.** 5 attempts starting at 2 s. After the last attempt the
   job is written to `failed_jobs` with its error. A platform admin can list and retry it; the retry reuses the
   job id, and the processor is idempotent, so retrying twice is harmless.
7. **Workflow rules run inside the notification job.** "When a task moves to `<status>` → notify / assign `<user>`."
   The assignment uses the same optimistic lock as user edits (`WHERE version = ?`); if a user changed the task
   meanwhile, the job throws and retries. It is skipped if the task already has that assignee (retry-safe), and
   it is recorded in the activity log with `actor = null` ("Automation").
8. **Graceful shutdown.** On SIGTERM: stop accepting connections, close workers (waits for running jobs), close
   queues, Redis and Prisma. A job interrupted by a crash is picked up again by the next worker; idempotency makes
   that safe.
9. **Readiness.** Database down → 503 (the app cannot work). Only Redis down → 200 with `"status": "degraded"`:
   pages and edits still work; live updates, notifications and the cache wait for Redis.
10. **Socket.IO under `/api`.** Path `/api/socket.io` with `addTrailingSlash: false`, so the existing Next.js
    `/api/*` rewrite proxies it (same origin, first-party cookies, no CORS). With the default trailing slash,
    Next.js answers `308` and the polling handshake fails.

## 5. Tests

| Suite | Count | Covers |
|---|---|---|
| `backend/tests/notifications.test.ts` | 11 | assignee notified, actor not; **job twice → 1 notification**; **3 concurrent runs → 1**; status change and comment recipients; removed members / deleted tasks; unknown activity no-op; reminders once per day even when run hourly; API: only my notifications, unread count, mark read, cross-user 404, cross-tenant 404 |
| `backend/tests/workflow.test.ts` | 8 | managers create rules, member/auditor 403; target must be an assignable member; foreign project 400; other org's rules 404; ASSIGN_USER reassigns + bumps version + logs with actor null; **idempotent on retry**; the automatic assignment notifies the new assignee; NOTIFY_USER once; disabled / other-project rules ignored |
| `backend/tests/jobs.test.ts` | 10 | real BullMQ + Redis: API change enqueues one job; same activity twice → one job; real worker creates the notification; **fails twice then succeeds → 1 notification**; final failure → `failed_jobs`; admin list + retry → no duplicates; job lost from Redis re-added from `failed_jobs`; non-admin 403; **graceful shutdown waits for the running job**; crash before ack → rerun without duplicate |
| `backend/tests/realtime.test.ts` | 8 | no/forged token rejected; foreign origin rejected; app origin accepted; member joins, outsider `NOT_FOUND`; event reaches the project room only, ids only; **capstone: two users edit the same task → one 200, one 409, watchers see exactly one update**; notification pushed to the recipient only; removed member disconnected |
| `backend/tests/analytics.test.ts` | +1 | second request served from cache (`meta.cached`), a task change invalidates it |
| `backend/tests/failure-paths.test.ts` | +1 | Redis down → `/ready` 200 `degraded` |
| `frontend/.../ProjectBoard.test.tsx` | 4 | status change sends the version the user saw; 409 explains the conflict and shows the latest version; refetches on a pushed change (live indicator); analytics unavailable → friendly message, rest of page works |

Captured runs (2026-12-06):

```
backend    Test Files 14 passed (14)   Tests 145 passed (145)
frontend   Test Files  5 passed (5)    Tests  20 passed (20)
typecheck clean (backend + frontend), eslint clean
```

### End-to-end check (real services through the Next.js proxy)

Logged in as `pm@acme.test` via `localhost:3000`, opened a socket on `/api/socket.io` through the proxy, joined
"Website relaunch", created a task assigned to the member:

```
connected through Next.js proxy, transport: websocket
join: {"ok":true}
task created: 201
activity event: {"action":"task.created","taskId":"2710c748-…","version":1,…}
notification pushed by worker: {"type":"TASK_ASSIGNED","title":"Paul Manager assigned you \"Live demo task\"",…}
member unread: 1
```

## 6. Evidence to add before submitting

- [ ] Screenshot of the backend and frontend test runs
- [ ] Two browser windows side by side: a change in one appears in the other
- [ ] The 409 conflict notice when both edit the same task
- [ ] The notification bell with an unread count
- [ ] REST Client: admin `GET /admin/jobs/failed` with a failed job, then the retry (stop FastAPI to make
      analytics-refresh jobs fail, or show the `jobs.test.ts` run)
- [ ] `/ready` with Redis stopped (`docker compose stop redis`) → `degraded`

## 7. Known limitations

- **No outbox.** Jobs are enqueued after commit. If Redis is unreachable at that exact moment, the notification job
  is lost; the change and its activity row are saved. An outbox table polled by the worker would close this gap.
- **Live notifications need the worker in the API process.** With a separate `npm run worker`, notifications are
  saved and shown on the next page load, but not pushed live (no Socket.IO Redis adapter yet).
- **Socket auth is checked at connect.** An open socket survives access-token expiry (it is cut when the member is
  removed). A reconnect requires a valid token.
- Cache invalidation uses `KEYS` on a small per-org pattern; at larger scale use `SCAN` or versioned keys.
- Login rate limiting is still in-memory (single API instance).
- Reminders are in UTC days.

## 8. How it works / how to change it / likely questions

**Change requests you may get:**
- *"Retry 3 times instead of 5"* → `attempts` in `DEFAULT_JOB_OPTIONS` (`queues.ts`).
- *"Reminders every 30 minutes"* → scheduler pattern `"*/30 * * * *"` in `worker.ts`; the dedupe key stays per day.
- *"Notify watchers on comments"* → add candidates in `processActivity` (`notifications.ts`) and a test.
- *"New rule action: set priority"* → enum value in `schema.prisma` + migration, a branch in `runWorkflowRules`,
  a test like the ASSIGN_USER one.

**Likely questions:**
- *What stops a duplicate notification?* The unique `(user_id, dedupe_key)` constraint; the job id only avoids
  extra work. Proved by the "fails twice then succeeds" and "3 concurrent runs" tests.
- *What happens if the worker dies mid-job?* BullMQ marks the job stalled and another worker runs it again; the
  processor is idempotent. On SIGTERM the worker finishes the running job first (tested).
- *Can a user listen to another organization's project?* No. Joining a room checks membership and that the project
  belongs to that organization; the events contain only ids anyway.
- *Why not send the whole task in the event?* Then the socket layer would have to repeat every permission rule.
  Refetching through the API keeps one gatekeeper.
- *Why record failed jobs in PostgreSQL when BullMQ already keeps them?* Redis on the free tier is not persistent;
  the dead-letter list must survive a restart, and admins can retry from it even after Redis is wiped.

## 9. Demo video script (3–5 min)

1. (40 s) Architecture: after-commit publish → socket + queues; PostgreSQL as truth. Show `publish.ts`.
2. (60 s) Two browsers on the same project: change status in one, it updates in the other. Edit the same task in
   both → one wins, the other sees the 409 notice.
3. (40 s) Assign a task to the member → bell count goes up. Show the notifications row and its dedupe key.
4. (40 s) Show `jobs.test.ts`: retries, dead-letter, admin retry, graceful shutdown. Run the suite.
5. (30 s) Stop Redis → `/ready` says degraded, editing still works; start it again.
