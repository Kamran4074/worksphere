import { type Pagination, pageMeta, toSkipTake } from "../../lib/pagination.js";
import { adminRepository } from "./admin.repository.js";

export const adminService = {
  async listOrganizations(pagination: Pagination) {
    const { skip, take } = toSkipTake(pagination);
    const [orgs, total] = await adminRepository.listOrganizations(skip, take);
    return {
      data: orgs.map((o) => ({
        id: o.id,
        name: o.name,
        slug: o.slug,
        memberCount: o._count.memberships,
        createdAt: o.createdAt,
      })),
      meta: pageMeta(pagination, total),
    };
  },
};
