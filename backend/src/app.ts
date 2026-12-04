// Builds the Express app without starting a server, so tests can use it directly with Supertest.
import cookieParser from "cookie-parser";
import express from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import { logger } from "./lib/logger.js";
import { errorHandler, notFoundHandler } from "./middleware/error-handler.js";
import { authenticate } from "./middleware/authenticate.js";
import { requestId } from "./middleware/request-id.js";
import { requireMembership } from "./middleware/tenant.js";
import { adminRouter } from "./modules/admin/admin.routes.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { healthRouter } from "./modules/health/health.routes.js";
import { activityRouter } from "./modules/activity/activity.routes.js";
import { commentsRouter } from "./modules/comments/comments.routes.js";
import { invitationsRouter, publicInvitationsRouter } from "./modules/invitations/invitations.routes.js";
import { milestonesRouter } from "./modules/milestones/milestones.routes.js";
import { organizationsRouter } from "./modules/organizations/organizations.routes.js";
import { projectsRouter } from "./modules/projects/projects.routes.js";
import { tasksRouter } from "./modules/tasks/tasks.routes.js";
import { teamsRouter } from "./modules/teams/teams.routes.js";

export function createApp() {
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", 1); // behind one reverse proxy (Next.js rewrite / Render) in deployment

  app.use(requestId);
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => (req as express.Request).requestId,
      // Health checks are called often; keep them out of the logs.
      autoLogging: { ignore: (req) => req.url === "/health" || req.url === "/ready" },
    }),
  );
  app.use(helmet());
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());

  app.use(healthRouter);

  // Everything under /orgs/:orgId: signed in AND a member of that organization (tenant boundary).
  const org = express.Router({ mergeParams: true });
  org.use(authenticate, requireMembership);
  org.use("/invitations", invitationsRouter);
  org.use("/teams", teamsRouter);
  org.use("/projects", projectsRouter);
  org.use("/milestones", milestonesRouter);
  org.use("/tasks", tasksRouter);
  org.use("/comments", commentsRouter);
  org.use("/activity", activityRouter);
  org.use("/", organizationsRouter);

  const v1 = express.Router();
  v1.use("/auth", authRouter);
  v1.use("/admin", adminRouter);
  v1.use("/invitations", publicInvitationsRouter);
  v1.use("/orgs/:orgId", org);
  app.use("/api/v1", v1);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
