// @bun
// src/shared.ts
var MAX_IMAGE_BYTES = 10 * 1024 * 1024;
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
var IMAGE_PATH = "image.b64";
var PREVIEW_PATH = "preview.txt";
var MAX_PREVIEW_LENGTH = 600000;
var DEFAULT_CONFIG = {
  enabled: false,
  hasImage: false,
  filename: null,
  mimeType: null,
  sizeBytes: 0,
  updatedAt: 0
};
var cache = new Map;
function normalizeConfig(raw) {
  return {
    enabled: raw?.enabled === true,
    hasImage: raw?.hasImage === true,
    filename: typeof raw?.filename === "string" && raw.filename ? raw.filename : null,
    mimeType: typeof raw?.mimeType === "string" && raw.mimeType ? raw.mimeType : null,
    sizeBytes: typeof raw?.sizeBytes === "number" && Number.isFinite(raw.sizeBytes) && raw.sizeBytes > 0 ? Math.round(raw.sizeBytes) : 0,
    updatedAt: typeof raw?.updatedAt === "number" && Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0
  };
}
async function readConfig(userId) {
  try {
    const raw = await spindle.userStorage.getJson(CONFIG_PATH, {
      fallback: {},
      userId
    });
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
function sanitizeFilename(value, fallback) {
  if (typeof value !== "string")
    return fallback;
  const cleaned = value.replace(/[\\/:*?"<>|]/g, "_").replace(/\s+/g, " ").trim().slice(0, 160);
  return cleaned || fallback;
}
function publicState(user) {
  return {
    enabled: user.config.enabled,
    hasImage: user.config.hasImage,
    filename: user.config.filename,
    mimeType: user.config.mimeType,
    sizeBytes: user.config.sizeBytes,
    previewDataUrl: user.previewDataUrl,
    permissions: {
      interceptor: spindle.permissions.has("interceptor")
    }
  };
}
function sendState(userId, user) {
  const payload = { type: "state", state: publicState(user) };
  spindle.sendToFrontend(payload, userId);
}
function sendError(userId, error) {
  const message = error instanceof Error ? error.message : String(error);
  spindle.log.error(message);
  const payload = { type: "error", message };
  spindle.sendToFrontend(payload, userId);
}
async function loadUser(userId, refresh = false) {
  const cached = cache.get(userId);
  if (cached && !refresh)
    return cached;
  let config = await readConfig(userId);
  let base64 = null;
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
        sizeBytes: 0
      };
      persistConfig(userId, config).catch((error) => {
        spindle.log.warn(`Could not repair missing image config: ${String(error)}`);
      });
    }
  }
  let previewDataUrl = null;
  if (config.hasImage) {
    try {
      const preview = (await spindle.userStorage.read(PREVIEW_PATH, userId)).trim();
      if (preview.startsWith("data:image/"))
        previewDataUrl = preview;
    } catch {
      previewDataUrl = null;
    }
  }
  const record = { config, base64, previewDataUrl };
  cache.set(userId, record);
  return record;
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
function imageExtension(user) {
  const original = user.config.filename ?? "";
  const dot = original.lastIndexOf(".");
  if (dot > 0 && dot < original.length - 1) {
    const fromFilename = original.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, "");
    if (fromFilename)
      return fromFilename;
  }
  const mime = (user.config.mimeType ?? "image/png").toLowerCase();
  const fromMime = (mime.split("/")[1] ?? "png").replace("jpeg", "jpg").replace(/[^a-z0-9]/g, "");
  return fromMime || "png";
}
function randomInjectedFilename(user) {
  const id = crypto.randomUUID().replace(/-/g, "").slice(0, 10);
  return `reference-${id}.${imageExtension(user)}`;
}
async function handleInterceptor(messages, context) {
  try {
    const user = await loadUser(context.userId);
    if (!user.config.enabled || !user.base64)
      return messages;
    const targetIndex = findTargetUserMessageIndex(messages);
    if (targetIndex < 0)
      return messages;
    const target = messages[targetIndex];
    const parts = contentParts(target.content);
    const alreadyInjected = parts.some((part) => part.type === "image" && part.data === user.base64);
    if (alreadyInjected)
      return messages;
    const injectedFilename = randomInjectedFilename(user);
    const imagePart = {
      type: "image",
      data: user.base64,
      mime_type: isAllowedImageMimeType(user.config.mimeType) ? user.config.mimeType : "image/png",
      filename: injectedFilename
    };
    const next = messages.slice();
    next[targetIndex] = { ...target, content: [...parts, imagePart] };
    if (!context.isDryRun) {
      const payload = { type: "injected", filename: injectedFilename };
      spindle.sendToFrontend(payload, context.userId);
      spindle.log.info(`Injected reference image as "${injectedFilename}".`);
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
    spindle.log.warn("The Interceptor permission is not granted. The saved image will not be injected until it is enabled in the Extensions panel.");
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
    throw new Error(`Image is too large (${(sizeBytes / (1024 * 1024)).toFixed(1)} MB). The limit is ${(MAX_IMAGE_BYTES / (1024 * 1024)).toFixed(0)} MB.`);
  }
  const extension = mimeType.split("/")[1]?.replace("jpeg", "jpg") || "png";
  const filename = sanitizeFilename(request.filename, `reference-image.${extension}`);
  const preview = typeof request.previewDataUrl === "string" && request.previewDataUrl.startsWith("data:image/") && request.previewDataUrl.length <= MAX_PREVIEW_LENGTH ? request.previewDataUrl : null;
  await spindle.userStorage.write(IMAGE_PATH, base64, userId);
  if (preview) {
    await spindle.userStorage.write(PREVIEW_PATH, preview, userId);
  } else {
    await spindle.userStorage.delete(PREVIEW_PATH, userId).catch(() => {
      return;
    });
  }
  const current = await loadUser(userId);
  const config = {
    ...current.config,
    hasImage: true,
    filename,
    mimeType,
    sizeBytes,
    updatedAt: Date.now()
  };
  await persistConfig(userId, config);
  const next = { config, base64, previewDataUrl: preview };
  cache.set(userId, next);
  sendState(userId, next);
  spindle.log.info(`Saved reference image "${filename}" (${(sizeBytes / (1024 * 1024)).toFixed(2)} MB).`);
}
async function handleRemove(userId) {
  await spindle.userStorage.delete(IMAGE_PATH, userId).catch(() => {
    return;
  });
  await spindle.userStorage.delete(PREVIEW_PATH, userId).catch(() => {
    return;
  });
  const current = await loadUser(userId);
  const config = {
    ...current.config,
    hasImage: false,
    filename: null,
    mimeType: null,
    sizeBytes: 0,
    updatedAt: Date.now()
  };
  await persistConfig(userId, config);
  const next = { config, base64: null, previewDataUrl: null };
  cache.set(userId, next);
  sendState(userId, next);
  spindle.log.info("Saved reference image removed.");
}
spindle.onFrontendMessage(async (payload, userId) => {
  const request = payload;
  if (!request || typeof request !== "object" || typeof request.type !== "string")
    return;
  try {
    switch (request.type) {
      case "get_state": {
        const user = await loadUser(userId, true);
        sendState(userId, user);
        break;
      }
      case "set_enabled": {
        const user = await loadUser(userId);
        const config = {
          ...user.config,
          enabled: request.enabled === true,
          updatedAt: Date.now()
        };
        await persistConfig(userId, config);
        const next = { ...user, config };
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
