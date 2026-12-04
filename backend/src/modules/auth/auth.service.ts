// Business rules for authentication. No Express objects here — easy to test and reason about.
import { randomBytes, randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { env } from "../../config/env.js";
import { conflict, notFound, unauthenticated } from "../../lib/errors.js";
import { logger } from "../../lib/logger.js";
import { audit } from "../audit/audit.service.js";
import { authRepository } from "./auth.repository.js";
import type { LoginInput, RegisterInput } from "./auth.schema.js";
import { generateRefreshToken, hashToken, refreshTokenTtlMs, signAccessToken } from "./tokens.js";

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
}

/** Where a request came from — stored with security audit events. */
export interface RequestMeta {
  ip?: string;
  userAgent?: string;
}

/**
 * A refresh token revoked less than this long ago is treated as a harmless race
 * (two browser tabs refreshing at the same moment), not as theft.
 */
export const REUSE_GRACE_MS = 10_000;

// Used when the email does not exist, so a failed login takes the same time either way
// (prevents discovering registered emails by measuring response time).
const DUMMY_HASH = bcrypt.hashSync("dummy-password-for-timing", 10);

const sessionExpired = () => unauthenticated("Session expired. Please sign in again.");

function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  // A short random suffix keeps slugs unique without an extra lookup.
  return `${base || "org"}-${randomBytes(3).toString("hex")}`;
}

async function issueTokens(userId: string, familyId: string = randomUUID()): Promise<IssuedTokens> {
  const { token, tokenHash } = generateRefreshToken();
  await authRepository.createRefreshToken({
    userId,
    tokenHash,
    familyId,
    expiresAt: new Date(Date.now() + refreshTokenTtlMs()),
  });
  return { accessToken: signAccessToken(userId), refreshToken: token };
}

export const authService = {
  /** Starts a new session (new refresh-token family) for a user. */
  issueTokens(userId: string) {
    return issueTokens(userId);
  },

  async register(input: RegisterInput, meta: RequestMeta = {}) {
    const existing = await authRepository.findUserByEmail(input.email);
    if (existing) throw conflict("An account with this email already exists");

    const passwordHash = await bcrypt.hash(input.password, env.BCRYPT_ROUNDS);
    const { user, organization } = await authRepository.createUserWithOrganization({
      name: input.name,
      email: input.email,
      passwordHash,
      orgName: input.organizationName,
      orgSlug: slugify(input.organizationName),
    });

    await audit.record({ action: "auth.registered", actorId: user.id, organizationId: organization.id, ...meta });
    const tokens = await issueTokens(user.id);
    return { userId: user.id, organizationId: organization.id, tokens };
  },

  async login(input: LoginInput, meta: RequestMeta = {}): Promise<IssuedTokens> {
    const user = await authRepository.findUserByEmail(input.email);
    const passwordOk = await bcrypt.compare(input.password, user?.passwordHash ?? DUMMY_HASH);

    if (!user || !passwordOk) {
      await audit.record({
        action: "auth.login_failed",
        actorId: user?.id,
        metadata: { email: input.email, reason: user ? "wrong_password" : "unknown_email" },
        ...meta,
      });
      // Same message for "no such user" and "wrong password".
      throw unauthenticated("Invalid email or password");
    }

    await audit.record({ action: "auth.login_succeeded", actorId: user.id, ...meta });
    return issueTokens(user.id);
  },

  /**
   * Refresh-token rotation with reuse detection:
   *  - a valid token is exchanged for a new one (the old one is revoked) in one transaction;
   *  - presenting an already-rotated token means it was copied (stolen): the whole family
   *    is revoked, so the attacker AND the real user must sign in again;
   *  - a token rotated within the last few seconds is a harmless race between two tabs → plain 401.
   */
  async refresh(refreshToken: string | undefined, meta: RequestMeta = {}): Promise<IssuedTokens> {
    if (!refreshToken) throw sessionExpired();

    const stored = await authRepository.findRefreshTokenByHash(hashToken(refreshToken));
    if (!stored || stored.expiresAt <= new Date()) throw sessionExpired();

    if (stored.revokedAt) {
      const revokedAgoMs = Date.now() - stored.revokedAt.getTime();
      if (revokedAgoMs > REUSE_GRACE_MS) {
        const { count } = await authRepository.revokeFamily(stored.familyId);
        logger.warn({ userId: stored.userId, familyId: stored.familyId }, "Refresh token reuse detected — family revoked");
        await audit.record({
          action: "auth.refresh_reuse_detected",
          actorId: stored.userId,
          targetType: "refresh_token_family",
          targetId: stored.familyId,
          metadata: { revokedTokens: count },
          ...meta,
        });
      }
      throw sessionExpired();
    }

    const next = generateRefreshToken();
    await authRepository.transaction(async (tx) => {
      const revoked = await authRepository.revokeIfActive(stored.id, tx);
      if (!revoked) throw sessionExpired(); // another request rotated it a moment ago
      await authRepository.createRefreshToken(
        {
          userId: stored.userId,
          tokenHash: next.tokenHash,
          familyId: stored.familyId,
          expiresAt: new Date(Date.now() + refreshTokenTtlMs()),
        },
        tx,
      );
    });

    return { accessToken: signAccessToken(stored.userId), refreshToken: next.token };
  },

  /** Logout is idempotent: an unknown or already-revoked token is not an error. */
  async logout(refreshToken: string | undefined, meta: RequestMeta = {}): Promise<void> {
    if (!refreshToken) return;
    const stored = await authRepository.findRefreshTokenByHash(hashToken(refreshToken));
    await authRepository.revokeByHash(hashToken(refreshToken));
    if (stored) await audit.record({ action: "auth.logout", actorId: stored.userId, ...meta });
  },

  /** Revokes every refresh token of the user ("sign out of all devices"). */
  async logoutAll(userId: string, meta: RequestMeta = {}) {
    const { count } = await authRepository.revokeAllForUser(userId);
    await audit.record({ action: "auth.logout_all", actorId: userId, metadata: { revokedTokens: count }, ...meta });
    return count;
  },

  async me(userId: string) {
    const user = await authRepository.findUserWithMemberships(userId);
    if (!user) throw notFound("User not found");
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      isPlatformAdmin: user.isPlatformAdmin,
      memberships: user.memberships.map((m) => ({
        organizationId: m.organization.id,
        organizationName: m.organization.name,
        organizationSlug: m.organization.slug,
        role: m.role,
      })),
    };
  },
};
