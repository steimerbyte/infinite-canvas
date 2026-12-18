# Text Layer — Live Browser Verification (2026-12-18)

Target: https://canvas.steimercloud.xyz
Environment: isolated Orca profile `text-layer-verify-1797572280` (`d52e5e0d-2613-4396-9d91-4ec3db92907a`),
isolated tab/page `91286465-c28e-4d24-bc34-62e8acc28afa`, viewport 1023×1286 (default).
Authentication: one login via `orca fill --value-stdin` reading `~/.config/infinite-canvas/login-password.txt`
(no password/cookie/CSRF values logged).
Test data: project `aNqxARfRVU2Jc_8BUUQKi` titled `Text Layer Deploy Verify 2026-12-18`;
source image node `46NGjs9yaprJpedkpc0bP` from `/tmp/text-layer-test-800x500.png`
(800×500 RGB, 17,807 bytes, sha256 `078a97fc…003ae6`, storageKey `image:4r4Or_m-miqgiqEhFq8IH`).
All authoritative state reads used same-origin `fetch('/api/storage/projects/aNqxARfRVU2Jc_8BUUQKi')`;
UI interactions used real mouse events (`orca mouse move/down/up`) and the Orca CLI.

## Results

1. **Workbench / login / source image**
   - Fresh isolated profile logged in, workbench loaded, created project and renamed it (`Saved`).
   - Uploaded the 800×500 test PNG via the image upload dialog: node `46NGjs9yaprJpedkpc0bP`
     at {x:191.5, y:443}, size 640×400, metadata `{status:"success", naturalWidth:800,
     naturalHeight:500, storageKey:"image:4r4Or_m-miqgiqEhFq8IH", mimeType:"image/png", bytes:17807}`.
   - Screenshot: `03-image-details.png`.

2. **Text Layer creation / empty state**
   - Toolbar `Text Layer` created node `textLayer-1797572361382-yt5si` (420×300) with default
     metadata `{text:"", x:0.08, y:0.12, fontSize:0.08, fontId:"inter", fontWeight:600,
     color:"#ffffff", opacity:1, align:"left", lineHeight:1.15, wrap:true, maxWidth:0.84}`.
   - Empty state `"Connect an image node / Add editable text over the image"`; panel and toolbar
     Render buttons `disabled` until connected. Panel shows 48 font options.
   - Screenshot: `04-text-layer-empty.png`.

3. **Connection via real drag**
   - Connected image → text layer with a real mouse drag from the image right connection dot:
     connection `8JDj983CgBpqZ73qXV6Zq` (`46NGjs9yaprJpedkpc0bP` → `textLayer-…-yt5si`).
   - Empty state replaced by live preview canvas (404×253) + hint `"Add text in the panel"`;
     status `Source: text-layer-test-800x500.png · 800 × 500`.
   - Screenshot: `05-connected-empty-hint.png`.

4. **Live text editing / overlay preview**
   - Typed `Hello Poster\nÄÖÜäöüß 2026 — €` via panel textarea.
   - Preview canvas non-transparent pixels updated (2,436 initially, later 5,018 / 6,331 bbox
     after style changes); render button enabled. Screenshot: `06-text-live-preview.png`.

5. **Typography & direct manipulation**
   - Text drag in preview: x 0.08→0.3399, y 0.12→0.2546; resize handle: fontSize 0.08→0.1394.
   - Numeric fields: X 25, Y 30, Size 12 commit; clamp Size 150 → 100 on blur; invalid `-`
     is not committed. Screenshots: `07-drag-resize.png`.
   - Color `#ffcc00` (top preview pixel 255,204,0; 3,544 px), opacity 0.55 (max alpha 140),
     lineHeight 1.6 (label 1.60×), weight Bold 700 (`ICFont-inter` 600/700 loaded).
   - Align left/center/right changes line x-bands (103–279 / 159–336 / 216–393); wrap on/off
     changes band count 4↔2; Max width slider is disabled when wrap is off (`disabled={!layer.wrap}`
     in `text-layer.tsx`, DOM verified after toggling).

6. **Offline font library**
   - 48 families, 12 categories (`Display Serif 4, Slab Serif 4, Serif 4, Grotesk 4,
     Geometric Sans 4, Humanist Sans 3, Condensed 5, Script 4, Brush & Marker 4,
     Retro Display 4, Techno 4, Monospace 4`); header `Inter · 48/48`.
   - Search: `playfair` → 1 row `Playfair Display` (computed `ICFont-playfair-display, sans-serif`);
     `mono` → 5 rows (JetBrains Mono, IBM Plex Mono, Roboto Mono, Space Mono, Monoton);
     `zzzz` → 0 rows + `No fonts match.`
   - Category filters: Display Serif `[playfair-display, cormorant-garamond, bodoni-moda,
     dm-serif-display]`, Script `[great-vibes, pacifico, dancing-script, parisienne]`
     (screenshot `10-…`), Monospace `[jetbrains-mono, ibm-plex-mono, roboto-mono, space-mono]`,
     Techno `[orbitron, audiowide, michroma, rajdhani]`; all reset to 48 rows.
   - Lazy loading uses bundled WOFF2 only: capture shows 7 same-origin `/assets/*.woff2` GET 200
     (`inter-400`, `alfa-slab-one-400`, `lora-400`, `merriweather-400`, `libre-baskerville-400`,
     `eb-garamond-400`, `work-sans-400`); no Google Fonts/font CDN hosts.
   - Selected three families from different categories and captured compositions:
     - Playfair Display 900 (Display Serif) → `09-composition-playfair-900.png`
       (`fontWeight` selected Black 900, `ICFont-playfair-display 900 loaded`, preview ink 2,121)
     - Dancing Script 700 (Script) → `10-composition-dancing-script.png`
       (`ICFont-dancing-script 700 loaded`, preview ink 1,423)
     - JetBrains Mono 700 (Monospace) → `11-composition-jetbrains-mono.png`
       (`ICFont-jetbrains-mono 700 loaded`, preview ink 1,917)
   - Anton (Condensed, only 400): selecting with weight 700 falls back to weight 400
     (`Regular (400)`, `ICFont-anton 400 loaded`).

7. **Render to image node**
   - First render from panel (`Render to image node`) created output node
     `rV6S9a10LfAywqQW95Cz2` (image, pos {x:1799.318181818182, y:403}, size 640×400) and
     connection `SuPuDZo9_cxGEP5p1mC0v` (textLayer → output); `outputNodeId` set on the layer.
   - Output metadata `{status:"success", naturalWidth:800, naturalHeight:500, mimeType:"image/png",
     storageKey:"image:kVjiH5eeKqGdG6gtye0Do", bytes:111341}`; source node key/bytes unchanged
     (`image:4r4Or_m-miqgiqEhFq8IH`, 17,807).
   - Panel button label changed to `Update image node`; screenshot `12-rendered-jetbrains.png`;
     decoded rendered PNG `12-render-jetbrains.png` (800×500 RGBA, sha256
     `dfff16e7e265e83247b145c3550d86377bb173acb51d84675eee9a4753804072`).
   - Pixel diff vs source: 6,331 changed pixels, bbox [97,31,430,96], 4,337 white pixels;
     preview alpha bbox [49,16,217,48] scaled to render [97,32,432,97] — matches within 1 px.
     Output alpha fully opaque.

8. **Update re-render & font parity**
   - Changed font to Inter 700 (same layout/weight), clicked `Update image node`:
     same output node id/pos/size and same connection id (`SuPuDZo9_cxGEP5p1mC0v`), no duplicate
     image node (2 image nodes total), new storageKey `image:IlS4DoSs-cgjX7oFXHXUW`, bytes 113,140.
   - Updated PNG `13-render-inter.png` (800×500 RGBA, sha256
     `fbad79919b6b352fb01bd2bb071e77f109b00e44c55c4bc9d33cecb3c02f2e9b`); diff vs source
     6,847 px bbox [96,33,431,97]; preview scaled bbox [95,32,434,99].
   - Font parity: JetBrains Mono 700 vs Inter 700 renders differ in 9,408 pixels
     (bbox [96,31,431,97]) — fonts are not substituted/ignored. Screenshot `13-updated-inter.png`.

9. **Delete output node & re-render**
   - Selected output node and clicked toolbar `Remove node`: node deleted, output connection removed,
     source→textLayer connection intact. Observation: `textLayer.metadata.outputNodeId` still holds
     the deleted id (`rV6S9a10…`) — UI treats missing node as disconnected (`outputConnected=false`).
   - Re-render from panel created a new output node `T16EcK3log_zyFVvA44Zm` with new connection
     `oReEJFuBXY-S2N_1ZGjxi`, new storageKey `image:uG6y5rsnnAJm_JSrp7oML` (113,140 bytes), pos
     1799.318/403, size 640×400, and `outputNodeId` updated to the new id.
     Screenshot `14-rerender-new-output.png` (title/label shows `Update image node`; new image node
     visible with rendered text).

10. **Reload persistence**
    - Project JSON before/after `orca reload`: byte-identical (canonical sha256
      `5019f1018df74766ea7622cd1bafede9d1323eb155c15835e54febb5dc493dd5`), `Saved`.
    - After reload selecting the text layer restores full metadata (text, x 0.12, y 0.06,
      fontSize 0.07, Inter 700, #ffffff, opacity 1, align center, lineHeight 1.15, wrap true,
      maxWidth 0.76, outputNodeId), preview 404×253 n=2,151 bbox [48,16,218,49] identical,
      output node exists and button reads `Update image node`. Screenshot `15-reload-persisted.png`.

11. **Undo / Redo** (app-level via Ctrl+Z / Ctrl+Shift+Z after blurring editable fields)
    - Text edit append `!`: undo reverts to original, redo restores `Hello Poster!`, undo restores.
    - Font change Inter→JetBrains and update render: undo render restores previous output key/bytes
      (`image:uG6…`, 113,140) while font stays JetBrains; undo font restores Inter; redo font + redo
      render restore both (`image:7BiH_GtVjit0s8SWkeXGu`, 111,341).
    - Render creation transaction: undo removes new output node `0XGpPo0xQxehOPRX5500w` + connection
      `m3jvRkX7_2UDXVb1deYQ5` and restores `outputNodeId` to previous value; redo restores node,
      connection, `outputNodeId`, key `image:WDagh2U_B9FtEam_cbNRy` (113,140).
    - Node drag moves textLayer {1283.318,453}→{1466.425,526.243}; one undo restores exact position
      (text x/y and output unchanged).
    - Delete text layer via toolbar: source + output remain, connections removed; undo restores
      textLayer metadata and both connections while output remains.

12. **Network / console audit**
    - Captured log (`network-log.json`, from login through initial font picker checks, 319 entries):
      GET 200×271, PUT 204×31, POST 200×12, PUT 200×2 (image + preview uploads), POST 303×1 (login),
      PATCH 204×1 (library), GET status null×1 (`/assets/image.worker-C3VirKwl.js`).
      Zero 4xx/5xx responses.
    - Same-origin WOFF2 only (7× GET 200, listed above). No Google Fonts / font CDN hosts.
    - 7 external `cdn.jsdelivr.net` image requests occurred during the pre-existing Home page
      prompt-library load (timestamps 1797572303021–22, before the canvas bundle loaded at
      1797572310167); none during Text Layer feature use.
    - Console log (`console-log.json`): 0 entries/errors.
    - Capture caveat: Orca capture is bound to the page; the final network/console snapshot was
      taken before closing the tab (and before project deletion), and `orca network` after tab close
      returned `browser_tab_not_found`. All later steps (font changes, renders, reload, undo/redo,
      cleanup) succeeded via authoritative project API/DOM state; no error dialogs or failed
      operations were observed.
    - **Storage notice anomaly (pre-existing, not Text-Layer-specific):** around 05:43:40 UTC the
      modal "Unable to read or save right now / Saving or reading is temporarily unavailable…"
      appeared once, blocking clicks. Captured HTTP log showed 0 failed requests; after dismissal
      ("Decide later") a fresh `/api/storage/events` WebSocket opened and received `ready`.
      `local-socket.ts` calls `onClose → reportStorageError(STORAGE_UNAVAILABLE)` on any socket
      close, which matches this modal (likely transient WS drop). All subsequent saves PUT 204 and
      the modal did not block further tests after dismissal. Screenshot of modal not retained
      (dismissed to continue; recorded here).

13. **Cleanup / isolation**
    - Deleted test project via Canvas library UI: card `Text Layer Deploy Verify 2026-12-18`
      (3 nodes · 2 connections) → `Delete Text Layer Deploy Verify 2026-12-18` → alertdialog
      "Delete canvases?" → `Delete`.
    - Verified UI card gone; `GET /api/storage/projects/aNqxARfRVU2Jc_8BUUQKi` → 200
      `{key, value:null, deletedAt:"2026-12-18T05:56:44.459Z"}`; project list no longer lists it
      active. Owner canvases remain active: `2644D2gN_XW3lsPJBc6o5` (Infinite Canvas 3),
      `fgCR1Iu-t0JBqg48ZXbFq` (robot), `JaK4cwYP38FkgpS7AF2VV` (profile picture).
    - Closed own tab (`91286465-…`), deleted own profile (`d52e5e0d-…`). Remaining tabs:
      owner default `02cbdf50-d8b6-4cd1-8a30-e83e081b9995` (http://server:81/nginx/proxy) and
      existing isolated item67 tab `b6246d2b-28c8-45c7-9d89-79014bc67357` profile
      `86c30a68-dff5-4809-9d89-79014bc67357`; profiles list shows only `default` and
      `item67-verify-1797564301`.

## Observations / Deviations
- Pre-existing storage-notice modal appeared once due to WS close/reportStorageError (see item 12);
  no HTTP error, no data loss, dismissed, feature tests continued.
- Deleting the rendered output node leaves `metadata.textLayer.outputNodeId` referencing the
  deleted id until the next render (UI ignores it and creates/connects a new node on render).
- During testing the shared browser window was externally resized to 1023×589 for a short period
  (~05:50 UTC) and restored to 1023×1286; interactions re-queried geometry dynamically. All saved
  screenshots were captured at 1023×1286.
- External jsdelivr image requests belong to the pre-existing Home prompt library, not the Text
  Layer feature or font library; WOFF2 assets are same-origin `/assets/`.

## Evidence files
Screenshots (`.omp/evidence/text-layer/` and `docs/evidence/text-layer/`):
`03-image-details.png`, `04-text-layer-empty.png`, `05-connected-empty-hint.png`,
`06-text-live-preview.png`, `07-drag-resize.png`, `09-composition-playfair-900.png`,
`10-composition-dancing-script.png`, `11-composition-jetbrains-mono.png`,
`12-rendered-jetbrains.png`, `13-updated-inter.png`, `14-rerender-new-output.png`,
`15-reload-persisted.png`.
Rendered PNGs: `12-render-jetbrains.png`, `13-render-inter.png`.
Logs: `network-log.json` (319 entries), `console-log.json` (0 entries).
