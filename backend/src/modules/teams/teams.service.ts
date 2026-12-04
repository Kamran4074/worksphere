import { diff, recordActivity } from "../../lib/activity.js";
import type { OrgContext } from "../../lib/context.js";
import { badRequest, conflict, notFound } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { Prisma } from "../../generated/prisma/client.js";
import { teamsRepository } from "./teams.repository.js";
import type { CreateTeamInput, UpdateTeamInput } from "./teams.schema.js";

const isUniqueViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";

export const teamsService = {
  async list(ctx: OrgContext) {
    const rows = await teamsRepository.list(ctx.organizationId);
    return rows.map(({ _count, ...t }) => ({ ...t, memberCount: _count.members }));
  },

  async get(ctx: OrgContext, teamId: string) {
    const team = await teamsRepository.findDetail(ctx.organizationId, teamId);
    if (!team) throw notFound("Team not found");
    return team;
  },

  async create(ctx: OrgContext, input: CreateTeamInput) {
    try {
      return await prisma.$transaction(async (tx) => {
        const team = await teamsRepository.create({ ...input, organizationId: ctx.organizationId }, tx);
        await recordActivity(tx, ctx, { entityType: "team", entityId: team.id, action: "team.created", changes: { name: team.name } });
        return team;
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict("A team with this name already exists");
      throw err;
    }
  },

  async update(ctx: OrgContext, teamId: string, input: UpdateTeamInput) {
    try {
      return await prisma.$transaction(async (tx) => {
        const team = await teamsRepository.findById(ctx.organizationId, teamId, tx);
        if (!team) throw notFound("Team not found");
        const changes = diff(team, input);
        if (Object.keys(changes).length === 0) return team;
        const updated = await teamsRepository.update(team.id, input, tx);
        await recordActivity(tx, ctx, { entityType: "team", entityId: team.id, action: "team.updated", changes });
        return updated;
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict("A team with this name already exists");
      throw err;
    }
  },

  async remove(ctx: OrgContext, teamId: string) {
    await prisma.$transaction(async (tx) => {
      const team = await teamsRepository.findById(ctx.organizationId, teamId, tx);
      if (!team) throw notFound("Team not found");
      await teamsRepository.delete(team.id, tx);
      await recordActivity(tx, ctx, { entityType: "team", entityId: team.id, action: "team.deleted", changes: { name: team.name } });
    });
  },

  async addMember(ctx: OrgContext, teamId: string, userId: string) {
    try {
      await prisma.$transaction(async (tx) => {
        const team = await teamsRepository.findById(ctx.organizationId, teamId, tx);
        if (!team) throw notFound("Team not found");
        // Only people in THIS organization can join its teams.
        const membership = await teamsRepository.findMembership(ctx.organizationId, userId, tx);
        if (!membership) throw badRequest("Invalid request", [{ field: "userId", message: "User is not a member of this organization" }]);
        await teamsRepository.addMember(team.id, userId, tx);
        await recordActivity(tx, ctx, { entityType: "team", entityId: team.id, action: "team.member_added", changes: { userId } });
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict("User is already in this team");
      throw err;
    }
    return this.get(ctx, teamId);
  },

  async removeMember(ctx: OrgContext, teamId: string, userId: string) {
    await prisma.$transaction(async (tx) => {
      const team = await teamsRepository.findById(ctx.organizationId, teamId, tx);
      if (!team) throw notFound("Team not found");
      const removed = await teamsRepository.removeMember(team.id, userId, tx);
      if (!removed) throw notFound("User is not in this team");
      await recordActivity(tx, ctx, { entityType: "team", entityId: team.id, action: "team.member_removed", changes: { userId } });
    });
  },
};
