# Workbench Plugins

Each directory is a workbench plugin. To create your own, copy the [Minimal Template](./template/). Plugin identity is defined by directory convention and the name in code, and all contributions are registered in `src/plugin.ts`, with implementations placed in directories by capability. See [Plugin Development Docs](../apps/docs/content/docs/development/plugin-development.mdx) for details.

| Plugin | Purpose |
| --- | --- |
| [api-stats](./api-stats/) | Model call statistics and call details |
| [themes](./themes/) | Workbench and canvas themes, sidebar layout, custom colors, and navigation entries |
| [multi-format-renderer](./multi-format-renderer/) | Multi-format renderer: HTML, Markdown, and SVG editing and preview |
| [panorama](./panorama/) | 3D panorama node |
| [director-desk](./director-desk/GUIDE.md) | 3D placement, camera framing, orbit shot layout, and storyboard handoff |
| [webdav-sync](./webdav-sync/GUIDE.md) | WebDAV connection and workspace data sync |

Run `pnpm dev` in a plugin's directory to develop a single workbench plugin. Running `pnpm build:node-plugins` at the repository root builds both node plugins, multi-format-renderer and panorama, together. The [manual packaging workflow](../.github/workflows/publish-plugins.yml) provides the official npm packages and the minimal plugin template separately.

To preview Director Desk and WebDAV Sync locally, run `pnpm --filter canvas-plugin-director-desk --filter canvas-plugin-webdav-sync run build`, refresh the dev workbench, then enable them under "Settings → Plugins".
