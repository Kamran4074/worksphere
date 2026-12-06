-- Assessment 03: business rules enforced by the database (Prisma's schema language cannot express these,
-- so they live in raw SQL. Prisma does not manage CHECK constraints and leaves them in place).

-- Emails are stored lowercase, so the unique index is effectively case-insensitive.
ALTER TABLE "users" ADD CONSTRAINT "users_email_lowercase_chk" CHECK ("email" = lower("email"));
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_email_lowercase_chk" CHECK ("email" = lower("email"));

-- Dates and counters that must make sense.
ALTER TABLE "projects" ADD CONSTRAINT "projects_dates_chk"
  CHECK ("due_date" IS NULL OR "start_date" IS NULL OR "due_date" >= "start_date");
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_version_positive_chk" CHECK ("version" > 0);
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_expiry_chk" CHECK ("expires_at" > "created_at");
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_expiry_chk" CHECK ("expires_at" > "created_at");

-- Explicit state: completed_at is set exactly when the task is DONE.
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_completed_at_matches_status_chk"
  CHECK (("status" = 'DONE') = ("completed_at" IS NOT NULL));

-- A task cannot be its own parent.
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_not_own_parent_chk" CHECK ("parent_task_id" IS NULL OR "parent_task_id" <> "id");

-- No blank text.
ALTER TABLE "comments" ADD CONSTRAINT "comments_body_not_blank_chk" CHECK (length(btrim("body")) > 0);
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_title_not_blank_chk" CHECK (length(btrim("title")) > 0);
ALTER TABLE "projects" ADD CONSTRAINT "projects_name_not_blank_chk" CHECK (length(btrim("name")) > 0);

-- An invitation cannot be both accepted and revoked.
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_single_outcome_chk"
  CHECK ("accepted_at" IS NULL OR "revoked_at" IS NULL);

-- At most ONE open invitation per email per organization, even if two owners click "Invite" at the same time.
CREATE UNIQUE INDEX "invitations_one_open_per_email_idx"
  ON "invitations" ("organization_id", "email")
  WHERE "accepted_at" IS NULL AND "revoked_at" IS NULL;
