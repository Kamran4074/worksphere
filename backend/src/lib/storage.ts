// S3-compatible object storage (MinIO locally; any S3 provider in production — only env vars change).
// The API never streams file bytes: browsers upload and download directly with short-lived presigned URLs.
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "../config/env.js";
import { logger } from "./logger.js";

/** Presigned URLs are valid for 5 minutes: long enough to start an upload, short enough if leaked. */
export const PRESIGN_SECONDS = 300;

let client: S3Client | undefined;

function s3() {
  client ??= new S3Client({
    region: env.S3_REGION,
    endpoint: env.S3_ENDPOINT,
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
    credentials: { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY },
    // Only send checksums when S3 requires them; browsers uploading to a presigned URL cannot compute them.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  return client;
}

export const storage = {
  /**
   * URL the browser PUTs the file to. Content-Type and Content-Length are part of the signature, so the
   * storage itself rejects (403) an upload of another type or another size than the one we validated.
   */
  presignUpload(key: string, contentType: string, size: number) {
    return getSignedUrl(s3(), new PutObjectCommand({ Bucket: env.S3_BUCKET, Key: key, ContentType: contentType, ContentLength: size }), {
      expiresIn: PRESIGN_SECONDS,
      signableHeaders: new Set(["content-type", "content-length"]),
    });
  },

  /** URL the browser GETs the file from, forcing a download with the original file name. */
  presignDownload(key: string, fileName: string) {
    const ascii = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
    return getSignedUrl(
      s3(),
      new GetObjectCommand({
        Bucket: env.S3_BUCKET,
        Key: key,
        ResponseContentDisposition: `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      }),
      { expiresIn: PRESIGN_SECONDS },
    );
  },

  /** Size and type of an uploaded object, or null if nothing was uploaded. */
  async head(key: string): Promise<{ size: number; contentType: string | undefined } | null> {
    try {
      const res = await s3().send(new HeadObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
      return { size: res.ContentLength ?? 0, contentType: res.ContentType };
    } catch (err) {
      const status = (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
      if (status === 404) return null;
      throw err;
    }
  },

  async remove(key: string) {
    await s3().send(new DeleteObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
  },

  /** Local development / tests only (S3_AUTO_CREATE_BUCKET=true). In production the bucket is provisioned once. */
  async ensureBucket() {
    try {
      await s3().send(new HeadBucketCommand({ Bucket: env.S3_BUCKET }));
    } catch {
      await s3().send(new CreateBucketCommand({ Bucket: env.S3_BUCKET }));
      logger.info({ bucket: env.S3_BUCKET }, "Created storage bucket");
    }
  },

  async ping() {
    await s3().send(new HeadBucketCommand({ Bucket: env.S3_BUCKET }));
  },
};
