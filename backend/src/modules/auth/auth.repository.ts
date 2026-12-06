// Data access for authentication. Only this file talks to Prisma for the auth module.
import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";

type Tx = Prisma.TransactionClient;

export const authRepository = {
  findUserByEmail(email: string) {
    return prisma.user.findUnique({ where: { email } });
  },

  /** Creates the user, their organization and the OWNER membership in ONE transaction. */
  createUserWithOrganization(data: { name: string; email: string; passwordHash: string; orgName: string; orgSlug: string }) {
    return prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { name: data.name, email: data.email, passwordHash: data.passwordHash },
      });
      const organization = await tx.organization.create({ data: { name: data.orgName, slug: data.orgSlug } });
      await tx.membership.create({ data: { userId: user.id, organizationId: organization.id, role: "OWNER" } });
      return { user, organization };
    });
  },

  createRefreshToken(data: { userId: string; tokenHash: string; familyId: string; expiresAt: Date }, tx: Tx = prisma) {
    return tx.refreshToken.create({ data });
  },

  /** Any refresh token with this hash — active, revoked or expired (needed for reuse detection). */
  findRefreshTokenByHash(tokenHash: string) {
    return prisma.refreshToken.findUnique({ where: { tokenHash } });
  },

  /** Revokes every still-active token of a login "family" (all rotations of one sign-in). */
  revokeFamily(familyId: string) {
    return prisma.refreshToken.updateMany({ where: { familyId, revokedAt: null }, data: { revokedAt: new Date() } });
  },

  /** Signs the user out everywhere. */
  revokeAllForUser(userId: string) {
    return prisma.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  },

  /**
   * Revokes a token only if it is still active. Returns true if THIS call revoked it.
   * Two simultaneous refreshes with the same token: only one wins, the other gets false.
   */
  async revokeIfActive(id: string, tx: Tx = prisma): Promise<boolean> {
    const result = await tx.refreshToken.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return result.count === 1;
  },

  revokeByHash(tokenHash: string) {
    return prisma.refreshToken.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  },

  transaction<T>(fn: (tx: Tx) => Promise<T>) {
    return prisma.$transaction(fn);
  },

  /** The current user with their organizations — used by GET /auth/me. */
  findUserWithMemberships(userId: string) {
    return prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        isPlatformAdmin: true,
        memberships: {
          select: { role: true, organization: { select: { id: true, name: true, slug: true } } },
          orderBy: { createdAt: "asc" },
        },
      },
    });
  },
};
