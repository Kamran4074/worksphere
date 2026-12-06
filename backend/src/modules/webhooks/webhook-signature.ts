// HMAC SHA-256 webhook signatures.
//
// Header:  X-WorkSphere-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>
//  - the timestamp is inside the signed text, so it cannot be changed → old deliveries cannot be replayed
//    outside the tolerance window;
//  - the RAW body bytes are signed (not re-serialized JSON), so whitespace or key order cannot break it;
//  - several v1= values are allowed, so a sender can sign with the old and the new secret during rotation;
//  - comparison is constant-time (timingSafeEqual).
import { createHmac, timingSafeEqual } from "node:crypto";

export const SIGNATURE_HEADER = "x-worksphere-signature";

export function sign(secret: string, timestamp: number, rawBody: Buffer | string) {
  return createHmac("sha256", secret).update(`${timestamp}.`).update(rawBody).digest("hex");
}

/** Builds the header value a sender would send (used by tests and scripts/send-webhook.ts). */
export function signatureHeader(secret: string, rawBody: Buffer | string, timestamp = Math.floor(Date.now() / 1000)) {
  return `t=${timestamp},v1=${sign(secret, timestamp, rawBody)}`;
}

export type VerifyResult = { ok: true; timestamp: number } | { ok: false; reason: string };

export function verifySignature(input: { header: string | undefined; rawBody: Buffer; secret: string; toleranceSeconds: number; now?: number }): VerifyResult {
  if (!input.header) return { ok: false, reason: "Missing signature header" };

  const parts = input.header.split(",").map((p) => p.trim().split("="));
  const timestamp = Number(parts.find(([k]) => k === "t")?.[1]);
  const signatures = parts.filter(([k, v]) => k === "v1" && v).map(([, v]) => v as string);
  if (!Number.isInteger(timestamp) || signatures.length === 0) return { ok: false, reason: "Malformed signature header" };

  const now = input.now ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - timestamp) > input.toleranceSeconds) return { ok: false, reason: "Signature timestamp outside the tolerance window" };

  const expected = Buffer.from(sign(input.secret, timestamp, input.rawBody), "hex");
  const matches = signatures.some((s) => {
    const given = Buffer.from(s, "hex");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
  return matches ? { ok: true, timestamp } : { ok: false, reason: "Signature does not match" };
}
