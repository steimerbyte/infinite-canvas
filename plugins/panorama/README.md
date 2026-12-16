# 360° Panorama Plugin

The plugin name, description, and contributions are registered in [src/plugin.ts](./src/plugin.ts), and the node implementation is in [src/nodes/viewer.tsx](./src/nodes/viewer.tsx). The build outputs `dist/client.js`, installed via npm package.

```bash
pnpm --dir plugins/panorama dev
```

Open the plugin manager in the Web or CLI development page to enable it, and refresh the page after code changes. Build and run `pnpm pack` before publishing; unpublished packages cannot be installed directly from a public registry.

See the [Plugin Development docs](../../apps/docs/content/docs/development/plugin-development.mdx) for the full API, themes, and installation instructions.
