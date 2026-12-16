# AGENTS.md

This document constrains AI and automated development behavior in this project. During development, follow this file first, then the user's current message.

## Basic Principles

- Read existing code before making changes, and prefer reusing the project's existing structure and conventions.
- Keep code to a minimum number of lines; if something can be implemented simply, do not introduce complex abstractions.
- For general-purpose capabilities such as standard formats, protocols, parsing, compression, encryption, and dates, prefer mature, stable libraries rather than hand-written low-level implementations, unless the user explicitly requests otherwise or an existing project implementation must be reused.
- Do not write lots of branches "to be compatible with more scenarios"; implement only what is currently clearly needed.
- The project has not launched yet, so backwards compatibility with old data is not needed. When changing local storage structures, modify them directly according to the new design; do not add legacy-field compatibility or data migration fallbacks unless the user explicitly requests it.
- After writing code, there is no need to check syntax or run builds; the user will do that themselves.
- Automated tests cover only the plugin system (SDK, host loading and installation, individual plugins) and the model invocation protocol (call scripts). Do not add tests for other features; when changes make other tests obsolete, delete them directly.
- When automatically running Node behavior regressions that include workbench plugin tests, use `--test-skip-pattern="Built plugin shares host React"` to explicitly skip temporary plugin bundling, and verify the actual executed items in the log before reporting counts.
- Do not modify unrelated files, and do not refactor opportunistically.
- If the workspace already contains user changes, do not roll them back or overwrite them; only add modifications within the necessary scope.
- Commit multi-part changes to Git in separately reviewable stages; do not mix different stages into one commit.

## Recording Repeated Reminders

- If a problem keeps coming up during development, or the user repeatedly reminds you of the same consideration, add that consideration to this file.
- When adding it, write a clear, actionable rule; avoid vague descriptions.
- New rules belong in the most relevant section; if no suitable section exists, put them in "Project Notes".

## Frontend Conventions

- Deliver UI refactors by area; developers verify light/dark themes, keyboard, focus, hints, and close behavior against the changes. When the user asks for unified acceptance, record pending items and move on to the next item.

- The main app, docs site, and Canvas Agent all use pnpm to install dependencies and run scripts, and maintain only pnpm lockfiles. Frontend tests use the Node.js native test runner and do not depend on Bun.
- The frontend uses Vite, React, React Router, TypeScript, Tailwind CSS, and Zustand.
- The workbench and plugins share the SDK's shadcn/ui controls, imported on demand from `@infinite-canvas/plugin-sdk/ui/<component>`. For menus, dialogs, and other places that need to directly compose low-level interactions, follow the project's existing `radix-ui` usage.
- Image, video, audio, and plain-text generation go through ModelAdapter; channel storage and model lists go through ChannelAdapter; the two entry points inject the browser or HTTP implementation respectively. Shared script execution and built-in call scripts live in `packages/model-runtime/` (built-in call scripts in `packages/model-runtime/src/call-scripts/`), and local model services live in `packages/server/src/models/`. Business storage goes uniformly through StorageAdapter; business modules do not bind directly to IndexedDB or disk.
- In channel settings, the new-channel view is determined solely by whether the current channel already has models: when there are no models, always show the sponsor card and fetch entry; changing the channel name, service address, API key, or list format must not switch the layout or hide the sponsor. Grouping and the model list appear only after actually fetching or manually adding models.
- Browser-specific local proxy settings are shown only in pure Web mode; CLI/Desktop automatically use their own service and do not read that proxy toggle or require a separate proxy. WebDAV, remote assets, and resource downloads choose the request path through NetworkAdapter; do not just hide the entry while leaving browser cross-origin requests in place. The UI shows environment-specific options only where they genuinely differ; do not add a generic capability-assembly framework.
- WebDAV and object storage configuration is saved through WorkspaceConfigAdapter and a separate store: pure Web uses localforage, local mode uses workspace-private configuration. Browser preferences do not duplicate persistence of these fields. Wait for save receipts before using, importing, or exporting configuration; local model execution reads workspace configuration directly.
- Storage statistics and content browsing go through StorageInspectionAdapter; pages use business categories and do not bind to table names or disk paths. Local mode distinguishes workspace file size from the disk space it occupies; private configuration only summarizes usage; when an image preview is missing, do not automatically read the original image.
- `shared` holds cross-platform common contracts, including runtime configuration, general storage, model scripts, and plugin metadata; `shared/src/canvas/` holds the canvas schema, tool definitions, and pure document operations. `shared` must not depend on React, DOM, Node, or application state; callers explicitly declare workspace dependencies as needed, do not reference source code across app directories, and do not keep legacy path forwarding files.
- Workbench plugins live in `plugins/<plugin-name>/`; plugins for external Agents such as Codex and ZCode live in `agent-plugins/<plugin-name>/`.
- Workbench plugins use API v3; when a plugin or node writes to the canvas through a transaction, wait for or return the write receipt before performing operations that depend on that write. Clients register uniformly via `src/plugin.ts`, which contains only imports and `export default definePlugin({...})`, and assemble contributions through `contribute(point, { id, value })`. Commands, nodes, pages, sidebars, settings, and layouts each have their own same-named contribution directory; startup cleanup goes in `src/setup.ts`, and public extension points and capability contracts go in `src/api/`; create directories according to actual capabilities. Adding business extension points does not modify the host's category whitelist; static and dynamic registration share the SDK runtime. See `apps/docs/content/docs/development/plugin-development.mdx` for detailed conventions.
- Put global or cross-page state preferentially in `packages/workbench/src/stores/`.
- For state/actions already in a global store or global hook, components should use the corresponding store/hook directly when needed; do not pass props through layer after layer "to keep components pure", and avoid passing too many parameters to a single component.
- Do not pass global things such as global components, global constants, or global configuration through props or parameters layer by layer; get them directly from the corresponding global entry wherever needed.
- For UI side-effect actions repeated across multiple pages, such as copying text with a toast, downloading with a toast, or a unified confirmation dialog, prefer extracting a global hook under `packages/workbench/src/hooks/`; do not put it in a store unless it is genuinely shared/subscribed state.
- Web and CLI are separate products, maintaining entry points, routing, navigation, and product pages in `apps/web/src/` and `apps/cli/ui/src/` respectively; shared business pages, layouts, components, and adapters live in `packages/workbench/src/`. CLI does not depend on Web's source directory or build output; CLI daily development runs source directly with hot reload and must not require a prior build; the UI is bundled only for releases. `shared` continues to maintain a pure-data and pure-logic boundary.
- Canvas pages live in `packages/workbench/src/pages/canvas/`, canvas components in `packages/workbench/src/components/canvas/`, canvas state in `packages/workbench/src/stores/canvas/`, and canvas utility functions in `packages/workbench/src/lib/canvas/`.
- Organize pages by directory, e.g. `packages/workbench/src/pages/image/index.tsx`; when a page has only one main business component, write it directly in the corresponding page entry instead of splitting out a `Manager` component and passing a pile of props.
- Do not add components that only forward, such as `return <X>{children}</X>` or merely renaming and passing through props; use the real component directly at the usage site or write the logic in the current file.
- Page-private hooks live under the corresponding page directory, e.g. `admin/assets/use-admin-assets.ts`; only hooks genuinely reused by multiple pages go in the outer `hooks/`.
- Admin page-private components go in each page's own `components/` directory, e.g. `admin/assets/components/`, `admin/prompts/components/`; do not put single-page components in the shared `admin/components/` directory.
- Workbench default light/dark colors are centralized in `packages/workbench/src/styles/globals.css`. Theme plugin colors are applied to the document root by `AppProviders` via `appearanceVariables`.
- Admin pages, tables, and overlays such as menus and selectors share host semantic colors such as `bg-popover`, `text-popover-foreground`, and `bg-accent`; hover and selected states follow the corresponding control's styles.
- Prefer function components and existing hooks; do not add large state-management solutions.
- Prefer `lucide-react` for UI icons, including plugin node, toolbar, and button icons; do not use emoji or text symbols (such as ✎, ↔) as icons.
- Keep UI copy in English.
- Do not pile too much unrelated logic into components; extract complex logic into utility functions or small components in the same directory.
- Prefer component-managed styles; for component-private styles, prefer Tailwind className or a small amount of inline style; do not add lots of global CSS for a single component.
- Global CSS contains only base variables, global resets, cross-page shared styles, and a small amount of necessary third-party overrides; do not pile page-private styles into `globals.css`.
- Keep code short and direct; split fewer unnecessary components, do fewer multi-layer prop passes, and avoid piling up more code for abstraction.
- When frontend business data needs browser-local persistence, use `localforage` by default; use `localStorage` only for tiny simple configuration, never for business lists, generation records, images, base64, or large JSON.

## Canvas UI Conventions

- Canvas frontend UI must follow the current canvas theme.
- Canvas controls read the current mode from `useThemeStore` and use canvas colors provided by `canvasThemes`. Plugin nodes use the `theme` passed in by the host.
- Do not hardcode colors such as black/white, stone, or slate that cause inconsistency between light and dark themes.
- When adding canvas buttons, dialogs, or overlays, prefer reusing the existing toolbar, node panel, and `CanvasDialog`.
- The canvas top toolbar and status information should prefer a minimal flat style: no borders, no shadows, no pill backgrounds, blending into the overall background, downplaying the button feel, keeping only slight hover feedback, and staying clean, modern, and visually lightweight.
- The left side of the canvas bottom bar holds canvas actions such as upload; the node area holds built-in nodes and the extension menu. Plugin actions go into the extension menu; do not keep long-text buttons resident in the bottom bar.
- The compact status bar keeps only key metrics resident on a single centered line; detailed stats and full values go in hover tooltips, without an extra line repeating totals and percentages.
- For node/element thumbnail containers in lists such as the left canvas panel, non-image types (text, config, video, audio, etc.) must not use gray backgrounds like `theme.node.fill` (`#e7e5df`/`#292524`); show icons directly without a background, avoid unnecessary background color, and keep it clean.
- Action buttons inside the canvas (such as "Add", "Export", and "Select" in panels) default to a flat, background-free style: transparent background with only slight `hover:bg-black/5 dark:hover:bg-white/10` feedback, expressed via icon + text; do not use gray fills like `theme.toolbar.activeBg` (`#e7e5df`/`#3a3631`) or `theme.node.fill` as button background. Gray `activeBg` is allowed only for highlighting states such as "selected"; do not use it as ordinary decorative background.
- Image node sizing logic must respect the original aspect ratio unless the feature explicitly requires free-form resizing.
- Canvas interactions such as batch generation, multi-image display, and the assistant panel should be as simple as possible and should not occupy too much canvas space.

## Documentation Conventions

- Keep README concise: include only project introduction, core features, quick start, and documentation entry points.
- `apps/docs/index.md` holds the documentation index for AI use; do not put it inside the `apps/docs/content/docs/` content directory.
- Detailed feature introductions go in `apps/docs/content/docs/overview/features.mdx`.
- Follow-up to-dos go in `apps/docs/content/docs/progress/todo.mdx`.
- Items that are implemented but still need user testing confirmation go in `apps/docs/content/docs/progress/pending-test.mdx`.
- `apps/docs/content/docs/progress/pending-test.mdx` records which testable changes were actually made in this version; `CHANGELOG.md`'s `Unreleased` keeps only version-level summaries of those changes, avoiding copying implementation details line by line.
- In `CHANGELOG.md`, entries for the same version are listed line by line with no blank lines between entries; keep blank lines before and after version headings.
- After every significant change (adding/adjusting/removing features, interfaces, or tools that affect user-perceivable behavior), append an entry under `Unreleased` in `CHANGELOG.md`, classified with the `[Added]` / `[Changed]` / `[Fixed]` / `[Improved]` prefix, summarized in one sentence; pure internal refactors, formatting, and small changes with no user-perceivable impact may be omitted.
- After each todo item is completed, first move it from `apps/docs/content/docs/progress/todo.mdx` to `apps/docs/content/docs/progress/pending-test.mdx`. After the user confirms acceptance, update `apps/docs/content/docs/overview/features.mdx`.
- Before finishing each task, check and update `apps/docs/content/docs/progress/todo.mdx` and `apps/docs/content/docs/progress/pending-test.mdx` according to the actual changes; if features or to-dos did not change, also confirm no modification is needed.
- Do not write expiry dates in documentation unless the user explicitly requests recording a specific time.

## Release Process

- When releasing, first organize `CHANGELOG.md`'s `Unreleased` changes into a new version entry, and keep an empty `Unreleased` heading.
- Bump the version by one from the current version and update the root `VERSION`.
- Commit all uncommitted code to Git.
- After committing, tag the current commit with the latest version number, e.g. `v0.0.5`.
- Do not run compilation, tests, or builds during the release process unless the user explicitly requests it.

## PR Review and Handling

- When reviewing a PR, judge "value of the requirement" and "implementation quality" separately and give separate conclusions; poor implementation does not mean the requirement is unwanted, and a valuable requirement does not mean the current code can be merged.
- Judge the value of a requirement separately in light of project direction, user scenarios, existing capabilities, and future plans; when it cannot be determined from project context whether it is needed, ask the user, and do not infer that a requirement is unneeded solely from code quality, author, or change size.
- Implementation quality focuses on correctness, security, scope of changes, duplicate code, unrelated files, reuse of existing structure, maintainability, tests and documentation, and conflicts with the latest `main`. Changing dozens of files, suspected AI mass generation, or lots of duplicate code are only signals for extra review or rejecting the current implementation, and cannot alone justify dropping the requirement.
- For PRs where "the requirement is valuable but the implementation is unacceptable", prefer asking the author to revise, extracting useful ideas and redoing it yourself, or keeping the requirement as an issue/todo; do not dismiss the requirement along with it.
- Before suggesting closing a PR, first explain to the user separately the requirement value, implementation quality, salvageable ideas, and proposed handling, and obtain explicit user confirmation; when closing in bulk, also let the user clearly see whether each PR's requirement still needs to be kept.
- You may review, fix, test, and prepare commits on an independent branch first; any operation merging into `main` must first explain the fixes, test results, risks, and conflicts, and obtain explicit user consent. Force-pushing a PR author's branch also requires explaining the impact and obtaining consent in advance.

## Project Notes

- The project does not consider multi-user or multi-window collaboration and does not introduce CRDT, Yjs, or migrate canvas state authority for collaboration; the web page holds live editing state, the local service handles persistence, and MCP web/project binding is retained. Multiple windows may be open; the last saved content currently wins, with no overwrite blocking and no content-update prompt triggered by ordinary saves in another window.
- Built-in video scripts keep one entry per protocol by default; text-to-video, image-to-video, first/last frame, etc. are selected within the script by model and reference assets, without splitting cards by model version or input combination; independent operations such as editing and extending are provided per explicit user request.
- Model call failures in both web and local mode are mapped uniformly by `toModelError` in `packages/model-runtime/src/execute.ts`: show the upstream original error whenever possible, taking in order the model service's error description, plain-text response, and request failure reason (such as `Network Error`, `Request failed with status code 502`); only when none is available show a fixed message by error code from `shared`, without adding an extra Chinese explanation wrapper; local program addresses, stack traces, and internal exceptions are not shown, and diagnostics are written to private logs.
- Call scripts prioritize readability: multi-field objects such as request configuration and request bodies have one field per line with layered indentation for nested content; long conditions and chained calls are split across lines, and conditions and loops use code blocks; do not compress source code to reduce line count. Built-in scripts, new templates, and script-writing instructions stay consistent.
- Before adding or adjusting boundary values that change actual behavior—such as timeouts, retry counts, size limits, or concurrency caps—first explain to the user the applicable stage, default value, and failure handling, and obtain confirmation; do not silently add rule-of-thumb values as if they were pure internal implementation.
- In pure Web mode, business data is stored in the browser; in CLI server mode, it is stored in the directory selected at startup; model channel credentials are stored by the browser channel adapter or local private configuration respectively. Neither mode may be misrepresented as supporting cloud sync, and disconnection must not silently switch storage.
- In pure Web mode, model keys live in the browser and the browser requests model services directly; in local mode, the service stores model keys and executes requests, and pages only read the configured status of model keys. WebDAV and object storage credentials are stored by runtime mode, read into memory for use by auth pages, and included in full configuration backups; ordinary canvas exports, WebDAV business syncs, and plugin packages do not contain configuration credentials.
- Docker static asset paths are still a todo item; do not overpromise in documentation that production deployment is fully verified.
- Built-in chat uses channel text models and the AI SDK Agent Loop to execute web canvas tools; pure Web connects directly to models, local mode transmits model requests through the service without sending tool functions to the service; external Agents reuse the same tool definitions and operation logic via MCP, without starting or forwarding local Agent sessions, and no legacy CLI compatibility layer is kept. External connections are unified in the "Agent Configuration" page in top settings; do not add a separate connection dialog.
- Canvas chat history is saved per project and session through StorageAdapter: Web uses browser localforage, local mode uses the workspace directory; tool calls are bound to the originating web page and project; switching projects or manually stopping interrupts the current conversation and must not redirect it to another canvas. External MCP disconnection does not affect built-in chat.
- Development plugins must use the latest build output on every build and reload; client code, name/description, introduction, and icon update together; mixing new code with old files is forbidden.
- During local startup or browser acceptance checks, do not close browser windows or tabs the user already has open; for automated verification use an independent test page to avoid interrupting the user's current page and conversation state.
