# Auto Image Injector

A [Lumiverse](https://lumiverse.chat/) extension that saves up to 20 reference images and automatically rotates one into every user message.

Build a small reference library, flip the switch on, and each message you submit for an assistant reply carries one randomly rotated image as a vision attachment. Useful for character references, style anchors, scene sheets, or any image you want the model to keep in view.

## Features

- **Save up to 20 images** — PNG, JPG, WebP, GIF, or AVIF, up to 10 MB each.
- **Random rotation** — each message uses the next image from a shuffled cycle, so every saved image is used once per cycle and the same image is not repeated back-to-back.
- **Fresh filename per message** — the entire basename is randomized on every injection, with no fixed prefix, while keeping the selected file's extension (for example `q7m2x9b4k1v8.png`).
- **Quiet injection** — the user turn also carries `OOC: Do not comment on this image in the output.` so models describe the scene instead of remarking on the attachment.
- **Your own attachments still work** — when you attach an image yourself, the reference is placed *before* yours and the OOC rule is scoped to it, so the model reacts to your image normally.
- **On/off switch** — injection is disabled by default and can be toggled at any time.
- **Manage the library** — add multiple images at once, drag and drop, preview thumbnails, and remove individual images.
- **Per-user storage** — each Lumiverse account keeps its own image library.
- **Persistent** — images survive page refreshes, app restarts, extension updates, and even uninstall/reinstall of the extension.

## Install

Install the extension from:

```text
https://github.com/WanderingMonk8/auto_image_injector
```

Then:

1. Open **Extensions** in Lumiverse and enable **Auto Image Injector**.
2. Grant the **Interceptor** permission. Without it, images can be saved but cannot be injected into generations.
3. Open the **Auto Image Injector** tab in the left drawer.
4. Add up to 20 images, then turn on **Auto-inject**.

For local development, place or clone the repository under Lumiverse's `data/extensions/` directory and use **Extensions → Add Extension → Import Local**.

## How it works

The extension registers a backend pre-generation interceptor. On every generation, it:

1. Loads the current user's image library and on/off state.
2. Finds the newest user chat turn in the assembled prompt.
3. Picks the next image from a shuffled rotation cycle. Each saved image is used once per cycle, and the cycle reshuffles when exhausted.
4. Generates a fresh random filename for the selected image, preserving its extension (for example `q7m2x9b4k1v8.png`). The whole basename is random; there is no constant prefix.
5. Appends the image as a multipart `image` part, labeled with that filename, to the user turn before the request reaches the LLM.
6. Appends a short OOC text part, `OOC: Do not comment on this image in the output.`, so the model does not narrate or describe the injected image.

If the prompt already contains the selected image, the interceptor advances to another image in the cycle instead of duplicating it. If the user turn already carries the OOC instruction, it is not added twice.

### When you attach your own image

A message can carry both the rotating reference image and an image you attached on purpose. In that case:

- The reference image is inserted **before** your image, so the two are unambiguous.
- The OOC rule is swapped for a scoped version:

  ```text
  OOC: The first image is a reference for context only; do not describe or comment on it in the output.
  Respond to the other images the user attached as normal.
  ```

- Your image, its filename, and its position in the turn are never modified.

The reference image is always sent; there is no option to suppress it. Detection is based on the absence of the injector's own filename metadata on an image part, because injected images are never written to the transcript. A user-attached image is therefore always recognised as theirs.

Images are sent through the same path as a normal multimodal attachment. Regenerations, swipes, continues, and impersonations that include the latest user turn receive one too.

The image is **not** written into the chat transcript as a stored message attachment. It is added to the model request at send time. Chat history, exports, and other clients will not show an attachment bubble.

## Storage

The image library and its settings live in Lumiverse's per-user extension storage:

```text
{DATA_DIR}/users/{userId}/extensions/auto_image_injector/
├── config.json                     # enabled flag
├── images.json                     # metadata for up to 20 images
└── images/
    ├── <image-id>.b64              # base64 image payload (no data URL prefix)
    └── <image-id>.preview.txt      # small data URL used by the drawer preview
```

Because this directory is outside the installed extension's own folder, removing and reinstalling the extension does not delete the library. Reloading the page or restarting Lumiverse does not affect it either.

An existing 1.0/1.1 single image is migrated automatically into the new library on first load.

The extension has no other storage and does not add images to Lumiverse's shared image gallery.

## Permissions

| Permission | Why |
| --- | --- |
| `interceptor` | Required to modify the assembled prompt before it reaches the LLM. |

Storage, drawer tabs, toasts, and frontend/backend messaging are free-tier Spindle APIs.

## Notes and limitations

- The selected model must support image input. Text-only models may reject the request or ignore the image depending on the provider.
- A very large image increases request size and latency. 10 MB is the per-image upload limit and 20 images is the library limit; smaller reference images generally work better.
- The extension injects into the newest user turn present in the prompt. If a generation contains no user turn, nothing is injected.
- Most provider APIs accept inline images as data plus a MIME type and do not forward a filename. The randomized filename is carried on the injected image part and shown in the panel; the image bytes the model receives are unchanged.
- Rotation order is kept in memory to keep it fast. Reloading the extension or restarting Lumiverse reshuffles the cycle; the library itself is unchanged.
- The on/off switch and saved images are independent. Images can remain saved while injection is off.
- Frontend request IDs use `ctx.uuid.v4()` when the host provides `frontend-uuid-v1`, with a non-crypto fallback for older hosts. This keeps uploads working over plain HTTP/LAN, where browser `crypto.randomUUID()` is unavailable.
- The extension targets Lumiverse 1.2.0 or newer.

## Development

The project is dependency-free at runtime and uses Bun for bundling.

```bash
bun install
bun run check     # typecheck + build
```

`bun run build` produces:

```text
dist/backend.js
dist/frontend.js
```

Commit the built `dist/` files before publishing, because Lumiverse installs the repository contents directly. If `dist/` is absent, Lumiverse can auto-build from `src/` with Bun.

## Version history

- **1.2.5** — Scoped OOC rule now reads "do not describe or comment on it in the output" and sits on its own line.
- **1.2.4** — When the user attaches their own image, the reference image is now placed before it and the no-comment OOC rule is scoped to the reference only, so the model still reacts to the user's image. The reference image is always sent.
- **1.2.3** — Appended `OOC: Do not comment on this image in the output.` to the injected user turn, so models stop remarking on the reference image.
- **1.2.2** — Removed the fixed `reference-` prefix from injected filenames; the entire basename is now randomized per message while preserving the file extension.
- **1.2.1** — Replaced direct frontend `crypto.randomUUID()` usage with `ctx.uuid.v4()` and a non-crypto fallback, fixing the blocked frontend capability error and HTTP/LAN compatibility.
- **1.2.0** — Added a multi-image library (up to 20 images), random rotation through a shuffled cycle, multi-file uploads, per-image removal, and automatic migration of the previous single-image layout.
- **1.1.0** — Added a fresh random filename for every injected image, preserving the saved image's extension, plus a panel label showing the most recent injected filename.
- **1.0.0** — Initial release: upload, persistent per-user storage, on/off switch, drawer panel, and pre-generation image injection.