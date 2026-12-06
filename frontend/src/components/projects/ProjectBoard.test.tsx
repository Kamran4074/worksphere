import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProjectBoard } from "./ProjectBoard";

// A fake socket: lets the test push "activity" events like the server would.
const fakeSocket = Object.assign(new EventEmitter(), {
  connected: true,
  emit(event: string, ...args: unknown[]) {
    const ack = args.at(-1);
    if (event === "project:join" && typeof ack === "function") ack({ ok: true });
    return EventEmitter.prototype.emit.call(this, event, ...args);
  },
});
vi.mock("@/lib/socket", () => ({ getSocket: () => fakeSocket }));

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function setup(patchStatus: number) {
  let version = 1;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "PATCH") {
      if (patchStatus === 409) {
        version = 2; // someone else saved first
        return json(409, { error: { code: "CONFLICT", message: "changed" } });
      }
      version += 1;
      return json(200, { data: {} });
    }
    if (url.includes("/analytics/")) return json(503, { error: { code: "SERVICE_UNAVAILABLE", message: "Analytics is temporarily unavailable." } });
    if (url.endsWith("/tasks?pageSize=100")) {
      const status = version === 1 ? "TODO" : "IN_PROGRESS";
      return json(200, { data: [{ id: "t1", title: "Design", status, priority: "MEDIUM", dueDate: null, version, assignee: null }], meta: { page: 1, pageSize: 100, total: 1 } });
    }
    return json(200, { data: { id: "p1", name: "Website", description: null, status: "ACTIVE" } });
  });
  vi.stubGlobal("fetch", fetchMock);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ProjectBoard orgId="o1" projectId="p1" role="PROJECT_MANAGER" />
    </QueryClientProvider>,
  );
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe("ProjectBoard", () => {
  it("sends the version the user saw when changing a status", async () => {
    const fetchMock = setup(200);
    await userEvent.selectOptions(await screen.findByLabelText("Status of Design"), "IN_PROGRESS");

    const patch = fetchMock.mock.calls.find(([, init]) => init?.method === "PATCH")!;
    expect(String(patch[0])).toContain("/orgs/o1/tasks/t1");
    expect(JSON.parse(String(patch[1]!.body))).toEqual({ version: 1, status: "IN_PROGRESS" });
    expect(await screen.findByText("v2")).toBeInTheDocument();
  });

  it("on 409 it explains the conflict and shows the latest version instead of overwriting", async () => {
    setup(409);
    await userEvent.selectOptions(await screen.findByLabelText("Status of Design"), "IN_PROGRESS");

    expect(await screen.findByRole("alert")).toHaveTextContent("Someone else changed this task");
    expect(await screen.findByText("v2")).toBeInTheDocument(); // reloaded
  });

  it("refetches when the server pushes a change for this project, and shows the live state", async () => {
    const fetchMock = setup(200);
    expect(await screen.findByText("● Live")).toBeInTheDocument();
    const before = fetchMock.mock.calls.length;

    fakeSocket.emit("activity", { projectId: "p1", action: "task.updated", taskId: "t1" });

    await vi.waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(before));
  });

  it("shows a friendly message when analytics are unavailable, and the rest of the page still works", async () => {
    setup(200);
    expect(await screen.findByText(/Analytics unavailable/)).toBeInTheDocument();
    expect(screen.getByText("Design")).toBeInTheDocument();
  });
});
