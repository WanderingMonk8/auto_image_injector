/** Shared constants and message shapes for the Auto Image Injector extension. */

export const EXTENSION_NAME = "Auto Image Injector";

/** Hard cap for the saved reference image, before base64 expansion. */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

export const ALLOWED_IMAGE_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/avif",
] as const;

export type AllowedImageMimeType = (typeof ALLOWED_IMAGE_MIME_TYPES)[number];

export interface InjectorState {
  enabled: boolean;
  hasImage: boolean;
  filename: string | null;
  mimeType: string | null;
  sizeBytes: number;
  /** Small data URL used by the panel preview. */
  previewDataUrl: string | null;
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
      dataUrl: string;
      previewDataUrl?: string | null;
      filename?: string;
      mimeType?: string;
    }
  | { type: "remove_image" };

/** Messages sent from the backend to the frontend. */
export type BackendMessage =
  | { type: "state"; state: InjectorState }
  | { type: "injected"; filename: string }
  | { type: "request_started"; operation: "upload" | "remove" | "toggle" }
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