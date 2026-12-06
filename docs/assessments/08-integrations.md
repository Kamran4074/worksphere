# Assessment 08: Integrations: Email, File Storage, Signed Webhooks

**Branch:** `feat/a08-integrations` · **Tag:** `assessment-08`

## 1. Objective

Integrate external services the way production systems do, with safe local sandboxes:
- email through real SMTP (invitations and notifications);
- task attachments in S3-compatible object storage with presigned URLs;
- an inbound webhook that is HMAC-signed, protected against replays and deduplicated.

**No payments:** WorkSphere has no paid plans, and the brief requires payments only if plans exist.

## 2. What I built

```
EMAIL
  POST /invitations ──commit──► email job invitation-<id> ──► worker ──SMTP──► Mailpit (local) / sandbox SMTP (prod)
  new notification  ─────────► email job notification-<id> ─┘   └─ sets invitations.email_sent_at / notifications.emailed_at

ATTACHMENTS   (the API never handles file bytes)
  1. POST /tasks/:taskId/attachments {fileName,size,mimeType} → validate → PENDING row → presigned PUT (5 min)
  2. Browser ──PUT (signed Content-Type + Content-Length)──► MinIO / S3   key: orgs/<org>/tasks/<task>/<id>
  3. POST /attachments/:id/complete → HeadObject: exists, same size + type → READY + activity + live event
  4. GET  /attachments/:id/download → presigned GET (5 min, Content-Disposition: attachment)

WEBHOOK   (fictional Git provider: "commit.pushed" mentions a task)
  POST /api/v1/webhooks/git   raw body + X-WorkSphere-Signature: t=<unix>,v1=<HMAC-SHA256(secret, "t.body")>
    → verify (constant time, ±5 min) → validate → ONE transaction:
        INSERT webhook_events ON CONFLICT (provider, event_id) DO NOTHING
        └─ new? → activity "task.commit_linked" (actor = system)   └─ existing? → 200 "duplicate"
```

| Part | Where |
|---|---|
| Mailpit + MinIO services | `docker-compose.yml` |
| SMTP client (nodemailer), stable Message-ID | `backend/src/lib/mailer.ts` |
| Email templates (HTML-escaped) | `backend/src/emails/templates.ts` |
| Email job (idempotent, at-least-once) | `backend/src/jobs/processors/email.ts` · `queues.ts` (`enqueueEmail`) |
| Token redaction in the dead-letter table | `backend/src/jobs/failed-jobs.ts` |
| S3 client: presign, HeadObject, delete, bucket check | `backend/src/lib/storage.ts` |
| Attachments API | `backend/src/modules/attachments/` (+ routes in `tasks.routes.ts`) |
| Webhook signature (sign / verify) | `backend/src/modules/webhooks/webhook-signature.ts` |
| Webhook endpoint + exactly-once processing | `backend/src/modules/webhooks/webhooks.routes.ts` · `webhooks.service.ts` |
| Demo sender for signed events | `backend/scripts/send-webhook.ts` (`npm run webhook:send`) |
| Schema: `attachments`, `webhook_events`, sent timestamps | migration `20261206160000_integrations_attachments_webhooks` |
| Frontend: "Files" on each task (upload straight to storage, download) | `frontend/src/components/projects/TaskAttachments.tsx` |

## 3. How to run

```powershell
docker compose up -d          # PostgreSQL, Redis, Mailpit, MinIO
cd backend
# backend/.env: copy the A08 block from .env.example; set WEBHOOK_GIT_SECRET to a random 32+ char value
npm run db:deploy
npm run dev                   # S3_AUTO_CREATE_BUCKET=true creates the bucket on first start
```

- **Mailpit inbox:** http://localhost:8025. Invite someone (`backend/requests.http` #33) and the email appears.
- **MinIO console:** http://localhost:9001, login `worksphere` / `worksphere-dev-secret`. Attach a file to a task on the project page; the object appears under `orgs/<orgId>/tasks/<taskId>/`.
- **Webhook:** run `npm run webhook:send -- <orgId> <taskId> evt_demo_1` twice. The first call returns `processed`, the second `duplicate`. The task history shows the linked commit.

## 4. Design decisions

1. **Same code locally and in production; only env vars change.** Mailpit is a real SMTP server and MinIO a real
   S3 API. Production points `SMTP_*` at a sandbox provider (Mailtrap) and `S3_*` at any S3-compatible bucket.
2. **Email runs in a background job**, after the transaction commits. A slow or failing SMTP server never slows down
   or fails the request. Retries use exponential backoff; after the last attempt the job goes to `failed_jobs`.
3. **Email idempotency.**
   - The job id (`invitation-<id>`, `notification-<id>`) prevents duplicate jobs.
   - The `email_sent_at` / `emailed_at` timestamp makes a retried job skip rows that were already sent.
   - SMTP cannot be transactional, so delivery is at-least-once. If the process dies between "accepted" and
     "timestamp saved", a second copy is sent with the **same Message-ID**, so mail clients can collapse it.
4. **The one-time invitation token never reaches PostgreSQL in plain text.**
   - The job needs the token to build the link. It lives in Redis only until the email is sent: completed email
     jobs are deleted immediately.
   - If the job is dead-lettered, `failed_jobs` stores `"token": "[redacted]"`. A redacted job fails at once
     (`UnrecoverableError`, no pointless retries).
   - The owner still sees the link once in the API response, as a fallback.
5. **Presigned URLs keep file bytes out of the API.** The API stays small, and storage handles large uploads.
   - URLs are valid for 5 minutes.
   - The upload URL signs **Content-Type and Content-Length**, so the storage rejects (403) a different type or a
     bigger file. The `complete` step re-checks with HeadObject as a second layer and deletes any mismatch.
6. **Object keys are built from ids only** (`orgs/<org>/tasks/<task>/<attachment>`), never from the user's file name.
   - There is no path traversal, and every object is clearly owned by one tenant.
   - The tenant is re-checked on every API call; presigned URLs are only issued after that check.
7. **Allow-listed file types.** HTML and SVG are excluded (they could run scripts in a browser). Downloads are
   forced with `Content-Disposition: attachment`. The size limit is set by `ATTACHMENT_MAX_BYTES` (10 MB).
8. **Webhook security.**
   - The HMAC covers the raw body bytes: the router mounts before `express.json()`.
   - The signed timestamp gives a 5-minute replay window, and the comparison is constant-time.
   - Several `v1=` values are accepted, so the secret can be rotated without downtime.
   - The reason for a rejection goes to our logs; the caller only gets "Invalid webhook signature".
9. **Exactly-once webhook effect.** The event row and its effect are written in one transaction. A redelivery,
   or five deliveries at the same moment (tested), hit the unique `(provider, event_id)` and do nothing. If the
   effect fails, the row rolls back too, so the provider's retry is handled normally.
10. **Acknowledge what cannot be fixed by retrying.** Unknown event types, unknown tasks and tasks of another
    organization are stored as `IGNORED` and get 200, so the provider stops retrying. Malformed payloads get 400.
11. **MinIO image.** The official `minio/minio` image is no longer published on Docker Hub. Compose uses Chainguard's
    build of the same MinIO server (`cgr.dev/chainguard/minio`).

## 5. Tests

All suites run against the real services from docker-compose (Mailpit, MinIO, Redis, PostgreSQL), not mocks.

| Suite | Count | Covers |
|---|---|---|
| `backend/tests/email.test.ts` | 9 | invitation queues one job and arrives in Mailpit with the accept link and stable Message-ID; **retry does not resend**; revoked → not sent; **SMTP failure throws, row stays unsent, retry sends**; **dead-letter row has the token redacted**; redacted job is unrecoverable; notification emailed once with project link; **HTML escaping** of user text; already-read notification not emailed |
| `backend/tests/attachments.test.ts` | 10 | presigned PUT for a tenant-prefixed key, 5-min expiry, listed only when READY, activity recorded; download URL returns the bytes with `attachment` disposition; complete twice harmless; too large / disallowed type / path in name / empty → 400; complete before upload → 400 then works; **storage rejects a bigger file (403)**; **HeadObject layer deletes a mismatching object**; **storage rejects another Content-Type (403)**; auditor read-only, only uploader completes, delete = uploader or manager; **another org: 404 everywhere** |
| `backend/tests/webhooks.test.ts` | 13 | valid event → linked by the system; **missing / malformed / wrong-secret / zero signature → 401, nothing stored**; **tampered body → 401** (even whitespace); **replay older/newer than 5 min → 401**; secret rotation; unit checks; **redelivery → "duplicate", one effect**; **5 concurrent deliveries → exactly one processed**; distinct ids; unknown type → ignored; **cross-tenant task → ignored**; invalid payload → 400 with fields; browser Origin does not help a forged request |
| `frontend/.../TaskAttachments.test.tsx` | 3 | three-step upload (request → PUT to storage → complete) then listed; storage 403 → error, no complete; read-only roles see no upload control |

Captured runs (2026-12-06):

```
backend    Test Files 17 passed (17)   Tests 177 passed (177)
frontend   Test Files  6 passed (6)    Tests  23 passed (23)
typecheck clean (backend + frontend), eslint clean
```

### End-to-end check (real services, through the Next.js proxy)

```
1. invitation: 201 | email: Olivia Owner invited you to Acme Corp on WorkSphere | invitation-257577a2-…@worksphere.local
2. notification email: Paul Manager assigned you "A08 demo …" → member@acme.test
3. upload URL: 201 | CORS preflight: 204 http://localhost:3000
   PUT: 200 | complete: 200 READY | download: 200 "WorkSphere A08 attachment demo\n" attachment; filename="demo notes.txt"
4. webhook #1: 200 {"data":{"status":"processed",…}}
   webhook #2: 200 {"data":{"status":"duplicate",…}}
   forged: 401
   activity: task.commit_linked, task.created
```

## 6. Evidence to add before submitting

- [ ] Mailpit inbox with the invitation email open (link visible) and a notification email
- [ ] Project page: "Files" open on a task after an upload; the downloaded file
- [ ] MinIO console showing the object under `orgs/<orgId>/tasks/<taskId>/`
- [ ] Terminal: `npm run webhook:send` twice (processed, then duplicate) and a forged request → 401
- [ ] Screenshot of the backend and frontend test runs

## 7. Known limitations

- **At-least-once email.** A crash in a narrow window can send a duplicate (same Message-ID). No unsubscribe or
  per-user email preferences yet; every new notification is emailed unless it was read first.
- **Abandoned uploads stay PENDING.** They are invisible to users, and the object may exist without a READY row.
  In production, add a bucket lifecycle rule and a cleanup job.
- **One webhook secret per provider**, not per organization. A valid event still cannot touch another tenant's
  task, but a leaked secret affects every organization. There is no webhook rate limit yet.
- No virus scanning of uploads; downloads are forced to save, not open inline.
- The Chainguard MinIO free tier only offers the `latest` tag, so the image is not pinned to a version.

## 8. How it works / how to change it / likely questions

**Change requests you may get:**
- *"Allow SVG"* → add `image/svg+xml` to `ALLOWED_MIME_TYPES`. I would not: SVG can contain scripts.
- *"25 MB limit"* → `ATTACHMENT_MAX_BYTES=26214400`; the signed Content-Length follows automatically.
- *"Tolerate 10 minutes of clock drift"* → `WEBHOOK_TOLERANCE_SECONDS=600`.
- *"New webhook event: move the task to DONE on a 'fixes' commit"* → a branch in `handleGitEvent` using the task's
  optimistic update, inside the same transaction as the event row; add a duplicate-delivery test.
- *"No email for comments"* → skip `COMMENT_ADDED` before `enqueueEmail` in `createNotifications`.

**Likely questions:**
- *Why presigned URLs instead of uploading through Express?* Large files would hold API memory and connections.
  With presigned URLs the browser talks to storage directly. The API only authorizes, validates and records.
- *What stops a user uploading 5 GB with the URL?* The URL signs Content-Length = the validated size, so storage
  refuses anything else. HeadObject at `complete` is the second check.
- *How do you stop webhook replays?* The timestamp is part of the signed text and must be within 5 minutes.
  Inside that window, the unique event id makes a replay a no-op.
- *Why sign the raw body?* Parsing and re-serializing JSON can change bytes (spacing, key order), and the signature
  would no longer match what the sender signed.
- *What if SMTP is down?* The job retries with backoff (5 attempts), then goes to `failed_jobs`. A platform admin
  retries it once SMTP is back. The invitation link is also shown to the owner once.

## 9. Demo video script (3–5 min)

1. (30 s) Architecture: three integrations, same code locally and in production. Show `docker-compose.yml`.
2. (50 s) Invite a user → Mailpit shows the email; open the link. Show `email.ts`: sent timestamp + Message-ID.
3. (60 s) Attach a file on the project page → it appears; download it. Show the object key in the MinIO console.
   Show `storage.ts`: signed Content-Type and Content-Length.
4. (50 s) `npm run webhook:send` twice → processed, then duplicate; a forged request → 401. Show `webhooks.service.ts`:
   insert + effect in one transaction.
5. (30 s) Run `email`, `attachments` and `webhooks` tests.
