# Item #104 — Functional design system, dark/light and desktop/mobile browser evidence

Date: 2026-12-20 (UTC). Branch: `main` (uncommitted worktree at time of capture). Scope: Functional Design pass across the Workbench (Login, app shell/Home, appearance settings, keyboard/focus, surfaces, seeded Home/Gallery/Assets/Canvas workspace, light + dark, desktop 1440×900 and mobile 390×844, reduced motion) plus a static style audit of Workbench `src`, `plugin-sdk/ui` and the Login inline CSS.

## Verdict

- **Final browser run: PASS** — 45/45 checks passed, 37 screenshots, 0 uncaught page exceptions, `observations: []`, redaction scan 0 findings, cleanup verified (`authStopped`, `seededStopped`, profile and both data dirs removed).
- **Static style audit: PASS** — `ok: true`, findings `[]`; 0 legacy palette utility classes, 0 `transition-all`, 0 non-zero radius utilities/declarations, 0 legacy elevation shadows, only local bundled fonts, hardcoded color literals limited to the token file plus 6 documented Canvas/document/rendering exceptions; reduced-motion CSS now includes universal `*, *::before, *::after` duration rules under both `@media (prefers-reduced-motion: reduce)` and `:root[data-reduce-motion="on"]`, plus 2 decorative `animation: none !important` rule blocks.
- **Reduced-motion fix verified**: sidebar nav link (`Canvas`) transition duration goes from `0.2s` (normal) to `1e-05s` with in-app Reduce motion on and `1e-05s` under `prefers-reduced-motion: reduce` media emulation; `.fd-skeleton` probe animation goes from `fd-skeleton-sweep` / `7s` / `infinite` to `none` / `0s` / iteration `1`; ambient field goes from `fd-wafer-breathe` / `26s` to `none` / `0s` / transform `none`; primitive button transition goes from `0.3s` to `1e-05s`. Measurements: `measurements.motionLinkInApp`, `measurements.motionLinkMedia`, `measurements.motion`; `observations: []`.
- **Redaction scan: 0 findings** over all text files under `docs/evidence/**` (including `raw-evidence.json`, console/network logs, `style-audit.json`, this report and the #103 report) using `.omp/evidence/item103/browser/lib/redact.mjs` `scanEvidenceFile`.
- Raw machine-readable output: `docs/evidence/item104/raw-evidence.json`; static audit output: `docs/evidence/item104/style-audit.json`. Run log: `.omp/evidence/item104/browser/final/run.log`; audit log/script: `.omp/evidence/item104/browser/final/style-audit.log` and `.omp/evidence/item104/browser/style-audit.mjs` (gitignored).

## Environment

| Item | Value |
| --- | --- |
| Browser automation | Headless Chrome `~/.omp/puppeteer/chrome/linux-157.0.8103.78/chrome-linux64/chrome` via local CDP harness (no new dependencies) |
| Node | v22.24.0 |
| Auth isolated dev server | `--skip-plugins`, auth enabled, port 46037, dataDir `/tmp/item104-final-auth-run-2iJacS/data`, startup 1870 ms |
| Seeded isolated dev server | `--skip-plugins`, auth disabled with temp seeded fixture, port 34603, dataDir `/tmp/item104-final-seed-run-y42iRP/data`, startup 2023 ms |
| Browser profile | fresh `/tmp/item104-final-chrome-*` profile (removed after run) |
| Viewports | Desktop 1440×900, Mobile 390×844 (`mobile: true`) |
| External requests | Blocked deterministically via `Network.setBlockedURLs`: `*://linux.do/*`, `*://cdn.jsdelivr.net/*`, `*://raw.githubusercontent.com/*`, `*/api/network*` |
| Isolation | No production data, no owner browser profile, no production server/container touched. Both dev servers used temp data dirs only. |
| Capture | Run start `2026-12-20T22:28:27.922Z`, generated `2026-12-20T22:29:45.153Z` |

Two isolated servers were needed: the auth server verifies the real Login page/redirect/failed attempt and empty-workspace surfaces; the seeded server hosts the temp fixture because seeding without a session cannot POST to an auth-enabled server.

## Seeded fixture

Built by the shared #103 fixture (`seedFixture`, contract `v2-origin-source`) in a temp data dir; 21 original mtimes applied for deterministic timestamps.

| Counter | Value |
| --- | --- |
| Live projects / tombstoned projects | 4 / 2 |
| Image records (gallery metadata) | 5 |
| Library assets | 10 |
| Originals / previews / other binaries | 21 / 12 / 4 |
| Seeded canvas nodes | 22 |
| Gallery items expected / returned | 23 / 23 |
| Contract detected | `v2-origin-source` |
| Excluded cases (by design) | 16 |

## Checks (all 45 PASS)

### Login and session (checks 1–7)
- **Seed clean** (`#1`): 23 expected/returned gallery items, 4 live projects, 22 seeded nodes, 16 excluded cases.
- **Redirect + autofocus + security headers** (`#2`): `/` redirects to `/login`; `200`, `#password` autofocus (`activeElementId: "password"`). Headers: CSP `default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`, `referrer-policy: same-origin`, `x-frame-options: DENY`, `x-content-type-options: nosniff`, `cache-control: no-store`.
- **Static minimal login** (`#3`): `scriptCount: 0`, `styleCount: 1`, only same-origin `/favicon.ico` resource; `main`/`input`/`button` radius `0px`; h1 display stack falls back to Inter/Arial; button and input use `--fd-*` font stacks.
- **Login dark/light tokens** (`#4`): dark `color-scheme: dark`, body `rgb(8, 9, 11)`, card `rgb(26, 26, 26)`, h1 `rgb(237, 237, 237)`, button `rgb(255, 255, 255)`; light `color-scheme: light`, body `rgb(245, 245, 244)`, card `rgb(255, 255, 255)`, h1 `rgb(12, 10, 9)`, button `rgb(12, 10, 9)`. Input backgrounds dark `rgb(12, 12, 12)` / light `rgb(236, 234, 231)`; card shadow only inset bevel (`rgba(255, 255, 255, 0.07) 0 1px 0 0 inset` dark).
- **Login mobile** (`#5`): 390×844 card rect `[24,259,342,325]`, `scrollWidth === innerWidth === 390` in dark and light.
- **Wrong-password error** (`#6`): one failed attempt stays on `/login` with `.error` `role="alert"`, text “Incorrect password.”, color `rgb(255, 107, 107)`, background `rgba(255, 107, 107, 0.12)`, radius `0px`. The actual password value is not recorded.
- **Real login** (`#7`): form POST succeeds, lands at `/` with no non-app requests.

### Shell, Appearance, motion and keyboard (checks 8–23)
- **Default shell** (`#8`): root `data-theme="dark"`, `data-theme-mode="dark"`, `data-background-gradient="on"`, `data-reduce-motion="off"`, `dark` class, `color-scheme: dark`, body background `rgb(8, 9, 11)`, ambient element present; Home mode buttons `Create` (pressed) / `Canvas` / `Gallery`; sidebar nav `Canvas`, `Create`, `Assets`, `Prompts`; heading “Good evening, what would you like to create today?”; composer and Settings hint present.
- **Keyboard reach + focus ring** (`#9`): Tab reaches Settings trigger after `Infinite Canvas`, `Collapse sidebar`, `Canvas`, `Create`, `Assets`, `Prompts`, …; focus-visible ring `solid 1px` with computed `oklab(0.999994 0.0000455678 0.0000200868 / 0.35098)`, offset `2px`.
- **Settings modal** (`#10`): Enter opens `role="dialog"` with `aria-modal="true"`, focus inside; tabs `Channels`, `Agent settings`, `Plugins`, `Appearance`, `Object storage`, `Preferences`, `Prompt sources`, `Local storage`; Appearance shows mode buttons `Light`/`Dark`/`System` (`Dark` pressed), switches `Background gradient` (checked) and `Reduce motion` (unchecked), empty theme/layout plugin copy, disabled Restore buttons.
- **Light mode** (`#11`): clicking `Light` updates root dataset `{theme:"light", themeMode:"light", backgroundGradient:"on", reduceMotion:"off"}`, removes `dark`, `color-scheme: light`, body `rgb(245, 245, 244)`, ambient stays present.
- **Esc close + focus restore** (`#12`): `Esc` closes the dialog and returns focus to the Settings trigger (`ariaLabel: "Settings"`, not inside dialog).
- **Gradient off/on** (`#13`, `#14`): switch toggles `data-background-gradient="off"` and removes the ambient element (`hasAmbientElement: false`), then back to `"on"` and restores it.
- **Reduce motion via keyboard Space** (`#15`): Switch toggles to `data-reduce-motion="on"`; toggles back off in `#18` with Space. Focus outline on the switch is visible (`1px` focused, `3px` resting token width).
- **Runtime reduced-motion values** (`#16`, `#17`, `#19`, `#20`): see raw value table below; both in-app setting and emulated `prefers-reduced-motion: reduce` set primitive/overlay/dialog/plate/sidebar-link transitions and animation durations to `1e-05s` (0.01ms rule), ambient field `animation-name: none`, `duration: 0s`, `transform: none`, and `.fd-skeleton` `animation-name: none`, `duration: 0s`, iteration `1`. Sidebar nav link (`Canvas`) transition: `0.2s` normal → `1e-05s` in-app → `1e-05s` media; ambient/skeleton animations are `none` in both reduced modes.
- **System mode + fixed mode** (`#21`): System follows emulated `prefers-color-scheme` live (light → `theme:"light"`, `themeMode:"system"`, dark → `theme:"dark"`); fixed `Dark` ignores emulated light and stays dark.
- **Persistence across reload** (`#22`): after switching to Light, gradient off, reduce on, reload keeps root dataset `{theme:"light", themeMode:"light", backgroundGradient:"off", reduceMotion:"on"}`, `darkClass:false`, `hasAmbientElement:false`, switches off/on; localStorage key `infinite-canvas-v1:theme_store` holds version `1`, `themeMode:"light"`, `baseTheme:"light"`, `theme:"light"`, `selection:null`, `backgroundGradient:false`, `reduceMotion:true`.
- **Reset** (`#23`): Restore defaults returns dark / gradient on / reduce off and persists those values.

### Empty-workspace surfaces (checks 24–28)
- **Auth routes render headings/content** (`#24`): `/create` (empty Create page: “Good evening, what would you like to create today?”, composer reference-image action, “No model configured yet. Add a channel in Settings to start generating.” + `Open Settings`), `/create/history` (“Conversation history”, “No creation conversations yet”, `New conversation`), `/assets` (“My Assets”, empty state), `/prompts` (“Prompt Center”, 0 prompts, category chips, no-match state), no horizontal overflow at 1440.
- **Empty canvas library** (`#25`): `/canvas` shows `// EMPTY LIBRARY //`, “No canvases yet”, `New canvas` / `Import canvas`.
- **NotFound** (`#26`): `/item104-missing-page` renders `404 / NOT FOUND //`, “Page not found”, `Back to home`.
- **NotFound navigation** (`#27`): `Back to home` navigates to `/`; no dialog remains.
- **Plugin extension fallback** (`#28`): `/extensions/item104-missing` with `--skip-plugins` shows `PAGE UNAVAILABLE`, “This page is unavailable”, “Enable the corresponding plugin in Settings.”, `Back to canvas` (expected isolated-server behavior).

### Seeded Home, Assets, Gallery and Canvas library (checks 29–34)
- **Seeded Home** (`#29`): dark shell with mode toggle, composer, `My assets`/`Prompt library` tools and project sidebar listing `Botanical Atlas`, `Aurora Concept Board`, `Empty Board`, `Vintage Sketchbook`.
- **Select Assets modal** (`#30`): `My assets` opens `role="dialog"` `aria-modal="true"` titled “Select Assets” with search, filter buttons `ALL/TEXT/IMAGE/VIDEO/AUDIO`, `Default assets 10 items`; opening the folder shows breadcrumb `All assets`, 8 visible asset cards (search/folders/assets rendered), Esc closes.
- **Gallery mode dark/light** (`#31`): `/?view=gallery` with 23 seeded cards; header theme toggle switches dark ↔ light (`darkClass` false/true, `data-theme` light/dark) and preserves gallery route. (Functional design only; full gallery behavior is covered by #103 evidence.)
- **Toast styling** (`#32`): Copy prompt toast `li` “Prompt copied” has `border-radius: 0px`, `border-width: 1px`, background light `rgb(255, 255, 255)`, shadow `rgba(12, 10, 9, 0.18) 0px 12px 32px -12px` (the `--fd-shadow-popup` token).
- **Canvas library seeded** (`#33`): 4 live project cards (`Botanical Atlas` 6 nodes, `Aurora Concept Board` 13 nodes, `Empty Board` 0, `Vintage Sketchbook` 1) and actions `Delete all`, `Import canvas`, `New canvas`.
- **Delete-all alertdialog** (`#34`): `Delete all` opens `role="alertdialog"` with count copy “Delete canvases? This will delete 4 canvases. Nodes, connections, and chat history will also be removed. Ongoing chats will stop.”; initial focus on `Cancel`; Cancel closes, 4 cards remain, focus returns to `Delete all`.

### Canvas workspace and Agent panel (checks 35–38)
- **Workspace shell** (`#35`): `/canvas/item103-project-alpha` renders 13 `[data-node-id]` nodes; side-panel tabs `Canvas` (selected), `Assets`, `Prompt Library`; topbar actions `Collapse panel`, `Open canvas menu`, project title, `Docs`, `Settings`, theme toggle, `v1.0.0`, `GitHub`, `Log out`, `Shortcuts`, `Agent`; zoom `Reset zoom to 100%`.
- **Node contextual toolbar** (`#36`): selecting seeded image node `01-neon-harbor` (rect `[341,100,360,240]`) shows `[data-node-toolbar="01-neon-harbor"]` (`visibility: visible`, `display:flex`, rect `[289,38,1014,48]`) with `View node info`, `Remove node`, rotate left/right, flip horizontal/vertical, `Clear image`, `Add to My Assets`, `Download image`, `Export image as PNG, JPEG, or WebP`, copy prompt.
- **Agent panel** (`#37`): toggles open (`#agent-panel` rect `[999,0,440,900]`, tabs `CHAT`, `HISTORY`, `MCP`, `aria-expanded="true"`) and closed (`aria-expanded="false"`, wrapper `aria-hidden="true"`, width 0).
- **Workspace light** (`#38`): topbar theme toggle switches workspace to light (`darkClass:false`, dataset `theme:"light"`, `colorScheme:"light"`, body `rgb(245, 245, 244)`).

### Mobile 390×844 and run hygiene (checks 39–45)
- **Mobile library + Home** (`#39`): canvas library shows 4 live cards with `scrollWidth 390`; mobile Home switches dark ↔ light with 3 mode buttons, composer, no `<aside>`, no horizontal overflow.
- **Mobile workspace** (`#40`): fresh load shows side panel collapsed (`Expand panel` button), toolbar/zoom/Agent accessible, `scrollWidth 390`; Canvas culls off-viewport nodes, leaving 9 rendered `[data-node-id]` (`01-neon-harbor`, `02-mint-koi-edit`, `04-upload-reference`, `05-asset-insert-card`, `07-textlayer-output`, `08-crop-1x1`, `10-empty-slot-key`, `11-top-level-only`, `zz-duplicate-neon`) including the key seeded image nodes.
- **Mobile Home light** (`#41`): dark/light switch persists visually on mobile, 390px width, no overflow.
- **Mobile Appearance dialog** (`#42`): dialog rect `[8,33,374,779]`, inner 390×844, `scrollWidth 390`, dialog scroll width `372 === clientWidth 372`; mode buttons and both switches visible, tabs list present, Esc closes and restores focus to Settings trigger.
- **No uncaught page exceptions** (`#43`): console summary `totalEntries: 110`, `errorCount: 79`, `warningCount: 5`, `pageErrorCount: 0`.
- **Screenshots** (`#44`): 37 files written, 0 failures.
- **Cleanup** (`#45`): auth/seeded servers stopped, browser profile removed, both temp data dirs removed.

## Key measured values

### Reduced motion (computed styles; raw in `measurements.motion`, `measurements.motionLinkInApp`, `measurements.motionLinkMedia`)

| Control / element | Normal (`reduceMotion off`) | In-app Reduce motion on | Emulated `prefers-reduced-motion: reduce` (store off) |
| --- | --- | --- | --- |
| Button (`[data-slot="button"]`) transition | `0.3s` | `1e-05s` | `1e-05s` |
| Switch (`[data-slot="switch"]`) transition | `0.2s` | `1e-05s` | `1e-05s` |
| Dialog / overlay / plate transition | `0s` / `0s` / `0s` | `1e-05s` / `1e-05s` / `1e-05s` | `1e-05s` / `1e-05s` / `1e-05s` |
| Sidebar nav link (`Canvas`) transition | `0.2s` | `1e-05s` | `1e-05s` |
| `.fd-skeleton` probe animation | `fd-skeleton-sweep`, `7s`, `infinite` | `none`, `0s`, iteration `1` | `none`, `0s`, iteration `1` |
| Ambient field animation | `fd-wafer-breathe`, `26s`, `infinite` | `none`, `0s`, transform `none` | `none`, `0s`, transform `none` |

In-app switching is applied via `:root[data-reduce-motion="on"]`; `@media (prefers-reduced-motion: reduce)` applies the same rules independently of the store. Both universal selector groups (`*, *::before, *::after` under the media query; `:root[data-reduce-motion="on"]` descendants in-app) set transition/animation durations to `0.01ms` (computed `1e-05s`) and disable decorative animations with `animation: none !important`; the previous sidebar-link `0.2s` gap is gone. `.fd-skeleton` was measured via a temporary probe element (class `fd-skeleton`, attached off-screen with `opacity: 0` and removed inside the measurement call) in normal, in-app and media-emulated modes; raw measurements are in `measurements.motionLinkInApp` and `measurements.motionLinkMedia`.

### Login / shell / Appearance state snapshot

| Surface | Dark tokens | Light tokens |
| --- | --- | --- |
| Login page body / card / h1 / button | `rgb(8,9,11)` / `rgb(26,26,26)` / `rgb(237,237,237)` / `rgb(255,255,255)` | `rgb(245,245,244)` / `rgb(255,255,255)` / `rgb(12,10,9)` / `rgb(12,10,9)` |
| Login desktop card rect (1440×900) | `[520,304,400,293]` | same layout, light tokens |
| Login mobile card rect (390×844) | `[24,259,342,325]`, scrollWidth 390 | `[24,259,342,325]`, scrollWidth 390 |
| Shell body background | `rgb(8,9,11)` | `rgb(245,245,244)` |
| Root dataset | `theme=dark, themeMode=dark, backgroundGradient=on, reduceMotion=off` | `theme=light, themeMode=light, …` |
| Appearance modal (desktop) | mode buttons `Light/Dark/System`, switches `Background gradient` (on), `Reduce motion` (off), theme/layout plugin empty copy, Restore disabled | same controls, `Light` pressed |
| Theme store (after Light + gradient off + reduce on, reload) | n/a | localStorage `infinite-canvas-v1:theme_store`: `version 1`, `themeMode:"light"`, `baseTheme:"light"`, `theme:"light"`, `selection:null`, `backgroundGradient:false`, `reduceMotion:true` |
| Focus ring (Settings trigger) | `outline: solid 1px`, offset `2px`, `oklab(0.999994 0.0000455678 0.0000200868 / 0.35098)` | same token-driven outline |
| Toast (Copy prompt, light) | n/a | radius `0px`, border `1px`, bg `rgb(255,255,255)`, shadow `rgba(12,10,9,0.18) 0 12px 32px -12px` |

### Static style audit (`style-audit.json`)

Scope: `packages/workbench/src` **451 files** (252 `.ts`, 177 `.tsx`, 22 `.css`), `packages/plugin-sdk/src/ui` **19 files** (1 `.ts`, 18 `.tsx`), plus Login inline CSS from `packages/server/src/server/auth.ts` (4251 chars). Excluded: `plugins/*` studio UIs, `apps/docs` UI, unrouted `apps/web/src/pages/home`, and Canvas document/pixel rendering outside the exceptions listed below.

| Pattern | Result | Notes / exceptions |
| --- | --- | --- |
| Legacy palette utility classes (`bg-*/text-*/border-*` with stone/slate/zinc/gray/red/blue/… palette names) | **0 matches / 0 files** | none |
| `transition-all` (utilities or CSS `transition: all` / `transition-property: all`) | **0 / 0** | CSS transitions use named properties; reduced-motion rules shorten durations |
| `rounded-*` utilities | **400 occurrences**: 390 `rounded-none` + 10 `rounded-{l,r,t,b}-none` | 0 non-zero rounded utilities; 3 bare `rounded` words are a local JS variable in `sketch.tsx`, not classes |
| CSS `border-radius` declarations | **55 declarations**, all value `0` | Login CSS has 4 `border-radius: 0` declarations |
| Radius tokens | `--radius: 0px`; `--radius-xs…4xl` (8 aliases) all `var(--radius)` | single source of truth in `functional-design.css` / `globals.css` |
| Tailwind shadow utilities | **48 occurrences**, all token-based | tokens used: `shadow-popup`, `shadow-dialog`, `shadow-none`, `shadow-[var(--fd-shadow-popup/dialog)]`, `shadow-[inset_…var(--fd-well-shadow|bevel)]`; 0 legacy `shadow-sm/md/lg/xl/inner` |
| CSS `box-shadow` declarations | **29**: 7 popup/dialog token, 13 inset well/bevel token, 9 `none`, **0 other** | Login CSS adds 2 declarations, both inset bevel/well tokens |
| Inline JS `boxShadow` | **3** | 1px inset selection/focus hairlines in sketch toolbar/signature using theme/var tokens (not elevation) |
| Hardcoded color literals | **110 matches in 7 files** | token source `functional-design.css` = 81 matches; 6 approved rendering/document exceptions = 29 matches (below); **0 unexpected files**; Login CSS = 52 literals on 16 lines, all `--fd-*` token definitions; legacy `#2563eb` absent |
| External fonts / `@import` URLs | **0** | 8 `@font-face` blocks, all existing local `.woff2` under `workbench/src/assets/fonts` (Inter 400/500/600/700/800, JetBrains Mono 400/600/700) |
| Reduced-motion CSS | **4** `prefers-reduced-motion: reduce` blocks; **35** `:root[data-reduce-motion="on"]` rules across 3 files; universal media selector `true`; universal in-app selector `true`; **2** decorative `animation: none !important` rule blocks | `functional-design.css` has universal `*, *::before, *::after` / descendant duration rules, 21 primitive `[data-slot]` selectors, and `animation: none` for `.fd-enter`, `.fd-skeleton`, `.fd-live-dot`, `.fd-ambient__field`; `globals.css` covers Canvas chrome under the media query |
| Semantic token usage | **470** `var(--fd-*)` references across 38 files; **34** semantic aliases in `globals.css` | plugin palettes override via inline `--canvas-*` / appearance variables |

Approved hardcoded-color exceptions (not UI chrome):

| File | Matches | Reason |
| --- | --- | --- |
| `packages/workbench/src/components/canvas/nodes/builtin-nodes.tsx` | 9 | Minimap accent color per built-in node type (minimap rendering data) |
| `packages/workbench/src/lib/plugins/ai-prompt.ts` | 8 | Built-in plugin-author prompt example palette string, not rendered UI |
| `packages/workbench/src/components/canvas/nodes/sketch.tsx` | 7 | Sketch document paper/ink colors kept identical in light/dark for artwork fidelity |
| `packages/workbench/src/components/canvas/canvas-node-mask-edit-dialog.tsx` | 3 | 2D mask canvas overlay/stroke pixel colors |
| `packages/workbench/src/lib/canvas/image-ops/encode.ts` | 1 | JPEG export white matte background (pixel data) |
| `packages/workbench/src/lib/canvas/rendering/worker/image.worker.ts` | 1 | Render-worker canvas matte background (pixel data) |

## Console and network summary (browser run)

- **Console**: 110 entries total — 79 errors (70 console errors + 9 browser “Failed to load resource” network errors), 5 warnings, 5 info, 11 debug, 10 verbose, **0 uncaught page errors**.
  - The 9 network errors are the 7 HTTP 401s (6 pre-login `/favicon.ico` requests rejected by the auth guard + the one deliberate wrong-password `POST /login`) and 2 HTTP 404s for the intentionally broken fixture assets (`image:item103-library-broken` preview/original).
  - The 70 console errors are dominated by blocked external prompt-source refreshes (`[prompts] refresh source Error: Failed to fetch …` for the 7 built-in sources) and dev-server noise; external hosts were intentionally blocked.
- **Network**: 384 requests — 86 failed (84 blocked `/api/network` calls, 2 aborted navigation/scoped asset requests), 9 HTTP ≥400 (7×401, 2×404 as above). No other unexpected failed requests or page exceptions.

## Screenshot index

| File | Size (bytes) | Viewport | Description |
| --- | --- | --- | --- |
| `01-login-desktop-dark.png` | 105956 | 1440×900 | Login page desktop dark (prefers-color-scheme dark) |
| `02-login-desktop-light.png` | 115273 | 1440×900 | Login page desktop light (prefers-color-scheme light) |
| `03-login-mobile-dark.png` | 47007 | 390×844 | Login page mobile dark |
| `04-login-mobile-light.png` | 49715 | 390×844 | Login page mobile light |
| `05-login-error.png` | 107079 | 1440×900 | Login error state after one wrong-password attempt |
| `06-home-empty-dark.png` | 157746 | 1440×900 | Empty Home desktop dark shell, sidebar/topbar, Create mode |
| `07-focus-ring-settings.png` | 157113 | 1440×900 | Visible 1px focus ring on Settings trigger reached by keyboard Tab |
| `08-appearance-dark.png` | 77640 | 1440×900 | Settings → Appearance, dark, gradient on, reduce motion off |
| `09-appearance-light.png` | 115693 | 1440×900 | Settings → Appearance, Light mode active |
| `10-home-empty-light.png` | 278727 | 1440×900 | Empty Home desktop light after closing Appearance |
| `11-appearance-gradient-off.png` | 70315 | 1440×900 | Appearance with Background gradient off (ambient removed) |
| `12-appearance-reduce-motion-on.png` | 78856 | 1440×900 | Appearance with Reduce motion switched on via keyboard Space |
| `13-appearance-system-light.png` | 116229 | 1440×900 | Appearance System mode following emulated light preference |
| `14-appearance-persisted-light.png` | 81432 | 1440×900 | Appearance after reload: persisted Light, gradient off, reduce motion on |
| `15-create-empty-dark.png` | 150170 | 1440×900 | Create page desktop dark (empty workspace) |
| `16-create-history-dark.png` | 122697 | 1440×900 | Create history page desktop dark (empty) |
| `17-assets-empty-dark.png` | 120068 | 1440×900 | Assets page desktop dark (empty) |
| `18-prompts-dark.png` | 140260 | 1440×900 | Prompts page desktop dark |
| `19-canvas-library-empty-dark.png` | 148936 | 1440×900 | Canvas library desktop dark empty state |
| `20-notfound-dark.png` | 132406 | 1440×900 | NotFound page (404) desktop dark |
| `21-extension-unavailable-dark.png` | 134572 | 1440×900 | Plugin extension page unavailable with `--skip-plugins` |
| `22-seeded-home-dark.png` | 175673 | 1440×900 | Seeded Home desktop dark (Create mode, project sidebar) |
| `23-assets-picker-seeded-dark.png` | 244234 | 1440×900 | Select Assets modal with Default assets folder opened |
| `24-gallery-dark.png` | 396124 | 1440×900 | Home Gallery mode with 23 seeded images, desktop dark |
| `25-gallery-light.png` | 485791 | 1440×900 | Home Gallery mode desktop light via theme toggle |
| `26-toast-prompt-copied.png` | 119517 | 1440×900 | Light lightbox with Prompt copied toast (zero-radius token shadow) |
| `27-canvas-library-dark.png` | 163421 | 1440×900 | Canvas library with seeded projects, desktop dark |
| `28-delete-canvases-dialog.png` | 106598 | 1440×900 | Delete canvases alertdialog opened from Delete all (cancel only) |
| `29-canvas-workspace-dark.png` | 604572 | 1440×900 | Canvas workspace seeded project desktop dark (13 nodes, side-panel tabs) |
| `30-canvas-hover-toolbar.png` | 511781 | 1440×900 | Node contextual toolbar after selecting image node `01-neon-harbor` |
| `31-canvas-agent-panel.png` | 392613 | 1440×900 | Canvas workspace Agent panel open (Chat/History/MCP tabs) |
| `32-canvas-workspace-light.png` | 520234 | 1440×900 | Canvas workspace desktop light |
| `33-canvas-workspace-mobile-dark.png` | 137774 | 390×844 | Canvas workspace mobile dark (fresh load, side panel collapsed) |
| `34-canvas-library-mobile-dark.png` | 54738 | 390×844 | Canvas library mobile dark |
| `35-home-mobile-dark.png` | 69558 | 390×844 | Seeded Home mobile dark |
| `36-home-mobile-light.png` | 105748 | 390×844 | Seeded Home mobile light |
| `37-appearance-mobile-dark.png` | 48261 | 390×844 | Settings → Appearance dialog mobile dark |

## Known observations / limitations

1. **Reduced-motion nav-link gap resolved**: sidebar navigation links (`Canvas`, etc.) transition duration drops from `0.2s` to `1e-05s` both with in-app Reduce motion and under `prefers-reduced-motion: reduce` media emulation; `.fd-skeleton`, `.fd-enter`, `.fd-live-dot` and the ambient field have `animation-name: none`. The `.fd-skeleton` runtime value comes from a temporary off-screen probe element inserted and removed inside the measurement call (no production skeleton was forced into the live flow); raw values are in `measurements.motionLinkInApp` and `measurements.motionLinkMedia`.
2. **Dev servers with `--skip-plugins`**: both servers ran isolated with temp data dirs and no plugins; extension routes therefore show the unavailable state, and theme/layout plugin lists show empty-state copy. Noctalia integration is not implemented / out of scope.
3. **Login coverage**: Login is server-rendered without scripts; dark/light follows emulated `prefers-color-scheme`. Exactly one wrong-password attempt was made before the real login POST; the attempted value is not stored in evidence.
4. **Blocked external resources**: `linux.do`, `cdn.jsdelivr.net`, `raw.githubusercontent.com` and `/api/network` were blocked deterministically, so log counts include blocked `/api/network` calls, prompt-source refresh errors, pre-login favicon 401s and two intentionally broken fixture asset 404s; none are Functional Design failures.
5. **Font fallbacks**: Stack Sans Notch and Geist Mono are not bundled locally; annotated stacks fall back to bundled Inter / JetBrains Mono (documented in `FOUNDATION.md`). All 8 `@font-face` sources are local and present; runtime computed h1 stack is `"Stack Sans Notch Variable", "Stack Sans Notch", Inter, Arial, sans-serif`.
6. **Mobile Canvas culling**: the seeded workspace has 13 nodes; the mobile viewport renders 9 non-culled `[data-node-id]` nodes including the primary image nodes. This is Canvas viewport culling, not missing data.
7. **AlertDialog attribute**: Radix `role="alertdialog"` does not set `aria-modal` (already the component behavior); initial focus lands on `Cancel` and focus returns to `Delete all` after cancel.
8. **Static audit scope**: style audit covers Workbench `src` + `plugin-sdk/ui` + Login inline CSS; `plugins/*`, `apps/docs`, unrouted legacy `apps/web/src/pages/home` and Canvas pixel/document rendering were excluded (with the six approved color exceptions documented above). Audit is static plus the runtime computed-style checks; it is not a production bundle timing test.
9. **Dev-server timings**: server startup and page timings reflect Vite dev mode, not production build timings.
10. **No production impact**: no production data, container, owner profile or config was touched; both isolated servers, the browser profile and temp data dirs were removed (cleanup check `#45`).
