// Adds the fields our middleware attaches to every request.
import type { MembershipRole } from "../generated/prisma/enums.js";

declare global {
  namespace Express {
    interface Request {
      /** Correlation ID, also returned in the X-Request-Id header and in error bodies. */
      requestId: string;
      /** Set by `authenticate`. */
      user?: { id: string; email: string; isPlatformAdmin: boolean };
      /** Set by `requireMembership` for routes under /orgs/:orgId. */
      membership?: { id: string; organizationId: string; role: MembershipRole };
    }
  }
}

export {};
