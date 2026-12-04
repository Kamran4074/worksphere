import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";

type Tx = Prisma.TransactionClient;

const listSelect = {
  id: true,
  email: true,
  role: true,
  expiresAt: true,
  acceptedAt: true,
  revokedAt: true,
  createdAt: true,
  invitedBy: { select: { id: true, name: true } },
} satisfies Prisma.InvitationSelect;

export const invitationsRepository = {
  /** Pending = not accepted, not revoked, not expired. */
  listPending(organizationId: string) {
    return prisma.invitation.findMany({
      where: { organizationId, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
      select: listSelect,
    });
  },

  findPendingForEmail(organizationId: string, email: string, tx: Tx = prisma) {
    return tx.invitation.findFirst({
      where: { organizationId, email, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
    });
  },

  /** Expired invitations still count as "open" for the unique index, so close them before re-inviting. */
  revokeExpiredForEmail(organizationId: string, email: string, tx: Tx) {
    return tx.invitation.updateMany({
      where: { organizationId, email, acceptedAt: null, revokedAt: null, expiresAt: { lte: new Date() } },
      data: { revokedAt: new Date() },
    });
  },

  findById(organizationId: string, id: string, tx: Tx = prisma) {
    return tx.invitation.findFirst({ where: { id, organizationId } });
  },

  findByTokenHash(tokenHash: string, tx: Tx = prisma) {
    return tx.invitation.findUnique({ where: { tokenHash }, include: { organization: { select: { id: true, name: true } } } });
  },

  create(data: Prisma.InvitationUncheckedCreateInput, tx: Tx) {
    return tx.invitation.create({ data, select: listSelect });
  },

  /** Marks the invitation used — only if it is still pending (safe against double-accept). */
  async markAccepted(id: string, tx: Tx) {
    const result = await tx.invitation.updateMany({
      where: { id, acceptedAt: null, revokedAt: null },
      data: { acceptedAt: new Date() },
    });
    return result.count === 1;
  },

  async revoke(id: string, tx: Tx) {
    const result = await tx.invitation.updateMany({
      where: { id, acceptedAt: null, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return result.count === 1;
  },

  findUserByEmail(email: string, tx: Tx = prisma) {
    return tx.user.findUnique({ where: { email } });
  },

  findMembership(organizationId: string, userId: string, tx: Tx = prisma) {
    return tx.membership.findUnique({ where: { userId_organizationId: { userId, organizationId } } });
  },
};
