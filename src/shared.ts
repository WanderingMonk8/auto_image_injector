/** Shared constants and message shapes for the Auto Image Injector extension. */

export const EXTENSION_NAME = "Auto Image Injector";

/** Hard cap for each saved reference image, before base64 expansion. */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

/** Hard cap for the reference image library. */
export const MAX_IMAGES = 20;

/**
 * Text appended to the user turn alongside the injected image. Models otherwise
 * tend to describe or remark on the image, which derails the scene.
 */
export const INJECTION_PROMPT = "OOC: Do not comment on this image in the output.";

/**
 * Used when the user attached their own image to the same turn. The rule is
 * scoped to the reference image only so the user's image can still be reacted to.
 */
export const SCOPED_INJECTION_PROMPT =
  "OOC: The first image is a reference for context only; do not describe or comment on it in the output.\n" +
  "Respond to the other images the user attached as normal.";

export const ALLOWED_IMAGE_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/avif",
] as const;

export type AllowedImageMimeType = (typeof ALLOWED_IMAGE_MIME_TYPES)[number];

export interface InjectorImage {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  /** Small data URL used by the panel preview. */
  previewDataUrl: string | null;
}

export interface InjectorState {
  enabled: boolean;
  images: InjectorImage[];
  maxImages: number;
  permissions: {
    interceptor: boolean;
  };
}

/** Messages sent from the frontend to the backend. */
export type FrontendRequest =
  | { type: "get_state" }
  | { type: "set_enabled"; enabled: boolean }
  | {
      type: "upload_image";
      requestId?: string;
      dataUrl: string;
      previewDataUrl?: string | null;
      filename?: string;
      mimeType?: string;
    }
  | { type: "remove_image"; imageId: string };

/** Messages sent from the backend to the frontend. */
export type BackendMessage =
  | { type: "state"; state: InjectorState }
  | {
      type: "injected";
      filename: string;
      imageId: string;
      sourceFilename: string;
      scopedForUserImage: boolean;
    }
  | { type: "upload_result"; requestId: string; ok: true; imageId: string }
  | { type: "upload_result"; requestId: string; ok: false; error: string }
  | { type: "error"; message: string }
  | { type: "permissions"; interceptor: boolean };

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function isAllowedImageMimeType(value: string | null | undefined): value is AllowedImageMimeType {
  return !!value && (ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(value.toLowerCase());
}