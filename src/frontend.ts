import type { SpindleFrontendContext } from "lumiverse-spindle-types";

import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_IMAGE_BYTES,
  MAX_IMAGES,
  formatBytes,
  isAllowedImageMimeType,
  type BackendMessage,
  type InjectorImage,
  type InjectorState,
} from "./shared";

const ICON_SVG = `
<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <rect x="3" y="4" width="18" height="16" rx="2.5"></rect>
  <circle cx="8.5" cy="9.5" r="1.4" fill="currentColor" stroke="none"></circle>
  <path d="m21 15-4.4-4.4L6.5 20"></path>
  <path d="M17.5 2.5v5M15 5h5" stroke-width="1.6"></path>
</svg>`;

const CSS = `
.aii-root {
  --aii-accent: var(--lumiverse-accent, #7c8cff);
  --aii-surface: var(--lumiverse-fill-subtle, rgba(127, 127, 127, 0.08));
  --aii-border: var(--lumiverse-border, rgba(127, 127, 127, 0.24));
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 4px 2px 18px;
  color: var(--lumiverse-text, inherit);
  font-size: 13px;
  line-height: 1.45;
}
.aii-root *, .aii-root *::before, .aii-root *::after { box-sizing: border-box; }
.aii-hero { display: flex; flex-direction: column; gap: 3px; }
.aii-title { font-size: 15px; font-weight: 650; letter-spacing: 0.01em; }
.aii-sub { font-size: 11.5px; color: var(--lumiverse-text-muted, #888); }
.aii-banner {
  display: flex; align-items: flex-start; gap: 10px;
  padding: 10px 12px; border-radius: 10px;
  border: 1px solid rgba(245, 158, 11, 0.35);
  background: rgba(245, 158, 11, 0.1);
  font-size: 11.5px; color: var(--lumiverse-text, inherit);
}
.aii-banner[hidden] { display: none; }
.aii-banner svg { flex: 0 0 auto; width: 15px; height: 15px; margin-top: 1px; color: #f59e0b; }
.aii-banner button {
  margin-left: auto; flex: 0 0 auto; border: 1px solid rgba(245, 158, 11, 0.5);
  background: transparent; color: inherit; border-radius: 7px; padding: 3px 8px;
  font: inherit; font-size: 11px; cursor: pointer;
}
.aii-banner button:hover { background: rgba(245, 158, 11, 0.16); }
.aii-card {
  border: 1px solid var(--aii-border);
  background: var(--aii-surface);
  border-radius: var(--lumiverse-radius, 12px);
  padding: 13px;
}
.aii-toggle-row { display: flex; align-items: center; justify-content: space-between; gap: 14px; }
.aii-toggle-label { font-weight: 600; font-size: 13px; }
.aii-toggle-hint { font-size: 11px; color: var(--lumiverse-text-dim, #777); margin-top: 1px; }
.aii-switch { position: relative; display: inline-flex; flex: 0 0 auto; width: 40px; height: 23px; }
.aii-switch input { position: absolute; opacity: 0; width: 100%; height: 100%; margin: 0; cursor: pointer; z-index: 1; }
.aii-switch input:disabled { cursor: not-allowed; }
.aii-switch-track {
  position: absolute; inset: 0; border-radius: 999px; background: rgba(127, 127, 127, 0.3);
  transition: background 160ms ease; border: 1px solid transparent;
}
.aii-switch-track::after {
  content: ""; position: absolute; top: 2px; left: 2px; width: 17px; height: 17px;
  border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,0.3);
  transition: transform 160ms ease;
}
.aii-switch input:checked + .aii-switch-track { background: var(--aii-accent); }
.aii-switch input:checked + .aii-switch-track::after { transform: translateX(17px); }
.aii-switch input:focus-visible + .aii-switch-track { outline: 2px solid var(--aii-accent); outline-offset: 2px; }
.aii-switch input:disabled + .aii-switch-track { opacity: 0.45; }
.aii-count {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  font-size: 10.5px; color: var(--lumiverse-text-dim, #777);
}
.aii-count strong { color: var(--lumiverse-text-muted, #999); font-weight: 600; }
.aii-gallery {
  border-radius: 12px; transition: outline-color 140ms ease;
  outline: 2px dashed transparent; outline-offset: 3px;
}
.aii-gallery.aii-drag { outline-color: var(--aii-accent); }
.aii-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
  gap: 8px;
}
.aii-grid[data-empty="true"] { grid-template-columns: 1fr; }
.aii-add-tile {
  min-height: 104px; display: flex; flex-direction: column; align-items: center;
  justify-content: center; gap: 5px; padding: 10px; text-align: center;
  border: 1.5px dashed var(--aii-border); border-radius: 10px;
  background: rgba(127, 127, 127, 0.03); color: inherit; font: inherit;
  cursor: pointer; transition: border-color 140ms ease, background 140ms ease;
}
.aii-add-tile:hover:not(:disabled) { border-color: var(--aii-accent); background: rgba(124, 140, 255, 0.07); }
.aii-add-tile:disabled { opacity: 0.55; cursor: not-allowed; }
.aii-grid[data-empty="true"] .aii-add-tile { min-height: 150px; }
.aii-add-icon { width: 22px; height: 22px; color: var(--aii-accent); }
.aii-add-title { font-size: 11.5px; font-weight: 600; }
.aii-add-sub { font-size: 9.5px; color: var(--lumiverse-text-dim, #777); }
.aii-tile {
  position: relative; display: flex; flex-direction: column; min-width: 0;
  border: 1px solid var(--aii-border); border-radius: 10px; overflow: hidden;
  background: var(--aii-surface);
}
.aii-tile.aii-last { border-color: var(--aii-accent); box-shadow: 0 0 0 1px var(--aii-accent); }
.aii-thumb-wrap {
  position: relative; width: 100%; aspect-ratio: 1 / 1; display: flex;
  align-items: center; justify-content: center; overflow: hidden;
  background: rgba(0, 0, 0, 0.14);
}
.aii-thumb { width: 100%; height: 100%; object-fit: cover; display: block; }
.aii-thumb-placeholder { width: 28px; height: 28px; color: var(--lumiverse-text-dim, #777); opacity: 0.75; }
.aii-tile-meta { padding: 6px 7px; min-width: 0; }
.aii-tile-name {
  font-size: 10.5px; font-weight: 600; white-space: nowrap;
  overflow: hidden; text-overflow: ellipsis;
}
.aii-tile-size { font-size: 9.5px; color: var(--lumiverse-text-dim, #777); }
.aii-tile-remove {
  position: absolute; top: 4px; right: 4px; width: 20px; height: 20px;
  border: none; border-radius: 50%; background: rgba(0, 0, 0, 0.58); color: #fff;
  font-size: 14px; line-height: 1; display: flex; align-items: center;
  justify-content: center; cursor: pointer; opacity: 0.78;
  transition: opacity 120ms ease, background 120ms ease;
}
.aii-tile:hover .aii-tile-remove, .aii-tile:focus-within .aii-tile-remove { opacity: 1; }
.aii-tile-remove:hover { background: #ef4444; }
.aii-last-badge {
  position: absolute; top: 4px; left: 4px; padding: 2px 5px; border-radius: 4px;
  background: var(--aii-accent); color: #fff; font-size: 8px; font-weight: 700;
  letter-spacing: 0.03em; text-transform: uppercase;
}
.aii-status {
  display: flex; align-items: center; gap: 7px; min-height: 18px;
  font-size: 11.5px; color: var(--lumiverse-text-muted, #888);
}
.aii-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--lumiverse-text-dim, #777); flex: 0 0 auto; }
.aii-status[data-tone="active"] .aii-dot { background: #22c55e; }
.aii-status[data-tone="warn"] .aii-dot { background: #f59e0b; }
.aii-status[data-tone="error"] { color: #ef4444; }
.aii-status[data-tone="error"] .aii-dot { background: #ef4444; }
.aii-status[data-tone="busy"] .aii-dot { background: var(--aii-accent); animation: aii-pulse 1s ease-in-out infinite; }
.aii-last-injected {
  font-size: 10.5px; color: var(--lumiverse-text-dim, #777);
  overflow-wrap: anywhere; word-break: break-word;
}
.aii-last-injected[hidden] { display: none; }
.aii-note { font-size: 10.5px; color: var(--lumiverse-text-dim, #777); }
@keyframes aii-pulse { 0%, 100% { opacity: 0.35; } 50% { opacity: 1; } }
`;

interface UploadSource {
  name: string;
  mimeType: string;
  sizeBytes: number;
  read: () => Promise<Uint8Array>;
}

interface PendingUpload {
  resolve: () => void;
  reject: (error: Error) => void;
  timer: number;
}

type StatusTone = "idle" | "active" | "warn" | "error" | "busy";

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function createSvg(inner: string, className?: string): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.7");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  if (className) svg.setAttribute("class", className);
  svg.innerHTML = inner;
  return svg;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return "Something went wrong.";
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error ?? new Error("Could not read the file."));
    reader.readAsDataURL(blob);
  });
}

async function bytesToDataUrl(bytes: Uint8Array, mimeType: string): Promise<string> {
  const copy = Uint8Array.from(bytes);
  const blob = new Blob([copy], { type: mimeType || "application/octet-stream" });
  return readBlobAsDataUrl(blob);
}

/** Downscale to a small preview so the panel can render it without sending the full image back and forth. */
function createPreviewDataUrl(dataUrl: string): Promise<string | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => {
      try {
        const width = image.naturalWidth || 1;
        const height = image.naturalHeight || 1;
        const max = 360;
        const scale = Math.min(1, max / Math.max(width, height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const context = canvas.getContext("2d");
        if (!context) {
          resolve(null);
          return;
        }
        context.drawImage(image, 0, 0, canvas.width, canvas.height);

        let output = "";
        try {
          output = canvas.toDataURL("image/webp", 0.82);
        } catch {
          output = "";
        }
        if (!output.startsWith("data:image/")) {
          output = canvas.toDataURL("image/jpeg", 0.82);
        }
        resolve(output.startsWith("data:image/") ? output : null);
      } catch {
        resolve(null);
      }
    };
    image.onerror = () => resolve(null);
    image.src = dataUrl;
  });
}

function normalizeMimeType(name: string, mimeType: string): string {
  const value = (mimeType || "").toLowerCase();
  if (isAllowedImageMimeType(value)) return value;

  const extension = (name.toLowerCase().split(".").pop() ?? "").trim();
  const byExtension: Record<string, string> = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    webp: "image/webp",
    gif: "image/gif",
    avif: "image/avif",
  };
  return byExtension[extension] ?? value;
}

export function setup(ctx: SpindleFrontendContext) {
  const removeStyle = ctx.dom.addStyle(CSS);
  const tab = ctx.ui.registerDrawerTab({
    id: "auto-image-injector",
    title: "Auto Image Injector",
    shortName: "ImgInject",
    headerTitle: "Auto Image Injector",
    description: "Save up to 20 images and rotate one into every message.",
    keywords: ["image", "vision", "attachment", "reference", "inject", "auto", "rotate"],
    iconSvg: ICON_SVG,
  });

  let state: InjectorState = {
    enabled: false,
    images: [],
    maxImages: MAX_IMAGES,
    permissions: { interceptor: false },
  };
  let busy = false;
  let picking = false;
  let uploadInProgress = false;
  let uploadProgress: string | null = null;
  let lastInjectedImageId: string | null = null;
  let statusOverride: { message: string; tone: StatusTone } | null = null;
  let statusTimer: number | null = null;
  const pendingUploads = new Map<string, PendingUpload>();
  let fallbackRequestCounter = 0;

  function makeRequestId(): string {
    if (ctx.uuid && (ctx.host?.capabilities?.["frontend-uuid-v1"] ?? 0) >= 1) {
      return ctx.uuid.v4();
    }
    fallbackRequestCounter += 1;
    return `req-${Date.now().toString(36)}-${fallbackRequestCounter.toString(36)}`;
  }

  const root = element("div", "aii-root");
  const hero = element("div", "aii-hero");
  hero.append(
    element("div", "aii-title", "Reference images"),
    element("div", "aii-sub", "A random saved image is rotated into every message."),
  );

  const banner = element("div", "aii-banner");
  banner.hidden = true;
  const bannerIcon = createSvg(
    '<path d="M12 9v4m0 4h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/>',
  );
  const bannerText = element(
    "div",
    "",
    "Grant the Interceptor permission to activate image injection.",
  );
  const bannerButton = element("button", "", "Open Extensions");
  bannerButton.type = "button";
  banner.append(bannerIcon, bannerText, bannerButton);

  const toggleCard = element("div", "aii-card");
  const toggleRow = element("div", "aii-toggle-row");
  const toggleCopy = element("div");
  const toggleLabel = element("div", "aii-toggle-label", "Auto-inject");
  const toggleHint = element(
    "div",
    "aii-toggle-hint",
    "Rotate a saved image into outgoing messages",
  );
  toggleCopy.append(toggleLabel, toggleHint);

  const switchLabel = element("label", "aii-switch");
  const switchInput = element("input");
  switchInput.type = "checkbox";
  switchInput.setAttribute("role", "switch");
  switchInput.setAttribute("aria-label", "Auto-inject a saved reference image");
  const switchTrack = element("span", "aii-switch-track");
  switchLabel.append(switchInput, switchTrack);
  toggleRow.append(toggleCopy, switchLabel);
  toggleCard.append(toggleRow);

  const countLabel = element("div", "aii-count");
  const countText = element("span", "", "");
  const countLimit = element("span", "", `up to ${MAX_IMAGES}`);
  countLabel.append(countText, countLimit);

  const gallery = element("div", "aii-gallery");
  gallery.setAttribute("aria-label", "Saved reference images");
  const grid = element("div", "aii-grid");
  grid.dataset.empty = "true";
  gallery.append(grid);

  const addTile = element("button", "aii-add-tile");
  addTile.type = "button";  const addIcon = createSvg(
    '<path d="M12 5v14M5 12h14"/>',
    "aii-add-icon",
  );
  const addTitle = element("span", "aii-add-title", "");
  const addSub = element("span", "aii-add-sub", "");
  addTile.append(addIcon, addTitle, addSub);

  const status = element("div", "aii-status");
  const statusDot = element("span", "aii-dot");
  const statusText = element("span", "", "");
  status.append(statusDot, statusText);

  const lastInjected = element("div", "aii-last-injected");
  lastInjected.hidden = true;

  const note = element("div", "aii-note");
  note.textContent =
    "Each message gets one rotated reference image plus a quiet OOC note. If you attach your own image, the reference is placed first and the note only covers it. Every injection uses a fresh random filename. Use a vision-capable model.";

  root.append(hero, banner, toggleCard, countLabel, gallery, status, lastInjected, note);
  tab.root.replaceChildren(root);

  function baseStatus(): { message: string; tone: StatusTone } {
    if (!state.permissions.interceptor) {
      return { message: "Waiting for the Interceptor permission.", tone: "warn" };
    }
    if (state.images.length === 0) {
      return { message: `Add up to ${state.maxImages} images to get started.`, tone: "idle" };
    }
    if (!state.enabled) {
      return {
        message: `${state.images.length} image${state.images.length === 1 ? "" : "s"} ready. Turn on Auto-inject.`,
        tone: "idle",
      };
    }
    return {
      message: `Active — rotating ${state.images.length} image${state.images.length === 1 ? "" : "s"} across requests.`,
      tone: "active",
    };
  }

  function renderStatus(): void {
    const shown = busy
      ? { message: uploadProgress ?? "Saving…", tone: "busy" as StatusTone }
      : statusOverride ?? baseStatus();
    status.dataset.tone = shown.tone;
    statusText.textContent = shown.message;
  }

  function showTransientStatus(message: string, tone: StatusTone): void {
    statusOverride = { message, tone };
    if (statusTimer !== null) window.clearTimeout(statusTimer);
    statusTimer = window.setTimeout(() => {
      statusOverride = null;
      statusTimer = null;
      renderStatus();
    }, 4600);
    renderStatus();
  }

  function makeTile(image: InjectorImage): HTMLDivElement {
    const tile = element("div", "aii-tile");
    tile.dataset.imageId = image.id;
    tile.title = image.filename;
    if (image.id === lastInjectedImageId) tile.classList.add("aii-last");

    const thumbWrap = element("div", "aii-thumb-wrap");
    if (image.previewDataUrl) {
      const thumb = element("img", "aii-thumb");
      thumb.src = image.previewDataUrl;
      thumb.alt = image.filename;
      thumb.loading = "lazy";
      thumbWrap.append(thumb);
    } else {
      thumbWrap.append(
        createSvg(
          '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="8.5" cy="9.5" r="1.4" fill="currentColor" stroke="none"/><path d="m21 15-4.4-4.4L6.5 20"/>',
          "aii-thumb-placeholder",
        ),
      );
    }

    const meta = element("div", "aii-tile-meta");
    meta.append(
      element("div", "aii-tile-name", image.filename),
      element("div", "aii-tile-size", formatBytes(image.sizeBytes)),
    );

    const remove = element("button", "aii-tile-remove", "×");
    remove.type = "button";
    remove.title = `Remove ${image.filename}`;
    remove.setAttribute("aria-label", `Remove ${image.filename}`);
    remove.addEventListener("click", (event) => {
      event.stopPropagation();
      void confirmRemove(image);
    });

    tile.append(thumbWrap, meta, remove);
    if (image.id === lastInjectedImageId) {
      tile.append(element("span", "aii-last-badge", "Last"));
    }
    return tile;
  }

  function renderGallery(): void {
    grid.replaceChildren();
    for (const image of state.images) grid.append(makeTile(image));

    const atLimit = state.images.length >= state.maxImages;
    addTile.disabled = atLimit || busy;
    addTile.classList.toggle("aii-at-limit", atLimit);
    addTitle.textContent = atLimit
      ? "Limit reached"
      : state.images.length === 0
        ? "Click or drop images"
        : "Add images";
    addSub.textContent = atLimit
      ? `${state.maxImages} / ${state.maxImages} images`
      : state.images.length === 0
        ? `PNG, JPG, WebP, GIF or AVIF · up to ${formatBytes(MAX_IMAGE_BYTES)} each`
        : `${state.images.length} / ${state.maxImages} images`;

    grid.dataset.empty = String(state.images.length === 0);
    grid.append(addTile);
  }

  function render(): void {
    switchInput.checked = state.enabled;
    switchInput.disabled = busy || state.images.length === 0;
    toggleHint.textContent =
      state.images.length === 0
        ? "Add an image first"
        : state.enabled
          ? `On — rotating ${state.images.length} image${state.images.length === 1 ? "" : "s"}`
          : "Off — click to start injecting";

    banner.hidden = state.permissions.interceptor;
    countText.textContent =
      state.images.length === 0
        ? "No images saved"
        : `${state.images.length} / ${state.maxImages} images saved`;

    if (lastInjectedImageId && !state.images.some((image) => image.id === lastInjectedImageId)) {
      lastInjectedImageId = null;
      lastInjected.hidden = true;
      lastInjected.textContent = "";
    }

    renderGallery();
    renderStatus();
  }

  async function uploadOne(source: UploadSource): Promise<void> {
    const bytes = await source.read();
    if (bytes.byteLength > MAX_IMAGE_BYTES) {
      throw new Error(
        `${source.name} is too large. The limit is ${formatBytes(MAX_IMAGE_BYTES)}.`,
      );
    }

    const dataUrl = await bytesToDataUrl(bytes, source.mimeType);
    const previewDataUrl = await createPreviewDataUrl(dataUrl);
    const requestId = makeRequestId();

    const result = new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        pendingUploads.delete(requestId);
        reject(new Error(`Uploading ${source.name} timed out. Try again.`));
      }, 60000);
      pendingUploads.set(requestId, { resolve, reject, timer });
    });

    ctx.sendToBackend({
      type: "upload_image",
      requestId,
      dataUrl,
      previewDataUrl,
      filename: source.name,
      mimeType: source.mimeType,
    });

    await result;
  }

  async function uploadFiles(sources: UploadSource[]): Promise<void> {
    if (busy || sources.length === 0) return;

    const valid: UploadSource[] = [];
    const problems: string[] = [];

    for (const source of sources) {
      const mimeType = normalizeMimeType(source.name, source.mimeType);
      if (!isAllowedImageMimeType(mimeType)) {
        problems.push(`${source.name}: unsupported type`);
        continue;
      }
      if (source.sizeBytes > MAX_IMAGE_BYTES) {
        problems.push(`${source.name}: larger than ${formatBytes(MAX_IMAGE_BYTES)}`);
        continue;
      }
      valid.push({ ...source, mimeType });
    }

    if (valid.length === 0) {
      showTransientStatus(problems[0] ?? "No supported images selected.", "error");
      return;
    }

    const remaining = Math.max(0, state.maxImages - state.images.length);
    if (remaining <= 0) {
      showTransientStatus(
        `Limit reached: ${state.maxImages} images. Remove one before adding another.`,
        "warn",
      );
      return;
    }

    const accepted = valid.slice(0, remaining);
    if (valid.length > accepted.length) {
      problems.push(`Only ${accepted.length} added; the limit is ${state.maxImages}.`);
    }

    uploadInProgress = true;
    busy = true;
    let added = 0;
    let firstError = "";

    for (let index = 0; index < accepted.length; index += 1) {
      uploadProgress = `Uploading ${index + 1} of ${accepted.length}…`;
      render();
      try {
        await uploadOne(accepted[index]);
        added += 1;
      } catch (error) {
        if (!firstError) firstError = errorMessage(error);
      }
    }

    uploadInProgress = false;
    busy = false;
    uploadProgress = null;
    render();

    if (firstError) {
      showTransientStatus(firstError, "error");
    } else if (problems.length > 0) {
      showTransientStatus(`${added} added. ${problems[0]}`, "warn");
    } else {
      showTransientStatus(`${added} image${added === 1 ? "" : "s"} added.`, "active");
    }
  }

  async function pickImages(): Promise<void> {
    if (busy || picking) return;
    if (!ctx.uploads) {
      showTransientStatus("File uploads are unavailable in this Lumiverse host.", "error");
      return;
    }

    picking = true;
    try {
      const files = await ctx.uploads.pickFile({
        accept: [...ALLOWED_IMAGE_MIME_TYPES],
        multiple: true,
        maxSizeBytes: MAX_IMAGE_BYTES,
      });
      if (files.length === 0) return;

      await uploadFiles(
        files.map((file) => ({
          name: file.name,
          mimeType: file.mimeType,
          sizeBytes: file.sizeBytes,
          read: async () => file.bytes,
        })),
      );
    } catch (error) {
      showTransientStatus(errorMessage(error), "error");
    } finally {
      picking = false;
    }
  }

  function sourcesFromFiles(files: FileList): UploadSource[] {
    return Array.from(files).map((file) => ({
      name: file.name || "image",
      mimeType: normalizeMimeType(file.name || "image", file.type),
      sizeBytes: file.size,
      read: async () => new Uint8Array(await file.arrayBuffer()),
    }));
  }

  async function confirmRemove(image: InjectorImage): Promise<void> {
    if (busy) return;

    const result = await ctx.ui.showConfirm({
      title: "Remove image?",
      message: `Remove "${image.filename}" from the saved reference images?`,
      variant: "danger",
      confirmLabel: "Remove image",
    });
    if (!result.confirmed) return;

    busy = true;
    render();
    ctx.sendToBackend({ type: "remove_image", imageId: image.id });
  }

  switchInput.addEventListener("change", () => {
    if (busy || state.images.length === 0) {
      switchInput.checked = state.enabled;
      return;
    }
    state = { ...state, enabled: switchInput.checked };
    render();
    ctx.sendToBackend({ type: "set_enabled", enabled: state.enabled });
  });

  addTile.addEventListener("click", () => {
    void pickImages();
  });

  gallery.addEventListener("dragover", (event) => {
    event.preventDefault();
    if (!busy && state.images.length < state.maxImages) gallery.classList.add("aii-drag");
  });

  gallery.addEventListener("dragleave", () => {
    gallery.classList.remove("aii-drag");
  });

  gallery.addEventListener("drop", (event) => {
    event.preventDefault();
    gallery.classList.remove("aii-drag");
    if (picking) return;
    const files = event.dataTransfer?.files;
    if (files && files.length > 0) void uploadFiles(sourcesFromFiles(files));
  });

  bannerButton.addEventListener("click", () => {
    ctx.events.emit("open-settings", { view: "extensions" });
  });

  const unsubscribe = ctx.onBackendMessage((payload) => {
    const message = payload as BackendMessage;
    if (!message || typeof message !== "object" || typeof message.type !== "string") return;

    switch (message.type) {
      case "state": {
        state = message.state;
        if (!uploadInProgress) busy = false;
        render();
        break;
      }
      case "injected": {
        lastInjectedImageId = message.imageId;
        lastInjected.textContent = message.scopedForUserImage
          ? `Last added "${message.sourceFilename}" as ${message.filename} - kept separate from your own attached image.`
          : `Last injected "${message.sourceFilename}" as ${message.filename}`;
        lastInjected.hidden = false;
        renderGallery();
        break;
      }
      case "upload_result": {
        const pending = pendingUploads.get(message.requestId);
        if (!pending) break;
        window.clearTimeout(pending.timer);
        pendingUploads.delete(message.requestId);
        if (message.ok) pending.resolve();
        else pending.reject(new Error(message.error));
        break;
      }
      case "error":
        if (!uploadInProgress) busy = false;
        render();
        showTransientStatus(message.message, "error");
        // Re-sync in case an optimistic toggle or removal did not persist.
        ctx.sendToBackend({ type: "get_state" });
        break;
      case "permissions":
        state = { ...state, permissions: { interceptor: message.interceptor } };
        render();
        break;
      default:
        break;
    }
  });

  render();
  ctx.sendToBackend({ type: "get_state" });

  return () => {
    if (statusTimer !== null) window.clearTimeout(statusTimer);
    for (const pending of pendingUploads.values()) {
      window.clearTimeout(pending.timer);
      pending.reject(new Error("Extension unloaded."));
    }
    pendingUploads.clear();
    unsubscribe();
    tab.destroy();
    removeStyle();
  };
}