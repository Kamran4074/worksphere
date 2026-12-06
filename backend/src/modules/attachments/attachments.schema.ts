import { z } from "zod";
import { env } from "../../config/env.js";

/**
 * File types users may attach. HTML and SVG are left out on purpose: opened from the storage domain they
 * could run scripts. Downloads are also forced with Content-Disposition: attachment.
 */
export const ALLOWED_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "application/pdf",
  "text/plain",
  "text/csv",
  "application/zip",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document", // .docx
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", // .xlsx
  "application/vnd.openxmlformats-officedocument.presentationml.presentation", // .pptx
] as const;

export const createAttachmentSchema = z.object({
  fileName: z
    .string()
    .trim()
    .min(1, "File name is required")
    .max(200, "File name is too long")
    // eslint-disable-next-line no-control-regex
    .refine((name) => !/[/\\\u0000-\u001f\u007f]/.test(name), "File name cannot contain slashes or control characters"),
  size: z
    .number()
    .int()
    .positive("File is empty")
    .max(env.ATTACHMENT_MAX_BYTES, `File is larger than ${Math.round(env.ATTACHMENT_MAX_BYTES / 1024 / 1024)} MB`),
  mimeType: z.enum(ALLOWED_MIME_TYPES, { error: "This file type is not allowed" }),
});

export type CreateAttachmentInput = z.infer<typeof createAttachmentSchema>;
