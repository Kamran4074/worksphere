# Assessment 04: Authentication & Authorization

**Branch:** `feat/a04-auth` · **Tag:** `assessment-04`

## 1. Objective

Implement secure login, session handling, token refresh, logout revocation, RBAC and tenant-aware authorization.
Prevent cross-tenant access, privilege escalation and insecure token storage.

## 2. What I built

| Area | Implementation | Where |
|---|---|---|
| **Token storage** | Access token (JWT HS256, 15 min) and refresh token (random 256-bit, 7 days) in **httpOnly** cookies, `SameSite=Lax`, `Secure` in production. JavaScript never sees a token. The refresh cookie is scoped to `/api/v1/auth`. | `modules/auth/cookies.ts`, `tokens.ts` |
| **Refresh rotation** | Every refresh revokes the old token and issues a new one in the same *family*, inside one transaction (`UPDATE … WHERE revoked_at IS NULL`, so two parallel refreshes cannot both succeed). | `auth.service.ts → refresh` |
| **Reuse detection** | If a token that was already rotated is presented again more than 10 s later, it was copied, so the **whole family is revoked**: the attacker's session and the real user's session both end. An audit event `auth.refresh_reuse_detected` is recorded. A replay within 10 s is treated as two tabs racing and gets a plain 401. | `REUSE_GRACE_MS` |
| **Logout** | `POST /auth/logout` revokes the current refresh token (idempotent). `POST /auth/logout-all` revokes every session of the user. | `auth.routes.ts` |
| **Only hashes in the DB** | Refresh and invitation tokens are stored as SHA-256 hashes; passwords as bcrypt. | `tokens.ts` |
| **RBAC permission map** | One table, `role → permission`. Routes ask for a permission (`requirePermission("task:delete")`), never for a role. | `lib/permissions.ts` |
| **Record-level rules** | Members may edit only their own tasks; comments are edited by their author and deleted by the author or the owner. Checked in services. | `tasks.service.ts`, `comments.service.ts` |
| **Tenant isolation** | `/orgs/:orgId/...`: membership checked on every request; a non-member gets **404** (does not reveal that the org exists). Every repository query filters by `organizationId`; composite FKs (A03) back this up in the DB. | `middleware/tenant.ts` |
| **Privilege escalation** | Only owners change roles or invite; the last owner cannot be demoted or removed (row lock, 409). Role in the JWT? **No.** The role is read from the database on each request, so a role change takes effect immediately. | `organizations.service.ts` |
| **Brute-force protection** | Login is limited per **IP + email** (default 10 per 15 min), and other auth endpoints per IP (100 per 15 min). Over the limit: 429 `RATE_LIMITED` with `Retry-After`. | `middleware/rate-limit.ts` |
| **CSRF** | Cookies are `SameSite=Lax`, and state-changing requests whose `Origin` is not in `APP_ORIGINS` are rejected with 403. | `middleware/csrf.ts` |
| **Security audit trail** | `audit_events` table: register, login ok/failed (never the password), refresh reuse, logout, logout-all, role change, member removed, invitations, cross-tenant attempt, permission denied. Owners and auditors read it at `GET /orgs/:orgId/audit-events` and on the **Audit log** page. | `modules/audit` |
| **Frontend** | `proxy.ts` redirects pages without a session; server layouts check role per page. `apiFetch` retries once after a silent refresh. Parallel 401s share **one** refresh request (single-flight), so tabs do not trigger the reuse detector. | `frontend/src/lib/api.ts` |

### Permission matrix

| Permission | Owner | PM | Member | Auditor |
|---|:-:|:-:|:-:|:-:|
| organization:read, project/task/team/comment/activity:read | ✓ | ✓ | ✓ | ✓ |
| organization:update, member:manage, invitation:manage, team:manage, project:delete | ✓ | | | |
| member:read, project:create/update, milestone:manage, task:delete | ✓ | ✓ | | |
| task:create, task:update (member: own tasks only), comment:write | ✓ | ✓ | ✓ | |
| audit:read | ✓ | | | ✓ |

## 3. How to run

```bash
docker compose up -d
cd backend && npm run db:deploy && npm run db:seed && npm run dev
cd frontend && npm run dev     # http://localhost:3000
cd backend && npm test         # includes tests/security.test.ts
```

Try it: log in as `auditor@acme.test` → **Audit log**. Log in as `member@acme.test` → the Audit link is not shown
and `/orgs/<id>/audit` redirects to `/forbidden`. `backend/requests.http` has the API calls.

## 4. Design decisions

1. **Cookies, not localStorage.** An XSS bug cannot read httpOnly cookies. The cost is CSRF, handled by SameSite plus an Origin check.
2. **Short JWT + revocable refresh token.** The JWT is checked without a DB lookup; the refresh token is the revocable part. After logout, an access token stays valid for at most 15 minutes (documented trade-off).
3. **The role is not in the JWT.** It is loaded from `memberships` per request (one indexed lookup), so demotion and removal take effect at once.
4. **404 for other tenants, 403 for missing permission inside your tenant.** Outsiders learn nothing; members get a clear answer.
5. **A permission map instead of `if role === ...` everywhere.** One file to review and to change during live coding.
6. **The audit trail is separate from activity history.** Security events may have no org or user, must survive user deletion, and are read by different people.

## 5. Tests

`tests/security.test.ts` (new) plus the existing `access-control.test.ts` and `auth.test.ts`:

- refresh rotation; a replayed rotated token revokes the family; a replay within the grace period does not; logout-all
- expired, wrong-secret and `alg: none` access tokens are rejected
- login rate limit returns 429 in the standard format, per account
- CSRF: foreign Origin blocked, own Origin and no-Origin allowed, GET never blocked
- audit: failed login recorded without the password; cross-tenant and permission denials recorded; members cannot read the audit log; other orgs' events are excluded
- **auditor is read-only**: every write endpoint returns 403, all reads return 200
- permission map: owner holds everything; auditor holds only `:read` permissions (and `audit:read`)
- cross-tenant reads and writes return 404 (access-control suite)

Captured run (2026-12-04):

```
backend   Test Files  9 passed (9)    Tests  97 passed (97)
frontend  Test Files  4 passed (4)    Tests  16 passed (16)
```

## 6. Evidence to add before submitting

- [ ] Screenshot of `npm test` (backend 97, frontend 16)
- [ ] Screenshot of the DevTools → Application → Cookies tab showing `HttpOnly` on both tokens
- [ ] Screenshot of the Audit log page as the auditor
- [ ] Screenshot of the 429 response after repeated wrong logins (REST Client or Postman)
- [ ] Screenshot of the 403 `Cross-site request blocked` response with a foreign Origin

## 7. Known limitations

- The rate limiter uses an in-memory store: it resets on restart and is per instance. Redis store in A07.
- An access token stays valid up to 15 min after logout (no deny-list); acceptable for a short TTL.
- No MFA, email verification or password reset (not required by the brief).
- `npm audit` reports advisories in a dev-only dependency of the Prisma CLI; it is not shipped to production. Reviewed again in A11.

## 8. How it works / how to change it / likely questions

**Change requests you may get:**
- *"Let PMs invite members"* → add `"PROJECT_MANAGER"` to `invitation:manage` in `permissions.ts` (and decide which roles a PM may grant, checked in `invitations.service.ts`).
- *"Auditors may also see members"* → add `AUDITOR` to `member:read`, plus `members` in `ORG_PAGE_ROLES` on the frontend.
- *"Lock the account after 5 failed logins"* → lower `LOGIN_RATE_LIMIT_MAX` (env), or add `failed_login_count/locked_until` columns.
- *"Access token 5 minutes"* → `ACCESS_TOKEN_TTL_MINUTES=5`.

**Likely questions:**
- *What happens if a refresh token is stolen?* The first party to use it rotates it. When the other party uses the old one, the whole family is revoked, both are signed out, and an audit event is recorded.
- *Why the 10-second grace?* Two tabs can refresh at the same instant; without it, normal users would get logged out. The frontend also de-duplicates refreshes.
- *How do you stop user A reading org B's task by guessing the ID?* Membership middleware (404), the repository filter `WHERE id = ? AND organization_id = ?`, and composite FKs.
- *Why hash refresh tokens?* A database leak would otherwise hand out live sessions.
- *Why not put the role in the JWT?* It would stay valid for 15 minutes after a demotion.

## 9. Demo video script (3–5 min)

1. (40 s) Log in as the owner; DevTools → Cookies: both tokens `HttpOnly`; explain access vs refresh.
2. (40 s) Show `permissions.ts` and one route using `requirePermission`; log in as the member → no Audit link, direct URL → Forbidden.
3. (40 s) Auditor → Audit log page: failed logins, denied access, role changes.
4. (40 s) REST Client: wrong password several times → 429; request with `Origin: https://evil.example` → 403.
5. (40 s) Walk through `refresh()` reuse detection in `auth.service.ts`; run `npm test` and point at `security.test.ts`.
