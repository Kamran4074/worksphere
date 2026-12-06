import { type RequestHandler, Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { validate } from "../../middleware/validate.js";
import { authController } from "./auth.controller.js";
import { loginSchema, registerSchema } from "./auth.schema.js";

export interface AuthRouterLimits {
  login: RequestHandler;
  auth: RequestHandler;
}

export function createAuthRouter(limits: AuthRouterLimits) {
  const router = Router();

  // validate runs first so the login limiter can key on the normalized email.
  router.post("/login", validate(loginSchema), limits.login, authController.login);
  router.post("/register", limits.auth, validate(registerSchema), authController.register);
  router.post("/refresh", limits.auth, authController.refresh);
  router.post("/logout", authController.logout);
  router.post("/logout-all", authenticate, authController.logoutAll);
  router.get("/me", authenticate, authController.me);

  return router;
}
