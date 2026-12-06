// Assessment 08: attachments with real S3-compatible storage (MinIO from docker-compose, bucket "worksphere-test").
// The test plays the browser: it PUTs bytes to the presigned URL, exactly like the frontend does.
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma.js";
import { storage } from "../src/lib/storage.js";
import { type Tenants, setupTenants } from "./helpers.js";

const rawS3 = new S3Client({
  region: "us-east-1",
  endpoint: "http://localhost:9000",
  forcePathStyle: true,
  credentials: { accessKeyId: "worksphere", secretAccessKey: "worksphere-dev-secret" },
});

let t: Tenants;
let taskId: string;

beforeAll(() => storage.ensureBucket());
afterAll(() => prisma.$disconnect());

beforeEach(async () => {
  t = await setupTenants();
  const project = (await t.agents.pm.post(`${t.base}/projects`).send({ name: "Website" })).body.data;
  taskId = (await t.agents.pm.post(`${t.base}/projects/${project.id}/tasks`).send({ title: "Design", assigneeId: t.users.member.id })).body.data.id;
});

const file = (text = "hello attachment") => Buffer.from(text);

async function requestUpload(body: Record<string, unknown> = {}, agent = t.agents.member) {
  return agent.post(`${t.base}/tasks/${taskId}/attachments`).send({ fileName: "notes.txt", size: file().length, mimeType: "text/plain", ...body });
}

const put = (url: string, bytes: Buffer, contentType = "text/plain") =>
  fetch(url, { method: "PUT", body: new Uint8Array(bytes), headers: { "Content-Type": contentType } });

/** Full happy path: request URL → PUT → complete. */
async function upload(agent = t.agents.member) {
  const created = (await requestUpload({}, agent)).body.data;
  expect((await put(created.upload.url, file())).status).toBe(200);
  const done = await agent.post(`${t.base}/attachments/${created.attachment.id}/complete`);
  expect(done.status).toBe(200);
  return done.body.data as { id: string };
}

describe("upload flow", () => {
  it("issues a short-lived presigned PUT URL for a tenant-prefixed key; the file is listed only after completion", async () => {
    const res = await requestUpload();
    expect(res.status).toBe(201);
    const { attachment, upload: up } = res.body.data;
    expect(attachment).toMatchObject({ status: "PENDING", fileName: "notes.txt", size: 16, mimeType: "text/plain" });
    expect(up).toMatchObject({ method: "PUT", headers: { "Content-Type": "text/plain" }, expiresIn: 300 });
    expect(up.url).toContain(`/worksphere-test/orgs/${t.acme.id}/tasks/${taskId}/${attachment.id}?`);
    expect(up.url).toContain("X-Amz-Expires=300");
    expect((await t.agents.member.get(`${t.base}/tasks/${taskId}/attachments`)).body.data).toHaveLength(0);

    expect((await put(up.url, file())).status).toBe(200);
    const done = await t.agents.member.post(`${t.base}/attachments/${attachment.id}/complete`);
    expect(done.body.data).toMatchObject({ status: "READY", uploader: { id: t.users.member.id } });

    const list = (await t.agents.auditor.get(`${t.base}/tasks/${taskId}/attachments`)).body.data;
    expect(list.map((a: { id: string }) => a.id)).toEqual([attachment.id]);
    const activity = await prisma.activityLog.findFirstOrThrow({ where: { action: "attachment.added" } });
    expect(activity.changes).toMatchObject({ taskId, fileName: "notes.txt" });
  });

  it("downloads through a presigned GET URL that forces a download with the original name", async () => {
    const { id } = await upload();
    const res = await t.agents.auditor.get(`${t.base}/attachments/${id}/download`);
    expect(res.status).toBe(200);

    const download = await fetch(res.body.data.url);
    expect(download.status).toBe(200);
    expect(Buffer.from(await download.arrayBuffer()).toString()).toBe("hello attachment");
    expect(download.headers.get("content-disposition")).toContain('attachment; filename="notes.txt"');
  });

  it("completing twice is harmless", async () => {
    const { id } = await upload();
    const again = await t.agents.member.post(`${t.base}/attachments/${id}/complete`);
    expect(again.status).toBe(200);
    expect(await prisma.activityLog.count({ where: { action: "attachment.added" } })).toBe(1);
  });
});

describe("validation", () => {
  it("rejects files that are too large, of a disallowed type, or with a path in the name", async () => {
    const big = await requestUpload({ size: 2 * 1024 * 1024 });
    expect(big.status).toBe(400);
    expect(big.body.error.details[0].field).toBe("size");

    const html = await requestUpload({ fileName: "page.html", mimeType: "text/html" });
    expect(html.status).toBe(400);
    expect(html.body.error.details[0]).toMatchObject({ field: "mimeType", message: "This file type is not allowed" });

    expect((await requestUpload({ fileName: "../../etc/passwd" })).status).toBe(400);
    expect((await requestUpload({ size: 0 })).status).toBe(400);
  });

  it("complete before uploading → 400, and the upload can still happen afterwards", async () => {
    const created = (await requestUpload()).body.data;
    const early = await t.agents.member.post(`${t.base}/attachments/${created.attachment.id}/complete`);
    expect(early.status).toBe(400);
    expect(early.body.error.message).toBe("The file has not been uploaded yet");

    await put(created.upload.url, file());
    expect((await t.agents.member.post(`${t.base}/attachments/${created.attachment.id}/complete`)).status).toBe(200);
  });

  it("the storage itself rejects an upload bigger than declared (Content-Length is signed)", async () => {
    const created = (await requestUpload()).body.data; // declared 16 bytes
    expect((await put(created.upload.url, Buffer.alloc(5000, "x"))).status).toBe(403);
    expect(await storage.head(`orgs/${t.acme.id}/tasks/${taskId}/${created.attachment.id}`)).toBeNull();
  });

  it("second layer: an object that does not match the declaration is rejected at completion and deleted", async () => {
    const created = (await requestUpload()).body.data; // declared 16 bytes of text/plain
    const key = `orgs/${t.acme.id}/tasks/${taskId}/${created.attachment.id}`;
    // Written directly, as a provider that ignores signed headers would allow.
    await rawS3.send(new PutObjectCommand({ Bucket: "worksphere-test", Key: key, Body: Buffer.alloc(5000, "x"), ContentType: "text/plain" }));

    const res = await t.agents.member.post(`${t.base}/attachments/${created.attachment.id}/complete`);
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe("The uploaded file does not match the declared size or type");
    expect(await prisma.attachment.findUnique({ where: { id: created.attachment.id } })).toBeNull();
    expect(await storage.head(key)).toBeNull();
  });

  it("the storage rejects an upload with a different Content-Type than the signed one", async () => {
    const created = (await requestUpload()).body.data;
    expect((await put(created.upload.url, file(), "text/html")).status).toBe(403);
  });
});

describe("permissions and tenant isolation", () => {
  it("auditors can read but not upload; only the uploader completes; delete = uploader or manager", async () => {
    expect((await requestUpload({}, t.agents.auditor)).status).toBe(403);

    const created = (await requestUpload()).body.data;
    await put(created.upload.url, file());
    expect((await t.agents.member2.post(`${t.base}/attachments/${created.attachment.id}/complete`)).status).toBe(403);
    await t.agents.member.post(`${t.base}/attachments/${created.attachment.id}/complete`);

    expect((await t.agents.member2.delete(`${t.base}/attachments/${created.attachment.id}`)).status).toBe(403);
    expect((await t.agents.pm.delete(`${t.base}/attachments/${created.attachment.id}`)).status).toBe(204);
    expect(await storage.head(`orgs/${t.acme.id}/tasks/${taskId}/${created.attachment.id}`)).toBeNull();
  });

  it("another organization cannot list, download, complete or delete this organization's attachments", async () => {
    const { id } = await upload();
    const outsider = t.agents.globexOwner;
    // Through its own organization: the attachment does not exist there.
    expect((await outsider.get(`${t.globexBase}/attachments/${id}/download`)).status).toBe(404);
    expect((await outsider.delete(`${t.globexBase}/attachments/${id}`)).status).toBe(404);
    expect((await outsider.get(`${t.globexBase}/tasks/${taskId}/attachments`)).status).toBe(404);
    // Through Acme's URL: not a member.
    expect((await outsider.get(`${t.base}/attachments/${id}/download`)).status).toBe(404);
    expect((await outsider.post(`${t.globexBase}/tasks/${taskId}/attachments`).send({ fileName: "x.txt", size: 1, mimeType: "text/plain" })).status).toBe(404);
  });
});
