# Assessment 01 — Frontend Architecture

**Branch:** `feat/a01-frontend` · **Tag:** `assessment-01`

## 1. Objective

Build a responsive Next.js App Router application with role-specific layouts for platform administrators,
organization owners, project managers and members. Use server/client components deliberately, reusable forms,
accessible navigation and protected pages.

## 2. What I built

- **Next.js 16 App Router + TypeScript + Tailwind CSS** (`frontend/`).
- **Login and registration** (registration creates an organization; the user becomes its owner).
- **Protected pages** with three layers of protection:
  1. `src/proxy.ts` — no access cookie → redirect to `/login?next=...` (fast UX gate).
  2. Server Component layouts call `GET /api/v1/auth/me` with the user's cookies and check membership/role
     before any HTML is sent (`src/lib/session.ts`).
  3. The **Express API enforces every rule again** — the UI is never trusted.
- **Role-specific layouts**
  - `/admin` — platform administrator layout (organization list, paginated).
  - `/orgs/[orgId]/...` — organization layout; sidebar items depend on the role in *that* organization:

    | Role | Dashboard | Projects | Members | Audit log |
    |---|---|---|---|---|
    | Owner | ✅ | ✅ | ✅ | ✅ |
    | Project manager | ✅ | ✅ | ✅ | ❌ |
    | Team member | ✅ | ✅ | ❌ | ❌ |
    | Auditor | ✅ | ✅ | ❌ | ✅ |

  - Role-specific dashboard content, org switcher for users in several organizations.
- **Reusable forms:** `FormField`, `SubmitButton`, `FormAlert` + Zod schemas with react-hook-form.
  API field errors are mapped back onto the right inputs.
- **Accessibility:** semantic `<nav>`/`<main>`, labelled inputs, `aria-invalid` + `aria-describedby` on errors,
  `role="alert"` for form errors, `aria-current="page"` in navigation, skip link, visible focus ring,
  table captions.
- **Responsive:** sidebar on desktop, toggle menu on mobile.
- **Loading / empty / error states** on every data page; global `error.tsx`, `not-found.tsx`, `/forbidden`.
- **Minimal backend needed for this assessment** (`backend/`): register, login, refresh, logout, `me`,
  admin organization list, organization member list, health/readiness.

**Placeholders (honest status):** the Projects and Audit log pages show empty states. Their data arrives with
the Projects API (A02) and audit events (A04).

## 3. How to run

See the root [README](../../README.md#local-setup). Short version:

```bash
docker compose up -d
cd backend && npm install && npm run db:deploy && npm run db:seed && npm run dev
cd frontend && npm install && npm run dev   # open http://localhost:3000
```

## 4. Design decisions

| Decision | Why |
|---|---|
| **Server Components for layouts and page guards**, Client Components for forms, tables and the mobile menu | Session/role checks run on the server before HTML is sent; only interactive parts ship JavaScript. |
| **Same-origin API via Next.js rewrites** (`/api/*` → Express) | Auth cookies stay first-party (`httpOnly`, `SameSite=Lax`); no CORS; works on any host. |
| **Tokens in httpOnly cookies**, not localStorage | JavaScript cannot read them, so an XSS bug cannot steal the session. |
| **Silent refresh on the login page** and on 401 in `apiFetch` | Access tokens live 15 min; users with a valid refresh token are signed back in automatically. |
| **Nav rules in one file** (`src/lib/navigation.ts`) used by both the sidebar and the server page guards | One place to change who sees what. |
| **Org ID in the URL** (`/orgs/[orgId]/...`) | Bookmarkable, makes the tenant explicit, matches the API paths. |
| **`?next=` is validated** (must start with a single `/`) | Prevents open-redirect attacks. |
| **Cache Components turned off** | Every page is per-user and dynamic; keeps rendering simple to reason about. |

## 5. Tests

| Suite | File | Covers |
|---|---|---|
| Frontend | `src/components/auth/LoginForm.test.tsx` | success + redirect to `next`; invalid input shows errors and makes no API call; 401 shows safe message; network failure; open-redirect protection |
| Frontend | `src/components/layout/RoleNav.test.tsx` | correct links per role; active page marked |
| Frontend | `src/lib/navigation.test.ts` | role → navigation/page access rules |
| Backend | `tests/auth.test.ts` | register, duplicate email 409, validation 400, login, generic 401, malformed JSON, `me`, refresh rotation, logout revocation |
| Backend | `tests/access-control.test.ts` | platform admin only, role checks (403), cross-tenant 404, malformed id, unauthenticated 401 |
| Backend | `tests/failure-paths.test.ts` | `/ready` 503 when DB down, generic 500 without internals, 404 format, request ID echo |

Captured run (2026-12-04):

```
frontend  Test Files  3 passed (3)   Tests  14 passed (14)
backend   Test Files  3 passed (3)   Tests  28 passed (28)
```

Manual smoke test (curl through the Next.js server):

```
/ without session          307 -> /login?next=%2F
login as pm@acme.test      {"data":{"ok":true}}
/ with session             307 -> /orgs/<acme-id>/dashboard
dashboard                  200  "Welcome, Paul Manager" · "Project manager · Acme Corp"
/orgs/<acme-id>/audit      307 -> /forbidden      (PM may not see the audit log)
/admin                     307 -> /forbidden      (not a platform admin)
```

## 6. Screenshots (add before submitting)

- [ ] Login page with validation errors
- [ ] Owner dashboard (4 nav items) · Member dashboard (2 nav items) · Auditor (audit log visible)
- [ ] Platform admin organization list
- [ ] Member opening `/orgs/<id>/members` → Access denied
- [ ] Mobile layout with the menu open
- [ ] Terminal with both test runs passing

## 7. Known limitations

- Projects and Audit log pages are placeholders until A02/A04.
- No end-to-end browser tests yet (Playwright arrives in A12).
- Refresh-token reuse detection, rate limiting and audit events are added in A04.

## 8. How it works / how to change it / likely questions

**Trace a request (login → dashboard):**
1. Browser POSTs `/api/v1/auth/login` → Next.js rewrite → Express `auth.routes.ts` → `validate(loginSchema)` →
   `authController.login` → `authService.login` (bcrypt compare) → `authRepository` (Prisma) → PostgreSQL.
2. Express sets `access_token` (15 min) and `refresh_token` (7 days, path `/api/v1/auth`) cookies.
3. Browser goes to `/` → `proxy.ts` sees the cookie → `app/page.tsx` (Server Component) calls `/auth/me`
   → redirects to `/orgs/<id>/dashboard` → `orgs/[orgId]/layout.tsx` checks membership and builds the role nav.

**How to change things:**
- *"Let members see the Members page"* → add `"MEMBER"` to `ORG_PAGE_ROLES.members` in
  `frontend/src/lib/navigation.ts` **and** to `requireRole(...)` in `backend/src/modules/organizations/organizations.routes.ts`.
  (Two places on purpose: the UI shows it, the API allows it.)
- *"Add a new page"* → create `src/app/orgs/[orgId]/<name>/page.tsx`, call `requireOrgAccess(orgId, "<name>")`,
  add the page to `ORG_PAGE_ROLES` and `ORG_PAGES`.
- *"Change the access-token lifetime"* → `ACCESS_TOKEN_TTL_MINUTES` in `backend/.env`.

**Likely questions:**
- *Why check the role in the frontend at all if the API checks it?* — Better UX (no dead links, no flashing
  pages). Security comes only from the API.
- *What if someone edits the URL to another org's ID?* — The layout finds no membership → 404; the API also
  returns 404 for that org.
- *Why 404 instead of 403 for other organizations?* — 403 would confirm the organization exists.
- *Server vs client component?* — Anything that needs the session or no interactivity is a Server Component;
  forms, tables with TanStack Query and the mobile menu are Client Components.

## 9. Demo video script (3–5 min)

1. (20 s) Show the repo structure: `frontend/`, `backend/`, `PROJECT_PLAN.md`.
2. (30 s) Open `/orgs/...` while logged out → redirected to login. Submit empty form → inline errors.
   Wrong password → "Invalid email or password".
3. (60 s) Log in as **owner@acme.test** → 4 nav items, Members table. Log out, log in as **member@acme.test** →
   2 nav items. Paste the Members URL → Access denied.
4. (30 s) Log in as **auditor@acme.test** → Audit log visible, Members hidden.
5. (30 s) Log in as **admin@worksphere.test** → platform admin layout with organization list.
6. (20 s) Log in as **multi@worksphere.test** → switch between Acme and Globex; role label changes.
7. (20 s) Resize to mobile → menu button, keyboard Tab shows the skip link and focus rings.
8. (40 s) Run `npm test` in `frontend` and `backend` — all green. Mention that the API enforces every rule
   (show `organizations.routes.ts` → `requireRole`).
