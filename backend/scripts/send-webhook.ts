// Sends a signed "commit.pushed" webhook to the local API, like the Git provider would.
// Usage: npm run webhook:send -- <orgId> <taskId> [eventId]
// Send the same eventId twice to see the duplicate being acknowledged and skipped.
import { randomUUID } from "node:crypto";
import "dotenv/config";
import { signatureHeader } from "../src/modules/webhooks/webhook-signature.js";

const [orgId, taskId, eventId = `evt_${randomUUID()}`] = process.argv.slice(2);
const secret = process.env.WEBHOOK_GIT_SECRET;
if (!orgId || !taskId || !secret) {
  console.error("Usage: npm run webhook:send -- <orgId> <taskId> [eventId]   (WEBHOOK_GIT_SECRET must be set in .env)");
  process.exit(1);
}

const body = JSON.stringify({
  id: eventId,
  type: "commit.pushed",
  data: {
    organization_id: orgId,
    task_id: taskId,
    commit: { sha: "3f2a9c1d", message: "Fix header layout on mobile", author: "Dev Bot", url: "https://git.example.test/acme/website/commit/3f2a9c1d" },
  },
});
const url = `http://localhost:${process.env.PORT ?? 4000}/api/v1/webhooks/git`;
const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", "x-worksphere-signature": signatureHeader(secret, body) }, body });
console.log(res.status, await res.text());
