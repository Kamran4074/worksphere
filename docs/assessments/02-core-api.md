# Assessment 02 — Node.js/Express Core API

**Branch:** `feat/a02-core-api` · **Tag:** `assessment-02`

## 1. Objective

Implement versioned REST APIs for organizations, invitations, teams, projects, milestones, tasks, comments and
activity history. Separate routes, controllers, services, repositories, validation and middleware.

## 2. What I built

Every module in `backend/src/modules/<name>/` has the same five layers:

| File | Responsibility |
|---|---|
| `<name>.routes.ts` | URL + HTTP method → middleware chain (role check, validation) → controller |
| `<name>.schema.ts` | Zod schemas for body/query (types are inferred from them) |
| `<name>.controller.ts` | Reads validated input, calls the service, sends the HTTP response. No business rules. |
| `<name>.service.ts` | Business rules, transactions, activity history. No Express objects. |
| `<name>.repository.ts` | The only place that talks to Prisma for that module |

Shared middleware (`src/middleware/`): `authenticate`, `requireMembership` (tenant check), `requireRole`,
`validate`, `requestId`, `errorHandler`.

### Endpoints (all under `/api/v1`)

| Area | Endpoints | Who |
|---|---|---|
| Organization | `GET /orgs/:orgId` · `PATCH /orgs/:orgId` | all members · owner |
| Members | `GET /orgs/:orgId/members` · `PATCH/DELETE /orgs/:orgId/members/:membershipId` | owner+PM · owner |
| Invitations | `GET/POST /orgs/:orgId/invitations` · `DELETE …/:invitationId` · `POST /invitations/accept` | owner · public |
| Teams | `GET/POST /orgs/:orgId/teams` · `GET/PATCH/DELETE …/:teamId` · `POST …/:teamId/members` · `DELETE …/:teamId/members/:userId` | read: all · write: owner |
| Projects | `GET/POST /orgs/:orgId/projects` · `GET/PATCH/DELETE …/:projectId` | read: all · write: owner+PM · delete: owner |
| Milestones | `GET/POST /orgs/:orgId/projects/:projectId/milestones` · `PATCH/DELETE /orgs/:orgId/milestones/:milestoneId` | read: all · write: owner+PM |
| Tasks | `GET/POST /orgs/:orgId/projects/:projectId/tasks` · `GET/PATCH/DELETE /orgs/:orgId/tasks/:taskId` | read: all · create/update: owner, PM, member* · delete: owner+PM |
| Comments | `GET/POST /orgs/:orgId/tasks/:taskId/comments` · `PATCH/DELETE /orgs/:orgId/comments/:commentId` | read: all · write: not auditor · edit: author · delete: author or owner |
| Activity | `GET /orgs/:orgId/activity` · `GET /orgs/:orgId/tasks/:taskId/activity` | all members |

\* members may update only tasks assigned to them or created by them.

**List endpoints** support `page`, `pageSize` (max 100) and filters:
projects `status`, `q`; tasks `status`, `priority`, `assigneeId`, `milestoneId`, `parentTaskId`, `q`,
`sort=createdAt|dueDate|priority`, `order`; activity `entityType`, `entityId`, `actorId`.

### Business rules enforced by the API

- **Tenant isolation:** every query filters by `organizationId`; another org's id → `404`.
- **Optimistic locking on tasks:** `PATCH` requires `version`; stale version → `409 CONFLICT` with the current task.
- **Status transitions:** `TODO→IN_PROGRESS`, `IN_PROGRESS→TODO|IN_REVIEW|DONE`, `IN_REVIEW→IN_PROGRESS|DONE`,
  `DONE→IN_PROGRESS`. `completedAt` is set/cleared automatically.
- **Subtasks:** one level only, same project as the parent.
- **Assignees** must be non-auditor members of the same organization; **milestones** must belong to the task's project.
- **Last owner** cannot be demoted or removed (row lock on the organization prevents a race between two owners).
- **Removing a member** removes them from teams and unassigns their open tasks, in one transaction.
- **Invitations:** token shown once, only its SHA-256 hash stored, 7-day expiry, single use (double-accept safe),
  no duplicate pending invites, cannot invite an existing member.
- **Activity history:** every create/update/delete writes an `activity_logs` row **in the same transaction**,
  with `{ field: { from, to } }` for updates.

## 3. How to run

```bash
docker compose up -d
cd backend && npm install && npm run db:deploy && npm run db:seed && npm run dev
```

Try the API with `backend/requests.http` (VS Code REST Client) — it walks through login → project → task →
update → stale update (409) → history.

## 4. Design decisions

| Decision | Why |
|---|---|
| Org in the URL (`/orgs/:orgId/...`) + one `requireMembership` middleware for the whole subtree | Tenant check cannot be forgotten on a new route; the URL states the tenant explicitly. |
| Repositories always take `organizationId` | Even a buggy service cannot load another tenant's row by id alone. |
| `404` (not `403`) for other tenants' resources | Does not reveal that the resource exists. |
| Services receive an `OrgContext` (`organizationId`, `userId`, `role`) | Business logic is independent of Express and easy to test. |
| Optimistic locking (`version`) instead of row locks for tasks | Users keep a task open for minutes; holding DB locks that long is impossible. A version check costs nothing until there is a real conflict. |
| `SELECT … FOR UPDATE` on the organization for role changes | Short critical section where correctness ("≥1 owner") matters more than concurrency. |
| Activity rows written inside the business transaction | History can never miss a change, and a failed change leaves no history. |
| Subtasks in the same `tasks` table (`parentTaskId`) | One model, one set of endpoints; depth limited to 1 in the service. |
| Offset pagination (`page`/`pageSize`) | Simple and explainable; data sizes per tenant are small. Cursor pagination is a later optimization. |
| Role checks via `requireRole(...)` per route | Readable at a glance in the routes file. A04 replaces them with a central permission map. |

## 5. Tests

`backend/tests/` — run with `npm test` (real PostgreSQL test database).

| File | Covers |
|---|---|
| `projects.test.ts` | create + activity, validation, role checks, pagination/filter/search, changed-fields history, owner-only delete, cross-tenant 404, milestones CRUD, invalid date |
| `tasks.test.ts` | create with assignee, invalid assignee (auditor / other org), subtasks depth, milestone from another project, auditor 403, status transitions, required version, member can edit only own tasks, delete roles, **stale version → 409**, **simultaneous updates → exactly one wins, one history row**, history order, filters/sort, cross-tenant 404 |
| `collaboration.test.ts` | comments (order, validation, author/owner rules), teams (duplicates, outsiders, roles), members (role change, last-owner guard, removal unassigns tasks), invitations (new user, existing user, duplicates, revoked/unknown token, single use), organization read/rename |
| A01 suites | auth, access control, failure paths |

Captured run (2026-12-04):

```
Test Files  6 passed (6)
     Tests  63 passed (63)
```

## 6. Evidence to add before submitting

- [ ] Screenshot of `npm test` output
- [ ] Screenshots of `requests.http`: create task (201), update (200, version 2), stale update (409 body)
- [ ] Screenshot of task activity history response

## 7. Known limitations

- Invitation emails are not sent yet (A08). The API returns `inviteUrl` to the owner instead.
- No UI for projects/tasks yet; the API is exercised through tests and `requests.http`.
- Role checks are per-route lists; a central permission map comes in A04.

## 8. How it works / how to change it / likely questions

**Trace: `PATCH /api/v1/orgs/:orgId/tasks/:taskId`**
`app.ts` → `authenticate` (JWT → user) → `requireMembership` (user ∈ org) → `tasks.routes.ts`
→ `requireRole(...CONTRIBUTORS)` → `validate(updateTaskSchema)` → `tasksController.update`
→ `tasksService.update` (transaction: load task by id **and** org → member-ownership check → version check →
transition check → `updateMany … WHERE version = ?` → activity row) → JSON response.

**Changes you may be asked for:**
- *Allow TODO → DONE:* add `"DONE"` to `STATUS_TRANSITIONS.TODO` in `tasks.schema.ts`.
- *Let auditors comment:* change `requireRole(...CONTRIBUTORS)` to allow `"AUDITOR"` on the comment POST route in `tasks.routes.ts`.
- *New task filter (e.g. overdue):* add the field to `listTasksQuery` and a `where` clause in `tasksRepository.list`.
- *Max page size 50:* change `max(100)` in `src/lib/pagination.ts`.

**Likely questions:**
- *What if two people save the same task at the same moment?* Both send `version: 1`. PostgreSQL row locking
  makes the two `UPDATE … WHERE version = 1` run one after the other; the second matches 0 rows → 409 with the
  current task. Proven by the "simultaneous updates" test.
- *Why are there two version checks?* The first gives a fast, clear 409; the second (inside the UPDATE) closes the
  gap between reading and writing.
- *How do you prevent N+1 queries?* Lists load relations with `include` in one query; counts use `_count` / `groupBy`.

## 9. Demo video script (3–5 min)

1. (40 s) Show the module structure (`modules/tasks/*`) and explain the five layers.
2. (40 s) `requests.http`: login as PM → create project → milestone → task.
3. (60 s) Update the task with `version: 1` → 200 (`version: 2`). Send again with `version: 1` → **409** with current task.
   Show task activity history with from/to values.
4. (30 s) Log in as member → try to delete the task → 403. Log in as Globex owner → GET the Acme task → 404.
5. (40 s) Run `npm test` → 63 passing; point at the "simultaneous updates" test.
