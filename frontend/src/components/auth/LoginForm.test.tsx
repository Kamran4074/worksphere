import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LoginForm } from "./LoginForm";

const replace = vi.fn();
let searchParams = new URLSearchParams();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, refresh: vi.fn(), push: vi.fn() }),
  useSearchParams: () => searchParams,
}));

function jsonResponse(status: number, body: unknown) {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** fetch mock: silent refresh fails (no session), login answers with the given response. */
function mockFetch(loginResponse: () => Response | Promise<Response>) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    void init; // second argument kept so tests can inspect the request body
    if (url.endsWith("/auth/refresh")) return jsonResponse(401, { error: { code: "UNAUTHENTICATED", message: "x" } });
    return loginResponse();
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

beforeEach(() => {
  replace.mockReset();
  searchParams = new URLSearchParams();
});

describe("LoginForm", () => {
  it("shows validation errors and does not call the login API for invalid input", async () => {
    const fetchMock = mockFetch(() => jsonResponse(200, { data: { ok: true } }));
    render(<LoginForm />);

    await userEvent.type(screen.getByLabelText("Email"), "not-an-email");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByText("Enter a valid email address")).toBeInTheDocument();
    expect(screen.getByText("Password is required")).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toHaveAttribute("aria-invalid", "true");
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith("/auth/login"))).toBe(false);
  });

  it("logs in and redirects to the requested page", async () => {
    searchParams = new URLSearchParams("next=/orgs/abc/members");
    const fetchMock = mockFetch(() => jsonResponse(200, { data: { ok: true } }));
    render(<LoginForm />);

    await userEvent.type(screen.getByLabelText("Email"), "pm@acme.test");
    await userEvent.type(screen.getByLabelText("Password"), "Password123!");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/orgs/abc/members"));
    const loginCall = fetchMock.mock.calls.find(([url]) => String(url).endsWith("/auth/login"))!;
    expect(JSON.parse(String((loginCall[1] as RequestInit).body))).toEqual({
      email: "pm@acme.test",
      password: "Password123!",
    });
  });

  it("shows the server's safe error message on wrong credentials", async () => {
    mockFetch(() =>
      jsonResponse(401, { error: { code: "UNAUTHENTICATED", message: "Invalid email or password" } }),
    );
    render(<LoginForm />);

    await userEvent.type(screen.getByLabelText("Email"), "pm@acme.test");
    await userEvent.type(screen.getByLabelText("Password"), "wrong-password");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid email or password");
    expect(replace).not.toHaveBeenCalled();
  });

  it("shows a friendly message when the server cannot be reached", async () => {
    mockFetch(() => Promise.reject(new TypeError("Failed to fetch")));
    render(<LoginForm />);

    await userEvent.type(screen.getByLabelText("Email"), "pm@acme.test");
    await userEvent.type(screen.getByLabelText("Password"), "Password123!");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Cannot reach the server");
  });

  it("ignores external ?next= URLs (open-redirect protection)", async () => {
    searchParams = new URLSearchParams("next=//evil.example.com");
    mockFetch(() => jsonResponse(200, { data: { ok: true } }));
    render(<LoginForm />);

    await userEvent.type(screen.getByLabelText("Email"), "pm@acme.test");
    await userEvent.type(screen.getByLabelText("Password"), "Password123!");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
  });
});
