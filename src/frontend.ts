import type { SpindleFrontendContext } from "lumiverse-spindle-types";

import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_IMAGE_BYTES,
  formatBytes,
  isAllowedImageMimeType,
  type BackendMessage,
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
.aii-drop {
  position: relative; display: flex; align-items: center; justify-content: center;
  min-height: 142px; padding: 16px; border-radius: 11px; cursor: pointer;
  border: 1.5px dashed var(--aii-border); background: rgba(127, 127, 127, 0.03);
  transition: border-color 140ms ease, background 140ms ease;
  text-align: center;
}
.aii-drop:hover, .aii-drop:focus-visible, .aii-drop.aii-drag {
  border-color: var(--aii-accent); background: rgba(124, 140, 255, 0.07); outline: none;
}
.aii-drop.aii-busy { pointer-events: none; opacity: 0.7; }
.aii-empty { display: flex; flex-direction: column; align-items: center; gap: 6px; }
.aii-empty svg { width: 30px; height: 30px; color: var(--aii-accent); opacity: 0.9; }
.aii-empty-title { font-weight: 600; font-size: 12.5px; }
.aii-empty-sub { font-size: 10.5px; color: var(--lumiverse-text-dim, #777); }
.aii-filled { display: none; width: 100%; flex-direction: column; align-items: center; gap: 9px; }
.aii-drop.aii-has-image .aii-empty { display: none; }
.aii-drop.aii-has-image .aii-filled { display: flex; }
.aii-preview-wrap {
  display: flex; align-items: center; justify-content: center;
  width: 100%; max-height: 170px; overflow: hidden; border-radius: 8px;
  background: rgba(0, 0, 0, 0.12);
}
.aii-preview { display: block; max-width: 100%; max-height: 170px; object-fit: contain; }
.aii-preview-wrap[hidden], .aii-preview[hidden] { display: none; }
.aii-meta { display: flex; flex-direction: column; gap: 1px; max-width: 100%; }
.aii-filename {
  font-size: 11.5px; font-weight: 600; max-width: 260px;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.aii-filesize { font-size: 10.5px; color: var(--lumiverse-text-dim, #777); }
.aii-actions { display: none; gap: 8px; }
.aii-actions[data-visible="true"] { display: flex; }
.aii-btn {
  flex: 1 1 auto; border: 1px solid var(--aii-border); background: transparent;
  color: var(--lumiverse-text, inherit); border-radius: 8px; padding: 7px 10px;
  font: inherit; font-size: 11.5px; font-weight: 600; cursor: pointer;
  transition: background 140ms ease, border-color 140ms ease;
}
.aii-btn:hover { background: rgba(127, 127, 127, 0.1); }
.aii-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.aii-btn-primary { border-color: var(--aii-accent); color: var(--aii-accent); }
.aii-btn-primary:hover { background: rgba(124, 140, 255, 0.1); }
.aii-btn-danger { color: #ef4444; border-color: rgba(239, 68, 68, 0.35); }
.aii-btn-danger:hover { background: rgba(239, 68, 68, 0.1); }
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
.aii-note strong { color: var(--lumiverse-text-muted, #999); font-weight: 600; }
@keyframes aii-pulse { 0%, 100% { opacity: 0.35; } 50% { opacity: 1; } }
`;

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

export function setup(ctx: SpindleFrontendContext) {
  const removeStyle = ctx.dom.addStyle(CSS);
  const tab = ctx.ui.registerDrawerTab({
    id: "auto-image-injector",
    title: "Auto Image Injector",
    shortName: "ImgInject",
    headerTitle: "Auto Image Injector",
    description: "Save one reference image and send it with every message.",
    keywords: ["image", "vision", "attachment", "reference", "inject", "auto"],
    iconSvg: ICON_SVG,
  });

  let state: InjectorState = {
    enabled: false,
    hasImage: false,
    filename: null,
    mimeType: null,
    sizeBytes: 0,
    previewDataUrl: null,
    permissions: { interceptor: false },
  };
  let busy = false;
  let statusOverride: { message: string; tone: StatusTone } | null = null;
  let statusTimer: number | null = null;

  const root = element("div", "aii-root");
  const hero = element("div", "aii-hero");
  hero.append(
    element("div", "aii-title", "Reference image"),
    element("div", "aii-sub", "One image, sent with every message you submit."),
  );

  const banner = element("div", "aii-banner");
  banner.hidden = true;
  const bannerIcon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  bannerIcon.setAttribute("viewBox", "0 0 24 24");
  bannerIcon.setAttribute("fill", "none");
  bannerIcon.setAttribute("stroke", "currentColor");
  bannerIcon.setAttribute("stroke-width", "1.8");
  bannerIcon.setAttribute("stroke-linecap", "round");
  bannerIcon.setAttribute("stroke-linejoin", "round");
  const bannerPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
  bannerPath.setAttribute("d", "M12 9v4m0 4h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z");
  bannerIcon.appendChild(bannerPath);
  const bannerText = element("div", "", "Grant the Interceptor permission to activate image injection.");
  const bannerButton = element("button", "", "Open Extensions");
  bannerButton.type = "button";
  banner.append(bannerIcon, bannerText, bannerButton);

  const toggleCard = element("div", "aii-card");
  const toggleRow = element("div", "aii-toggle-row");
  const toggleCopy = element("div");
  const toggleLabel = element("div", "aii-toggle-label", "Auto-inject");
  const toggleHint = element("div", "aii-toggle-hint", "Attach the saved image to outgoing messages");
  toggleCopy.append(toggleLabel, toggleHint);

  const switchLabel = element("label", "aii-switch");
  const switchInput = element("input");
  switchInput.type = "checkbox";
  switchInput.setAttribute("role", "switch");
  switchInput.setAttribute("aria-label", "Auto-inject the saved image");
  const switchTrack = element("span", "aii-switch-track");
  switchLabel.append(switchInput, switchTrack);
  toggleRow.append(toggleCopy, switchLabel);
  toggleCard.append(toggleRow);

  const drop = element("div", "aii-drop");
  drop.setAttribute("role", "button");
  drop.setAttribute("tabindex", "0");
  drop.setAttribute("aria-label", "Upload a reference image");

  const empty = element("div", "aii-empty");
  const emptyIcon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  emptyIcon.setAttribute("viewBox", "0 0 24 24");
  emptyIcon.setAttribute("fill", "none");
  emptyIcon.setAttribute("stroke", "currentColor");
  emptyIcon.setAttribute("stroke-width", "1.6");
  emptyIcon.setAttribute("stroke-linecap", "round");
  emptyIcon.setAttribute("stroke-linejoin", "round");
  const emptyRect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
  emptyRect.setAttribute("x", "3");
  emptyRect.setAttribute("y", "4");
  emptyRect.setAttribute("width", "18");
  emptyRect.setAttribute("height", "16");
  emptyRect.setAttribute("rx", "2.5");
  const emptyCircle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
  emptyCircle.setAttribute("cx", "8.5");
  emptyCircle.setAttribute("cy", "9.5");
  emptyCircle.setAttribute("r", "1.4");
  emptyCircle.setAttribute("fill", "currentColor");
  emptyCircle.setAttribute("stroke", "none");
  const emptyPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
  emptyPath.setAttribute("d", "m21 15-4.4-4.4L6.5 20");
  emptyIcon.append(emptyRect, emptyCircle, emptyPath);
  empty.append(
    emptyIcon,
    element("div", "aii-empty-title", "Click or drop an image"),
    element("div", "aii-empty-sub", "PNG, JPG, WebP, GIF or AVIF · up to 10 MB"),
  );

  const filled = element("div", "aii-filled");
  const previewWrap = element("div", "aii-preview-wrap");
  const preview = element("img", "aii-preview");
  preview.alt = "Saved reference image";
  previewWrap.append(preview);
  const meta = element("div", "aii-meta");
  const filename = element("div", "aii-filename", "");
  const filesize = element("div", "aii-filesize", "");
  meta.append(filename, filesize);
  filled.append(previewWrap, meta);

  drop.append(empty, filled);

  const actions = element("div", "aii-actions");
  const replaceButton = element("button", "aii-btn aii-btn-primary", "Replace image");
  replaceButton.type = "button";
  const removeButton = element("button", "aii-btn aii-btn-danger", "Remove");
  removeButton.type = "button";
  actions.append(replaceButton, removeButton);

  const status = element("div", "aii-status");
  const statusDot = element("span", "aii-dot");
  const statusText = element("span", "", "");
  status.append(statusDot, statusText);

  const lastInjected = element("div", "aii-last-injected");
  lastInjected.hidden = true;

  const note = element("div", "aii-note");
  note.textContent =
    "Sent with the model request at send time (not saved as a chat attachment). Each injection gets a fresh random filename. Use a vision-capable model.";

  root.append(hero, banner, toggleCard, drop, actions, status, lastInjected, note);
  tab.root.replaceChildren(root);

  function imageKey(value: InjectorState): string {
    return `${value.hasImage ? "1" : "0"}:${value.filename ?? ""}:${value.sizeBytes}`;
  }

  type StatusTone = "idle" | "active" | "warn" | "error" | "busy";

  function baseStatus(): { message: string; tone: StatusTone } {
    if (!state.permissions.interceptor) {
      return { message: "Waiting for the Interceptor permission.", tone: "warn" };
    }
    if (!state.hasImage) {
      return { message: "Upload an image to get started.", tone: "idle" };
    }
    if (!state.enabled) {
      return { message: "Image saved. Turn on Auto-inject to use it.", tone: "idle" };
    }
    return { message: "Active — the image will be sent with your next message.", tone: "active" };
  }

  function renderStatus(): void {
    const shown = busy
      ? { message: "Saving…", tone: "busy" as StatusTone }
      : statusOverride ?? baseStatus();
    status.dataset.tone = shown.tone;
    statusText.textContent = shown.message;
    statusDot.hidden = false;
  }

  function showTransientStatus(message: string, tone: StatusTone): void {
    statusOverride = { message, tone };
    if (statusTimer !== null) window.clearTimeout(statusTimer);
    statusTimer = window.setTimeout(() => {
      statusOverride = null;
      statusTimer = null;
      renderStatus();
    }, 4200);
    renderStatus();
  }

  function render(): void {
    switchInput.checked = state.enabled;
    switchInput.disabled = busy || !state.hasImage;
    toggleCard.dataset.enabled = String(state.enabled && state.hasImage);

    drop.classList.toggle("aii-has-image", state.hasImage);
    drop.classList.toggle("aii-busy", busy);
    drop.setAttribute("aria-busy", String(busy));
    actions.dataset.visible = String(state.hasImage);
    replaceButton.disabled = busy;
    removeButton.disabled = busy;

    if (state.hasImage) {
      const name = state.filename || "reference-image";
      filename.textContent = name;
      filename.title = name;
      filesize.textContent = state.sizeBytes > 0 ? formatBytes(state.sizeBytes) : "";
      if (state.previewDataUrl) {
        preview.src = state.previewDataUrl;
        preview.hidden = false;
        previewWrap.hidden = false;
      } else {
        preview.removeAttribute("src");
        preview.hidden = true;
        previewWrap.hidden = true;
      }
    } else {
      preview.removeAttribute("src");
      preview.hidden = true;
      previewWrap.hidden = true;
      filename.textContent = "";
      filesize.textContent = "";
      lastInjected.hidden = true;
      lastInjected.textContent = "";
    }

    banner.hidden = state.permissions.interceptor;
    toggleHint.textContent = !state.hasImage
      ? "Upload an image first"
      : state.enabled
        ? "On — sent with every user message"
        : "Off — click to start injecting";

    renderStatus();
  }

  async function sendImage(bytes: Uint8Array, name: string, mimeType: string): Promise<void> {
    if (!isAllowedImageMimeType(mimeType)) {
      throw new Error("Choose a PNG, JPG, WebP, GIF or AVIF image.");
    }
    if (bytes.byteLength > MAX_IMAGE_BYTES) {
      throw new Error(`Image is too large. The limit is ${formatBytes(MAX_IMAGE_BYTES)}.`);
    }

    const dataUrl = await bytesToDataUrl(bytes, mimeType);
    const previewDataUrl = await createPreviewDataUrl(dataUrl);
    ctx.sendToBackend({
      type: "upload_image",
      dataUrl,
      previewDataUrl,
      filename: name,
      mimeType,
    });
  }

  async function pickImage(): Promise<void> {
    if (busy) return;
    if (!ctx.uploads) {
      showTransientStatus("File uploads are unavailable in this Lumiverse host.", "error");
      return;
    }

    busy = true;
    render();
    try {
      const files = await ctx.uploads.pickFile({
        accept: [...ALLOWED_IMAGE_MIME_TYPES],
        multiple: false,
        maxSizeBytes: MAX_IMAGE_BYTES,
      });
      const file = files[0];
      if (!file) {
        busy = false;
        render();
        return;
      }
      await sendImage(file.bytes, file.name, file.mimeType);
    } catch (error) {
      busy = false;
      render();
      showTransientStatus(errorMessage(error), "error");
    }
  }

  async function handleDroppedFile(file: File): Promise<void> {
    if (busy) return;
    const mimeType = file.type.toLowerCase();
    if (!isAllowedImageMimeType(mimeType)) {
      showTransientStatus("That file type is not supported. Use PNG, JPG, WebP, GIF or AVIF.", "error");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      showTransientStatus(`Image is too large. The limit is ${formatBytes(MAX_IMAGE_BYTES)}.`, "error");
      return;
    }

    busy = true;
    render();
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      await sendImage(bytes, file.name, mimeType);
    } catch (error) {
      busy = false;
      render();
      showTransientStatus(errorMessage(error), "error");
    }
  }

  switchInput.addEventListener("change", () => {
    if (busy || !state.hasImage) {
      switchInput.checked = state.enabled;
      return;
    }
    state = { ...state, enabled: switchInput.checked };
    render();
    ctx.sendToBackend({ type: "set_enabled", enabled: state.enabled });
  });

  replaceButton.addEventListener("click", () => {
    void pickImage();
  });

  removeButton.addEventListener("click", async () => {
    if (busy) return;
    const result = await ctx.ui.showConfirm({
      title: "Remove saved image?",
      message:
        "The saved reference image will be deleted from this extension's storage. You can upload a new one at any time.",
      variant: "danger",
      confirmLabel: "Remove image",
    });
    if (!result.confirmed) return;

    busy = true;
    render();
    ctx.sendToBackend({ type: "remove_image" });
  });

  drop.addEventListener("click", () => {
    void pickImage();
  });

  drop.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    void pickImage();
  });

  drop.addEventListener("dragover", (event) => {
    event.preventDefault();
    if (!busy) drop.classList.add("aii-drag");
  });
  drop.addEventListener("dragleave", () => {
    drop.classList.remove("aii-drag");
  });
  drop.addEventListener("drop", (event) => {
    event.preventDefault();
    drop.classList.remove("aii-drag");
    const file = event.dataTransfer?.files?.[0];
    if (file) void handleDroppedFile(file);
  });

  bannerButton.addEventListener("click", () => {
    ctx.events.emit("open-settings", { view: "extensions" });
  });

  const unsubscribe = ctx.onBackendMessage((payload) => {
    const message = payload as BackendMessage;
    if (!message || typeof message !== "object" || typeof message.type !== "string") return;

    switch (message.type) {
      case "state": {
        const previousKey = imageKey(state);
        state = message.state;
        busy = false;
        statusOverride = null;
        if (statusTimer !== null) {
          window.clearTimeout(statusTimer);
          statusTimer = null;
        }
        if (imageKey(state) !== previousKey) {
          lastInjected.hidden = true;
          lastInjected.textContent = "";
        }
        render();
        break;
      }
      case "injected":
        lastInjected.textContent = `Last injected as ${message.filename}`;
        lastInjected.hidden = false;
        break;
      case "error":
        busy = false;
        render();
        showTransientStatus(message.message, "error");
        // Re-sync in case an optimistic toggle or upload did not persist.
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
    unsubscribe();
    tab.destroy();
    removeStyle();
  };
}