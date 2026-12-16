# Minimal Plugin Template

One note node (`nodes`) and one settings tab (`settings`); name, description, version, and author are in `plugin.json`, and all contributions are registered in `src/plugin.ts`. See the [Plugin Development docs](../../apps/docs/content/docs/development/plugin-development.mdx) for other extension points.

## Local Development

Copy this directory outside the repository, using Node.js 22 or higher and pnpm 12. Generate tarballs for the SDK and shared at the repository root, or download them from the Package Plugins workflow:

```sh
mkdir -p /tmp/canvas-sdk
pnpm --dir packages/shared pack --pack-destination /tmp/canvas-sdk
pnpm --dir packages/plugin-sdk pack --pack-destination /tmp/canvas-sdk
```

Place the tarballs into the copied directory's `packages/` and write the following in `pnpm-workspace.yaml`:

```yaml
packages: ["."]
overrides:
  '@infinite-canvas/plugin-sdk': file:./packages/infinite-canvas-plugin-sdk-1.0.0.tgz
  '@infinite-canvas/shared': file:./packages/infinite-canvas-shared-1.0.0.tgz
```

Then run `pnpm install`, `pnpm build`, `pnpm pack`, and place the generated plugin package into a registry or upload and install it in "Settings → Plugins".
