// Query-plan evidence for the main read paths (Assessment 03).
// Inside ONE transaction that is always rolled back:
//   1. inserts 50,000 synthetic tasks and 100,000 activity rows,
//   2. runs EXPLAIN ANALYZE for the hot queries WITH the indexes,
//   3. drops the task-list index and runs the same query again (before/after),
//   4. rolls everything back — the database is left exactly as it was.
// Usage: npm run db:explain   (uses DATABASE_URL from backend/.env)
import { prisma } from "../src/lib/prisma.js";

class Rollback extends Error {}

type PlanRow = { "QUERY PLAN": string };

async function main() {
  const org = await prisma.organization.findFirst({ where: { slug: "acme" } });
  const user = await prisma.user.findFirst({ where: { email: "pm@acme.test" } });
  if (!org || !user) throw new Error("Run `npm run db:seed` first.");

  try {
    await prisma.$transaction(
      async (tx) => {
        const explain = async (title: string, sql: string) => {
          const rows = await tx.$queryRawUnsafe<PlanRow[]>(`EXPLAIN (ANALYZE, COSTS OFF, TIMING ON, SUMMARY ON) ${sql}`);
          console.log(`\n=== ${title} ===\n${rows.map((r) => r["QUERY PLAN"]).join("\n")}`);
        };

        console.log("Inserting 20 projects, 50,000 tasks, 100,000 activity rows (rolled back at the end)...");
        await tx.$executeRawUnsafe(`
          INSERT INTO projects (id, organization_id, name, created_by_id, updated_at)
          SELECT gen_random_uuid(), '${org.id}', 'Bench project ' || g, '${user.id}', now()
          FROM generate_series(1, 20) g`);
        await tx.$executeRawUnsafe(`
          INSERT INTO tasks (id, organization_id, project_id, created_by_id, assignee_id, title, created_at, updated_at)
          SELECT gen_random_uuid(), '${org.id}', p.id, '${user.id}',
                 CASE WHEN g % 3 = 0 THEN '${user.id}'::uuid END,
                 'Bench task ' || g, now() - (g || ' minutes')::interval, now()
          FROM generate_series(1, 2500) g CROSS JOIN (SELECT id FROM projects WHERE name LIKE 'Bench project %') p`);
        await tx.$executeRawUnsafe(`
          INSERT INTO activity_logs (id, organization_id, actor_id, entity_type, entity_id, action, created_at)
          SELECT gen_random_uuid(), '${org.id}', '${user.id}', 'task', t.id, 'task.updated', now() - (g || ' seconds')::interval
          FROM (SELECT id FROM tasks WHERE title LIKE 'Bench task %' LIMIT 50000) t CROSS JOIN generate_series(1, 2) g`);
        await tx.$executeRawUnsafe("ANALYZE projects; ANALYZE tasks; ANALYZE activity_logs;");

        const [{ id: projectId }] = await tx.$queryRawUnsafe<{ id: string }[]>(
          "SELECT id FROM projects WHERE name = 'Bench project 1'",
        );
        const [{ id: taskId }] = await tx.$queryRawUnsafe<{ id: string }[]>(
          `SELECT id FROM tasks WHERE project_id = '${projectId}' LIMIT 1`,
        );

        const taskList = `SELECT id, title, status FROM tasks
          WHERE project_id = '${projectId}' AND parent_task_id IS NULL
          ORDER BY created_at DESC LIMIT 20`;

        await explain("Task list for a project (partial index: tasks_top_level_by_project_idx)", taskList);
        await explain(
          "Tasks assigned to a user (index: tasks_organization_id_assignee_id_idx)",
          `SELECT id FROM tasks WHERE organization_id = '${org.id}' AND assignee_id = '${user.id}' LIMIT 20`,
        );
        await explain(
          "Organization activity feed (index: activity_logs_organization_id_created_at_idx)",
          `SELECT id, action FROM activity_logs WHERE organization_id = '${org.id}' ORDER BY created_at DESC LIMIT 20`,
        );
        await explain(
          "History of one task (index: activity_logs_entity_type_entity_id_created_at_idx)",
          `SELECT id, action FROM activity_logs WHERE entity_type = 'task' AND entity_id = '${taskId}' ORDER BY created_at DESC`,
        );

        await tx.$executeRawUnsafe('DROP INDEX "tasks_top_level_by_project_idx"');
        await explain("Task list WITHOUT the partial index (for comparison)", taskList);

        throw new Rollback();
      },
      { timeout: 120_000 },
    );
  } catch (err) {
    if (!(err instanceof Rollback)) throw err;
    console.log("\nRolled back — no benchmark data was kept.");
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
