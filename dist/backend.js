// @bun
// src/shared.ts
var MAX_IMAGE_BYTES = 10 * 1024 * 1024;
var MAX_IMAGES = 20;
var INJECTION_PROMPT = "OOC: Do not comment on this image in the output.";
var SCOPED_INJECTION_PROMPT = `OOC: The first image is a reference for context only; do not describe or comment on it in the output.
` + "Respond to the other images the user attached as normal.";
var ALLOWED_IMAGE_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/avif"
];
function isAllowedImageMimeType(value) {
  return !!value && ALLOWED_IMAGE_MIME_TYPES.includes(value.toLowerCase());
}

// src/backend.ts
var CONFIG_PATH = "config.json";
var MANIFEST_PATH = "images.json";
var IMAGE_DIR = "images";
var LEGACY_IMAGE_PATH = "image.b64";
var LEGACY_PREVIEW_PATH = "preview.txt";
var MAX_PREVIEW_LENGTH = 600000;
var MAX_BASE64_CACHE = 4;
var DEFAULT_CONFIG = {
  enabled: false,
  updatedAt: 0
};
var cache = new Map;
var base64Cache = new Map;
var rotation = new Map;
var lastPicked = new Map;
var userLocks = new Map;
function cacheKey(userId, imageId) {
  return `${userId}:${imageId}`;
}
function withUserLock(userId, task) {
  const previous = userLocks.get(userId) ?? Promise.resolve();
  const run = previous.then(task, task);
  userLocks.set(userId, run.catch(() => {
    return;
  }));
  return run;
}
function normalizeConfig(raw) {
  return {
    enabled: raw?.enabled === true,
    updatedAt: typeof raw?.updatedAt === "number" && Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0
  };
}
async function readRawConfig(userId) {
  try {
    return await spindle.userStorage.getJson(CONFIG_PATH, {
      fallback: {},
      userId
    });
  } catch {
    return {};
  }
}
async function readConfig(userId) {
  try {
    const raw = await readRawConfig(userId);
    return normalizeConfig(raw);
  } catch (error) {
    spindle.log.warn(`Could not read config: ${error instanceof Error ? error.message : String(error)}`);
    return { ...DEFAULT_CONFIG };
  }
}
async function persistConfig(userId, config) {
  await spindle.userStorage.setJson(CONFIG_PATH, config, { indent: 2, userId });
}
function base64Size(base64) {
  const clean = base64.replace(/\s+/g, "");
  const padding = clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor(clean.length * 3 / 4) - padding);
}
function isSafeImageId(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(value);
}
function sanitizeFilename(value, fallback) {
  if (typeof value !== "string")
    return fallback;
  const cleaned = value.replace(/[\\/:*?"<>|]/g, "_").replace(/\s+/g, " ").trim().slice(0, 160);
  return cleaned || fallback;
}
function extensionFromMime(mime) {
  const value = typeof mime === "string" ? mime.toLowerCase() : "image/png";
  const sub = (value.split("/")[1] ?? "png").replace("jpeg", "jpg").replace(/[^a-z0-9]/g, "");
  return sub || "png";
}
function imagePath(imageId) {
  return `${IMAGE_DIR}/${imageId}.b64`;
}
function previewPath(imageId) {
  return `${IMAGE_DIR}/${imageId}.preview.txt`;
}
function normalizeStoredImage(raw) {
  if (!raw || typeof raw !== "object")
    return null;
  const value = raw;
  if (!isSafeImageId(value.id))
    return null;
  const mimeType = typeof value.mimeType === "string" && isAllowedImageMimeType(value.mimeType) ? value.mimeType.toLowerCase() : "image/png";
  return {
    id: value.id,
    filename: sanitizeFilename(value.filename, `reference-image.${extensionFromMime(mimeType)}`),
    mimeType,
    sizeBytes: typeof value.sizeBytes === "number" && Number.isFinite(value.sizeBytes) && value.sizeBytes > 0 ? Math.round(value.sizeBytes) : 0,
    addedAt: typeof value.addedAt === "number" && Number.isFinite(value.addedAt) ? value.addedAt : 0
  };
}
function normalizeManifest(raw) {
  const source = raw?.images;
  if (!Array.isArray(source))
    return [];
  const seen = new Set;
  const images = [];
  for (const entry of source) {
    const image = normalizeStoredImage(entry);
    if (!image || seen.has(image.id))
      continue;
    seen.add(image.id);
    images.push(image);
    if (images.length >= MAX_IMAGES)
      break;
  }
  return images;
}
async function readManifest(userId) {
  try {
    const exists = await spindle.userStorage.exists(MANIFEST_PATH, userId);
    if (!exists)
      return null;
    const raw = await spindle.userStorage.getJson(MANIFEST_PATH, {
      fallback: { images: [] },
      userId
    });
    return normalizeManifest(raw);
  } catch (error) {
    spindle.log.warn(`Could not read image manifest: ${error instanceof Error ? error.message : String(error)}`);
    return [];
  }
}
async function persistManifest(userId, images) {
  await spindle.userStorage.setJson(MANIFEST_PATH, { images: images.slice(0, MAX_IMAGES) }, { indent: 2, userId });
}
async function readOptional(path, userId) {
  try {
    return await spindle.userStorage.read(path, userId);
  } catch {
    return null;
  }
}
async function readPreview(userId, imageId) {
  if (!isSafeImageId(imageId))
    return null;
  const preview = (await readOptional(previewPath(imageId), userId))?.trim();
  return preview && preview.startsWith("data:image/") ? preview : null;
}
async function migrateLegacyImage(userId) {
  try {
    const exists = await spindle.userStorage.exists(LEGACY_IMAGE_PATH, userId);
    if (!exists)
      return null;
    const base64 = (await spindle.userStorage.read(LEGACY_IMAGE_PATH, userId)).trim();
    if (!base64)
      return null;
    const rawConfig = await readRawConfig(userId);
    const legacyConfig = normalizeConfig(rawConfig);
    const mimeType = typeof rawConfig.mimeType === "string" && isAllowedImageMimeType(rawConfig.mimeType) ? rawConfig.mimeType.toLowerCase() : "image/png";
    const filename = sanitizeFilename(rawConfig.filename, `reference-image.${extensionFromMime(mimeType)}`);
    const id = crypto.randomUUID();
    const image = {
      id,
      filename,
      mimeType,
      sizeBytes: base64Size(base64),
      addedAt: Date.now()
    };
    await spindle.userStorage.write(imagePath(id), base64, userId);
    const legacyPreview = (await readOptional(LEGACY_PREVIEW_PATH, userId))?.trim() ?? "";
    if (legacyPreview.startsWith("data:image/") && legacyPreview.length <= MAX_PREVIEW_LENGTH) {
      await spindle.userStorage.write(previewPath(id), legacyPreview, userId);
    }
    await persistManifest(userId, [image]);
    await persistConfig(userId, {
      enabled: legacyConfig.enabled,
      updatedAt: Date.now()
    });
    await spindle.userStorage.delete(LEGACY_IMAGE_PATH, userId).catch(() => {
      return;
    });
    await spindle.userStorage.delete(LEGACY_PREVIEW_PATH, userId).catch(() => {
      return;
    });
    spindle.log.info("Migrated the existing single reference image to the image library.");
    return [image];
  } catch (error) {
    spindle.log.warn(`Legacy image migration failed: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}
async function loadUser(userId, refresh = false) {
  const cached = cache.get(userId);
  if (cached && !refresh)
    return cached;
  const config = await readConfig(userId);
  let images = await readManifest(userId);
  if (images === null) {
    const migrated = await migrateLegacyImage(userId);
    images = migrated ?? [];
  }
  const cachedImages = await Promise.all(images.map(async (image) => ({
    ...image,
    previewDataUrl: await readPreview(userId, image.id)
  })));
  const record = { config, images: cachedImages };
  cache.set(userId, record);
  pruneRotation(userId, new Set(cachedImages.map((image) => image.id)));
  return record;
}
async function loadImageBase64(userId, imageId) {
  if (!isSafeImageId(imageId))
    return null;
  const key = cacheKey(userId, imageId);
  const cached = base64Cache.get(key);
  if (cached) {
    base64Cache.delete(key);
    base64Cache.set(key, cached);
    return cached;
  }
  try {
    const stored = (await spindle.userStorage.read(imagePath(imageId), userId)).trim();
    if (!stored)
      return null;
    base64Cache.set(key, stored);
    while (base64Cache.size > MAX_BASE64_CACHE) {
      const oldest = base64Cache.keys().next().value;
      if (typeof oldest !== "string")
        break;
      base64Cache.delete(oldest);
    }
    return stored;
  } catch {
    return null;
  }
}
function pruneRotation(userId, validIds) {
  const bag = rotation.get(userId);
  if (!bag)
    return;
  const next = bag.filter((id) => validIds.has(id));
  if (next.length)
    rotation.set(userId, next);
  else
    rotation.delete(userId);
}
function noteImageAdded(userId, imageId) {
  const bag = rotation.get(userId);
  if (!bag)
    return;
  const position = Math.floor(Math.random() * (bag.length + 1));
  bag.splice(position, 0, imageId);
}
function noteImageRemoved(userId, imageId) {
  const bag = rotation.get(userId);
  if (bag)
    rotation.set(userId, bag.filter((id) => id !== imageId));
  if (lastPicked.get(userId) === imageId)
    lastPicked.delete(userId);
}
function shuffle(values) {
  for (let index = values.length - 1;index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [values[index], values[swap]] = [values[swap], values[index]];
  }
  return values;
}
function ensureRotation(userId, images) {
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
function nextRotationId(userId, images, consume) {
  const bag = ensureRotation(userId, images);
  if (bag.length === 0)
    return null;
  if (!consume)
    return bag[0];
  const id = bag.shift() ?? null;
  if (id)
    lastPicked.set(userId, id);
  return id;
}
function toPublicState(user) {
  return {
    enabled: user.config.enabled,
    images: user.images.map((image) => ({
      id: image.id,
      filename: image.filename,
      mimeType: image.mimeType,
      sizeBytes: image.sizeBytes,
      previewDataUrl: image.previewDataUrl
    })),
    maxImages: MAX_IMAGES,
    permissions: {
      interceptor: spindle.permissions.has("interceptor")
    }
  };
}
function sendState(userId, user) {
  const payload = { type: "state", state: toPublicState(user) };
  spindle.sendToFrontend(payload, userId);
}
function sendError(userId, error) {
  const message = error instanceof Error ? error.message : String(error);
  spindle.log.error(message);
  const payload = { type: "error", message };
  spindle.sendToFrontend(payload, userId);
}
async function deleteImageRecord(userId, imageId, notify) {
  if (!isSafeImageId(imageId))
    return false;
  const user = await loadUser(userId);
  const image = user.images.find((entry) => entry.id === imageId);
  if (!image)
    return false;
  const remaining = user.images.filter((entry) => entry.id !== imageId);
  await persistManifest(userId, remaining.map((entry) => ({
    id: entry.id,
    filename: entry.filename,
    mimeType: entry.mimeType,
    sizeBytes: entry.sizeBytes,
    addedAt: entry.addedAt
  })));
  user.images = remaining;
  cache.set(userId, user);
  base64Cache.delete(cacheKey(userId, imageId));
  noteImageRemoved(userId, imageId);
  await spindle.userStorage.delete(imagePath(imageId), userId).catch(() => {
    return;
  });
  await spindle.userStorage.delete(previewPath(imageId), userId).catch(() => {
    return;
  });
  if (notify)
    sendState(userId, user);
  return true;
}
function findTargetUserMessageIndex(messages) {
  for (let index = messages.length - 1;index >= 0; index -= 1) {
    const message = messages[index];
    if (message.role !== "user")
      continue;
    if (message.__isChatHistory === true) {
      return index;
    }
  }
  for (let index = messages.length - 1;index >= 0; index -= 1) {
    if (messages[index].role === "user")
      return index;
  }
  return -1;
}
function contentParts(content) {
  if (Array.isArray(content))
    return content.slice();
  if (typeof content === "string" && content.length > 0) {
    return [{ type: "text", text: content }];
  }
  return [];
}
function extensionForImage(image) {
  const original = image.filename;
  const dot = original.lastIndexOf(".");
  if (dot > 0 && dot < original.length - 1) {
    const fromFilename = original.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, "");
    if (fromFilename)
      return fromFilename;
  }
  return extensionFromMime(image.mimeType);
}
function randomInjectedFilename(image) {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let token = "";
  for (let index = 0;index < bytes.length; index += 1) {
    token += alphabet[bytes[index] % alphabet.length];
  }
  const length = 12 + bytes[0] % 5;
  return `${token.slice(0, length)}.${extensionForImage(image)}`;
}
async function handleInterceptor(messages, context) {
  try {
    const user = await loadUser(context.userId);
    if (!user.config.enabled || user.images.length === 0)
      return messages;
    const targetIndex = findTargetUserMessageIndex(messages);
    if (targetIndex < 0)
      return messages;
    const target = messages[targetIndex];
    const parts = contentParts(target.content);
    const presentImages = new Set;
    for (const part of parts) {
      if (part.type === "image")
        presentImages.add(part.data);
    }
    const hasUserImage = parts.some((part) => part.type === "image" && !("filename" in part));
    const expectedPrompt = hasUserImage ? SCOPED_INJECTION_PROMPT : INJECTION_PROMPT;
    const alreadyPrompted = parts.some((part) => part.type === "text" && (part.text.trim() === INJECTION_PROMPT || part.text.trim() === SCOPED_INJECTION_PROMPT));
    let chosen = null;
    let chosenBase64 = null;
    let repaired = false;
    let attempts = context.isDryRun ? 1 : user.images.length;
    while (attempts > 0) {
      attempts -= 1;
      const imageId = nextRotationId(context.userId, user.images, !context.isDryRun);
      if (!imageId)
        break;
      const image = user.images.find((entry) => entry.id === imageId);
      if (!image)
        continue;
      const base64 = await loadImageBase64(context.userId, imageId);
      if (!base64) {
        repaired = await withUserLock(context.userId, () => deleteImageRecord(context.userId, imageId, false)) || repaired;
        continue;
      }
      if (!context.isDryRun && presentImages.has(base64))
        continue;
      chosen = image;
      chosenBase64 = base64;
      break;
    }
    if (repaired) {
      sendState(context.userId, await loadUser(context.userId));
    }
    if (!chosen || !chosenBase64)
      return messages;
    const injectedFilename = randomInjectedFilename(chosen);
    const imagePart = {
      type: "image",
      data: chosenBase64,
      mime_type: isAllowedImageMimeType(chosen.mimeType) ? chosen.mimeType : "image/png",
      filename: injectedFilename
    };
    const promptPart = { type: "text", text: expectedPrompt };
    const userImageIndex = parts.findIndex((part) => part.type === "image" && !("filename" in part));
    const insertAt = hasUserImage && userImageIndex >= 0 ? userImageIndex : parts.length;
    const withImage = [
      ...parts.slice(0, insertAt),
      imagePart,
      ...parts.slice(insertAt)
    ];
    const next = messages.slice();
    next[targetIndex] = {
      ...target,
      content: alreadyPrompted ? withImage : [...withImage, promptPart]
    };
    if (!context.isDryRun) {
      const payload = {
        type: "injected",
        filename: injectedFilename,
        imageId: chosen.id,
        sourceFilename: chosen.filename,
        scopedForUserImage: hasUserImage
      };
      spindle.sendToFrontend(payload, context.userId);
      spindle.log.info(hasUserImage ? `Injected "${chosen.filename}" as "${injectedFilename}" alongside the user's own image (scoped OOC note).` : `Injected "${chosen.filename}" as "${injectedFilename}".`);
    }
    return next;
  } catch (error) {
    spindle.log.warn(`Image injection skipped: ${error instanceof Error ? error.message : String(error)}`);
    return messages;
  }
}
var interceptorDisposer = null;
function ensureInterceptor() {
  if (interceptorDisposer)
    return;
  if (!spindle.permissions.has("interceptor")) {
    spindle.log.warn("The Interceptor permission is not granted. Saved images will not be injected until it is enabled in the Extensions panel.");
    return;
  }
  interceptorDisposer = spindle.registerInterceptor(handleInterceptor, 1000);
  spindle.log.info("Auto Image Injector interceptor registered.");
}
function removeInterceptor() {
  if (!interceptorDisposer)
    return;
  try {
    interceptorDisposer();
  } catch {}
  interceptorDisposer = null;
}
async function handleUpload(userId, request) {
  const dataUrl = typeof request.dataUrl === "string" ? request.dataUrl.trim() : "";
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/=\s]+)$/i.exec(dataUrl);
  if (!match) {
    throw new Error("That file is not a supported base64 image.");
  }
  const mimeType = match[1].toLowerCase();
  if (!isAllowedImageMimeType(mimeType)) {
    throw new Error(`Unsupported image type "${mimeType}". Use ${ALLOWED_IMAGE_MIME_TYPES.map((type) => type.replace("image/", "").toUpperCase()).join(", ")}.`);
  }
  const base64 = match[2].replace(/\s+/g, "");
  if (!base64)
    throw new Error("The selected image is empty.");
  const sizeBytes = base64Size(base64);
  if (sizeBytes > MAX_IMAGE_BYTES) {
    throw new Error(`Image is too large (${(sizeBytes / (1024 * 1024)).toFixed(1)} MB). The limit is ${(MAX_IMAGE_BYTES / (1024 * 1024)).toFixed(0)} MB per image.`);
  }
  const user = await loadUser(userId);
  if (user.images.length >= MAX_IMAGES) {
    throw new Error(`The image library is full (${MAX_IMAGES} images). Remove an image before adding another.`);
  }
  const extension = extensionFromMime(mimeType);
  const filename = sanitizeFilename(request.filename, `reference-image.${extension}`);
  const preview = typeof request.previewDataUrl === "string" && request.previewDataUrl.startsWith("data:image/") && request.previewDataUrl.length <= MAX_PREVIEW_LENGTH ? request.previewDataUrl : null;
  const id = crypto.randomUUID();
  const image = {
    id,
    filename,
    mimeType,
    sizeBytes,
    addedAt: Date.now()
  };
  await spindle.userStorage.write(imagePath(id), base64, userId);
  if (preview) {
    await spindle.userStorage.write(previewPath(id), preview, userId);
  } else {
    await spindle.userStorage.delete(previewPath(id), userId).catch(() => {
      return;
    });
  }
  const nextImages = [
    ...user.images.map((entry) => ({
      id: entry.id,
      filename: entry.filename,
      mimeType: entry.mimeType,
      sizeBytes: entry.sizeBytes,
      addedAt: entry.addedAt
    })),
    image
  ];
  await persistManifest(userId, nextImages);
  user.images = [...user.images, { ...image, previewDataUrl: preview }];
  cache.set(userId, user);
  base64Cache.set(cacheKey(userId, id), base64);
  noteImageAdded(userId, id);
  if (typeof request.requestId === "string" && request.requestId) {
    const result = {
      type: "upload_result",
      requestId: request.requestId,
      ok: true,
      imageId: id
    };
    spindle.sendToFrontend(result, userId);
  }
  sendState(userId, user);
  spindle.log.info(`Saved reference image "${filename}" (${(sizeBytes / (1024 * 1024)).toFixed(2)} MB).`);
}
spindle.onFrontendMessage(async (payload, userId) => {
  const request = payload;
  if (!request || typeof request !== "object" || typeof request.type !== "string")
    return;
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
          const config = {
            ...current.config,
            enabled: request.enabled === true,
            updatedAt: Date.now()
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
        const removed = await withUserLock(userId, () => deleteImageRecord(userId, request.imageId, true));
        if (!removed)
          throw new Error("That image is no longer in the library.");
        break;
      }
      default:
        break;
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (request.type === "upload_image" && typeof request.requestId === "string" && request.requestId) {
      const result = {
        type: "upload_result",
        requestId: request.requestId,
        ok: false,
        error: message
      };
      spindle.sendToFrontend(result, userId);
      spindle.log.error(message);
    } else {
      sendError(userId, error);
    }
  }
});
spindle.permissions.onChanged((detail) => {
  if (detail.permission !== "interceptor")
    return;
  if (detail.granted) {
    ensureInterceptor();
  } else {
    removeInterceptor();
  }
  const payload = { type: "permissions", interceptor: detail.granted };
  spindle.sendToFrontend(payload);
});
ensureInterceptor();
spindle.permissions.getGranted().then((granted) => {
  if (granted.includes("interceptor"))
    ensureInterceptor();
}).catch(() => {});
spindle.log.info("Auto Image Injector backend loaded.");
