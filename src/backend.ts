import type {
  InterceptorContextDTO,
  LlmMessageDTO,
  LlmMessagePartDTO,
  SpindleAPI,
} from "lumiverse-spindle-types";

import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_IMAGE_BYTES,
  isAllowedImageMimeType,
  type BackendMessage,
  type FrontendRequest,
  type InjectorState,
} from "./shared";

declare const spindle: SpindleAPI;

const CONFIG_PATH = "config.json";
const IMAGE_PATH = "image.b64";
const PREVIEW_PATH = "preview.txt";
const MAX_PREVIEW_LENGTH = 600_000;

interface UserConfig {
  enabled: boolean;
  hasImage: boolean;
  filename: string | null;
  mimeType: string | null;
  sizeBytes: number;
  updatedAt: number;
}

interface UserRecord {
  config: UserConfig;
  /** Base64 image payload without the data URL prefix, ready for LlmMessagePartDTO. */
  base64: string | null;
  previewDataUrl: string | null;
}

const DEFAULT_CONFIG: UserConfig = {
  enabled: false,
  hasImage: false,
  filename: null,
  mimeType: null,
  sizeBytes: 0,
  updatedAt: 0,
};

const cache = new Map<string, UserRecord>();

function normalizeConfig(raw: Partial<UserConfig> | null | undefined): UserConfig {
  return {
    enabled: raw?.enabled === true,
    hasImage: raw?.hasImage === true,
    filename: typeof raw?.filename === "string" && raw.filename ? raw.filename : null,
    mimeType: typeof raw?.mimeType === "string" && raw.mimeType ? raw.mimeType : null,
    sizeBytes:
      typeof raw?.sizeBytes === "number" && Number.isFinite(raw.sizeBytes) && raw.sizeBytes > 0
        ? Math.round(raw.sizeBytes)
        : 0,
    updatedAt:
      typeof raw?.updatedAt === "number" && Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0,
  };
}

async function readConfig(userId: string): Promise<UserConfig> {
  try {
    const raw = await spindle.userStorage.getJson<Partial<UserConfig>>(CONFIG_PATH, {
      fallback: {},
      userId,
    });
    return normalizeConfig(raw);
  } catch (error) {
    spindle.log.warn(`Could not read config: ${error instanceof Error ? error.message : String(error)}`);
    return { ...DEFAULT_CONFIG };
  }
}

async function persistConfig(userId: string, config: UserConfig): Promise<void> {
  await spindle.userStorage.setJson(CONFIG_PATH, config, { indent: 2, userId });
}

function base64Size(base64: string): number {
  const clean = base64.replace(/\s+/g, "");
  const padding = clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((clean.length * 3) / 4) - padding);
}

function sanitizeFilename(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const cleaned = value
    .replace(/[\\/:*?"<>|]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
  return cleaned || fallback;
}

function publicState(user: UserRecord): InjectorState {
  return {
    enabled: user.config.enabled,
    hasImage: user.config.hasImage,
    filename: user.config.filename,
    mimeType: user.config.mimeType,
    sizeBytes: user.config.sizeBytes,
    previewDataUrl: user.previewDataUrl,
    permissions: {
      interceptor: spindle.permissions.has("interceptor"),
    },
  };
}

function sendState(userId: string, user: UserRecord): void {
  const payload: BackendMessage = { type: "state", state: publicState(user) };
  spindle.sendToFrontend(payload, userId);
}

function sendError(userId: string, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  spindle.log.error(message);
  const payload: BackendMessage = { type: "error", message };
  spindle.sendToFrontend(payload, userId);
}

/**
 * Load one user's saved image/config into memory. The per-user storage path is
 * independent of the extension directory, so the saved image survives page
 * reloads, restarts, extension updates, and uninstall/reinstall.
 */
async function loadUser(userId: string, refresh = false): Promise<UserRecord> {
  const cached = cache.get(userId);
  if (cached && !refresh) return cached;

  let config = await readConfig(userId);
  let base64: string | null = null;

  if (config.hasImage) {
    try {
      const stored = await spindle.userStorage.read(IMAGE_PATH, userId);
      base64 = stored.trim() || null;
    } catch {
      base64 = null;
    }

    if (!base64) {
      config = {
        ...config,
        hasImage: false,
        filename: null,
        mimeType: null,
        sizeBytes: 0,
      };
      void persistConfig(userId, config).catch((error) => {
        spindle.log.warn(`Could not repair missing image config: ${String(error)}`);
      });
    }
  }

  let previewDataUrl: string | null = null;
  if (config.hasImage) {
    try {
      const preview = (await spindle.userStorage.read(PREVIEW_PATH, userId)).trim();
      if (preview.startsWith("data:image/")) previewDataUrl = preview;
    } catch {
      previewDataUrl = null;
    }
  }

  const record: UserRecord = { config, base64, previewDataUrl };
  cache.set(userId, record);
  return record;
}

function findTargetUserMessageIndex(messages: LlmMessageDTO[]): number {
  // Prefer the newest real chat turn authored by the user.
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message.role !== "user") continue;
    if ((message as LlmMessageDTO & { __isChatHistory?: boolean }).__isChatHistory === true) {
      return index;
    }
  }
  // Fall back to the newest user-role message in the assembled prompt.
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index].role === "user") return index;
  }
  return -1;
}

function contentParts(content: LlmMessageDTO["content"]): LlmMessagePartDTO[] {
  if (Array.isArray(content)) return content.slice();
  if (typeof content === "string" && content.length > 0) {
    return [{ type: "text", text: content }];
  }
  return [];
}

function imageExtension(user: UserRecord): string {
  const original = user.config.filename ?? "";
  const dot = original.lastIndexOf(".");
  if (dot > 0 && dot < original.length - 1) {
    const fromFilename = original
      .slice(dot + 1)
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
    if (fromFilename) return fromFilename;
  }

  const mime = (user.config.mimeType ?? "image/png").toLowerCase();
  const fromMime = (mime.split("/")[1] ?? "png").replace("jpeg", "jpg").replace(/[^a-z0-9]/g, "");
  return fromMime || "png";
}

/** New random basename for every injection, preserving the saved image's extension. */
function randomInjectedFilename(user: UserRecord): string {
  const id = crypto.randomUUID().replace(/-/g, "").slice(0, 10);
  return `reference-${id}.${imageExtension(user)}`;
}

async function handleInterceptor(
  messages: LlmMessageDTO[],
  context: InterceptorContextDTO,
): Promise<LlmMessageDTO[]> {
  try {
    const user = await loadUser(context.userId);
    if (!user.config.enabled || !user.base64) return messages;

    const targetIndex = findTargetUserMessageIndex(messages);
    if (targetIndex < 0) return messages;

    const target = messages[targetIndex];
    const parts = contentParts(target.content);
    const alreadyInjected = parts.some(
      (part) => part.type === "image" && part.data === user.base64,
    );
    if (alreadyInjected) return messages;

    const injectedFilename = randomInjectedFilename(user);
    const imagePart = {
      type: "image" as const,
      data: user.base64,
      mime_type: isAllowedImageMimeType(user.config.mimeType)
        ? user.config.mimeType
        : "image/png",
      // Extra metadata carried with the injected part. Provider adapters keep
      // their own wire shape, but this keeps a per-message random label visible
      // to the host and any future filename-aware transport.
      filename: injectedFilename,
    };

    const next = messages.slice();
    next[targetIndex] = { ...target, content: [...parts, imagePart] };

    if (!context.isDryRun) {
      const payload: BackendMessage = { type: "injected", filename: injectedFilename };
      spindle.sendToFrontend(payload, context.userId);
      spindle.log.info(`Injected reference image as "${injectedFilename}".`);
    }

    return next;
  } catch (error) {
    spindle.log.warn(
      `Image injection skipped: ${error instanceof Error ? error.message : String(error)}`,
    );
    return messages;
  }
}

let interceptorDisposer: (() => void) | null = null;

function ensureInterceptor(): void {
  if (interceptorDisposer) return;
  if (!spindle.permissions.has("interceptor")) {
    spindle.log.warn(
      "The Interceptor permission is not granted. The saved image will not be injected until it is enabled in the Extensions panel.",
    );
    return;
  }

  interceptorDisposer = spindle.registerInterceptor(handleInterceptor, 1000);
  spindle.log.info("Auto Image Injector interceptor registered.");
}

function removeInterceptor(): void {
  if (!interceptorDisposer) return;
  try {
    interceptorDisposer();
  } catch {
    // The host may already have unregistered the callback.
  }
  interceptorDisposer = null;
}

async function handleUpload(userId: string, request: Extract<FrontendRequest, { type: "upload_image" }>): Promise<void> {
  const dataUrl = typeof request.dataUrl === "string" ? request.dataUrl.trim() : "";
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/=\s]+)$/i.exec(dataUrl);
  if (!match) {
    throw new Error("That file is not a supported base64 image.");
  }

  const mimeType = match[1].toLowerCase();
  if (!isAllowedImageMimeType(mimeType)) {
    throw new Error(
      `Unsupported image type "${mimeType}". Use ${ALLOWED_IMAGE_MIME_TYPES.map((type) => type.replace("image/", "").toUpperCase()).join(", ")}.`,
    );
  }

  const base64 = match[2].replace(/\s+/g, "");
  if (!base64) throw new Error("The selected image is empty.");

  const sizeBytes = base64Size(base64);
  if (sizeBytes > MAX_IMAGE_BYTES) {
    throw new Error(
      `Image is too large (${(sizeBytes / (1024 * 1024)).toFixed(1)} MB). The limit is ${(MAX_IMAGE_BYTES / (1024 * 1024)).toFixed(0)} MB.`,
    );
  }

  const extension = mimeType.split("/")[1]?.replace("jpeg", "jpg") || "png";
  const filename = sanitizeFilename(request.filename, `reference-image.${extension}`);

  const preview =
    typeof request.previewDataUrl === "string" &&
    request.previewDataUrl.startsWith("data:image/") &&
    request.previewDataUrl.length <= MAX_PREVIEW_LENGTH
      ? request.previewDataUrl
      : null;

  await spindle.userStorage.write(IMAGE_PATH, base64, userId);
  if (preview) {
    await spindle.userStorage.write(PREVIEW_PATH, preview, userId);
  } else {
    await spindle.userStorage.delete(PREVIEW_PATH, userId).catch(() => undefined);
  }

  const current = await loadUser(userId);
  const config: UserConfig = {
    ...current.config,
    hasImage: true,
    filename,
    mimeType,
    sizeBytes,
    updatedAt: Date.now(),
  };

  await persistConfig(userId, config);
  const next: UserRecord = { config, base64, previewDataUrl: preview };
  cache.set(userId, next);
  sendState(userId, next);
  spindle.log.info(`Saved reference image "${filename}" (${(sizeBytes / (1024 * 1024)).toFixed(2)} MB).`);
}

async function handleRemove(userId: string): Promise<void> {
  await spindle.userStorage.delete(IMAGE_PATH, userId).catch(() => undefined);
  await spindle.userStorage.delete(PREVIEW_PATH, userId).catch(() => undefined);

  const current = await loadUser(userId);
  const config: UserConfig = {
    ...current.config,
    hasImage: false,
    filename: null,
    mimeType: null,
    sizeBytes: 0,
    updatedAt: Date.now(),
  };

  await persistConfig(userId, config);
  const next: UserRecord = { config, base64: null, previewDataUrl: null };
  cache.set(userId, next);
  sendState(userId, next);
  spindle.log.info("Saved reference image removed.");
}

spindle.onFrontendMessage(async (payload, userId) => {
  const request = payload as FrontendRequest;
  if (!request || typeof request !== "object" || typeof request.type !== "string") return;

  try {
    switch (request.type) {
      case "get_state": {
        const user = await loadUser(userId, true);
        sendState(userId, user);
        break;
      }
      case "set_enabled": {
        const user = await loadUser(userId);
        const config: UserConfig = {
          ...user.config,
          enabled: request.enabled === true,
          updatedAt: Date.now(),
        };
        await persistConfig(userId, config);
        const next: UserRecord = { ...user, config };
        cache.set(userId, next);
        sendState(userId, next);
        break;
      }
      case "upload_image": {
        await handleUpload(userId, request);
        break;
      }
      case "remove_image": {
        await handleRemove(userId);
        break;
      }
      default:
        break;
    }
  } catch (error) {
    sendError(userId, error);
  }
});

spindle.permissions.onChanged((detail) => {
  if (detail.permission !== "interceptor") return;

  if (detail.granted) {
    ensureInterceptor();
  } else {
    removeInterceptor();
  }

  const payload: BackendMessage = { type: "permissions", interceptor: detail.granted };
  spindle.sendToFrontend(payload);
});

ensureInterceptor();
void spindle.permissions
  .getGranted()
  .then((granted) => {
    if (granted.includes("interceptor")) ensureInterceptor();
  })
  .catch(() => {
    // The permission cache from onChanged/has() remains authoritative on failure.
  });
spindle.log.info("Auto Image Injector backend loaded.");