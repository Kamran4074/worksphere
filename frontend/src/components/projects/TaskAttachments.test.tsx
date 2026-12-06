import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TaskAttachments } from "./TaskAttachments";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const STORAGE_URL = "http://localhost:9000/worksphere-attachments/orgs/o1/tasks/t1/a1?X-Amz-Signature=abc";

function setup({ storageStatus = 200, canUpload = true } = {}) {
  const files: { id: string; fileName: string; size: number; uploader: { name: string } }[] = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === STORAGE_URL) return new Response(null, { status: storageStatus });
    if (url.endsWith("/tasks/t1/attachments") && init?.method === "POST") {
      return json(201, { data: { attachment: { id: "a1" }, upload: { method: "PUT", url: STORAGE_URL, headers: { "Content-Type": "text/plain" } } } });
    }
    if (url.endsWith("/attachments/a1/complete")) {
      files.push({ id: "a1", fileName: "notes.txt", size: 2048, uploader: { name: "Paul" } });
      return json(200, { data: {} });
    }
    return json(200, { data: files });
  });
  vi.stubGlobal("fetch", fetchMock);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <TaskAttachments orgId="o1" projectId="p1" taskId="t1" taskTitle="Design" canUpload={canUpload} />
    </QueryClientProvider>,
  );
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe("TaskAttachments", () => {
  it("requests an upload URL, PUTs the file straight to storage, completes, then lists it", async () => {
    const fetchMock = setup();
    await userEvent.click(screen.getByText("Files"));
    expect(await screen.findByText("No files yet.")).toBeInTheDocument();

    await userEvent.upload(screen.getByLabelText("Attach a file to Design"), new File(["hello"], "notes.txt", { type: "text/plain" }));

    expect(await screen.findByRole("button", { name: "notes.txt" })).toBeInTheDocument();
    const request = fetchMock.mock.calls.find(([url, init]) => String(url).endsWith("/tasks/t1/attachments") && init?.method === "POST");
    expect(JSON.parse(String(request?.[1]?.body))).toEqual({ fileName: "notes.txt", size: 5, mimeType: "text/plain" });
    const put = fetchMock.mock.calls.find(([url]) => url === STORAGE_URL);
    expect(put?.[1]).toMatchObject({ method: "PUT", headers: { "Content-Type": "text/plain" } });
  });

  it("shows an error and does not complete when the storage rejects the upload", async () => {
    const fetchMock = setup({ storageStatus: 403 });
    await userEvent.click(screen.getByText("Files"));
    await userEvent.upload(screen.getByLabelText("Attach a file to Design"), new File(["hello"], "notes.txt", { type: "text/plain" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("The upload failed. Please try again.");
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith("/complete"))).toBe(false);
  });

  it("read-only roles see files but no upload control", async () => {
    setup({ canUpload: false });
    await userEvent.click(screen.getByText("Files"));
    await screen.findByText("No files yet.");
    expect(screen.queryByLabelText("Attach a file to Design")).not.toBeInTheDocument();
  });
});
