import { describe, expect, it } from "vitest";
import { canAccessOrgPage, getOrgNav } from "./navigation";

const labels = (role: Parameters<typeof getOrgNav>[1]) => getOrgNav("org-1", role).map((i) => i.label);

describe("getOrgNav", () => {
  it("gives the owner every section", () => {
    expect(labels("OWNER")).toEqual(["Dashboard", "Projects", "Members", "Audit log"]);
  });

  it("gives the project manager members but not the audit log", () => {
    expect(labels("PROJECT_MANAGER")).toEqual(["Dashboard", "Projects", "Members"]);
  });

  it("gives a team member only dashboard and projects", () => {
    expect(labels("MEMBER")).toEqual(["Dashboard", "Projects"]);
  });

  it("gives the auditor the audit log but not members", () => {
    expect(labels("AUDITOR")).toEqual(["Dashboard", "Projects", "Audit log"]);
  });

  it("builds links scoped to the organization", () => {
    expect(getOrgNav("abc", "MEMBER")[0]!.href).toBe("/orgs/abc/dashboard");
  });
});

describe("canAccessOrgPage", () => {
  it("blocks a member from the members page", () => {
    expect(canAccessOrgPage("MEMBER", "members")).toBe(false);
  });

  it("allows an auditor on the audit page", () => {
    expect(canAccessOrgPage("AUDITOR", "audit")).toBe(true);
  });
});
