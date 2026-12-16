# Infinite Canvas CLI

The CLI is the complete local workbench, with its own UI entry point, routes, and build; it reuses canvas capabilities from the plain Web build through the workbench. Projects, assets, generation records, chats, scripts, and plugin data are written to the specified directory. The desktop app uses the same UI, services, and workspace.

## Startup

> The local CLI version is intended for personal local use only. Do not deploy it to a server or expose it to others. The local version has no login protection; once exposed, anyone who can access it can view works, use your model keys, and run code on this computer. For multi-user access, build on it yourself or deploy the plain Web version.

Requires Node.js 22 or later:

```bash
npx -y @basketikun/infinite-canvas@latest serve --data-dir ~/Canvas --open
```

The default directory is `~/.infinite-canvas/workspace`, and the default port is `17371`; pass `--port` if needed. Without `--open`, open the "Open address" shown in the terminal in a browser.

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
npx -y @basketikun/infinite-canvas@latest mcp
```

When running from source, the configuration printed in the terminal uses absolute paths to the current Node, tsx, and entry point. You can also use the HTTP MCP address `http://127.0.0.1:17371/mcp`. The plain Web version does not support external agent connections.

Canvas tools require the target page to stay open. After the first read, keep `clientId` and `projectId` and pass them in subsequent calls; when switching projects or disconnecting, the tools will not hand over to another canvas.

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
