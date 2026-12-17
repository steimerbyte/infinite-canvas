# Live Sketch Node Verification — 2026-12-17

- Target: `https://canvas.steimercloud.xyz` (live URL; fixed image `infinite-canvas:2736f588ed`; initial target was `infinite-canvas:30347ea`)
- Browser: fresh isolated Orca profile/tab; owner tabs untouched; login **YES**, workbench loaded, no Mixed Content errors after fix.
- Test project: `Sketch Deploy Verify 2026-12-17` (`/canvas/94LMtU42d-EemIboZmkcq`), created/renamed via UI.

## Resolved incident (first attempt, pre-fix)
- Login succeeded but workbench showed “The workbench cannot be opened right now…” + Retry.
- Console: `Mixed Content: ... attempted to connect to the insecure WebSocket endpoint 'ws://canvas.steimercloud.xyz/api/storage/events' ... blocked`; `[workbench] startup failed [object DOMException]`.
- Cause: `packages/workbench/src/lib/local-socket.ts:8` hardcoded `ws://`; fixed live by commit `2736f588ed` (`wss://` under HTTPS), fresh profile retry passed.
- Screenshot: `docs/evidence/sketch-node-deploy/live-workbench-error.png` (kept as resolved incident).

## 1. Sketch node + defaults
- `Add node` → `Sketch`: outer node **560×360** (`x=631,y=463,w=560,h=360`); inner 556×356; paper/SVG **556×312**, viewBox `0 0 556 312`.
- Empty state text `Start sketching` visible. Toolbar active: `Pen`, `Medium stroke`, `Black ink`; `Undo`, `Redo`, `Clear drawing`, `Export PNG or SVG` all disabled; `Reference image` aria-pressed=false.
- Screenshot: `docs/evidence/sketch-node-deploy/live-empty-light.png`.

## 2. Drawing / editing
- Mouse-pen stroke `<path fill="#292524">` verified (all 4 pen paths fill `#292524`).
- Sequence counts: start 0 → touch down/move draft **1** → pen down cancels touch draft (`cancelPointerId`) → pen move/up **1** pen element (not 2) → touch during active pen ignored (stayed 1) → pen up **2** → mouse alone **3** → touch alone **4**.
- Shapes: rect drag (60,60→160,120) → `<rect x="60" y="60" width="100" height="60" fill="none" stroke="#292524" stroke-width="2.5">` (count 5); ellipse drag → `<ellipse cx="230" cy="90" rx="50" ry="30" ...>` (6); arrow drag → `<path d="M 60 140 L 160 190 ...">` (7); Shift+arrow → `<line x1="200" y1="140" x2="300" y2="180">` (8).
- Click without drag: rect 8→8, arrow 8→8 (no element). Final tags: `path,path,path,path,rect,ellipse,path,line`.
- Text tool: click paper → `foreignObject` + focused input `aria-label="Sketch text label"`; typed `Live sketch check` + Enter → `<text x="360" y="220" fill="#292524" font-size="12.5">Live sketch check</text>`, count 9, overlay gone. Second overlay focused, typed `Discard me`, Escape → count stays 9, texts only `["Live sketch check"]`.
- Eraser across rect (90,90→130,90): count 9→**8**, rect removed; Undo → **9** rect restored; Redo → **8**; Undo → **9**.
- Clear drawing (with underlay): drawn 9→**0**, SVG children 10→**1** (underlay `<image>` stays, strip stays), Export disabled=true, Clear disabled=true; Undo → drawn **9**, SVG children **10**, tags/texts restored, export enabled.
- Node transform stayed `translate(631px, 463px)` through toolbar clicks/drawing. Wheel dy=-120 on paper: zoom **100→112**, canvas `scale(1.12117)`; same wheel on toolbar: zoom stayed **112**, canvas transform unchanged. Reset zoom → 100%, node transform unchanged.

## 3. Reference-image underlay
- Invalid `text/plain` file: strip=false, image=false, toast **“Only PNG, JPEG, or WebP images are supported.”**, no new underlay.
- Canvas-generated PNG (`reference.png`, 360×250 colored blocks) via hidden file input: strip `role="group" aria-label="Reference image controls"` appeared; `<image href="blob:…" x="26" y="18" width="330" height="229.17" opacity="0.65" preserveAspectRatio="none">`; toolbar Reference aria-pressed=**true**.
- Hide → image absent (Show pressed=false); Show → image restored (Hide pressed=true).
- Opacity input 50 + pointerup → image `opacity="0.5"`, slider value 50 / valuetext 50%.
- Nudge right → `x="34"` (y=18,w=330); Scale up → `width="363"`, scale text **110%**; Lock → nudge/scale/fit buttons disabled=true, label `Unlock reference position and scale` pressed=true, attempts changed nothing (x=34,y=18,w=363,opacity=0.5).
- Unlock + Fit → `x="26" y="18" width="330"`, scale **100%**, opacity **0.5**, height 229.17.
- Screenshot: `docs/evidence/sketch-node-deploy/live-underlay-light.png`.

## 4. Export (URL.createObjectURL + anchor click temporarily patched, then restored=true)
- Empty sketch: Export disabled=true (initial and after Clear).
- Export dialog title `Export sketch`, buttons Cancel / Export PNG / Export SVG.
- SVG visible underlay: `Sketch-556x312.svg`, blob `image/svg+xml;charset=utf-8` (8784 B); parsed `<svg width="556" height="312" viewBox="0 0 556 312">`; paper `<rect width="556" height="312" fill="#fbfaf7"/>`; `<image href="data:image/png;base64,…" ...>` (href 7242 chars, x=26,y=18,w=330,h=229.17,opacity=0.5); elements: rect×2, image×1, path×5, ellipse×1, line×1, text×1 (`Live sketch check`); toasts `Exporting SVG…` → `Sketch exported`; dialog closed.
- Hide → SVG export: `Sketch-556x312.svg` (1442 B), no `<image>`, no `data:image/`, no `blob:`; texts/elements kept; Show restored image.
- PNG: `Sketch-1112x624.png`, blob `image/png` (47496 B), `createImageBitmap` **1112×624**, pixel(10,10)=**`[251,250,247,255]`** (all 693888 pixels opaque; 0 transparent); toasts `Exporting PNG…` → `Sketch exported`; dialog closed.

## 5. Persistence / reload
- Before reload: status **Saved**; drawn **9**, SVG children **10**; tags `image,path,path,path,path,rect,ellipse,path,line,text`; text `Live sketch check`; image blob x=26 y=18 w=330 h=229.17 opacity=0.5; strip=true; opacity slider 50/50%; Reference pressed=true.
- After `orca reload` (Sketch loaded, status **Saved**): identical drawn **9**/children **10**/tags/texts/element attributes; image `blob:…` x=26 y=18 w=330 h=229.17 opacity=0.5; fetch(blob) HTTP **200**, blob `image/webp` 3182 B decoded **360×250**; strip=true; slider 50/50%; Hide pressed=true; lock label `Lock reference position and scale`; Export enabled; no toasts/errors; transform unchanged.

## 6. Errors / network
- `console`: 0 messages; `errors`: 0; no error toasts. Post-reload PerformanceResourceTiming: 41 resources (200×40, 204×1, 0 bad).
- Session `network requests` (207 total): status 200×186, 204×17, 303×1 (login redirect), null×3 (cached/worker image/script); **no 4xx/5xx**; storage `PUT /api/storage/projects/94LMtU42d-EemIboZmkcq` 204; assets `PUT /api/assets/images/...` and `previews/...` 200; reload GET image asset 200.

## 7. Cleanup
- Test project deleted via UI (Canvas library → Delete → alertdialog “Delete canvases?” → Delete): `stillThere=false`; remaining canvases `robot`, `profile picture`.
- Own Orca tab closed and isolated profile deleted; repo unchanged (`git status --short` clean; evidence in gitignored `.omp/`).
