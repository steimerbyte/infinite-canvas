# Infinite Canvas CLI

The CLI is the complete local workbench, with its own UI entry point, routes, and build; it reuses canvas capabilities from the plain Web build through the workbench. Projects, assets, generation records, chats, scripts, and plugin data are written to the specified directory. The desktop app uses the same UI, services, and workspace.

## Startup

> The local CLI version is intended for personal local use only. Do not deploy it to a server or expose it to others. The local version has no login protection; once exposed, anyone who can access it can view works, use your model keys, and run code on this computer. For multi-user access, build on it yourself or deploy the plain Web version.

Requires Node.js 22 or later:

```bash
git clone https://github.com/steimerbyte/infinite-canvas.git
cd infinite-canvas
./install.sh
~/.local/bin/infinite-canvas serve --data-dir ~/Canvas --open
```

`install.sh` builds the CLI local edition and installs it self-contained into `~/.local/share/infinite-canvas/app`, creates the `~/.local/bin/infinite-canvas` launcher, and adds a desktop entry and icon (`--no-desktop` skips the desktop entry and icon). To update, update the repository and run `./install.sh` again.

The default directory is `~/.infinite-canvas/workspace`, and the default port is `17371`; pass `--port` if needed. Without `--open`, open the "Open address" shown in the terminal in a browser. The server binds to `127.0.0.1` by default; `--host` changes the listen address and is only needed for container port binding (`--host 0.0.0.0`). Because the local edition has no login protection, do not bind it to a public interface.

The server accepts only localhost Host headers by default. Add LAN or reverse-proxy hostnames/IPs with `--allowed-hosts 192.168.1.10,canvas.example.com`, the `INFINITE_CANVAS_ALLOWED_HOSTS` environment variable, or `"allowedHosts": ["192.168.1.10", "canvas.example.com"]` in `~/.infinite-canvas/canvas-mcp.json`; restart the server after editing the config file. Schemes, ports and trailing slashes in entries are ignored; `localhost`, `127.0.0.1` and `[::1]` always stay allowed. HTTPS origins are accepted behind a TLS-terminating proxy that preserves the Host header.

To start from source (in the repository root):

```bash
pnpm install --frozen-lockfile
pnpm dev --data-dir ~/Canvas --open
```

The UI hot-reloads via Vite, and the server auto-restarts via tsx watch; no pre-build is needed. Pages, hot reload, and local requests share one port.

Press Ctrl+C to stop; the server finishes accepted writes and releases the directory lock. Two processes cannot write to the same directory at once. If a server is already running for the same directory, running `serve` again uses the existing server, and `--open` opens its page. Even after an abnormal exit, the system releases the directory lock automatically, so you can restart directly; do not delete the `.canvas.lock` file.

If a plugin causes startup problems, stop the current server and run the same command with `--skip-plugins` added. This skips third-party plugins for the session while keeping your enabled selections, projects, and assets; you can enter Plugin Settings and re-enable them one by one. Related video tasks are paused and their records preserved.

Channel, model key, WebDAV, and object storage configurations are saved in the workspace private directory; model calls are executed by the local server. The page initiates actions and queries tasks; generation is not guaranteed to continue after closing the page. Media is not automatically reclaimed; you can clean up unreferenced files in "Settings → Local Storage". Keep the entire data directory when backing up.

## MCP Connection

Built-in chat does not need MCP. External agents use "Settings → Agent Configuration" in the page or the MCP configuration printed in the terminal: the `mcp` subcommand reads `~/.infinite-canvas/canvas-mcp.json` and connects to an already started server.

```bash
~/.local/bin/infinite-canvas mcp
```

Use `infinite-canvas mcp` when `~/.local/bin` is in your `PATH`.

When running from source, the configuration printed in the terminal uses absolute paths to the current Node, tsx, and entry point. You can also use the HTTP MCP address `http://127.0.0.1:17371/mcp`. The plain Web version does not support external agent connections.

Canvas tools require the target page to stay open. After the first read, keep `clientId` and `projectId` and pass them in subsequent calls; when switching projects or disconnecting, the tools will not hand over to another canvas.

## Docker

The repository root `Dockerfile` builds this CLI local edition and runs `serve --data-dir /data --port 17371 --host 0.0.0.0` inside the container.

```bash
docker compose up -d
```

Then open `http://localhost:17371`. The Compose file uses `ghcr.io/steimerbyte/infinite-canvas:latest`, binds the host port to `127.0.0.1:17371` only, and keeps the workspace in the `infinite-canvas-data` volume mounted at `/data`. To build the image locally:

```bash
docker compose -f docker-compose.local.yml up -d --build
```

The local edition has no login protection; never expose the container port publicly. The health endpoint is `/health`.

## Packaging

```bash
pnpm --dir apps/cli pack
```

Packaging automatically runs the build; to build only, use `pnpm build:cli` in the root directory. The build first generates `ui/dist`, then bundles the server and shared code into `dist/index.js`, and copies the UI to `dist/ui`; the repository source is not needed at runtime. To verify the package locally: `npx -y --package=./basketikun-infinite-canvas-<version>.tgz infinite-canvas serve`.

[Architecture docs](../docs/content/docs/development/local-server-architecture.mdx) · [MCP development notes](../docs/content/docs/development/canvas-mcp.mdx)

## Plugin Installation

```bash
infinite-canvas plugin registry https://raw.githubusercontent.com/basketikun/infinite-canvas/plugins-dist-v1/index.json --data-dir ~/Canvas
infinite-canvas plugin add <package-name>@<version> --data-dir ~/Canvas
infinite-canvas plugin list --data-dir ~/Canvas
infinite-canvas plugin disable <plugin-ID> --data-dir ~/Canvas
infinite-canvas plugin remove <plugin-ID> --data-dir ~/Canvas
```

The plugin registry is saved per workspace and can also be set via `add --registry <url>`. The CLI and the management page share the installer; plugins are extracted to `plugins/<plugin-id>/` in the workspace. Use the CLI after stopping the server occupying the workspace; while it is running, use plugin management in the page.

Packages must include a prebuilt entry `dist/client.js` (or `client.js` at the root), and the plugin id is taken from the package name. Installation does not run lifecycle scripts; client/host versions are paired, and local capabilities use the existing authentication. Official examples and the SDK have not yet been published to public npm; see the [plugin development docs](../docs/content/docs/development/plugin-development.mdx) for the package format and release preparation.
