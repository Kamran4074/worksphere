// Invitations: an owner invites an email with a role; the invitee accepts with a one-time token.
// The invitation email is sent by a background job (A08). The API still returns the link once, so the
// owner can share it another way if email delivery fails.
import bcrypt from "bcryptjs";
import { env } from "../../config/env.js";
import { recordActivity } from "../../lib/activity.js";
import type { OrgContext } from "../../lib/context.js";
import { AppError, badRequest, conflict, notFound, unauthenticated } from "../../lib/errors.js";
import { enqueueEmail } from "../../jobs/queues.js";
import { prisma } from "../../lib/prisma.js";
import { generateRefreshToken as generateToken, hashToken } from "../auth/tokens.js";
import { audit } from "../audit/audit.service.js";
import { invitationsRepository } from "./invitations.repository.js";
import type { AcceptInvitationInput, CreateInvitationInput } from "./invitations.schema.js";

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const invalidInvitation = () => new AppError(400, "VALIDATION_ERROR", "This invitation is invalid, expired or already used.");

export const invitationsService = {
  list(ctx: OrgContext) {
    return invitationsRepository.listPending(ctx.organizationId);
  },

  async create(ctx: OrgContext, input: CreateInvitationInput) {
    const { token, tokenHash } = generateToken();

    const invitation = await prisma.$transaction(async (tx) => {
      const existingUser = await invitationsRepository.findUserByEmail(input.email, tx);
      if (existingUser && (await invitationsRepository.findMembership(ctx.organizationId, existingUser.id, tx))) {
        throw conflict("This person is already a member of the organization");
      }
      await invitationsRepository.revokeExpiredForEmail(ctx.organizationId, input.email, tx);
      // The partial unique index (invitations_one_open_per_email_idx) also guards this against races.
      if (await invitationsRepository.findPendingForEmail(ctx.organizationId, input.email, tx)) {
        throw conflict("A pending invitation already exists for this email");
      }

      const created = await invitationsRepository.create(
        {
          organizationId: ctx.organizationId,
          email: input.email,
          role: input.role,
          tokenHash,
          invitedById: ctx.userId,
          expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
        },
        tx,
      );
      await recordActivity(tx, ctx, {
        entityType: "invitation",
        entityId: created.id,
        action: "invitation.created",
        changes: { email: input.email, role: input.role },
      });
      await audit.record(
        { action: "invitation.created", organizationId: ctx.organizationId, actorId: ctx.userId, targetType: "invitation", targetId: created.id, metadata: { email: input.email, role: input.role } },
        tx,
      );
      return created;
    });

    // After commit: email the link. The plain token travels only in the job (removed when sent).
    enqueueEmail({ kind: "invitation", invitationId: invitation.id, token });

    // The plain token is shown exactly once (only its hash is stored).
    return { ...invitation, inviteToken: token, inviteUrl: `/invite/${token}` };
  },

  async revoke(ctx: OrgContext, invitationId: string) {
    await prisma.$transaction(async (tx) => {
      const invitation = await invitationsRepository.findById(ctx.organizationId, invitationId, tx);
      if (!invitation) throw notFound("Invitation not found");
      if (!(await invitationsRepository.revoke(invitation.id, tx))) throw conflict("Invitation is no longer pending");
      await recordActivity(tx, ctx, {
        entityType: "invitation",
        entityId: invitation.id,
        action: "invitation.revoked",
        changes: { email: invitation.email },
      });
      await audit.record(
        { action: "invitation.revoked", organizationId: ctx.organizationId, actorId: ctx.userId, targetType: "invitation", targetId: invitation.id },
        tx,
      );
    });
  },

  /**
   * Accepting:
   *  - new email → name + password required, account is created and signed in;
   *  - existing account → the caller must be signed in as that email.
   * Returns the userId when a new session must be started.
   */
  async accept(input: AcceptInvitationInput, currentUser: { id: string; email: string } | undefined) {
    const passwordHash = input.password ? await bcrypt.hash(input.password, env.BCRYPT_ROUNDS) : undefined;

    return prisma.$transaction(async (tx) => {
      const invitation = await invitationsRepository.findByTokenHash(hashToken(input.token), tx);
      if (!invitation || invitation.acceptedAt || invitation.revokedAt || invitation.expiresAt <= new Date()) {
        throw invalidInvitation();
      }

      let userId: string;
      let newSession = false;
      const existing = await invitationsRepository.findUserByEmail(invitation.email, tx);

      if (existing) {
        if (!currentUser || currentUser.id !== existing.id) {
          throw unauthenticated(`Sign in as ${invitation.email} to accept this invitation`);
        }
        userId = existing.id;
      } else {
        if (!input.name || !passwordHash) {
          throw badRequest("Invalid request", [
            ...(!input.name ? [{ field: "name", message: "Name is required to create your account" }] : []),
            ...(!passwordHash ? [{ field: "password", message: "Password is required to create your account" }] : []),
          ]);
        }
        const user = await tx.user.create({ data: { email: invitation.email, name: input.name, passwordHash } });
        userId = user.id;
        newSession = true;
      }

      // Guard against double-accept (two clicks, two tabs): only one request can flip acceptedAt.
      if (!(await invitationsRepository.markAccepted(invitation.id, tx))) throw invalidInvitation();
      if (await invitationsRepository.findMembership(invitation.organizationId, userId, tx)) {
        throw conflict("You are already a member of this organization");
      }

      const membership = await tx.membership.create({
        data: { userId, organizationId: invitation.organizationId, role: invitation.role },
      });
      await recordActivity(
        tx,
        { organizationId: invitation.organizationId, userId },
        { entityType: "membership", entityId: membership.id, action: "invitation.accepted", changes: { role: invitation.role } },
      );
      await audit.record(
        { action: "invitation.accepted", organizationId: invitation.organizationId, actorId: userId, targetType: "invitation", targetId: invitation.id, metadata: { role: invitation.role } },
        tx,
      );

      return { userId, newSession, organizationId: invitation.organizationId, organizationName: invitation.organization.name };
    });
  },
};
