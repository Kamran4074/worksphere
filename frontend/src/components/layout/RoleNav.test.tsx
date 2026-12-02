import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { getOrgNav } from "@/lib/navigation";
import { RoleNav } from "./RoleNav";

vi.mock("next/navigation", () => ({ usePathname: () => "/orgs/org-1/members" }));

describe("RoleNav", () => {
  it("renders the owner's links and marks the current page", () => {
    render(<RoleNav items={getOrgNav("org-1", "OWNER")} />);

    expect(screen.getAllByRole("link")).toHaveLength(4);
    expect(screen.getByRole("link", { name: "Members" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Dashboard" })).not.toHaveAttribute("aria-current");
  });

  it("does not render admin-only links for a team member", () => {
    render(<RoleNav items={getOrgNav("org-1", "MEMBER")} />);

    expect(screen.queryByRole("link", { name: "Members" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Audit log" })).not.toBeInTheDocument();
  });
});
