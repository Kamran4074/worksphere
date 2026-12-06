# WorkSphere Database Design

PostgreSQL 16 is the system of record. Schema: `backend/prisma/schema.prisma` + raw-SQL migrations in
`backend/prisma/migrations/`.

## ER diagram

```mermaid
erDiagram
    USERS ||--o{ MEMBERSHIPS : has
    ORGANIZATIONS ||--o{ MEMBERSHIPS : has
    USERS ||--o{ REFRESH_TOKENS : owns
    ORGANIZATIONS ||--o{ INVITATIONS : sends
    USERS ||--o{ INVITATIONS : "invited by"
    ORGANIZATIONS ||--o{ TEAMS : has
    TEAMS ||--o{ TEAM_MEMBERS : has
    USERS ||--o{ TEAM_MEMBERS : "belongs to"
    ORGANIZATIONS ||--o{ PROJECTS : owns
    PROJECTS ||--o{ MILESTONES : has
    PROJECTS ||--o{ TASKS : contains
    MILESTONES |o--o{ TASKS : groups
    TASKS |o--o{ TASKS : "subtask of"
    USERS |o--o{ TASKS : "assigned to"
    TASKS ||--o{ COMMENTS : has
    USERS ||--o{ COMMENTS : writes
    ORGANIZATIONS ||--o{ ACTIVITY_LOGS : records
    USERS |o--o{ ACTIVITY_LOGS : "acted"
    ORGANIZATIONS |o--o{ AUDIT_EVENTS : "security events"
    USERS |o--o{ AUDIT_EVENTS : "actor"
    ORGANIZATIONS ||--o{ NOTIFICATIONS : has
    USERS ||--o{ NOTIFICATIONS : receives
    ORGANIZATIONS ||--o{ WORKFLOW_RULES : has
    PROJECTS |o--o{ WORKFLOW_RULES : "scoped to"
    USERS ||--o{ WORKFLOW_RULES : "target"
    TASKS ||--o{ ATTACHMENTS : has
    USERS ||--o{ ATTACHMENTS : uploads
    ORGANIZATIONS ||--o{ ATTACHMENTS : owns

    USERS {
        uuid id PK
        text email UK "lowercase (CHECK)"
        text name
        text password_hash
        bool is_platform_admin
    }
    ORGANIZATIONS {
        uuid id PK
        text name
        text slug UK
    }
    MEMBERSHIPS {
        uuid id PK
        uuid user_id FK
        uuid organization_id FK
        enum role "OWNER | PROJECT_MANAGER | MEMBER | AUDITOR"
    }
    REFRESH_TOKENS {
        uuid id PK
        uuid user_id FK
        text token_hash UK
        uuid family_id
        timestamp expires_at
        timestamp revoked_at
    }
    INVITATIONS {
        uuid id PK
        uuid organization_id FK
        text email
        enum role
        text token_hash UK
        timestamp expires_at
        timestamp accepted_at
        timestamp revoked_at
    }
    TEAMS {
        uuid id PK
        uuid organization_id FK
        text name "unique per org"
    }
    TEAM_MEMBERS {
        uuid team_id PK
        uuid user_id PK
    }
    PROJECTS {
        uuid id PK
        uuid organization_id FK
        text name
        enum status
        date start_date
        date due_date
    }
    MILESTONES {
        uuid id PK
        uuid organization_id FK
        uuid project_id FK "composite with org"
        text title
        date due_date
        enum status
    }
    TASKS {
        uuid id PK
        uuid organization_id FK
        uuid project_id FK "composite with org"
        uuid parent_task_id FK "composite with org"
        uuid milestone_id FK
        uuid assignee_id FK
        text title
        enum status
        enum priority
        date due_date
        timestamp completed_at
        int version "optimistic lock"
    }
    COMMENTS {
        uuid id PK
        uuid organization_id FK
        uuid task_id FK "composite with org"
        uuid author_id FK
        text body
    }
    ACTIVITY_LOGS {
        uuid id PK
        uuid organization_id FK
        uuid actor_id FK
        text entity_type
        uuid entity_id
        text action
        jsonb changes
    }
    AUDIT_EVENTS {
        uuid id PK
        uuid organization_id FK "nullable"
        uuid actor_id FK "nullable, SET NULL"
        text action
        text target_type
        text target_id
        text ip
        jsonb metadata
    }
    NOTIFICATIONS {
        uuid id PK
        uuid organization_id FK
        uuid user_id FK
        enum type
        text dedupe_key "UK with user_id"
        uuid task_id "nullable, no FK"
        text title
        timestamp read_at "nullable"
        timestamp emailed_at "nullable (A08)"
    }
    WORKFLOW_RULES {
        uuid id PK
        uuid organization_id FK
        uuid project_id FK "nullable, composite with org"
        text name
        enum to_status
        enum action "NOTIFY_USER | ASSIGN_USER"
        uuid target_user_id FK
        bool enabled
    }
    FAILED_JOBS {
        uuid id PK
        text queue "UK with job_id"
        text job_id
        text name
        jsonb data
        text error
        int attempts
        timestamp retried_at "nullable"
    }
    ATTACHMENTS {
        uuid id PK
        uuid organization_id FK
        uuid task_id FK "composite with org"
        uuid uploader_id FK
        text object_key UK "orgs/<org>/tasks/<task>/<id>"
        text file_name
        int size
        text mime_type
        enum status "PENDING | READY"
        timestamp uploaded_at "nullable"
    }
    WEBHOOK_EVENTS {
        uuid id PK
        text provider "UK with event_id"
        text event_id
        text type
        uuid organization_id "nullable, no FK"
        jsonb payload
        enum status "PROCESSED | IGNORED"
    }
```

`failed_jobs` is platform-level (no organization): it is the dead-letter list for the background jobs, visible
only to platform administrators. `webhook_events` is also platform-level: it records every verified delivery,
including ones that match no organization.

A08 also added `invitations.email_sent_at` and `notifications.emailed_at`: the email job skips rows already sent.

## Data ownership

| Data | Owner (writes) | Readers |
|---|---|---|
| All tables above | **Express API** (only service with database credentials) | Express API |
| Analytics results (A06) | FastAPI computes from data Express sends; stores nothing | Express → frontend |
| Queues / cache (A07) | Redis, rebuildable | Express workers |

## Modeling decisions

| Decision | Reason |
|---|---|
| **Shared database, `organization_id` on every tenant-owned table** | Simplest multi-tenancy for this scale; one migration path; tenant filter is enforced in every repository method. |
| **Composite foreign keys** `(project_id, organization_id) → projects(id, organization_id)` for milestones, tasks, subtasks, comments | PostgreSQL itself guarantees a child row belongs to the same tenant as its parent. A bug that mixes tenants fails at INSERT. |
| `milestone_id` uses a simple FK with `ON DELETE SET NULL` | A composite FK with SET NULL would also null `organization_id`. The service checks "milestone in the same project" instead. |
| **UUID primary keys** | Not guessable or enumerable in URLs; can be generated anywhere. |
| **Memberships** as the user↔organization join table carrying the role | A user can belong to many organizations with a different role in each. |
| **Subtasks in `tasks`** (`parent_task_id`) | One model and API; depth limited to one level by the service; self-parent blocked by a CHECK. |
| **`version` column on tasks** | Optimistic concurrency control: `UPDATE … WHERE id = ? AND version = ?`. |
| **Separate `audit_events` table (A04)** | Security events (logins, failed logins, refresh-token reuse, role changes, denied access) differ from business history: they may have no organization or no user (unknown email), and the actor is `SET NULL` on user deletion so the trail survives. |
| **Append-only `activity_logs` with JSONB `changes`** | One generic history table for every entity; `{field: {from, to}}` is easy to render and to audit. Written in the same transaction as the change. |
| **Tokens stored as SHA-256 hashes** (refresh tokens, invitations) | A database leak does not leak usable tokens. |
| **Lowercase emails (CHECK)** | Makes the unique index effectively case-insensitive without the `citext` extension. |
| **Dates as `DATE`, events as `timestamp(3)` in UTC** | Due dates have no time zone. Event times are Prisma's default `timestamp(3) without time zone`; the server and Prisma always write UTC, so values are unambiguous. Switching to `timestamptz` (`@db.Timestamptz`) is a possible later migration. |
| **Enums for status/role/priority** | Invalid values are impossible; the set is small and stable. |

## Constraints enforced by PostgreSQL

| Constraint | Rule |
|---|---|
| `users_email_key` (unique) + `users_email_lowercase_chk` | One account per email, case-insensitive |
| `memberships_user_id_organization_id_key` | A user joins an organization once |
| `teams_organization_id_name_key` | Team names unique per organization |
| `invitations_one_open_per_email_idx` (partial unique) | At most one open invitation per email per organization |
| Composite FKs on milestones, tasks, comments | Children always in the parent's organization |
| `projects_dates_chk` | `due_date >= start_date` |
| `tasks_completed_at_matches_status_chk` | `completed_at` set **iff** status is `DONE` (explicit state) |
| `tasks_version_positive_chk` · `tasks_not_own_parent_chk` | Sane version; no self-parenting |
| `*_not_blank_chk` | No blank titles, names or comments |
| `invitations_single_outcome_chk` | Not both accepted and revoked |
| `refresh_tokens_expiry_chk` · `invitations_expiry_chk` | Expiry after creation |
| `notifications_user_id_dedupe_key_key` (unique) | A retried or duplicated job cannot create the same notification twice (A07) |
| `failed_jobs_queue_job_id_key` (unique) | One dead-letter row per job, even if it fails again after a retry (A07) |
| Composite FK `workflow_rules (project_id, organization_id)` | A rule can only target a project of its own organization (A07) |
| `webhook_events_provider_event_id_key` (unique) | A redelivered webhook is processed once; inserted in the same transaction as its effect (A08) |
| `attachments_object_key_key` (unique) · composite FK `(task_id, organization_id)` | One row per stored object; the task is in the attachment's organization (A08) |
| `attachments_size_positive_chk` · `attachments_file_name_not_blank_chk` | No empty files or blank names (A08) |
| `attachments_uploaded_at_matches_status_chk` | `uploaded_at` set **iff** status is `READY` (A08) |

These are in raw SQL (`migrations/20261204160100_integrity_constraints`) because Prisma's schema language cannot
express CHECK constraints or partial indexes. `prisma migrate diff` confirms Prisma leaves them alone (no drift).

## Indexes and the queries they serve

Measured with `npm run db:explain` (50,000 tasks, 100,000 activity rows, rolled back afterwards).
Full output: [query-plans.txt](query-plans.txt).

| Query | Index | Plan / time |
|---|---|---|
| Task list of a project (top-level, newest first) | `tasks_top_level_by_project_idx` — partial `(project_id, created_at DESC) WHERE parent_task_id IS NULL` | Index Scan, no sort · **0.11 ms** (2.0 ms without it: bitmap scan + sort) |
| Organization activity feed | `activity_logs (organization_id, created_at)` | Index Scan Backward · 0.09 ms |
| History of one task | `activity_logs (entity_type, entity_id, created_at)` | Index Scan Backward · 0.07 ms |
| Tasks assigned to a user | `tasks (organization_id, assignee_id)` | Planner picks Seq Scan here because 1/3 of the synthetic rows match and `LIMIT 20` stops early — the right choice for that data; the index pays off when the match ratio is low. |
| Membership check on every request | `memberships (user_id, organization_id)` unique | Index lookup |
| Projects list | `projects (organization_id, status)` | Index lookup |

**First attempt that did not work:** a composite index `(project_id, parent_task_id, created_at)` was ignored by the
planner. Replaced by the partial index in migration `20261204160200_task_list_partial_index`.

## Concurrency-control decisions

| Situation | Mechanism |
|---|---|
| Two users edit the same task | Optimistic locking (`version`), loser gets 409 with current data |
| Two owners demote each other / remove the last owner | `SELECT … FOR UPDATE` on the organization row inside the transaction |
| Two refreshes with the same refresh token | `UPDATE … WHERE revoked_at IS NULL` — only one request can revoke it |
| Double-click on "accept invitation" | `UPDATE … WHERE accepted_at IS NULL` — only one request can accept |
| Two owners invite the same email at once | Partial unique index → second insert fails → 409 |
| Two registrations with the same email | Unique index → P2002 → 409 |

Transactions use PostgreSQL's default **READ COMMITTED** isolation: combined with the conditional UPDATEs and
row locks above, it is enough for these cases and avoids serialization-failure retries.

## Migrations

| Migration | What |
|---|---|
| `20261204135125_init` | users, organizations, memberships, refresh_tokens |
| `20261204135522_core_domain` | invitations, teams, projects, milestones, tasks, comments, activity_logs |
| `20261204160000_tenant_composite_keys` | composite tenant FKs + `(id, organization_id)` unique keys |
| `20261204160100_integrity_constraints` | CHECK constraints, partial unique invitation index |
| `20261204160200_task_list_partial_index` | replace task-list index after measuring |
| `20261204170000_audit_events` | security audit trail (A04), indexed by org/actor/action + time |
| `20261206120000_notifications_workflow_failed_jobs` | notifications (dedupe key), workflow rules, failed-job dead-letter list (A07) |
| `20261206160000_integrations_attachments_webhooks` | attachments, webhook_events, email-sent timestamps, attachment CHECKs (A08) |

Commands: `npm run db:migrate` (create, dev) · `npm run db:deploy` (apply, CI/production) · `npm run db:seed`.
Migrations are never edited after being committed; changes are new migrations.
