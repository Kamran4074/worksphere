// Builds the Express app without starting a server, so tests can use it directly with Supertest.
import cookieParser from "cookie-parser";
import express from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import { logger } from "./lib/logger.js";
import { errorHandler, notFoundHandler } from "./middleware/error-handler.js";
import { env } from "./config/env.js";
import { authenticate } from "./middleware/authenticate.js";
import { csrfOriginCheck } from "./middleware/csrf.js";
import { createAuthRateLimiter, createLoginRateLimiter } from "./middleware/rate-limit.js";
import { requestId } from "./middleware/request-id.js";
import { requireMembership } from "./middleware/tenant.js";
import { adminRouter } from "./modules/admin/admin.routes.js";
import { auditRouter } from "./modules/audit/audit.routes.js";
import { createAuthRouter } from "./modules/auth/auth.routes.js";
import { healthRouter } from "./modules/health/health.routes.js";
import { activityRouter } from "./modules/activity/activity.routes.js";
import { analyticsRouter } from "./modules/analytics/analytics.routes.js";
import { attachmentsRouter } from "./modules/attachments/attachments.routes.js";
import { commentsRouter } from "./modules/comments/comments.routes.js";
import { invitationsRouter, publicInvitationsRouter } from "./modules/invitations/invitations.routes.js";
import { milestonesRouter } from "./modules/milestones/milestones.routes.js";
import { notificationsRouter } from "./modules/notifications/notifications.routes.js";
import { organizationsRouter } from "./modules/organizations/organizations.routes.js";
import { projectsRouter } from "./modules/projects/projects.routes.js";
import { tasksRouter } from "./modules/tasks/tasks.routes.js";
import { teamsRouter } from "./modules/teams/teams.routes.js";
import { webhooksRouter } from "./modules/webhooks/webhooks.routes.js";
import { workflowRulesRouter } from "./modules/workflow-rules/workflow-rules.routes.js";

export interface AppOptions {
  loginRateLimitMax?: number;
  authRateLimitMax?: number;
  allowedOrigins?: string[];
}

export function createApp(options: AppOptions = {}) {
  const app = express();
  const authLimiter = createAuthRateLimiter(options.authRateLimitMax ?? env.AUTH_RATE_LIMIT_MAX);
  const loginLimiter = createLoginRateLimiter(options.loginRateLimitMax ?? env.LOGIN_RATE_LIMIT_MAX);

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
  // Webhooks first: they need the raw body for signature checks, and use no cookies (A08).
  app.use("/api/v1/webhooks", webhooksRouter);
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());
  app.use(csrfOriginCheck(options.allowedOrigins ?? env.APP_ORIGINS));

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
  org.use("/attachments", attachmentsRouter);
  org.use("/activity", activityRouter);
  org.use("/analytics", analyticsRouter);
  org.use("/notifications", notificationsRouter);
  org.use("/workflow-rules", workflowRulesRouter);
  org.use("/audit-events", auditRouter);
  org.use("/", organizationsRouter);

  const v1 = express.Router();
  v1.use("/auth", createAuthRouter({ login: loginLimiter, auth: authLimiter }));
  v1.use("/admin", adminRouter);
  v1.use("/invitations", authLimiter, publicInvitationsRouter);
  v1.use("/orgs/:orgId", org);
  app.use("/api/v1", v1);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
