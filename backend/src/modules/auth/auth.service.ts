// Business rules for authentication. No Express objects here — easy to test and reason about.
import { randomBytes, randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { env } from "../../config/env.js";
import { conflict, notFound, unauthenticated } from "../../lib/errors.js";
import { authRepository } from "./auth.repository.js";
import type { LoginInput, RegisterInput } from "./auth.schema.js";
import { generateRefreshToken, hashToken, refreshTokenTtlMs, signAccessToken } from "./tokens.js";

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
}

// Used when the email does not exist, so a failed login takes the same time either way
// (prevents discovering registered emails by measuring response time).
const DUMMY_HASH = bcrypt.hashSync("dummy-password-for-timing", 10);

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

  async register(input: RegisterInput) {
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

    const tokens = await issueTokens(user.id);
    return { userId: user.id, organizationId: organization.id, tokens };
  },

  async login(input: LoginInput): Promise<IssuedTokens> {
    const user = await authRepository.findUserByEmail(input.email);
    const passwordOk = await bcrypt.compare(input.password, user?.passwordHash ?? DUMMY_HASH);
    // Same message for "no such user" and "wrong password".
    if (!user || !passwordOk) throw unauthenticated("Invalid email or password");
    return issueTokens(user.id);
  },

  /**
   * Refresh-token rotation: the old token is revoked and a new one issued, in one transaction.
   * (Reuse detection — revoking the whole family when a revoked token is replayed — comes in A04.)
   */
  async refresh(refreshToken: string | undefined): Promise<IssuedTokens> {
    if (!refreshToken) throw unauthenticated("Session expired. Please sign in again.");

    const stored = await authRepository.findActiveRefreshToken(hashToken(refreshToken));
    if (!stored) throw unauthenticated("Session expired. Please sign in again.");

    const next = generateRefreshToken();
    await authRepository.transaction(async (tx) => {
      const revoked = await authRepository.revokeIfActive(stored.id, tx);
      if (!revoked) throw unauthenticated("Session expired. Please sign in again.");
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
  async logout(refreshToken: string | undefined): Promise<void> {
    if (refreshToken) await authRepository.revokeByHash(hashToken(refreshToken));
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
