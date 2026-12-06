-- Assessment 03: measured with `npm run db:explain` (50,000 tasks).
-- The composite index (project_id, parent_task_id, created_at) was NOT chosen by the planner:
-- it used a bitmap scan + sort (~2 ms). A partial index that contains only top-level tasks,
-- already ordered by created_at DESC, gives a plain index scan with no sort (~0.12 ms).
DROP INDEX IF EXISTS "tasks_project_id_parent_task_id_created_at_idx";

CREATE INDEX "tasks_top_level_by_project_idx"
  ON "tasks" ("project_id", "created_at" DESC)
  WHERE "parent_task_id" IS NULL;
