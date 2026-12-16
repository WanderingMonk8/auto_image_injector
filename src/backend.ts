import type {
  InterceptorContextDTO,
  LlmMessageDTO,
  LlmMessagePartDTO,
  SpindleAPI,
} from "lumiverse-spindle-types";

import {
  ALLOWED_IMAGE_MIME_TYPES,
  INJECTION_PROMPT,
  MAX_IMAGE_BYTES,
  MAX_IMAGES,
  SCOPED_INJECTION_PROMPT,
  isAllowedImageMimeType,
  type BackendMessage,
  type FrontendRequest,
  type InjectorState,
} from "./shared";

declare const spindle: SpindleAPI;

const CONFIG_PATH = "config.json";
const MANIFEST_PATH = "images.json";
const IMAGE_DIR = "images";
const LEGACY_IMAGE_PATH = "image.b64";
const LEGACY_PREVIEW_PATH = "preview.txt";
const MAX_PREVIEW_LENGTH = 600_000;
const MAX_BASE64_CACHE = 4;

interface UserConfig {
  enabled: boolean;
  updatedAt: number;
}

interface StoredImage {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  addedAt: number;
}

interface CachedImage extends StoredImage {
  previewDataUrl: string | null;
}

interface UserRecord {
  config: UserConfig;
  images: CachedImage[];
}

const DEFAULT_CONFIG: UserConfig = {
  enabled: false,
  updatedAt: 0,
};

const cache = new Map<string, UserRecord>();
const base64Cache = new Map<string, string>();
const rotation = new Map<string, string[]>();
const lastPicked = new Map<string, string>();
const userLocks = new Map<string, Promise<unknown>>();

function cacheKey(userId: string, imageId: string): string {
  return `${userId}:${imageId}`;
}

/** Serialize mutations per user so uploads, removals, refreshes, and repairs do not lose updates. */
function withUserLock<T>(userId: string, task: () => Promise<T>): Promise<T> {
  const previous = userLocks.get(userId) ?? Promise.resolve();
  const run = previous.then(task, task);
  userLocks.set(
    userId,
    run.catch(() => undefined),
  );
  return run;
}

function normalizeConfig(raw: Partial<UserConfig> | null | undefined): UserConfig {
  return {
    enabled: raw?.enabled === true,
    updatedAt:
      typeof raw?.updatedAt === "number" && Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0,
  };
}

async function readRawConfig(userId: string): Promise<Record<string, unknown>> {
  try {
    return await spindle.userStorage.getJson<Record<string, unknown>>(CONFIG_PATH, {
      fallback: {},
      userId,
    });
  } catch {
    return {};
  }
}

async function readConfig(userId: string): Promise<UserConfig> {
  try {
    const raw = await readRawConfig(userId);
    return normalizeConfig(raw as Partial<UserConfig>);
  } catch (error) {
    spindle.log.warn(
      `Could not read config: ${error instanceof Error ? error.message : String(error)}`,
    );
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

function isSafeImageId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(value);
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

function extensionFromMime(mime: unknown): string {
  const value = typeof mime === "string" ? mime.toLowerCase() : "image/png";
  const sub = (value.split("/")[1] ?? "png")
    .replace("jpeg", "jpg")
    .replace(/[^a-z0-9]/g, "");
  return sub || "png";
}

function imagePath(imageId: string): string {
  return `${IMAGE_DIR}/${imageId}.b64`;
}

function previewPath(imageId: string): string {
  return `${IMAGE_DIR}/${imageId}.preview.txt`;
}

function normalizeStoredImage(raw: unknown): StoredImage | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Partial<StoredImage>;
  if (!isSafeImageId(value.id)) return null;

  const mimeType =
    typeof value.mimeType === "string" && isAllowedImageMimeType(value.mimeType)
      ? value.mimeType.toLowerCase()
      : "image/png";

  return {
    id: value.id,
    filename: sanitizeFilename(
      value.filename,
      `reference-image.${extensionFromMime(mimeType)}`,
    ),
    mimeType,
    sizeBytes:
      typeof value.sizeBytes === "number" && Number.isFinite(value.sizeBytes) && value.sizeBytes > 0
        ? Math.round(value.sizeBytes)
        : 0,
    addedAt:
      typeof value.addedAt === "number" && Number.isFinite(value.addedAt) ? value.addedAt : 0,
  };
}

function normalizeManifest(raw: unknown): StoredImage[] {
  const source = (raw as { images?: unknown })?.images;
  if (!Array.isArray(source)) return [];

  const seen = new Set<string>();
  const images: StoredImage[] = [];
  for (const entry of source) {
    const image = normalizeStoredImage(entry);
    if (!image || seen.has(image.id)) continue;
    seen.add(image.id);
    images.push(image);
    if (images.length >= MAX_IMAGES) break;
  }
  return images;
}

async function readManifest(userId: string): Promise<StoredImage[] | null> {
  try {
    const exists = await spindle.userStorage.exists(MANIFEST_PATH, userId);
    if (!exists) return null;
    const raw = await spindle.userStorage.getJson<{ images?: unknown }>(MANIFEST_PATH, {
      fallback: { images: [] },
      userId,
    });
    return normalizeManifest(raw);
  } catch (error) {
    spindle.log.warn(
      `Could not read image manifest: ${error instanceof Error ? error.message : String(error)}`,
    );
    return [];
  }
}

async function persistManifest(userId: string, images: StoredImage[]): Promise<void> {
  await spindle.userStorage.setJson(
    MANIFEST_PATH,
    { images: images.slice(0, MAX_IMAGES) },
    { indent: 2, userId },
  );
}

async function readOptional(path: string, userId: string): Promise<string | null> {
  try {
    return await spindle.userStorage.read(path, userId);
  } catch {
    return null;
  }
}

async function readPreview(userId: string, imageId: string): Promise<string | null> {
  if (!isSafeImageId(imageId)) return null;
  const preview = (await readOptional(previewPath(imageId), userId))?.trim();
  return preview && preview.startsWith("data:image/") ? preview : null;
}

/**
 * Migrate the 1.0/1.1 single-image layout into the multi-image library.
 */
async function migrateLegacyImage(userId: string): Promise<StoredImage[] | null> {
  try {
    const exists = await spindle.userStorage.exists(LEGACY_IMAGE_PATH, userId);
    if (!exists) return null;

    const base64 = (await spindle.userStorage.read(LEGACY_IMAGE_PATH, userId)).trim();
    if (!base64) return null;

    const rawConfig = await readRawConfig(userId);
    const legacyConfig = normalizeConfig(rawConfig as Partial<UserConfig>);
    const mimeType =
      typeof rawConfig.mimeType === "string" && isAllowedImageMimeType(rawConfig.mimeType)
        ? rawConfig.mimeType.toLowerCase()
        : "image/png";
    const filename = sanitizeFilename(
      rawConfig.filename,
      `reference-image.${extensionFromMime(mimeType)}`,
    );

    const id = crypto.randomUUID();
    const image: StoredImage = {
      id,
      filename,
      mimeType,
      sizeBytes: base64Size(base64),
      addedAt: Date.now(),
    };

    await spindle.userStorage.write(imagePath(id), base64, userId);

    const legacyPreview = (await readOptional(LEGACY_PREVIEW_PATH, userId))?.trim() ?? "";
    if (
      legacyPreview.startsWith("data:image/") &&
      legacyPreview.length <= MAX_PREVIEW_LENGTH
    ) {
      await spindle.userStorage.write(previewPath(id), legacyPreview, userId);
    }

    await persistManifest(userId, [image]);
    await persistConfig(userId, {
      enabled: legacyConfig.enabled,
      updatedAt: Date.now(),
    });

    await spindle.userStorage.delete(LEGACY_IMAGE_PATH, userId).catch(() => undefined);
    await spindle.userStorage.delete(LEGACY_PREVIEW_PATH, userId).catch(() => undefined);

    spindle.log.info("Migrated the existing single reference image to the image library.");
    return [image];
  } catch (error) {
    spindle.log.warn(
      `Legacy image migration failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    return null;
  }
}

async function loadUser(userId: string, refresh = false): Promise<UserRecord> {
  const cached = cache.get(userId);
  if (cached && !refresh) return cached;

  const config = await readConfig(userId);
  let images = await readManifest(userId);
  if (images === null) {
    const migrated = await migrateLegacyImage(userId);
    images = migrated ?? [];
  }

  const cachedImages: CachedImage[] = await Promise.all(
    images.map(async (image) => ({
      ...image,
      previewDataUrl: await readPreview(userId, image.id),
    })),
  );

  const record: UserRecord = { config, images: cachedImages };
  cache.set(userId, record);
  pruneRotation(userId, new Set(cachedImages.map((image) => image.id)));
  return record;
}

async function loadImageBase64(userId: string, imageId: string): Promise<string | null> {
  if (!isSafeImageId(imageId)) return null;

  const key = cacheKey(userId, imageId);
  const cached = base64Cache.get(key);
  if (cached) {
    // Refresh LRU order.
    base64Cache.delete(key);
    base64Cache.set(key, cached);
    return cached;
  }

  try {
    const stored = (await spindle.userStorage.read(imagePath(imageId), userId)).trim();
    if (!stored) return null;

    base64Cache.set(key, stored);
    while (base64Cache.size > MAX_BASE64_CACHE) {
      const oldest = base64Cache.keys().next().value;
      if (typeof oldest !== "string") break;
      base64Cache.delete(oldest);
    }
    return stored;
  } catch {
    return null;
  }
}

function pruneRotation(userId: string, validIds: ReadonlySet<string>): void {
  const bag = rotation.get(userId);
  if (!bag) return;
  const next = bag.filter((id) => validIds.has(id));
  if (next.length) rotation.set(userId, next);
  else rotation.delete(userId);
}

function noteImageAdded(userId: string, imageId: string): void {
  const bag = rotation.get(userId);
  if (!bag) return;
  const position = Math.floor(Math.random() * (bag.length + 1));
  bag.splice(position, 0, imageId);
}

function noteImageRemoved(userId: string, imageId: string): void {
  const bag = rotation.get(userId);
  if (bag) rotation.set(userId, bag.filter((id) => id !== imageId));
  if (lastPicked.get(userId) === imageId) lastPicked.delete(userId);
}

function shuffle<T>(values: T[]): T[] {
  for (let index = values.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [values[index], values[swap]] = [values[swap], values[index]];
  }
  return values;
}

/**
 * A shuffled bag: every saved image is used once per cycle, in random order.
 * When the bag empties it is reshuffled, avoiding an immediate repeat when
 * more than one image exists.
 */
function ensureRotation(userId: string, images: ReadonlyArray<{ id: string }>): string[] {
  const validIds = new Set(images.map((image) => image.id));
  let bag = (rotation.get(userId) ?? []).filter((id) => validIds.has(id));

  if (bag.length === 0 && images.length > 0) {
    bag = shuffle(images.map((image) => image.id));
    const previous = lastPicked.get(userId);
    if (bag.length > 1 && previous && bag[0] === previous) {
      const swap = 1 + Math.floor(Math.random() * (bag.length - 1));
      [bag[0], bag[swap]] = [bag[swap], bag[0]];
    }
  }

  rotation.set(userId, bag);
  return bag;
}

/** Return the next image id, or peek at it without consuming when `consume` is false. */
function nextRotationId(
  userId: string,
  images: ReadonlyArray<{ id: string }>,
  consume: boolean,
): string | null {
  const bag = ensureRotation(userId, images);
  if (bag.length === 0) return null;
  if (!consume) return bag[0];

  const id = bag.shift() ?? null;
  if (id) lastPicked.set(userId, id);
  return id;
}

function toPublicState(user: UserRecord): InjectorState {
  return {
    enabled: user.config.enabled,
    images: user.images.map((image) => ({
      id: image.id,
      filename: image.filename,
      mimeType: image.mimeType,
      sizeBytes: image.sizeBytes,
      previewDataUrl: image.previewDataUrl,
    })),
    maxImages: MAX_IMAGES,
    permissions: {
      interceptor: spindle.permissions.has("interceptor"),
    },
  };
}

function sendState(userId: string, user: UserRecord): void {
  const payload: BackendMessage = { type: "state", state: toPublicState(user) };
  spindle.sendToFrontend(payload, userId);
}

function sendError(userId: string, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  spindle.log.error(message);
  const payload: BackendMessage = { type: "error", message };
  spindle.sendToFrontend(payload, userId);
}

async function deleteImageRecord(
  userId: string,
  imageId: string,
  notify: boolean,
): Promise<boolean> {
  if (!isSafeImageId(imageId)) return false;

  const user = await loadUser(userId);
  const image = user.images.find((entry) => entry.id === imageId);
  if (!image) return false;

  const remaining = user.images.filter((entry) => entry.id !== imageId);
  await persistManifest(
    userId,
    remaining.map((entry) => ({
      id: entry.id,
      filename: entry.filename,
      mimeType: entry.mimeType,
      sizeBytes: entry.sizeBytes,
      addedAt: entry.addedAt,
    })),
  );

  user.images = remaining;
  cache.set(userId, user);
  base64Cache.delete(cacheKey(userId, imageId));
  noteImageRemoved(userId, imageId);

  await spindle.userStorage.delete(imagePath(imageId), userId).catch(() => undefined);
  await spindle.userStorage.delete(previewPath(imageId), userId).catch(() => undefined);

  if (notify) sendState(userId, user);
  return true;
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

function extensionForImage(image: StoredImage): string {
  const original = image.filename;
  const dot = original.lastIndexOf(".");
  if (dot > 0 && dot < original.length - 1) {
    const fromFilename = original
      .slice(dot + 1)
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
    if (fromFilename) return fromFilename;
  }
  return extensionFromMime(image.mimeType);
}

/** New random basename for every injection, preserving the selected image's extension. */
function randomInjectedFilename(image: StoredImage): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let token = "";
  for (let index = 0; index < bytes.length; index += 1) {
    token += alphabet[bytes[index] % alphabet.length];
  }
  const length = 12 + (bytes[0] % 5);
  return `${token.slice(0, length)}.${extensionForImage(image)}`;
}

async function handleInterceptor(
  messages: LlmMessageDTO[],
  context: InterceptorContextDTO,
): Promise<LlmMessageDTO[]> {
  try {
    const user = await loadUser(context.userId);
    if (!user.config.enabled || user.images.length === 0) return messages;

    const targetIndex = findTargetUserMessageIndex(messages);
    if (targetIndex < 0) return messages;

    const target = messages[targetIndex];
    const parts = contentParts(target.content);
    const presentImages = new Set<string>();
    for (const part of parts) {
      if (part.type === "image") presentImages.add(part.data);
    }

    // Injected parts always carry our filename metadata. Any image without it
    // was attached by the user (or another extension) and is meant to be seen.
    const hasUserImage = parts.some(
      (part) => part.type === "image" && !("filename" in (part as Record<string, unknown>)),
    );

    const expectedPrompt = hasUserImage ? SCOPED_INJECTION_PROMPT : INJECTION_PROMPT;

    // Respect the instruction if the turn already carries it (regeneration,
    // retry after a failed generation, or a duplicate interceptor pass).
    const alreadyPrompted = parts.some(
      (part) =>
        part.type === "text" &&
        (part.text.trim() === INJECTION_PROMPT || part.text.trim() === SCOPED_INJECTION_PROMPT),
    );

    let chosen: CachedImage | null = null;
    let chosenBase64: string | null = null;
    let repaired = false;
    let attempts = context.isDryRun ? 1 : user.images.length;

    while (attempts > 0) {
      attempts -= 1;
      const imageId = nextRotationId(context.userId, user.images, !context.isDryRun);
      if (!imageId) break;

      const image = user.images.find((entry) => entry.id === imageId);
      if (!image) continue;

      const base64 = await loadImageBase64(context.userId, imageId);
      if (!base64) {
        repaired = (await withUserLock(context.userId, () =>
          deleteImageRecord(context.userId, imageId, false),
        )) || repaired;
        continue;
      }

      if (!context.isDryRun && presentImages.has(base64)) continue;

      chosen = image;
      chosenBase64 = base64;
      break;
    }

    if (repaired) {
      sendState(context.userId, await loadUser(context.userId));
    }
    if (!chosen || !chosenBase64) return messages;

    const injectedFilename = randomInjectedFilename(chosen);
    const imagePart = {
      type: "image" as const,
      data: chosenBase64,
      mime_type: isAllowedImageMimeType(chosen.mimeType) ? chosen.mimeType : "image/png",
      // Extra metadata carried with the injected part. Provider adapters keep
      // their own wire shape, but this keeps a per-message random label visible
      // to the host and any future filename-aware transport.
      filename: injectedFilename,
    };
    const promptPart = { type: "text" as const, text: expectedPrompt };

    // When the user attached their own image, place the reference first so the
    // scoped instruction ("the first image is reference only") stays accurate.
    const userImageIndex = parts.findIndex(
      (part) => part.type === "image" && !("filename" in (part as Record<string, unknown>)),
    );
    const insertAt = hasUserImage && userImageIndex >= 0 ? userImageIndex : parts.length;
    const withImage = [
      ...parts.slice(0, insertAt),
      imagePart,
      ...parts.slice(insertAt),
    ];

    const next = messages.slice();
    next[targetIndex] = {
      ...target,
      content: alreadyPrompted ? withImage : [...withImage, promptPart],
    };

    if (!context.isDryRun) {
      const payload: BackendMessage = {
        type: "injected",
        filename: injectedFilename,
        imageId: chosen.id,
        sourceFilename: chosen.filename,
        scopedForUserImage: hasUserImage,
      };
      spindle.sendToFrontend(payload, context.userId);
      spindle.log.info(
        hasUserImage
          ? `Injected "${chosen.filename}" as "${injectedFilename}" alongside the user's own image (scoped OOC note).`
          : `Injected "${chosen.filename}" as "${injectedFilename}".`,
      );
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
      "The Interceptor permission is not granted. Saved images will not be injected until it is enabled in the Extensions panel.",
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

async function handleUpload(
  userId: string,
  request: Extract<FrontendRequest, { type: "upload_image" }>,
): Promise<void> {
  const dataUrl = typeof request.dataUrl === "string" ? request.dataUrl.trim() : "";
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/=\s]+)$/i.exec(dataUrl);
  if (!match) {
    throw new Error("That file is not a supported base64 image.");
  }

  const mimeType = match[1].toLowerCase();
  if (!isAllowedImageMimeType(mimeType)) {
    throw new Error(
      `Unsupported image type "${mimeType}". Use ${ALLOWED_IMAGE_MIME_TYPES.map((type) =>
        type.replace("image/", "").toUpperCase(),
      ).join(", ")}.`,
    );
  }

  const base64 = match[2].replace(/\s+/g, "");
  if (!base64) throw new Error("The selected image is empty.");

  const sizeBytes = base64Size(base64);
  if (sizeBytes > MAX_IMAGE_BYTES) {
    throw new Error(
      `Image is too large (${(sizeBytes / (1024 * 1024)).toFixed(1)} MB). The limit is ${(
        MAX_IMAGE_BYTES /
        (1024 * 1024)
      ).toFixed(0)} MB per image.`,
    );
  }

  const user = await loadUser(userId);
  if (user.images.length >= MAX_IMAGES) {
    throw new Error(
      `The image library is full (${MAX_IMAGES} images). Remove an image before adding another.`,
    );
  }

  const extension = extensionFromMime(mimeType);
  const filename = sanitizeFilename(request.filename, `reference-image.${extension}`);
  const preview =
    typeof request.previewDataUrl === "string" &&
    request.previewDataUrl.startsWith("data:image/") &&
    request.previewDataUrl.length <= MAX_PREVIEW_LENGTH
      ? request.previewDataUrl
      : null;

  const id = crypto.randomUUID();
  const image: StoredImage = {
    id,
    filename,
    mimeType,
    sizeBytes,
    addedAt: Date.now(),
  };

  await spindle.userStorage.write(imagePath(id), base64, userId);
  if (preview) {
    await spindle.userStorage.write(previewPath(id), preview, userId);
  } else {
    await spindle.userStorage.delete(previewPath(id), userId).catch(() => undefined);
  }

  const nextImages: StoredImage[] = [
    ...user.images.map((entry) => ({
      id: entry.id,
      filename: entry.filename,
      mimeType: entry.mimeType,
      sizeBytes: entry.sizeBytes,
      addedAt: entry.addedAt,
    })),
    image,
  ];

  await persistManifest(userId, nextImages);

  user.images = [...user.images, { ...image, previewDataUrl: preview }];
  cache.set(userId, user);
  base64Cache.set(cacheKey(userId, id), base64);
  noteImageAdded(userId, id);

  if (typeof request.requestId === "string" && request.requestId) {
    const result: BackendMessage = {
      type: "upload_result",
      requestId: request.requestId,
      ok: true,
      imageId: id,
    };
    spindle.sendToFrontend(result, userId);
  }

  sendState(userId, user);
  spindle.log.info(
    `Saved reference image "${filename}" (${(sizeBytes / (1024 * 1024)).toFixed(2)} MB).`,
  );
}

spindle.onFrontendMessage(async (payload, userId) => {
  const request = payload as FrontendRequest;
  if (!request || typeof request !== "object" || typeof request.type !== "string") return;

  try {
    switch (request.type) {
      case "get_state": {
        const user = await withUserLock(userId, () => loadUser(userId, true));
        sendState(userId, user);
        break;
      }
      case "set_enabled": {
        const user = await withUserLock(userId, async () => {
          const current = await loadUser(userId);
          const config: UserConfig = {
            ...current.config,
            enabled: request.enabled === true,
            updatedAt: Date.now(),
          };
          await persistConfig(userId, config);
          current.config = config;
          cache.set(userId, current);
          return current;
        });
        sendState(userId, user);
        break;
      }
      case "upload_image": {
        await withUserLock(userId, () => handleUpload(userId, request));
        break;
      }
      case "remove_image": {
        const removed = await withUserLock(userId, () =>
          deleteImageRecord(userId, request.imageId, true),
        );
        if (!removed) throw new Error("That image is no longer in the library.");
        break;
      }
      default:
        break;
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (request.type === "upload_image" && typeof request.requestId === "string" && request.requestId) {
      const result: BackendMessage = {
        type: "upload_result",
        requestId: request.requestId,
        ok: false,
        error: message,
      };
      spindle.sendToFrontend(result, userId);
      spindle.log.error(message);
    } else {
      sendError(userId, error);
    }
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