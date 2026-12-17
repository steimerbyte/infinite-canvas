<p align="center">
  <img src="packages/workbench/public/logo.svg" width="96" alt="Infinite Canvas logo">
</p>

<h1 align="center">Infinite Canvas</h1>

<p align="center">An independent edition based on <a href="https://github.com/basketikun/infinite-canvas">infinite-canvas</a> by basketikun, used under the <a href="LICENSE">MIT License</a>. This README documents only the additions and changes maintained in this repository — it does not duplicate the base project's documentation.</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-f97316?style=flat-square" alt="License: MIT"></a>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/node-%3E%3D22-5fa04e?style=flat-square&logo=node.js&logoColor=white" alt="Node.js 22 or later"></a>
  <a href="#install--run-new-in-this-edition"><img src="https://img.shields.io/badge/docker-compose-2496ed?style=flat-square&logo=docker&logoColor=white" alt="Docker Compose"></a>
</p>

<p align="center">
  <a href="#screenshots">Screenshots</a> · <a href="#whats-new-in-this-edition">What's New</a> · <a href="#install--run-new-in-this-edition">Install &amp; Run</a> · <a href="#credits--license">Credits &amp; License</a>
</p>

## What's New in This Edition

Everything below is an addition, change or fix on top of the base project. The full itemized history lives in [CHANGELOG.md](CHANGELOG.md).

### Canvas & Image Workflows

- **Processing node** — applies 3D `.cube` LUTs (10 curated presets, custom `.cube` import, 0–100 % mix) and image adjustments (Brightness, Contrast, Saturation, Temperature, Tint, Grayscale, Sepia, Vignette) in one stack, with live worker preview, Compare original, and Apply/Reset as single undo steps. Existing LUT-only nodes keep working unchanged.
- **Signature node** — upload a handwritten signature PNG with a transparency checkerboard preview, store the original byte-identical, download or remove it (with undo), and feed it downstream as an image resource.
- **Tags node** — generates a comma-separated tag list from a connected image with the configured text model, with a copy button and text-resource support for downstream Text, Agent and export use; an image toolbar action creates a connected Tags node and starts generation.
- **Non-destructive image transforms** — Rotate left/right, Flip horizontal/vertical and Reset transform are applied on download, export, processing and editor actions without modifying or duplicating the stored original.
- **Export dialog** — PNG, JPEG and WebP with quality, 100/50/25 % or custom aspect-locked scaling, background color when saving transparent images as JPEG, filename editing, size estimation and a visible 8192 px / 40 MP limit; processed transform results wait for full-resolution or mid-tier stages.
- **Batch export** — multi-selection “Export images” downloads checked Image, Processing and Signature nodes as a ZIP of oriented, source-format images with unique filenames, reusing the export limits; asset batch ZIPs use clean archive names and only relevant folders.
- **Canvas editing** — Align and Distribute for multi-selections, `Ctrl/Cmd+D` duplicate (36 px offset, one undo step), Group “Fit group” / “Fit to contents”, connection “Reverse direction” keeping the connection ID, and image “Swap asset” from My Assets preserving node ID, position, connections and group.
- **Quick open** — `Ctrl/Cmd+K` or `/` searches nodes by title, type, text content and prompt, and runs core view, edit and selection commands.
- **Onboarding & canvas chrome** — onboarding empty state, Shortcuts dialog, Fit all (`F`), Fit selection (`Shift+F`), 100 % zoom button, persisted minimap with adaptive bounds, background context menu (new `canvas.backgroundContext` plugin location), Node Info, automatic panning to reveal off-screen panels, and a Multi-select toolbar toggle with marquee drag (Shift/Cmd adds, Esc exits).
- **Image node toolbar** — Download, Retry, Delete and batch count badge share one wrapping row, Download falls back to the node resource in the error state, and Clear removes generated images undoably.

### AI & Local Tools

- **Optional local AI upscale** — the Upscale dialog adds an “AI (local)” engine backed by an externally installed Upscayl binary (model selection, 2×/4×, PNG/WebP); the fast browser upscaler stays the default and the AI option is hidden in Pure Web.
- **Timeouts & recovery** — stalled model requests and result downloads time out; generation results still land on the canvas while you click, pan or switch nodes; pending generations recover from completed server tasks after reload.
- **Call-script parameters** — call scripts can declare their own parameters, and the image settings panel shows those controls instead of the generic quality/size/background options (for MiniMax H3: size, aspect ratio, area, output format, compression, prompt enhancement, response format).
- **Create & prompt workflow** — a first-run hint in the Create composer opens Settings when no local channel has a model for the active creation type; “Edit with AI” opens a dialog to describe the prompt change before rewriting; generation progress is shown in the image frame rather than the prompt field.
- **Usage status widget** — a bottom-right widget shows API calls, tokens and failures recorded by the API statistics plugin.

### Local Server, Reliability & Security

- **Persistent Jobs API** — includes the read-only `storage.orphan-audit` job, which reports unreferenced files without deleting anything.
- **Asset delivery** — local asset responses support ETag/304 conditional requests, byte ranges and immutable cache headers; missing image previews are backfilled while the browser is idle.
- **Hardening** — CSP and `X-Frame-Options` headers, same-origin CORS checks, JSON/plugin/archive size limits, request validation and typed errors (`INVALID_REQUEST`, `INVALID_ARGUMENTS`, `CANVAS_DISCONNECTED`, `UNKNOWN_TOOL`).
- **Resilience** — failed saves retry automatically when the connection returns, the tab becomes visible or the page is hidden; corrupt project, task and job records are isolated with a notice instead of deleted; server shutdown closes WebSocket clients promptly.
- **Plugin SDK & accessibility** — node metadata fields, contexts, layouts and commands; ARIA roles and keyboard focus handling for menus, tabs and the settings dialog; built-in node menus and side-panel entries come from the node registry.
- **Front-end polish** — theme and font apply before first paint, routes and the Agent chat panel are code-split, and canvas overlays use shared layering, status color and shadow tokens.

### Rendering & Performance

- **Progressive rendering** — the 768 px preview appears immediately and upgrades to higher-resolution overlays after zoom settles, with per-image preview subscriptions and decode budgets.
- **Worker pool** — thumbnails, mid-tiers, LUT/adjustment previews and baking, export encoding and orientation bakes run off the main thread, with fallback to a free worker when an affinity slot is busy.
- **Caches & culling** — culling, a local mid-tier cache and image/preview caches avoid repeated decodes and downloads; panning, zooming and the minimap stay smooth on large images.
- **Interaction details** — undo/redo preserve selection for surviving nodes and connections, consecutive prompt/text typing coalesces into one undo step, and floating/selection toolbars stay clamped inside the canvas.

### Install & Deployment

- **`install.sh`** — validates the repository checkout, checks Node.js ≥ 22 and pnpm 12.6.0 (via npx/pnpm/corepack), builds with `build:cli`, deploys a self-contained app to `~/.local/share/infinite-canvas/app`, installs the `~/.local/bin/infinite-canvas` launcher and an optional desktop entry/icon (`--no-desktop` skips it).
- **Docker image** — a multi-stage root `Dockerfile` packages the CLI Local Edition as a non-root runtime with `/data` volume, port 17371 and a `/health` health check; Compose pulls `ghcr.io/steimerbyte/infinite-canvas:latest` and binds loopback only; `docker-compose.local.yml` builds locally.
- **`--host` listen option** — added with default `127.0.0.1`; `0.0.0.0` is only needed for container port binding.
- **Configurable allowed hosts** — additional LAN or reverse-proxy hostnames/IPs can be allowed through `allowedHosts` in `~/.infinite-canvas/canvas-mcp.json`, `--allowed-hosts` or `INFINITE_CANVAS_ALLOWED_HOSTS`; localhost addresses always stay allowed.
- **Pure Web image** — moved to `Dockerfile.web` (port 3000, browser-only data), kept separate from the CLI Local Edition image.

## Screenshots

All screenshots use dark theme and synthetic demo data rendered in an isolated workspace.

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/screenshots/canvas.png" alt="Canvas workspace “Aurora Visual Lab” with seven connected nodes and a Tags node" width="100%">
      <sub><strong>Canvas — “Aurora Visual Lab”.</strong> Seven nodes linked by six connections: three source images converge on a composited image, a connected Tags node shows the generated text resource, and two stylised results sit downstream. The left side panel lists nodes, while the minimap and bottom toolbar (including the new multi-select toggle) frame the 48 % zoomed canvas.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="assets/screenshots/library.png" alt="Canvas library listing six synthetic demo projects with node and connection counts" width="100%">
      <sub><strong>Library — project overview.</strong> Six synthetic demo projects (Aurora Visual Lab, Solar Bloom Campaign, Tidal Interfaces, Glass Garden Studies, Paper &amp; Ink Editorial, Coral Atlas) display their node and connection counts with per-card download, duplicate, edit and delete actions. Import canvas, New canvas and Delete all sit in the header above the grid.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/screenshots/create.png" alt="Create view with prompt composer, model selector and suggestion chips" width="100%">
      <sub><strong>Create — prompt composer.</strong> A demo editorial-poster prompt is entered in the composer with mode tabs (Agent, Image, Video, Audio), a model selector, aspect-ratio/output controls and suggestion chips above. The first-run settings hint and “Edit with AI” prompt dialog live in this workflow.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="assets/screenshots/assets.png" alt="Assets view showing folder “Default assets” with eight curated thumbnails" width="100%">
      <sub><strong>Assets — local library.</strong> The folder view “My Assets / Default assets” shows eight curated demo thumbnails (six in the first row, two in the second) with type labels and item menus. Search, type and sort filters, Batch select, New folder and Import assets sit above the grid.</sub>
    </td>
  </tr>
</table>

## Install & Run (New in This Edition)

These are the installation and deployment paths added by this edition.

> [!CAUTION]
> The CLI Local Edition requires a password login (Argon2id). Without a configured password hash the server refuses to start (`AUTH_NOT_CONFIGURED`) when it listens beyond loopback (`--host 0.0.0.0`), allows non-local `--allowed-hosts`, or sets `INFINITE_CANVAS_AUTH_LOOPBACK_BYPASS=false`. Loopback requests with a local Host header still bypass login by default so local CLI, MCP and desktop keep working, except requests with proxy forwarding headers (`X-Forwarded-For`, `X-Forwarded-Host`, `Forwarded`, `X-Real-IP`) or from a `INFINITE_CANVAS_TRUSTED_PROXIES` address; a same-host reverse proxy must forward `X-Forwarded-For` or be listed in `INFINITE_CANVAS_TRUSTED_PROXIES`. Set `INFINITE_CANVAS_AUTH_LOOPBACK_BYPASS=false` to require login on localhost too. Keep the default `127.0.0.1` binding and use a reverse proxy with HTTPS for public access.

### CLI Local Edition via `install.sh`

```bash
git clone https://github.com/steimerbyte/infinite-canvas.git
cd infinite-canvas
./install.sh
~/.local/bin/infinite-canvas serve --open
```

`install.sh` runs from a repository checkout and verifies the toolchain (Node.js ≥ 22, pnpm 12.6.0 resolved via npx/pnpm/corepack), installs dependencies, builds with `build:cli` and deploys a self-contained application to `~/.local/share/infinite-canvas/app` (`$XDG_DATA_HOME/infinite-canvas/app` when set). It creates the `~/.local/bin/infinite-canvas` launcher and installs a desktop entry and icon; pass `--no-desktop` to skip those. It creates no system services or autostart entries. To update, pull the repository and run `./install.sh` again.

- Default address: `http://localhost:17371`
- Default workspace: `~/.infinite-canvas/workspace` — override with `--data-dir`
- Options: `--port` to change the port, `--host` to change the listen address (default `127.0.0.1`; `0.0.0.0` is only needed for container port binding), `--allowed-hosts` to allow additional Host names/IPs (comma-separated; also `allowedHosts` in `~/.infinite-canvas/canvas-mcp.json` or `INFINITE_CANVAS_ALLOWED_HOSTS`)
- Password login: run `infinite-canvas auth set-password` (stores an Argon2id hash in `~/.infinite-canvas/canvas-mcp.json`, mode `0600`; password length 8–256 characters) or set `INFINITE_CANVAS_AUTH_PASSWORD_HASH` from `infinite-canvas auth hash`. `INFINITE_CANVAS_AUTH_PASSWORD_HASH` overrides the config value, and `INFINITE_CANVAS_TRUSTED_PROXIES` (comma-separated IPs/CIDRs) allows `X-Forwarded-For` for login rate limiting behind a reverse proxy
- For CLI options, MCP setup and workspace details, see [apps/cli/README.md](apps/cli/README.md).

### Docker (CLI Local Edition)

The container listens on `0.0.0.0`, so it requires a password hash. Generate one with `infinite-canvas auth hash` (same version) or from the image with `docker run --rm -i ghcr.io/steimerbyte/infinite-canvas:latest auth hash`, then set it before starting Compose (or put it in a `.env` file next to the Compose file as a single-quoted value, since `$` is otherwise interpolated):

```bash
git clone https://github.com/steimerbyte/infinite-canvas.git
cd infinite-canvas
export INFINITE_CANVAS_AUTH_PASSWORD_HASH='$argon2id$...'
docker compose up -d
```

Compose stops with a clear message if `INFINITE_CANVAS_AUTH_PASSWORD_HASH` is unset; there is no default password. The Compose file pulls `ghcr.io/steimerbyte/infinite-canvas:latest`, maps `127.0.0.1:17371:17371` (loopback only) and persists the workspace in the `infinite-canvas-data` volume mounted at `/data`. Inside the container the server runs `serve --data-dir /data --port 17371 --host 0.0.0.0`; `--host 0.0.0.0` exists solely so Docker port mapping works — keep the published host port on `127.0.0.1`. Open `http://localhost:17371` and sign in at `/login`. Session cookies are `Secure`, so browser login requires HTTPS except on `localhost`; for public access use a reverse proxy with HTTPS and set `INFINITE_CANVAS_TRUSTED_PROXIES` (comma-separated IPs/CIDRs) so rate limiting can evaluate `X-Forwarded-For`; the proxy must forward `X-Forwarded-For` or be listed in `INFINITE_CANVAS_TRUSTED_PROXIES` so proxied requests never inherit the local loopback bypass. The image includes a health check against `/health`, which stays reachable for direct loopback health checks even with loopback bypass disabled.

To build the image from the current source instead:

```bash
docker compose -f docker-compose.local.yml up -d --build
```

This builds the root `Dockerfile` (multi-stage, non-root runtime, `/data` volume, port 17371, `/health` check) as `infinite-canvas:local` with the same loopback binding, volume and required password hash. The Pure Web Edition is a separate browser-only image built from `Dockerfile.web` (port 3000, data in the browser) and is not part of the CLI Local Edition image.

> [!WARNING]
> Keep the container's published host port on `127.0.0.1` unless a reverse proxy with HTTPS sits in front of it. Password login is enabled, but the local edition is single-user and session cookies only work over HTTPS in browsers (except `localhost`).

## Credits & License

This is an independent project based on [infinite-canvas](https://github.com/basketikun/infinite-canvas) by basketikun, used under the [MIT License](LICENSE). The original copyright notice (© 2026 basketikun) in `LICENSE` remains unchanged; the additions and changes described above are maintained in this repository.

The project uses the [MIT License](LICENSE). Anyone is free to use, copy, modify, distribute, sublicense and commercially use it, including in closed-source products.
