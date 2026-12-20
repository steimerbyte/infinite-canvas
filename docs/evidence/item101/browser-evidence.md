# Item #101 — Browser Evidence (image reference normalization + understandable errors)

Status: **complete** — baseline reproduced on clean `b7d0b13`; fix verified end-to-end with the Worker A/B changes in the main worktree before commits; the changes are now integrated on `main` in commits `ca41337e70` and `cbbfdd05ce` (no push or deploy).

## Environment

### Baseline (preserved)

- Repository: `/home/steimerbyte/src/infinite-canvas`
- Baseline commit: `b7d0b13c25c8c7d4a9b3a9b9065a46b30af71f57` (branch `main`)
- Baseline server: clean HEAD snapshot copy at `/tmp/item101-baseline-repo` (rsync without `.git`/`.omp`), so concurrent fix work in the main working tree could not alter the baseline.
  - Command: `cd /tmp/item101-baseline-repo && node_modules/.bin/tsx apps/cli/src/dev.ts serve --port 17471 --data-dir /tmp/item101-baseline-data --skip-plugins`
  - URL: `http://127.0.0.1:17471` (loopback auth bypass; own data dir; no owner data/prod container touched)
- Mock provider: Node HTTP server on `127.0.0.1:17472` (`/.omp/evidence/item101/browser/mock-provider.mjs`), OpenAI-compatible, `POST /v1/images/edits`, multipart `image[]`; request log `.omp/evidence/item101/browser/provider-requests.jsonl` (metadata, image dimensions, byte counts, SHA-256; no headers/API keys/image bytes).
  - Channel seeded server-side via `PUT /api/channels`: `Item101 Mock Provider` / model `mock-image` (capability `image`, script `openai-image`), `baseUrl: http://127.0.0.1:17472/v1`.
- Baseline project: `item101-baseline-project`, seeded with `.omp/evidence/item101/browser/seed-baseline.mjs`:
  - 8 connected `image` reference nodes `item101-ref-0..7` with assets from `.omp/evidence/item101/browser/assets/` (`manifest.json`).
  - Target node `item101-target` at `x=520, y=260`, `340x240`, `metadata.count=1`, initially `status: "idle"`.
  - 8 connections `item101-ref-0..7 -> item101-target`.
- Browser: fresh isolated headless Google Chrome for Testing `157.0.8103.78` (`~/.omp/puppeteer/chrome/linux-157.0.8103.78/chrome-linux64/chrome`), viewport `1600x1000`.
  - Note: an isolated Orca profile `d991e523-1942-4879-807c-8a2fa12f2d3a` and tab were opened first, but Orca's window was on a non-active Hyprland workspace, so the page produced `0` `requestAnimationFrame` frames and `orca screenshot` failed with CDP timeout. No owner tab/profile/workspace was touched; real-browser capture was done with a separate fresh headless Chrome profile via CDP.
- Automation: `.omp/evidence/item101/browser/cdp.mjs` (fresh headless Chrome launcher + CDP client), `.omp/evidence/item101/browser/verify-flow.mjs` (UI flows + assertions), `.omp/evidence/item101/browser/redact-export.mjs` (redacted log export).

### Fix verification

- Repository: main worktree `/home/steimerbyte/src/infinite-canvas`, branch `main`, based on `b7d0b13` with the Worker A/B changes applied in the worktree (`packages/workbench/src/lib/image-request-limits.ts`, `image-request-resize.ts`, `canvas/generation-error-message.ts`, `services/api/image.ts`, `pages/canvas/hooks/use-node-generation.ts`, `components/canvas/nodes/image.tsx`, `packages/shared/src/model-http.ts`, `packages/model-runtime/src/call-scripts/{openai,agnes,xai}.ts`). Evidence was collected before those changes were committed; they are now integrated on `main` in commits `ca41337e70` and `cbbfdd05ce`. The evidence run performed no commit, push, deploy or container action.
- Fix dev server: supervised service `item101-fix-dev` (pid 104655) running from the main worktree:
  - Command: `node_modules/.bin/tsx apps/cli/src/dev.ts serve --port 17473 --data-dir /tmp/item101-fix-data --skip-plugins`
  - URL: `http://127.0.0.1:17473` (own temporary data dir; no owner data/prod container touched)
- Mock provider: same Node server on `127.0.0.1:17472` (pid 105279), extended with `.omp/evidence/item101/browser/mock-control.json`:
  - `{"mode":"ok"}` — HTTP 200 with a 1024×1024 PNG result.
  - `{"mode":"failOnce","failOnce":true,"status":400,"code":2013,"message":"image[7]: invalid param: image height 91. (>=248x91, expected in [128, 8192]) (2013)","param":"image[7]"}` — rejects the next request with the baseline raw provider string, then resets to `ok`.
  - `delayMs` (clamped to 0–10000 ms, awaited before parsing/logging the request) — `1800` ms used for the Retry request so loading state and its screenshot could be observed.
  - Every request is appended to `.omp/evidence/item101/browser/provider-requests.jsonl` with only metadata, image dimensions/bytes/SHA-256, outcome and error text.
- Projects seeded with `seed-baseline.mjs` (same 8 assets and layout as baseline) and `seed-early.mjs`:
  - `item101-fix-project` — title `Item 101 Fix Verification (8 refs, ref[7]=248x91)`, 8 refs + target.
  - `item101-retry-project` — title `Item 101 Retry Verification (8 refs, ref[7]=248x91)`, 8 refs + target.
  - `item101-early-project` — 2 refs: `item101-early-0` 248×3 (`assets-early/extreme-248x3.png`, 1967 bytes, sha256 `4a595351c8b729344463416a367f773c13daae5589a846346d09a33aaddf039f`) and `item101-early-1` 512×512 valid; target `item101-target` at `{x:520,y:180}`, 340×240, `metadata.count=1`; 3 nodes, 2 connections.
  - `item101-corrupt-project` — same layout with ref 0 replaced by `assets-early/corrupt.png` (24 bytes text `this is not a png image\n`, sha256 `0311da1e01ca39d7f3adfae480e6ea07527969ef3ce22ecde8f496d3878dab0c`), ref 1 512×512 valid.
- Browser: fresh isolated headless Chrome 157.0.8103.78 profile per run (`/tmp/item101-chrome-fix-success`, `/tmp/item101-chrome-fix-retry`, `/tmp/item101-chrome-fix-early-extreme`, `/tmp/item101-chrome-fix-early-corrupt`), viewport `1600x1000`.
- Commands:
  - `CANVAS_BASE=http://127.0.0.1:17473 PROJECT_ID=item101-fix-project PROJECT_TITLE="Item 101 Fix Verification (8 refs, ref[7]=248x91)" node .omp/evidence/item101/browser/seed-baseline.mjs`
  - `node .omp/evidence/item101/browser/verify-flow.mjs fix-success`
  - `CANVAS_BASE=http://127.0.0.1:17473 PROJECT_ID=item101-retry-project PROJECT_TITLE="Item 101 Retry Verification (8 refs, ref[7]=248x91)" node .omp/evidence/item101/browser/seed-baseline.mjs`
  - `node .omp/evidence/item101/browser/verify-flow.mjs fix-retry`
  - `VARIANT=extreme node .omp/evidence/item101/browser/verify-flow.mjs fix-early-abort`
  - `VARIANT=corrupt node .omp/evidence/item101/browser/verify-flow.mjs fix-early-abort`

## Baseline reproduction (preserved)

1. `node .omp/evidence/item101/browser/seed-baseline.mjs` (upload 8 assets + save project document).
2. `node .omp/evidence/item101/browser/verify-flow.mjs baseline` on `http://127.0.0.1:17471/canvas/item101-baseline-project`: real mouse click on `item101-target` → prompt panel opens with 8 connected references; click prompt editor, type `Combine all references into one poster`, click `Generate`; wait for provider error state; close panel, wait for error toast to clear, click `Fit all`; capture screenshot and DOM/project state.

### Measured provider request (baseline)

Exactly **1** request was sent (target `metadata.count=1`): `POST /v1/images/edits`, model `mock-image`, size `1024x1024`, count `1`, `imageCount: 8` (all `image[]` file parts, `image/png`).

| index | field | dimensions | bytes | sha256 | manifest match |
| --- | --- | --- | --- | --- | --- |
| 0 | `image[]` | 1024×1024 | 305268 | `b5fb0d5db16f20c70c6255c6f7be1fef84b59c7c37e4ca80c119ca46a9aba7cd` | yes |
| 1 | `image[]` | 800×500 | 219298 | `d94b65b4e39e1ae25ae155e879126374210d296a2465f48df3a17bb0fbc93e3f` | yes |
| 2 | `image[]` | 512×512 | 195852 | `7b47a2fbca8b74c625d7643506a4abfed80c5a7237789ebf11ef55f192579f2f` | yes |
| 3 | `image[]` | 300×200 | 145606 | `206406b1fd5943b233727e9c5ac8d0f8026784e072c0485e7b8aa06a13c83a5b` | yes |
| 4 | `image[]` | 128×128 | 44736 | `3eff9e427e1aeea2f9764eb9c5d008f0e2152277bd6c475f5a8677c54571ec85` | yes |
| 5 | `image[]` | 1024×1024 | 304930 | `5dd3b15b92136a0a001ce9d74c569a7147d3e90f2a7cc6400f1432bd4c3d7b68` | yes |
| 6 | `image[]` | 512×512 | 195633 | `44971e0444c07ffa57997195dcda81665cf8f00f090d3c3e63fe1372ff0d6d59` | yes |
| 7 | `image[]` | **248×91** | 62687 | `1459345e96379a96cb919d9a13669a274d71197c62ba4a2373e34d9df1ad9136` | yes (source asset) |

- Mock provider outcome: `rejected`, HTTP `400`.
- Error returned: `image[7]: invalid param: image height 91. (>=248x91, expected in [128, 8192]) (2013)`.
- Valid references were sent byte-identical to their asset manifest hashes; only `image[7]` is below the provider minimum (height 91 < 128).

### Measured UI result (baseline)

- Target node `item101-target`: `metadata.status = "error"`, `metadata.errorDetails = "image[7]: invalid param: image height 91. (>=248x91, expected in [128, 8192]) (2013)"`.
- Node card shows the raw provider string in red plus an enabled `Retry` button.
- Node count before/after: `9/9`; connection count before/after: `8/8` (no duplicate node).
- Console: one `console.error` `[canvas] node generation ModelExecutionError: image[7]: invalid param: image height 91. (>=248x91, expected in [128, 8192]) (2013)`; one dev-only WebSocket `/events` warning; no page exceptions.
- Network (redacted): `POST /api/models/task` → `202`, task poll `GET /api/models/task/<id>` → `200`, `POST /api/models/task/changes` → `200`, storage project updates `204`, `GET /api/channels` → `200`.
- Evidence: `docs/evidence/item101/01-baseline-raw-provider-error.png`, `console-log.json`, `network-log.json`, `provider-requests.json`.

## Fix verification results

### 1. Success case — 8 references, `image[7]` 248×91 → normalized 349×128

Flow: open `http://127.0.0.1:17473/canvas/item101-fix-project`, click `item101-target`, panel shows 8 references, type `Combine all references into one poster`, click `Generate`, wait for success, close panel, `Fit all`.

- Provider requests: **1** (`POST /v1/images/edits`, model `mock-image`, size `1024x1024`, count `1`, `imageCount: 8`), outcome `ok`, HTTP `200`.
- Mock provider request log: `docs/evidence/item101/provider-requests-fix-success.json` / `docs/evidence/item101/provider-requests-fixed.json` (entry `fix-success`).

| index | dimensions | bytes | sha256 | relative to source |
| --- | --- | --- | --- | --- |
| 0 | 1024×1024 | 305268 | `b5fb0d5db16f20c70c6255c6f7be1fef84b59c7c37e4ca80c119ca46a9aba7cd` | byte-identical (valid) |
| 1 | 800×500 | 219298 | `d94b65b4e39e1ae25ae155e879126374210d296a2465f48df3a17bb0fbc93e3f` | byte-identical (valid) |
| 2 | 512×512 | 195852 | `7b47a2fbca8b74c625d7643506a4abfed80c5a7237789ebf11ef55f192579f2f` | byte-identical (valid) |
| 3 | 300×200 | 145606 | `206406b1fd5943b233727e9c5ac8d0f8026784e072c0485e7b8aa06a13c83a5b` | byte-identical (valid) |
| 4 | 128×128 | 44736 | `3eff9e427e1aeea2f9764eb9c5d008f0e2152277bd6c475f5a8677c54571ec85` | byte-identical (valid, boundary 128) |
| 5 | 1024×1024 | 304930 | `5dd3b15b92136a0a001ce9d74c569a7147d3e90f2a7cc6400f1432bd4c3d7b68` | byte-identical (valid) |
| 6 | 512×512 | 195633 | `44971e0444c07ffa57997195dcda81665cf8f00f090d3c3e63fe1372ff0d6d59` | byte-identical (valid) |
| 7 | **349×128** | **22241** | `1bd4f60631a0388881968a1200644c9d9bbcb1559f4c774f4d71191b8032c992` | **auto-resized** from 248×91, 62687 bytes, sha `1459345e96379a96cb919d9a13669a274d71197c62ba4a2373e34d9df1ad9136`; PNG (`image/png`), field `image[]` |

- Normalization check: image 7 aspect ratio `349/128 = 2.7266` vs source `248/91 = 2.7253` (within 0.01); dimensions are in `[128, 8192]`; valid refs 0–6 match the asset manifest exactly (`validRefsHashesMatchManifest: true`).
- UI result: target `metadata.status = "success"`, no `errorDetails`; result storage key `image:e0a57448-4aa8-4742-a9c9-a9f52d21ee32`, metadata `1024×1024`, `20722` bytes, `image/png`; DOM result `<img>` is complete (`blob:` URL, displayed natural size `768×768` from preview cache).
- Node/connection invariants: nodes `9 → 9`, connections `8 → 8`, `item101-target` exists exactly once, no duplicate node. Normal result fitting resized target `340×240 → 240×240` around its center (`{x:520,y:260} → {x:570,y:260}`, center delta `(0,0)`).
- Console/network: **0 JS console errors**, **0 page exceptions**, 1 dev WebSocket-close warning. One browser network-log entry: `GET /api/assets/previews/image%3Ae0a57448-…` → `404`, immediately followed by `PUT /api/assets/previews/image%3Ae0a57448-…` → `200` (existing preview backfill race for a freshly generated image; browser network log only, not a JS error). `POST /api/models/task` count: **1** (`202`); `POST /api/models/task/changes` `200`; `PUT /api/assets/images/reference%3A…` `200`.
- Screenshot: `docs/evidence/item101/02-fixed-success.png`.
- Redacted logs: `docs/evidence/item101/console-log-fix-success.json` (`summary.jsConsoleErrorCount: 0`, `browserNetworkLogErrorCount: 1`), `network-log-fix-success.json`.

### 2. Friendly error + Retry on the same node

Flow: reseed `item101-retry-project`; set mock control `failOnce` with the baseline raw error for the first request; click Generate; wait for error card; screenshot; set mock control `{"mode":"ok","delayMs":1800}`; click `Retry` on `item101-target`; observe loading; wait for success; screenshot.

- First provider request: 1 (`forced_error`, HTTP `400`), raw response `image[7]: invalid param: image height 91. (>=248x91, expected in [128, 8192]) (2013)`; the request still carried 8 images with `image[7]` normalized to `349×128` / `22241` bytes / sha `1bd4f606…` (normalization happens before sending; only the forced mock response contains the raw provider error).
- UI error card (exact `metadata.errorDetails` and node text):
  `Image 8 is 248 × 91 px, but image generation needs at least 128 px on each side (allowed: 128–8192 px). Resize or replace that image, then retry.`
  - Contains image index (`Image 8`), dimensions (`248 × 91 px`), range (`128–8192 px`), action (`Resize or replace`), no `invalid param`, no `(2013)`, no stack/technical text.
  - `Retry` button enabled (`text: "Retry"`, `disabled: false`).
  - Screenshot: `docs/evidence/item101/03-friendly-error-retry.png`.
- Retry request: 1 provider request (`ok`, HTTP `200`; 2 provider requests in the whole flow), `image[7]` again `349×128`, `22241` bytes, sha `1bd4f60631a0388881968a1200644c9d9bbcb1559f4c774f4d71191b8032c992`.
- Loading state observed on the **same** node `item101-target`:
  - DOM at `20:29:37.712Z`: node text `Item 101 Target\nGenerating`; project poll at `20:29:37.962Z`: target `metadata.status = "loading"`, image slot status `loading` (observed transitions `error:error → loading:loading`); 9 nodes, `item101-target` present once.
  - Delayed mock response (`delayMs: 1800`) kept the loading state observable; screenshot `.omp/evidence/item101/browser/raw/fix/03a-retry-loading-raw.png`.
- Retry result: target `status = "success"`, `metadata.errorDetails` absent; result image stored; **same node ID `item101-target`** (exactly once), nodes `9 → 9`, connections `8 → 8`; target position unchanged `{x:520,y:260}` (width `340 → 240`); screenshot `docs/evidence/item101/03b-retry-success.png`.
- Console: initial forced provider error logs one `console.error` with the raw provider string (pre-existing logging; UI displays only the friendly message); **0 new JS console errors during Retry**, 0 page exceptions. One browser network-log 404 for the new result preview followed by `PUT` `200` (same benign preview-backfill race as above).
- Redacted logs: `console-log-fix-failonce.json`, `console-log-fix-retry.json`, `network-log-fix-failonce.json`, `network-log-fix-retry.json`, `provider-requests-fix-failonce.json` (1 forced-error entry), `provider-requests-fix-retry.json` (forced error + success), `provider-requests-fixed.json` (all 3 fixed-flow provider entries).

### 3. Early abort — no provider request

| variant | project | refs | provider requests | `POST /api/models/task` | friendly message shown | Retry | nodes/connections | screenshot |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| extreme | `item101-early-project` | 248×3 (1967 B, sha `4a595351…039f`) + 512×512 valid | 7 before → 7 after (**0 new**) | **0** | `Reference image 1 (image[0]) is 248x3 px and cannot fit the allowed 128-8192 px range without distortion. Resize or replace the image, then try again.` | enabled | 3/3, 2/2 | `04-early-invalid-error.png` |
| corrupt | `item101-corrupt-project` | corrupt text file (24 B, sha `0311da1e…ab0c`) + 512×512 valid | 7 before → 7 after (**0 new**) | **0** | `Reference image 1 (image[0]) could not be read or decoded; its pixel dimensions must be within 128-8192 px. Resize or replace the image, then try again.` | enabled | 3/3, 2/2 | `04b-early-corrupt-error.png` |

- Both messages include image index (`Reference image 1 (image[0])`), actual dims or unreadable note, allowed `128-8192 px` range and `Resize or replace`, with no raw `invalid param`/`(2013)`/stack.
- Provider request counts were measured from `.omp/evidence/item101/browser/provider-requests.jsonl` before/after the run (`raw/fix/provider-early-abort.jsonl` and `provider-early-corrupt.jsonl` are empty); redacted network logs contain **0** `POST /api/models/task` entries for both early runs.
- Console: each early error logs one `console.error` with the friendly `ModelExecutionError` (no raw provider details); 0 page exceptions. Extreme: 0 browser network-log errors. Corrupt: 6 browser network-log 404 entries for the corrupt asset preview (no decodable preview exists; not JS errors).
- Nodes/connections before/after: `3/3` and `2/2`; target `status = "error"` with the friendly `errorDetails`.
- Redacted logs: `console-log-early-abort.json`, `network-log-early-abort.json`, `provider-requests-early-abort.json`, `console-log-early-corrupt.json`, `network-log-early-corrupt.json`, `provider-requests-early-corrupt.json`.

## Evidence files

Screenshots:

- `docs/evidence/item101/01-baseline-raw-provider-error.png` — baseline raw provider error card + Retry.
- `docs/evidence/item101/02-fixed-success.png` — success with result image on target node (8 refs connected).
- `docs/evidence/item101/03-friendly-error-retry.png` — friendly actionable error with enabled Retry.
- `docs/evidence/item101/03b-retry-success.png` — result after Retry on the same `item101-target`.
- `docs/evidence/item101/04-early-invalid-error.png` — early abort for extreme 248×3 reference (0 provider requests).
- `docs/evidence/item101/04b-early-corrupt-error.png` — early abort for corrupt reference (0 provider requests).

Redacted logs (no cookies, headers, passwords, API keys, stack traces or inline binary payloads; sensitive query params including `clientId` are redacted and data URLs are exported as `[redacted data URL: image/png]`):

- Console: `console-log.json` (baseline), `console-log-fix-success.json`, `console-log-fix-failonce.json`, `console-log-fix-retry.json`, `console-log-early-abort.json`, `console-log-early-corrupt.json`.
- Network: `network-log.json` (baseline), `network-log-fix-success.json`, `network-log-fix-failonce.json`, `network-log-fix-retry.json`, `network-log-early-abort.json`, `network-log-early-corrupt.json`.
- Provider request logs: `provider-requests.json` (baseline), `provider-requests-fixed.json` (combined fixed flows: success ok, retry forced error, retry ok), `provider-requests-fix-success.json`, `provider-requests-fix-failonce.json`, `provider-requests-fix-retry.json`, `provider-requests-early-abort.json` (`[]`), `provider-requests-early-corrupt.json` (`[]`).

Raw artifacts (gitignored): `.omp/evidence/item101/browser/raw/` (baseline) and `.omp/evidence/item101/browser/raw/fix/` (summaries, DOM snapshots, raw console/network/provider captures, raw screenshots including `03a-retry-loading-raw.png`), plus seed manifests `seed-item101-fix-project.json`, `seed-item101-retry-project.json`, `seed-item101-early-project.json`, `seed-item101-corrupt-project.json` and asset manifests `assets/manifest.json`, `assets-early/manifest.json`.

## Notes / open points

- No functional open point; all four verification paths (success, friendly error, Retry, early abort extreme + corrupt) passed with measured evidence.
- The fix changes are now integrated on `main` in commits `ca41337e70` and `cbbfdd05ce`; this evidence was collected before those commits in the main worktree (no push or deploy).
- On success the normal image-fit path resizes the target node `340×240 → 240×240` around its center (`x 520→570`, center delta `(0,0)`); the Retry path keeps position `{x:520,y:260}` and resizes width `340→240`. In both cases it is the same node ID, with unchanged `9/9` nodes and `8/8` connections.
- Benign dev-server artifacts captured in logs: Vite WebSocket-close warning on browser close; one preview `GET 404` for the newly generated result key followed immediately by `PUT 200` preview backfill (browser network log only); external version-check request aborted; corrupt-asset preview 404s. JS console errors: **0** in the success flow; forced/early error flows log one expected `console.error` while the UI shows only friendly messages.
