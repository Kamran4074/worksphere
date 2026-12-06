import { describe, expect, it, vi } from "vitest";
import { apiFetch } from "./api";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("apiFetch", () => {
  it("refreshes the session ONCE when several requests get 401 at the same time, then retries them", async () => {
    let refreshed = false;
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith("/auth/refresh")) {
        await new Promise((r) => setTimeout(r, 10));
        refreshed = true;
        return json(200, { data: { ok: true } });
      }
      return refreshed ? json(200, { data: url }) : json(401, { error: { code: "UNAUTHENTICATED", message: "expired" } });
    });
    vi.stubGlobal("fetch", fetchMock);

    const results = await Promise.all([apiFetch("/a"), apiFetch("/b"), apiFetch("/c")]);

    expect(results.map((r) => (r as { data: string }).data)).toEqual(["/api/v1/a", "/api/v1/b", "/api/v1/c"]);
    expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/auth/refresh"))).toHaveLength(1);
  });

  it("turns an API error into an ApiError with the server's safe message", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(403, { error: { code: "FORBIDDEN", message: "Not allowed" } })));
    await expect(apiFetch("/x")).rejects.toMatchObject({ status: 403, message: "Not allowed" });
  });
});
