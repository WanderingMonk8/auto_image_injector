# Auto Image Injector

A [Lumiverse](https://lumiverse.chat/) extension that saves one reference image and automatically sends it with every user message.

Upload an image once, flip the switch on, and every message you submit for an assistant reply carries that image as a vision attachment. Useful for character references, style anchors, scene sheets, or any image you want the model to keep in view.

## Features

- **Upload once** — PNG, JPG, WebP, GIF, or AVIF, up to 10 MB.
- **On/off switch** — injection is disabled by default and can be toggled at any time.
- **Fresh filename per message** — every injected image gets a new random basename while keeping the saved file's extension.
- **Drag and drop** — drop an image onto the panel, or use the native file picker.
- **Preview and replace** — see the saved image, its filename, and its size in the drawer panel.
- **Per-user storage** — each Lumiverse account keeps its own saved image.
- **Persistent** — the image survives page refreshes, app restarts, extension updates, and even uninstall/reinstall of the extension.

## Install

Install the extension from:

```text
https://github.com/WanderingMonk8/auto_image_injector
```

Then:

1. Open **Extensions** in Lumiverse and enable **Auto Image Injector**.
2. Grant the **Interceptor** permission. Without it, the image can be saved but cannot be injected into generations.
3. Open the **Auto Image Injector** tab in the left drawer.
4. Upload an image, then turn on **Auto-inject**.

For local development, place or clone the repository under Lumiverse's `data/extensions/` directory and use **Extensions → Add Extension → Import Local**.

## How it works

The extension registers a backend pre-generation interceptor. On every generation, it:

1. Loads the current user's saved image and on/off state.
2. Finds the newest user chat turn in the assembled prompt.
3. Generates a fresh random filename for this injection, preserving the saved image's extension (for example `reference-8f3ac1b2d4.png`).
4. Appends the image as a multipart `image` part, labeled with that filename, to the user turn before the request reaches the LLM.

The image is therefore sent through the same path as a normal multimodal attachment. Regenerations, swipes, continues, and impersonations that include the latest user turn receive it too.

The image is **not** written into the chat transcript as a stored message attachment. It is added to the model request at send time. Chat history, exports, and other clients will not show an attachment bubble.

## Storage

The saved image and its settings live in Lumiverse's per-user extension storage:

```text
{DATA_DIR}/users/{userId}/extensions/auto_image_injector/
├── config.json    # enabled flag, filename, MIME type, size
├── image.b64      # base64 image payload (no data URL prefix)
└── preview.txt    # small data URL used by the drawer preview
```

Because this directory is outside the installed extension's own folder, removing and reinstalling the extension does not delete the saved image. Reloading the page or restarting Lumiverse does not affect it either.

The extension has no other storage and does not add the image to Lumiverse's shared image gallery.

## Permissions

| Permission | Why |
| --- | --- |
| `interceptor` | Required to modify the assembled prompt before it reaches the LLM. |

Storage, drawer tabs, toasts, and frontend/backend messaging are free-tier Spindle APIs.

## Notes and limitations

- The selected model must support image input. Text-only models may reject the request or ignore the image depending on the provider.
- A very large image increases request size and latency. 10 MB is the upload limit; smaller reference images generally work better.
- The extension injects into the newest user turn present in the prompt. If a generation contains no user turn, nothing is injected.
- Most provider APIs accept inline images as data plus a MIME type and do not forward a filename. The randomized filename is carried on the injected image part and shown in the panel; the image bytes the model receives are unchanged.
- The on/off switch and saved image are independent. An image can remain saved while injection is off.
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

- **1.1.0** — Added a fresh random filename for every injected image, preserving the saved image's extension, plus a panel label showing the most recent injected filename.
- **1.0.0** — Initial release: upload, persistent per-user storage, on/off switch, drawer panel, and pre-generation image injection.