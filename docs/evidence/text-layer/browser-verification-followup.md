# Text Layer — Live Browser Follow-up Verification (Preview Recovery + Text Shadows)

Target: https://canvas.steimercloud.xyz
Deployed image: `infinite-canvas:035934990a` (app HEAD `6ecadd9d26`, main; live container
`healthy|0|running`, image `infinite-canvas:035934990a`).
Environment: fresh isolated Orca profile `text-layer-followup-1797574914`
(`d162fbbf-179b-45f4-afba-6a2bdb412de7`), isolated tab/page
`183b9f2f-91f9-4545-baf0-b9bece528f49`, viewport 1023×1286. Login used `orca fill
--value-stdin` with the owner password file (no password/cookie/CSRF values logged).
Test project: `ktEbi0KwXviuwNdWEMj2S` titled `Text Layer Followup Verify 2026-12-18`.
Test image: `/tmp/text-layer-test-800x500.png` (800×500, 17,807 B, sha256
`078a97fc68f2538066ecb1042c0c33ae27c2f31a4747a8fd54e73ea638003ae6`).
Authoritative state reads used same-origin `fetch('/api/storage/projects/ktEbi0KwXviuwNdWEMj2S')`;
UI interactions used Orca observed refs/CSS selectors, real mouse events for canvas
selection/drag/deselect, and `orca keypress` for shortcuts. All measurements below are
from the live deployed page.

## A. Focus / Deselect / Probe Recovery

1. **Setup & preview**
   - Uploaded test PNG via `Upload assets`: image node `QM6vtlj1xGvhR_TBgFOBk`
     (pos {x:191.5,y:443}, 640×400, metadata `{status:"success",naturalWidth:800,
     naturalHeight:500,storageKey:"image:yQaGGCJ90KNKK2VhhEq7J",mimeType:"image/png",bytes:17807}`).
   - Hover quick-action check: hovering the image exposes no separate hover
     "Text Layer" quick-action button in this build (only toolbar `Text Layer`,
     aria-label `Text Layer`); used the allowed toolbar+connection fallback. Toolbar
     `Text Layer` created node `textLayer-1797574992169-ydtxq` (420×300 defaults,
     `shadowEnabled:false`, 1 default shadow stored). Real mouse drag from the image
     right connection dot to the text layer created connection
     `2sbjE7gZ4ey-UODv2QoO`.
   - Entered multiline `Focus Test\nShader 2026` via panel textarea (`orca fill` on
     `[data-text-layer-panel] textarea`). Preview `<img>` loaded natural 768×480,
     visible; preview canvas 404×253, ink n=1789, bbox [33,32,157,69] (Inter 600).
     Screenshot `20-focus-initial-preview.png`.

2. **Deselect & blur**
   - Real click on empty canvas (x60,y180, panel closed/deselected): panel false,
     selection false, stage still visible 404×253, `<img>` natural 768×480 visible,
     canvas n=1789 bbox [33,32,157,69] unchanged, no empty/loading/retry. Screenshot
     `21-focus-deselected.png`.
   - Blur: created/switch to a second Orca tab in the same profile (`about:blank`) and
     back; Orca automation kept `document.hasFocus()=true`/`visibility=visible` after
     the switch, so additionally dispatched a real `window` `blur` + `focusout` event.
     After that clicked another node (image node at x750,y650, selection switched):
     preview still visible, `<img>` natural 768×480, canvas n=1789 bbox unchanged,
     no empty/loading/retry, panel false. Screenshots `22-focus-blur-return.png`,
     `23-focus-other-node-selected.png`.
   - Observation: a first deselect attempt at x60,y300 hit the selected image node's
     floating toolbar trash button (node was raised above the canvas and toolbar at
     y283–323); image node was deleted. App Undo (Ctrl+Z) restored the image node and
     connection `2sbjE7zGZ4ey-UODv2QoO`; repeated with safe empty point x60,y180 as
     above. Not a feature bug.

3. **Source without `metadata.naturalWidth/naturalHeight`**
   - Uploaded second PNG: image node `jD5DNvdc-3mQW7N8HV2U5` (pos {x:504.5,y:1146.542},
     key `image:Q4TMXf5UyQjwNDRkRO3w-`, mimeType image/png, bytes 17807, nw/nh 800×500).
   - Project API GET/PUT: read `/api/storage/projects/ktEbi0KwXviuwNdWEMj2S`, deleted
     `metadata.naturalWidth` and `metadata.naturalHeight` from this node only, PUT
     `{value:<project>,clientId:<uuid>}` -> status 200. Metadata left:
     `{status:"success",storageKey:"image:Q4TMXf5UyQjwNDRkRO3w-",mimeType:"image/png",bytes:17807}`.
   - Reloaded UI, created `textLayer-1797575553079-mbxzd` via toolbar, connected with a
     real mouse drag from source image right dot (x667,y724) to the text layer ->
     connection `m-7gFtsGNawJRIt90Xb_v` (`jD5DNvdc…` → `textLayer-1797575553079-mbxzd`).
   - Probe measurement restored the image: stage visible, `<img>` natural 768×480
     visible, no empty/loading/retry; metadata still lacks naturalWidth/Height (source
     unmodified). Entered text `Probe Source`: preview canvas 404×252, ink n=982 bbox
     [33,32,163,45]. Screenshot `32-probe-no-dims.png`.
   - After empty-canvas deselect: panel false, stage/img visible, canvas n=982 bbox
     [33,32,163,45]; after `window` blur event: same n=982/bbox, img visible, no
     empty/retry. Screenshot `33-probe-deselected.png`.

4. **Error recovery (optional)** — not executed deliberately: injecting a missing
   storageKey would create intentional 404 responses and disrupt the zero-4xx/5xx
   network audit. The preview build/contract still exposes `data-text-layer-preview-retry`
   and auto-retry logic (covered by deployed bundle proof and unit tests).

5. **Reload / Undo / Redo (continuation)**
   - Reload canonical project JSON sha256 `ca67aeb9806c2c6690221a3bbd7ccf6ee5d2412f64d50a31d6992f6c60b78fbd`
     identical before/after; preview restored (`<img>` 768×480 visible, canvas n=6049
     bbox [24,25,159,78] hash `be609a60` after settle; initial immediate read was
     mid-repaint hash `ebce5e6c`, same n/bbox, then settled to exact pre-reload hash),
     output node `rJ3F51yyFbkt9tPRW3g5_` restored key `image:WSTmBAToJUgT51flK2lBB`
     (142873 B). Screenshot `30-reload-preview.png`.
   - Text edit `Focus Test\nShader 2026` → `Focus Test!\nShader 2026`: Ctrl+Z reverted,
     Ctrl+Shift+Z reapplied, Ctrl+Z reverted again (panel had to be closed/blurred).
   - Node drag at fit-all scale: text layer pos {301.5,493} → {384.0024,534.2512};
     one Ctrl+Z restored {301.5,493}; Ctrl+Shift+Z reapplied; Ctrl+Z restored final.

## B. Configurable Text Shadows

1. **Shadow UI / off baseline**
   - Shadow block visible with toggle `data-text-layer-shadow-toggle` unchecked default;
     no shadow rows rendered while toggle off (rows 0; stored default shadow hidden).
   - Inter 700 (selected via Font weight combobox; metadata `fontId:inter,fontWeight:700`)
     off preview: canvas n=1909 bbox [33,32,158,69] hash `8399b2e9`; screenshot
     `24-shadow-off-preview.png`. Baseline render (`Render to image node`) created output
     image node `rJ3F51yyFbkt9tPRW3g5_` at {x:817.5,y:443}, 640×400, connection
     `YRBrfp4zz3XUsqRjqJtBU`; metadata `{key:"image:P-youzRj6boiwKV42u4xg",bytes:111267,
     nw:800,nh:500,mimeType:"image/png"}`; decoded PNG 800×500 RGBA sha256
     `1b2f46816208378aee9243994d1e753c6a7539e4a5a85da9cf0cf6dced71ac19` (`24-baseline-render-off.png`).

2. **Toggle on / defaults**
   - Toggle on -> exactly 1 row (`data-text-layer-shadow-row`), fields:
     color `#000000`, alpha `0.5`, X `0`, Y `4`, blur `8`; remove disabled at 1 row.
     Metadata `shadowEnabled:true`, `shadows:[{color:"#000000",alpha:0.5,offsetX:0,
     offsetY:4,blur:8}]`.
   - Preview n=5513 (from 1909), bbox [28,29,163,76] (expanded by shadow), dominant
     added pixels `rgba(0,0,0,1..)` dark shadow layers; layout metadata unchanged
     (`text`, `x:0.08`, `y:0.12`, `fontSize:0.08`, `align:left`); white glyph bbox
     unchanged [33,32,158,69] (glyph pixel count changes 811→912 because shadow backing
     raises antialiased glyph alpha). Screenshot `25-shadow-on-default-preview.png`.

3. **Edit / clamps / 1..8 rows**
   - Edited row 1: color `#ff0000`, alpha `0.8`, X `10`, Y `12`, blur `6` (preview
     n=4961, red-dominant px 3262, white 1494; screenshot `26-shadow-red-edit-preview.png`).
   - Negative X: fill `-8` + Enter -> `offsetX:-8`. Clamps: X `999` -> `500`, blur
     `999` -> `200`. Incomplete input `-` + Enter not committed: metadata stayed
     `offsetX:500` and DOM reset to `500`. Restored X `10`, blur `6`.
   - Add second shadow (`data-text-layer-shadow-add`): new row defaults; edited row 2
     to color `#00ffff`, alpha `0.6`, X `-12`, Y `-10`, blur `4`. Metadata:
     `[{#ff0000,0.8,10,12,6},{#00ffff,0.6,-12,-10,4}]`.
   - Added 6 more rows -> 8 rows, `data-text-layer-shadow-add` disabled true, all
     remove buttons enabled. Undo once -> 7 rows + add enabled; Redo -> 8 rows + add
     disabled. Removed last row 7 times -> 1 row (red), remove disabled true. Undo
     remove -> restored [red,cyan]; Redo remove -> 1 row; Undo -> restored [red,cyan]
     (2 layers kept for render/parity tests).

4. **Render, preview/PNG parity (2 shadows)**
   - Preview before render: canvas n=6392 bbox [25,25,166,78] scaled to 800×500
     [50,49,331,156]; red-dominant mask bbox [35,36,166,78] scaled [69,71,331,156];
     cyan-dominant mask bbox [25,25,154,66] scaled [50,49,307,132]; white 1317, red
     2549, cyan 2184; screenshot `27-shadow-two-preview.png`.
   - `Update image node` (existing output): same output node `rJ3F51yyFbkt9tPRW3g5_`,
     same pos {817.5,443}, 640×400, same connection `YRBrfp4zz3XUsqRjqJtBU`, no
     duplicate (2 image nodes); new key `image:A93cULvIGh5h25_5P7tRf`, bytes 147233;
     decoded 800×500 RGBA all alpha=255, sha256 `8824f2a77abb24c672f906fdca741366f3ee9a844999f213ec60b0cbc1d13085`
     (`27-render-shadow2.png`). Screenshot `28-shadow2-render-output.png`.
   - PNG diff vs off baseline: 18,452 changed pixels, bbox [51,49,329,154] vs preview
     scaled bbox [50,49,331,156] (within 2 px). Color subsets: red-delta 4,352 px bbox
     [200,65,328,153] (bbox starts at x200 because on the orange source square red
     shadow barely changes already-red pixels; leftmost red shadow pixels remain in
     preview mask [69,71,...]); cyan-delta 7,418 px bbox [52,50,304,137] vs preview
     scaled cyan [50,49,307,132].
   - White glyph bbox identical off/on: [66,63,313,137] (pixel count 4,508 → 5,164
     due shadow backing + antialias). Pixel samples in PNG: red shadow (277,84) base
     rgb(15,52,69) → rgb(167,19,25); cyan shadow (192,57) base rgb(255,122,26) →
     rgb(115,195,152). Preview samples: pure red rgba(255,0,0,34) at (139,38), pure cyan
     rgba(0,255,255,34) at (28,26).

5. **Update re-render after shadow edit**
   - Changed row 1 alpha `0.8` → `0.5`, clicked `Update image node`: same output node
     `rJ3F51yyFbkt9tPRW3g5_`, pos {817.5,443}, size 640×400, connection
     `YRBrfp4zz3XUsqRjqJtBU`; new key `image:XMIVMZ76dU_ygJ_Odjb9y`, bytes 145750,
     still 2 image nodes (`27-render-shadow2-updated.png`, sha256
     `537781ede4ac37efa78b923252bad95e51aa4de8cd8ee89cf2cb798b5a174ddd`).
   - Undo render -> output key `image:A93cULvIGh5h25_5P7tRf` (147233 B) while shadows
     stay alpha 0.5; Redo render -> key `image:XMIVMZ76dU_ygJ_Odjb9y` (145750 B), no
     duplicate.

6. **Persistence / Undo / Duplicate / Copy-Paste**
   - Reload (`orca reload`): canonical project JSON sha256
     `ca67aeb9806c2c6690221a3bbd7ccf6ee5d2412f64d50a31d6992f6c60b78fbd` identical
     before/after; `shadowEnabled:true`, `shadows` array with both edited entries
     preserved, text Playfair Display 900 preserved; preview canvas n=6049 bbox
     [24,25,159,78] white 1244 red 2287 cyan 2149 hash `be609a60`; output node/key
     `image:WSTmBAToJUgT51flK2lBB` restored; `<img>` 768×480 visible. After selecting
     the text layer, toggle `aria-checked=true`, 2 rows with exact values (red 0.5
     X10 Y12 Blur6; cyan 0.6 X-12 Y-10 Blur4), panel shows Playfair Display · 48/48
     and Black (900). Screenshots `30-reload-preview.png`, `31-reload-panel-shadows.png`.
   - Toggle undo/redo: off → rows 0, shadowEnabled false (shadows array preserved);
     Ctrl+Z → on, rows 2; Ctrl+Shift+Z → off, rows 0; Ctrl+Z → on, rows 2.
   - Add undo/redo: 8 → undo 7/add enabled → redo 8/add disabled. Remove undo/redo:
     1 row → undo 2 rows [red,cyan] → redo 1 row → undo 2 rows. Field edit undo/redo:
     alpha 0.8 → 0.5 (single step); after blurring range input (click empty canvas)
     Ctrl+Z → 0.8, Ctrl+Shift+Z → 0.5. Render-update undo/redo recorded in B5.
   - Duplicate (Ctrl+D, text layer selected): new `textLayer` `eB83uxH6oEF-jelwmkGFl`
     title `Text Layer Copy`, pos +36,+36, `shadowEnabled:true`, both shadows
     preserved, text/font preserved, `outputNodeId` absent; incoming source connection
     cloned (`wf4FG1RoBxuvCKq2NPiw1`); Undo removed the duplicate and restored 3 nodes/2
     connections.
   - Copy/Paste (Ctrl+A, Ctrl+C, Ctrl+V): pasted 3-node set created new text layer
     `PWMA4gOzYW9MYoV4d8Esu` (`shadowEnabled:true`, both shadows preserved, Playfair 900)
     with `outputNodeId:"U-RH7v7pv-zulWkAmjcaT"` remapped to the new pasted output node
     (`Text Layer image Copy`, key `image:WSTmBAToJUgT51flK2lBB`, pos {817.5,1146.542});
     new source/node connections cloned. Undo removed pasted nodes (back to 3 nodes at
     that point). Export/Import not run (covered via project JSON reload, Duplicate,
     and Copy/Paste remap).

7. **Second font category**
   - Display Serif: Playfair Display (category filter `Display Serif`, selected via font
     list) + weight Black (900); `ICFont-playfair-display 900 loaded`; preview n=6049
     bbox [24,25,159,78] white 1244 red 2287 cyan 2149 hash `be609a60` vs Inter 700
     shadow preview n=6392 bbox [25,25,166,78] hash `e5874301`. Screenshot
     `29-shadow-playfair900-preview.png`.
   - Update render: same output node `rJ3F51yyFbkt9tPRW3g5_`, key
     `image:WSTmBAToJUgT51flK2lBB` (142873 B, 800×500, sha256
     `86b76165c10d143d4c31ee08ce18dbd0a5fd7f725b2ce617f55789932657fcd4`,
     `29-render-playfair900.png`). Decoded diff vs Inter shadowed render (XMIV):
     18,150 pixels, bbox [51,49,328,153]. Screenshot `29-shadow-playfair900-render.png`.

## C. Network / Console / Cleanup / Isolation

- Network capture (`network-log.json`, 456 entries; Orca capture started before login,
  fetched before tab close): GET 200×321, PUT 204×91, POST 200×24, PUT 200×14,
  PATCH 204×3, POST 303×1 (login), GET status-null×2 (`/assets/image.worker-C3VirKwl.js`,
  cached). **0 HTTP 4xx/5xx responses; 0 console entries (`console-log.json`).**
- Fonts: 31 same-origin `/assets/*.woff2` GET 200 (`font/woff2`), including 4 Inter
  requests and 5 Playfair Display requests plus other category previews; no Google
  Fonts or font CDNs. External image requests: 7 `cdn.jsdelivr.net` images at timestamps
  1797574926063–1797574926464, all before the canvas bundle (`project-…js`) loaded at
  1797574944264 — pre-existing Home prompt library, not feature traffic. Blob URLs
  (`blob:https://canvas.steimercloud.xyz/…`) are local object URLs (GET 200 capture).
- No transient storage-notice modal appeared in this session.
- Test project deleted via Canvas library UI: menu `Canvases` → card
  `Delete Text Layer Followup Verify 2026-12-18` → alertdialog `Delete canvases?` →
  `Delete`. UI card gone; `GET /api/storage/projects/ktEbi0KwXviuwNdWEMj2S` returns
  `{key, value:null, deletedAt:"2026-12-18T06:34:04.758Z"}`; active list shows only
  owner projects `2644D2gN_XW3lsPJBc6o5` (Infinite Canvas 3), `JaK4cwYP38FkgpS7AF2VV`
  (profile picture), `fgCR1Iu-t0JBqg48ZXbFq` (robot); followup absent.
- Own tab `183b9f2f-…` closed; own profile `d162fbbf-…` deleted (`deleted:true`).
  Remaining tabs: `02cbdf50-d8b6-4cd1-8a30-e83e081b9995` (default, `http://server:81/nginx/proxy`)
  and `b6246d2b-28c8-45b7-8a9f-69c36c6a8a5c` (profile `86c30a68-dff5-4809-9d89-79014bc67357`,
  owner canvas tab); remaining profiles: `Default` and `item67-verify-1797564301` only.
  Owner tabs/projects/profiles untouched. No code/deploy changes, no push.

## Observations / Deviations

- Hover quick-action "Text Layer" on the image is not exposed as a separate hover
  button in this build; toolbar `Text Layer` + real drag connection was used (allowed
  fallback). Connection drag works and was verified twice (image1→textLayer1,
  image2-without-dims→textLayer2).
- During deselect testing the first click hit the selected image's floating toolbar
  trash (overlay above canvas); Undo restored node+connection; safe background click
  then proved deselection. No feature defect.
- Orca tab switching did not flip `document.hasFocus()`/visibility in this automation
  environment; verified preview survival with a real `window` blur event and
  selection switch instead.
- App-level undo ignores Ctrl+Z while a range input is focused (expected editable-target
  guard); blurring to the canvas first makes the field edit one undo step.
- No feature bugs found in deployed `infinite-canvas:035934990a`.

## Evidence Files

Screenshots/PNGs (`.omp/evidence/text-layer/followup/` and copies in `docs/evidence/text-layer/`):
`20-focus-initial-preview.png`, `21-focus-deselected.png`, `22-focus-blur-return.png`,
`23-focus-other-node-selected.png`, `24-shadow-off-preview.png`, `24-baseline-render-off.png`,
`25-shadow-on-default-preview.png`, `26-shadow-red-edit-preview.png`,
`27-shadow-two-preview.png`, `27-render-shadow2.png`, `27-render-shadow2-updated.png`,
`28-shadow2-render-output.png`, `29-shadow-playfair900-preview.png`,
`29-render-playfair900.png`, `29-shadow-playfair900-render.png`, `30-reload-preview.png`,
`31-reload-panel-shadows.png`, `32-probe-no-dims.png`, `33-probe-deselected.png`.
Logs: `.omp/evidence/text-layer/followup/network-log.json`, `console-log.json`
(docs copies: `followup-network-log.json`, `followup-console-log.json`).
