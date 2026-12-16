# Infinite Canvas Desktop

Run from the repository root:

```bash
pnpm install --frozen-lockfile
pnpm dev:desktop
```

The desktop app opens the CLI workbench in an Electron window; source development uses the CLI's Vite hot reload directly. It uses the same `~/.infinite-canvas/workspace` and port 17371 as the CLI by default. To use another workspace, run `pnpm dev:desktop --data-dir /absolute/path --port 17372`. A workspace can only be opened by one server; exit the CLI or desktop app first before switching entry points.

Projects, assets, model channels, plugins, and MCP connections are all handled by the same local server. After the window is closed and leaving is allowed, the desktop app waits for the server to exit and release the directory. When closing the window, if the canvas or settings are still saving, you can go back to the workbench and wait, or choose to discard changes.

If startup is affected by plugins, exit the original process and open the original workspace with `pnpm dev:desktop --skip-plugins`; third-party plugins are skipped for this session while data and enabled selections are preserved. Enter Plugin Settings to re-enable them one by one; related video tasks remain paused—continue only after confirming the plugin is available.

Running `pnpm build:desktop` first builds the CLI, then packages the desktop app for the current system and architecture into `apps/desktop/dist/`. The app includes the CLI's production UI, server, and runtime dependencies. The first development start or build needs to download Electron for the corresponding platform. Signing, installers, and auto-update remain to be handled in the release phase.
