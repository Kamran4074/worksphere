# Assessment 03 — PostgreSQL Data Model

**Branch:** `feat/a03-data-model` · **Tag:** `assessment-03`

## 1. Objective

Design normalized tables, foreign keys, unique constraints, indexes, migrations and tenant ownership for
organizations, memberships, projects, tasks, comments, attachments and audit events. Explain key modeling decisions.

## 2. What I built

- **Full schema** for users, organizations, memberships, refresh tokens, invitations, teams, projects, milestones,
  tasks/subtasks, comments and the activity log — see the ER diagram in [docs/database.md](../database.md).
- **Tenant ownership in the database itself:** composite foreign keys make it impossible to store a task,
  subtask, milestone or comment under a different organization than its parent.
- **Business rules as constraints:** lowercase emails, date order, `completed_at` ↔ `DONE`, positive version,
  no blank text, no self-parent, one open invitation per email (partial unique index).
- **Indexes chosen from measured query plans** (`npm run db:explain`), including one index that was replaced after
  measurement showed the planner ignored it.
- **Five ordered migrations**, never edited after creation.
- **Transactions** around every change + its activity row; concurrency decisions documented.

**Not in this assessment:** `attachments` (Assessment 08, with object storage) and the security audit events
table (Assessment 04). Both follow the same tenant pattern.

## 3. How to run

```bash
docker compose up -d
cd backend
npm run db:deploy      # applies all migrations
npm run db:seed        # demo data
npm run db:explain     # query plans on 50k synthetic tasks (rolled back)
npm test               # includes database.test.ts and transactions.test.ts
```

Inspect the schema: `docker compose exec postgres psql -U worksphere -d worksphere -c "\d tasks"`.

## 4. Design decisions

See [docs/database.md — Modeling decisions](../database.md#modeling-decisions) and
[Concurrency-control decisions](../database.md#concurrency-control-decisions). The most important:

1. **Shared schema + `organization_id`**, enforced three times: URL tenant middleware, repository filters,
   composite foreign keys.
2. **Optimistic locking** for tasks (long user edits) vs **row lock** for the "keep one owner" rule (short, critical).
3. **One generic activity table** written in the same transaction as the change.
4. **Raw SQL for what Prisma cannot express** (CHECK, partial index) — verified with `prisma migrate diff`
   that Prisma does not try to drop them.

## 5. Tests

| File | Covers |
|---|---|
| `tests/database.test.ts` (15 tests, bypasses the API) | composite FKs reject cross-tenant task/subtask/comment/milestone; unique membership; team name unique per org; partial unique invitation index (and re-invite after revoke); lowercase email; project dates; `completed_at` ↔ `DONE`; version > 0; blank title/comment; cascade on project delete; SET NULL on milestone delete; org delete removes only that org's data |
| `tests/transactions.test.ts` | activity write fails → task update rolled back; activity write fails → project not created; failed registration leaves no organization |
| `tests/tasks.test.ts` | simultaneous updates → exactly one wins, one history row |

Captured run (2026-12-04):

```
Test Files  8 passed (8)
     Tests  80 passed (80)
```

Query plan evidence: [docs/query-plans.txt](../query-plans.txt).

## 6. Evidence to add before submitting

- [ ] Screenshot of `npm test` (80 passing)
- [ ] Screenshot of `npm run db:explain` (task list with and without the partial index)
- [ ] Screenshot of `\d tasks` in psql showing constraints and indexes
- [ ] ER diagram rendered (GitHub renders the Mermaid block in `docs/database.md`)

## 7. Known limitations

- Attachments table comes with object storage in A08; audit events in A04.
- Offset pagination; cursor pagination would be better for very deep pages.
- Email uniqueness relies on lowercase normalization (CHECK) rather than `citext`.

## 8. How it works / how to change it / likely questions

**How to change the schema:** edit `schema.prisma` → `npm run db:migrate -- --name <change>` → review the generated
SQL → commit the migration folder. For CHECK constraints or partial indexes, create the migration with
`--create-only` and add the SQL by hand.

**Change requests you may get:**
- *"Allow tasks without a project"* → `projectId` optional + drop the composite FK; explain the tenant trade-off.
- *"Unique project names per organization"* → `@@unique([organizationId, name])` + new migration; API maps P2002 → 409.
- *"Add an index for overdue tasks"* → partial index `(organization_id, due_date) WHERE status <> 'DONE'`, measure with EXPLAIN.

**Likely questions:**
- *Why composite FKs if the API already filters by organization?* Defense in depth: a future bug or a manual SQL
  fix cannot create cross-tenant links.
- *Why not one database per tenant?* Operational cost (migrations × tenants, connections). Shared schema is standard
  at this scale; composite FKs give strong isolation.
- *Why did the first index not help?* The planner preferred a bitmap scan + sort on 2,500 rows. The partial index
  holds only top-level tasks already sorted by `created_at DESC`, so it reads exactly 20 entries.
- *Is READ COMMITTED enough?* Yes for our cases, because each race is closed by a conditional UPDATE, a unique index
  or a row lock. SERIALIZABLE would add retry handling without extra benefit here.

## 9. Demo video script (3–5 min)

1. (40 s) Open `docs/database.md` on GitHub → ER diagram; explain shared schema + `organization_id`.
2. (40 s) Show `schema.prisma` composite relations and the raw-SQL constraints migration.
3. (40 s) psql: try inserting a task with Acme's org id and Globex's project id → foreign key error.
4. (40 s) Run `npm run db:explain` → partial index plan vs. without it.
5. (40 s) Run `npm test` → point at `database.test.ts` and `transactions.test.ts`.
