# Plugin SDK

The development package for Infinite Canvas workbench plugins, providing `definePlugin`, extension points, commands, type definitions, UI controls, and build scripts.

See the [plugin development docs](../../apps/docs/content/docs/development/plugin-development.mdx) for full development, debugging, and publishing instructions, [plugins/template](../../plugins/template/) for a minimal example, and [plugins/](../../plugins/) for more implementations.

## Import Paths

| Path | Contents |
| --- | --- |
| `@infinite-canvas/plugin-sdk` | `definePlugin`, `contribute`, `defineCommand`, `defineExtensionPoint`, `defineCapability`, and all types |
| `@infinite-canvas/plugin-sdk/builtin` | Built-in extension points, public commands, and host capabilities |
| `@infinite-canvas/plugin-sdk/ui/<component-name>` | shadcn/ui controls consistent with the workbench |
| `@infinite-canvas/plugin-sdk/build` | `buildPlugin(import.meta.url)` build script |
