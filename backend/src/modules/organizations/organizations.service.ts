import { type Pagination, pageMeta, toSkipTake } from "../../lib/pagination.js";
import { organizationsRepository } from "./organizations.repository.js";

export const organizationsService = {
  async listMembers(organizationId: string, pagination: Pagination) {
    const { skip, take } = toSkipTake(pagination);
    const [members, total] = await organizationsRepository.listMembers(organizationId, skip, take);
    return {
      data: members.map((m) => ({
        membershipId: m.id,
        userId: m.user.id,
        name: m.user.name,
        email: m.user.email,
        role: m.role,
        joinedAt: m.createdAt,
      })),
      meta: pageMeta(pagination, total),
    };
  },
};
