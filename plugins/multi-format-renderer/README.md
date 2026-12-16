# Multi-Format Renderer

When enabled, adds a "Content Render" node to the canvas create menu; switch between HTML, Markdown, or SVG format at the top in edit mode.

| Format | Purpose |
| --- | --- |
| [HTML](./src/nodes/html.tsx) | Preview HTML in an isolated page, reference upstream text with `{{input}}` |
| [Markdown](./src/nodes/markdown.tsx) | Switch between source editing and formatted preview, provide raw text downstream |
| [SVG](./src/nodes/svg.tsx) | Edit SVG source, display vector graphics on the canvas |

Run `pnpm --dir plugins/multi-format-renderer dev` from the repository root, then enable "Multi-Format Renderer" in "Settings → Plugins". When installing via an npm registry, use the package name `canvas-plugin-multi-format-renderer`.

The node registration entry is [src/plugin.ts](./src/plugin.ts); the node type is `multi-format-renderer:document`, and the format is stored in the node's `format` field.
