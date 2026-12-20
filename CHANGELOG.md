# CHANGELOG

## Unreleased

+ [Fixed] Image generation automatically resizes out-of-range reference images to the supported 128–8192 px range before sending, keeps valid images unchanged, and shows actionable errors with working Retry when reference images cannot be normalized.
+ [Fixed] Text Layer keeps its image preview and text overlay visible after focus loss, deselection, preview eviction or failed thumbnail loads, and recovers automatically or via Retry image.
+ [Added] Text Layer supports configurable text shadows (toggle, up to 8 shadow layers with color, alpha, offset X/Y and blur in source-image pixels) rendered identically in the preview and PNG output.
+ [Added] The CLI local server accepts additional LAN or reverse-proxy Host names/IPs configured through `allowedHosts` in `~/.infinite-canvas/canvas-mcp.json`, `--allowed-hosts` or `INFINITE_CANVAS_ALLOWED_HOSTS`, while localhost remains allowed.
+ [Added] Call scripts can declare their own parameters, and the image settings panel then shows exactly those controls instead of the generic quality, size and background options (for MiniMax H3: size, aspect ratio, area, output format, compression, prompt enhancement, response format).
+ [Added] Image nodes have a "Clear" action that removes the generated images and can be undone.
+ [Added] A status widget in the bottom-right corner shows API usage (calls, tokens, failures) recorded by the API statistics plugin.
+ [Added] Canvas adds a builtin Processing node that applies 3D .cube LUTs (built-in presets, Imported .cube files, Mix 0-100 %) to an upstream image with live preview, automatic rebake when the source changes, export/import of referenced LUT files, and an Apply LUT quick tool on image-producing nodes.
+ [Added] Canvas adds a builtin Signature node for uploading a handwritten signature PNG with a transparency checkerboard preview, byte-identical original storage, create-image-node, download, remove (undoable), and image resource support for downstream nodes.
+ [Added] Canvas adds a builtin Sketch node with pen, eraser, rectangle, ellipse, line/arrow and text tools, stroke widths and ink colors, undo/redo/clear, an optional reference image underlay (visibility, opacity, nudge, scale, fit, lock), and PNG/SVG export.
+ [Added] The image Upscale dialog adds an optional "AI (local)" engine backed by an externally installed Upscayl binary (model selection, 2×/4×, PNG/WebP); the fast browser upscaler stays the default and the AI option is hidden in pure Web.
+ [Fixed] Stalled model requests and result downloads now time out instead of leaving a node loading forever.
+ [Added] Canvas adds image adjustments to the Processing node (Brightness, Contrast, Saturation, Temperature, Tint, Grayscale, Sepia, Vignette) together with LUTs in one processing stack, with live worker preview, Compare original, and Apply and Reset as single undo steps; existing LUT-only Processing nodes keep working unchanged.
+ [Added] Image nodes add non-destructive Rotate left, Rotate right, Flip horizontal, Flip vertical and Reset transform actions that are applied on download, export, processing and editor actions without modifying or duplicating the stored original.
+ [Added] Image nodes add an Export dialog for PNG, JPEG and WebP with quality, 100/50/25 % or custom aspect-locked scaling, a background color for transparent images saved as JPEG, filename editing, size estimation, and a visible 8192 px edge / 40 MP limit.
+ [Added] Canvas adds Align and Distribute actions for multi-selections and a Ctrl/Cmd+D duplicate shortcut that duplicates the selection with a 36 px offset in one undo step.
+ [Added] Group nodes add "Fit group" and "Fit to contents" actions that resize and move the group frame to wrap its member nodes in one undo step.
+ [Added] Connection context menus add "Reverse direction" to swap a connection's source and target while keeping its ID in one undo step.
+ [Added] Image nodes add "Swap asset" to replace the image source from My Assets while keeping the node's ID, position, connections, and group, with one undo restoring the previous image, prompt, and transform.
+ [Added] The canvas adds Quick open (Ctrl/Cmd+K or /) to search nodes by title, type, text content, and prompt and to run core view, edit, and selection commands.
+ [Added] Node Info shows image dimensions, format, file size, orientation transform, and model when available.
+ [Added] Canvas adds an onboarding empty state with Add node, Upload and Shortcuts, a Shortcuts dialog, Fit all (F) and Fit selection (Shift+F), a 100% zoom button, a persisted minimap with adaptive bounds, a background context menu with a new canvas.backgroundContext plugin menu location, and automatic panning to reveal nodes whose panel opens off-screen.
+ [Added] The canvas rendering engine shows the 768 px preview immediately and upgrades to higher-resolution overlays after zoom settles, with per-image preview subscriptions, decode budgets, culling, a worker pool for thumbnails, mid-tiers and LUT/adjustment processing, and a local mid-tier cache.
+ [Added] Missing image previews are generated while the browser is idle, local asset responses support ETag/304 conditional requests, byte ranges and immutable cache headers, and the local server adds a persistent Jobs API with a read-only storage.orphan-audit job that reports unreferenced files without deleting anything.
+ [Added] Documentation adds local workspace backup and restore instructions, including data directory contents, the persistent lock file and credential protection.
+ [Changed] Theme and font are applied before first paint without flashing, and routes plus the Agent chat panel are code-split so the canvas loads less JavaScript up front.
+ [Changed] The local server adds CSP and X-Frame-Options headers, same-origin CORS checks, JSON, plugin and archive size limits, typed INVALID_REQUEST, INVALID_ARGUMENTS, CANVAS_DISCONNECTED and UNKNOWN_TOOL errors, and request validation for the Jobs API.
+ [Changed] Canvas overlays use shared layering, status color and shadow tokens; menus, menu items, side-panel tabs and the settings dialog expose ARIA roles and keyboard focus handling; built-in node menus and side-panel entries come from the node registry with new plugin SDK node metadata fields.
+ [Changed] Removed unused runtime packages, moved build-only packages to development dependencies, and made the browser upscaler honor the selected WebP output format.
+ [Fixed] Undo and redo preserve the current selection for nodes and connections that still exist, and consecutive edits while typing a prompt or text node coalesce into one undo step.
+ [Fixed] Failed saves retry automatically when the connection returns, the tab becomes visible or the page is being hidden; corrupt project, task and job records are isolated with a notice instead of being deleted, and server shutdown closes WebSocket clients promptly instead of hanging.
+ [Fixed] Crop, split, mask and upscale dialogs now wait for a full-resolution or mid-tier oriented stage instead of producing results from the 768 px preview, and Streamdown Markdown styles load lazily with the Agent chat.
+ [Fixed] Opening an off-screen node panel now pans the node into view, floating and selection toolbars stay clamped inside the canvas, and remaining hard-coded canvas chrome colors use theme tokens.
+ [Improved] Image adjustments, LUT previews and baking, export encoding, orientation bakes, thumbnails and mid-tiers run off the main thread so the canvas stays responsive on large images.
+ [Improved] Zooming, panning, minimap and bottom toolbar layout stay smooth and adapt to narrow windows, and image, preview and mid-tier caches avoid repeated decodes and downloads.
+ [Fixed] The Assets page and asset picker show loading and retryable error states instead of an empty library, unsupported uploads warn instead of being skipped silently, and single-asset or batch ZIP exports use a clear archive name with only relevant folders.
+ [Changed] Settings, the sidebar, and asset dialogs use semantic color tokens, visible focus rings, reduced-motion-aware animation and a mobile-visible secrets hint; docs now describe ZIP backup, asset folders, batch export and infinite scrolling accurately.
+ [Added] The canvas node selection adds "Export images" to download checked Image, Processing, and Signature nodes as oriented, source-format images in one ZIP, with existing export limits and filenames made unique.
+ [Added] The LUT preset catalog now offers 10 curated looks, adding Vintage Fade, Teal & Orange, Noir, Golden Hour, Emerald, and Soft Portrait while keeping the existing 4 presets unchanged.
+ [Added] The Processing panel adds one-click Adjust looks (Vivid, Soft, Warm, Cool, B&W, and Fade) that fill the existing adjustment sliders and drafts, preview live, and apply as one undo step.
+ [Added] The Create composer shows a first-run hint with an "Open Settings" button when local channels have no model for the active creation type.
+ [Added] The left side panel resize handle is now a keyboard-accessible separator with ArrowLeft/ArrowRight steps of 16 px, Home/End limits of 220–480 px, and ARIA value attributes.
+ [Fixed] Processing number fields now accept typed decimals and negative values reliably (for example 0.2, 0.15, and -0.1), keep the last value for empty or invalid drafts, and stay in sync with sliders and reset.
+ [Fixed] After a failed Assets load, a successful "Try again" clears the stored error so the global storage notice no longer opens.
+ [Fixed] Canvas project card icon buttons use the shared 2 px focus ring without being overridden by page styles.
+ [Improved] Rendering worker previews fall back to a free worker when the affinity slot is busy, and project saves serialize the document once instead of twice.
+ [Fixed] Image generation results now appear on the canvas even when you click, pan, or switch nodes while a generation is running; the built-in prompt panel keeps project-level generation alive, and reload recovers pending tasks from completed server tasks.
+ [Added] "Edit with AI" now opens a dialog where you describe the requested prompt change before the text model rewrites it.
+ [Changed] Generation progress is shown in the image frame instead of the prompt field.
+ [Changed] The prompt field no longer shows a loading overlay and stays editable while generating.
+ [Added] A Multi-select toggle in the canvas toolbar lets you drag a selection box across multiple nodes (Shift/Cmd adds to the selection; Esc exits multi-select).
+ [Fixed] Image node action buttons (Download, Retry, Delete, batch count badge) no longer overlap on narrow nodes, and Download works in the error state when an older image is still visible; toolbar buttons have a visible keyboard focus ring.
+ [Added] Canvas adds a Tags node that generates a comma-separated tag list from a connected image with the configured text model, with an "E.g.: rose, watercolor, painting, fanart, tutorial" placeholder, a copy button, text-resource support for downstream Text, Agent, and export use, and a "Generate tags" action in the image toolbar that creates a connected Tags node and starts generation.
+ [Added] `install.sh` installs the self-contained CLI local edition from a repository checkout into `~/.local/share/infinite-canvas/app`, adds the `~/.local/bin/infinite-canvas` launcher and an optional desktop entry, and checks Node.js 22+ and pnpm 12.6.0.
+ [Added] A multi-stage Docker image for the CLI local edition (persistent `/data` volume, port 17371, non-root runtime, health check, loopback-only Compose port binding and local build Compose file) publishes to `ghcr.io/steimerbyte/infinite-canvas`, adds a configurable `--host` listen address (default `127.0.0.1`), and moves the pure Web image to `Dockerfile.web`.
+ [Fixed] Model calls and image generation work again on Node versions that only provide the `--permission` flag (such as 24.24.0), and failed image or text generations keep the real model error message instead of the generic plugin error.
+ [Added] Password login for the local/CLI edition with Argon2id, secure cookie sessions, CSRF protection, login rate limiting, logout, and CLI password management.
+ [Fixed] Loopback login bypass now rejects proxied or trusted-proxy requests, cross-site browser requests without Origin on storage and network routes are rejected, `/api/network` cannot target the server itself, and direct loopback `/health` checks keep working when loopback bypass is disabled.
+ [Fixed] The local proxy only allows explicitly configured browser origins, rejects loopback targets, and no longer forwards browser cookies; the Local Proxy settings start command includes the current site origin.
+ [Fixed] The workbench WebSocket uses `wss://` when the page is served over HTTPS.
+ [Added] Canvas adds a builtin Text Layer node that overlays editable text (content, font family and weight, color, opacity, size, line height, alignment, wrap, max width) on an upstream image with a live preview, draggable position and corner resize, numeric X/Y/size fields, and Render to create or update a connected output Image node in one undo step without overwriting its existing size or metadata.
+ [Added] Text Layer includes a searchable, category-filtered offline font library of 48 OFL/Apache 2.0 families (114 WOFF2 weights bundled locally) with live previews, lazy font loading, nearest-weight matching, and fallback to the default font.
+ [Added] The main page adds a Gallery view that lists every generated and uploaded image across the workspace, with source and project filters, search, sorting, loading more pages as you scroll, and a full-screen lightbox with metadata, prompt copy, download and a link to the source canvas.
+ [Changed] The workbench uses a flat, zero-radius functional design with local fonts, semantic light and dark tokens, an Appearance settings tab for theme mode, background gradient and reduced motion, and reduced-motion-aware animations.

## v1.0.0 - 2026-11-24

+ [Changed] Refactored to 1.0.0: the web and local editions are split into separate products, and the interface is reorganized into Home, Create, Canvas, Assets, and Media.
+ [Changed] v1.0.0 is no longer compatible with data from v0.20.0 and earlier; the web edition uses new browser storage, and old content will not be carried over automatically.
+ [Added] Redesigned the plugin system with support for installing and updating plugins online.
+ [Added] Reworked Agent capabilities: the Create page and canvas can complete creative work directly through conversation, and external agents can connect via MCP.
+ [Changed] The Codex plugin is now installed directly from GitHub, with no need to manually clone the repository.

## v0.20.0 - 2026-10-10

+ [Fixed] When a selected model or its parent channel is removed, keep the original selection and block generation and video task queries, avoiding silent fallback to the default model or another channel.
+ [Fixed] Fixed canvas size measurement never taking effect, which caused positioning offsets when focusing a node from the element list, resetting the view, or zooming at the center; when focusing, the node panels and floating toolbar are now brought into view together to avoid being clipped by screen edges.
+ [Fixed] Fixed the misplaced "Select Reference" prompt button and the issue where the node floating toolbar covered the selection area after entering select-reference mode.
+ [Fixed] Copying and pasting nodes now includes their reference connections, so the reference bar of new nodes is no longer empty.
+ [Fixed] Fixed node names in the new-node menu that opens when double-clicking blank canvas not following the interface language.
+ [Added] Canvas element list now has a thumbnail view with one-click switching that remembers the choice; hovering a picture or video item previews the original on the canvas.
+ [Added] Added a "Center Focus" button to the bottom canvas toolbar; Settings adds a "Auto-center on selection" option, off by default.
+ [Added] Settings adds a "When generating again on a node with existing content" option: regenerate in place or create a new node. Defaults to creating a new node to preserve existing behavior; when regenerating in place, the node's own previous image is no longer used as a reference.
+ [Added] Settings "Generation preferences" adds default image resolution and default video resolution, used as defaults for new nodes and the corresponding workbench; individual nodes can still override them.
+ [Changed] Image quality is now Auto plus 5 levels (Low / Medium / High / Very High / Highest), supporting gpt-image-2.5; quality is only submitted as the quality parameter, and size no longer changes with quality, being determined solely by the selected resolution and aspect ratio.
+ [Added] Image generation call scripts add a resolution parameter (1k / 2k / 4k / auto); the Gemini template uses it to send imageConfig.imageSize.
+ [Fixed] Gemini image requests no longer decide resolution support by model name; selecting 1K / 2K / 4K sends imageConfig.imageSize, so new models such as nano-banana 2.1 can generate at the selected resolution.
+ [Improved] Made the new-node menu and connection-creation menu more compact.
+ [Fixed] Local storage statistics now fall back to reading IndexedDB in HTTP environments that lack the Storage API, no longer failing due to the missing quota estimation interface.

## v0.19.0 - 2026-09-16

+ [Improved] Canvas images, element list, node reference bar, asset cards, and generation history now render with WebP thumbnails to avoid repeatedly decoding original images.
+ [Improved] Thumbnails are stored locally only, are not written into node or asset data, and do not participate in export or WebDAV sync.
+ [Changed] Zoom preview, download, export, and generation reference images still use the original files.
+ [Fixed] Added a 10-minute timeout to image generation, image editing, and Gemini image requests so requests no longer stay in generating forever when the API does not respond.
+ [Added] Added ZCode plugin support, allowing Canvas Agent to operate the canvas like Codex.
+ [Improved] Action buttons overlaid on images and text now appear only on mouse hover, no longer covering the content.
+ [Improved] While dragging canvas nodes, group drop detection and node position updates are merged into the same frame calculation, making dragging more responsive with many nodes.
+ [Improved] Canvas connections are rendered clipped to the viewport, making zooming and panning smoother with many nodes and connections.

## v0.18.0 - 2026-09-07

+ [Changed] Image 1K / 2K / 4K now use fixed size tables per aspect ratio.
+ [Changed] When the local proxy is enabled, WebDAV connection tests and sync are also forwarded through the local proxy; when disabled, they still connect directly.
+ [Fixed] WebDAV sync now records deleted canvases, so remote old canvases are no longer restored locally on the next sync.
+ [Added] The settings dialog adds a "Local Proxy" tab; when enabled, requests for model lists, image generation, video generation, text generation, audio generation, etc. are forwarded through the local proxy. Released the companion `npx @basketikun/canvas-proxy@latest` pure forwarding tool.
+ [Added] Multi-selecting nodes now shows a dashed selection box around the whole selection and supports one-click grouping; a group node wraps the selected content, and groups can be ungrouped.
+ [Changed] Image settings separate 1k/2k/4k/auto from aspect ratio and calculate size accordingly; video settings use 480p/720p/1080p with 1:1, 3:4, 4:3, 16:9, 9:16, 21:9 to calculate width and height, and duration is now a 4–30 second slider.
+ [Changed] Without a custom script, the built-in OpenAI / Gemini video request uses the same fields as the insertion template, sending start/end frames or omni-reference according to the mode.
+ [Added] Video settings support start/end frame and omni-reference modes; call scripts can distinguish reference image fields via params.mode.
+ [Fixed] Gemini image generation now passes aspect ratio and size via generationConfig.imageConfig instead of responseFormat.
+ [Fixed] The default call script template now uses English function syntax, documents all fields with JSDoc, and adds image quality, background, and video reference assets.
+ [Improved] Video model custom call scripts can use reference video and reference audio; the call script editor is now a full-screen step-by-step configuration and supports copying the scripting instructions for external AI.
+ [Added] Canvas video nodes save the remote task ID and automatically continue polling status after refresh; task status can also be fetched manually until success, task failure, or query error.
+ [Fixed] Downloading images from My Assets now reads local file content, no longer failing due to mismatched preview and download URLs or titles containing Chinese characters, spaces, or book-title marks.
+ [Fixed] Upstream text attached to generation prompts is now chunked and numbered as "Text N", avoiding the issue where multiple text blocks separated only by blank lines cannot be matched to references in the prompt.
+ [Fixed] Multi-reference image editing now submits multiple reference images using `image[]` per the OpenAI spec, avoiding requests rejected by compatible APIs due to repeated `image` fields.
+ [Fixed] Importing API credentials via URL now updates an existing channel by Base URL or adds a separate channel, no longer overwriting the first item in the channel list; if the Base URL is missing or invalid, the configuration is left unchanged.

## v0.17.0 - 2026-09-02

+ [Fixed] The docs site's default English path no longer produces a redirect loop from internal language rewriting.
+ [Improved] The docs site's mobile collapsible menu adds a category switcher entry, and desktop adds an on-this-page table of contents that highlights on scroll.
+ [Improved] The canvas left element list displays a tree hierarchy by group, and nodes inside groups can be expanded and collapsed.
+ [Improved] The Canvas Agent generation flow reuses prompts composed solely of existing node references, avoiding creating duplicate text nodes.
+ [Added] Added a reference content bar above the node input box to preview, remove, or continuously select reference nodes from the canvas; group references expand to all content in the group, and removing any item disconnects the entire group.
+ [Added] The video node context menu supports capturing the first frame, last frame, and current frame to create image nodes, making it convenient to connect consecutive shots.
+ [Changed] Removed the image generation button at the top-right of text nodes to keep the content area clean and complete.
+ [Changed] Multiple text generations are merged into a single text node, with other results available as expandable alternative text.
+ [Added] Group nodes can be used as generation input and can reference all valid resources in the group at once via a single connection or `@`.
+ [Fixed] Transparent images keep their transparent background when multiple image alternatives are expanded, no longer showing a white card background.
+ [Fixed] Canvas Agent redacts common credentials before forwarding CLI error logs, preventing debug logs and browser event streams from leaking keys.
+ [Fixed] Tightened permissions on the Canvas Agent configuration directory and files to reduce the risk of local connection tokens being read by other system users.
+ [Fixed] Canvas Agent auto-connect credentials are now passed via URL fragment and cleared immediately after reading, preventing tokens from entering server logs, Referer headers, and browser history.
+ [Fixed] GPT Image model requests no longer send the unsupported `response_format` parameter.
+ [Fixed] Temporary external image URLs returned by image APIs are now uniformly downloaded, validated, and saved locally, with support for canceling downloads; when cross-origin prevents reading, the displayable original link is retained.
+ [Changed] Inpainting with local masks now generates a mask annotation image on the canvas instead of using the API's mask parameter.

## v0.16.0 - 2026-08-18

+ [Added] Added the Freestylefly GPT Image 2 built-in source to prompt sources.
+ [Changed] Removed the Volcengine Ark protocol and the Seedance-specific adapter.
+ [Changed] The canvas now defaults to the move tool, allowing direct dragging of elements or blank canvas; hold Control to temporarily marquee-select nodes.
+ [Changed] Double-clicking a multi-image node now uniformly opens an enlarged preview; only the image count button in the top-right expands or collapses the image group.
+ [Fixed] Text nodes and generation config add an independent text generation count, defaulting to one and no longer mistakenly using the image count.
+ [Fixed] Pause rendering the prompt panel during node resizing to prevent page crashes when immediately resizing after importing an image.
+ [Improved] Image generation, video, and audio requests now clearly prompt that cross-origin blocked requests need to be forwarded through the user's own service.
+ [Improved] The image toolbar now shows only icons by default and removes the image/text edit entries; clicking an image, text, or video node directly opens the prompt panel below.
+ [Improved] Canvas multi-image expansion state is now controlled by the user and no longer collapses automatically when interacting with other areas of the canvas.
+ [Improved] Expanded multi-image sub-images support double-clicking to zoom directly without first setting them as the main image.

## v0.15.1 - 2026-08-07

+ [Changed] The project license is changed to MIT, allowing everyone to use it free of charge for open-source, closed-source, and commercial scenarios.

## v0.15.0 - 2026-08-07

+ [Added] Canvas node prompts support enlarged popup editing and real-time sync.
+ [Added] The settings page adds local storage, site quota, and object store usage information.
+ [Added] Canvas multi-image supports retrying and deleting failed items, creating copies, and downloading single images.
+ [Added] The Agent input box supports quickly selecting Skills via `/` and inserting canvas assets into the text at the cursor via `@`, with hover previews both while typing and after sending.
+ [Improved] Canvas adds Select and Move modes and supports temporarily reversing the tool with Control or Space.
+ [Improved] Canvas multi-images are merged into an expandable single node, with real-time status, main image switching, and a four-column layout.
+ [Improved] The maximum auto-zoom when locating a node from the left element list is adjusted to 100%.
+ [Improved] Agent user message metadata is now stored in separate versioned files; attachments, Skills, canvas references, and local thumbnails can be restored after refresh or restart, and unknown storage formats are not overwritten.
+ [Fixed] Closing the input panel now keeps the edited prompts for image and text nodes.
+ [Fixed] Clicking blank canvas now also collapses the node toolbar and input panel.
+ [Fixed] Pressing Space to switch tools no longer accidentally triggers the currently focused button.
+ [Fixed] Local image cleanup now preserves files referenced by workbench generation history.
+ [Fixed] Fixed zoom and state issues when switching the main image, retrying, and resizing canvas multi-images.
+ [Fixed] Unified canvas multi-image action button colors and contrast across themes.

## v0.14.0 - 2026-08-05

+ [Added] The docs site supports an English default with Simplified Chinese switching; content, navigation, search, and the LLM documentation API are displayed independently by language.
+ [Added] The frontend sets up a Chinese/English internationalization framework, supporting one-click persistent switching from the top-right for the global navigation, home page, configuration center, Ant Design, and date components.
+ [Fixed] Unified Ant Design dropdown menu and selector popup layering and interaction state colors in light and dark themes.
+ [Fixed] The Agent top bar now adapts by hiding label text in English mode or when available width is insufficient, preventing clipped content.
+ [Added] Agent supports viewing, creating, editing, deleting, enabling/disabling, and explicitly invoking local Codex Skills, syncing changes across multiple tabs.
+ [Added] Agent supports generating an editable Skill draft from the current conversation or canvas and saving it after user confirmation.
+ [Changed] Unified the layout of the Agent panel's connection status, content tabs, and new conversation; narrow panels hide only text while keeping icons and counts.
+ [Improved] Agent input controls adapt between icons and icon-plus-text based on panel width.
+ [Fixed] Agent keeps the MCP active canvas isolated during Skill drafts, supports stopping temporary generation tasks, and prevents concurrent Skill modifications.
+ [Fixed] Agent now uniformly syncs versioned sessions and MCP initialization state when creating or resuming a conversation, avoiding multi-page race conditions that falsely trigger `409`, premature sending, or leftover initialization cards after tasks.
+ [Improved] Prompt center cards are smaller with four per row, and the "Add to My Assets" button border is removed.
+ [Improved] Reduced the prompt library dialog on the image and video workbenches and simplified the cards.

## v0.13.0 - 2026-08-03

+ [Improved] Agent prewarms Codex and MCP in the background when entering a blank conversation or clicking New Conversation.
+ [Improved] Agent diagnostics logs are now a structured scrolling list with a filter bar, supporting filtering, expanding details, and collapsing consecutive duplicate events.
+ [Improved] Agent logs now use a centered back-to-bottom entry; scrolling up pauses following and allows quickly returning to the latest content.
+ [Improved] Agent conversations merge consecutive commands in the same turn into a command group collapsed by count, hiding lengthy command previews by default.
+ [Fixed] Disable Agent buttons and Enter-to-send during MCP initialization to prevent the first message from clearing the service loading state prematurely.
+ [Fixed] Fixed multiline content in Agent conversation code blocks being joined into a single line after line numbers are turned off.
+ [Fixed] Unified message attribution between Agent real-time events and thread history, avoiding duplicate process entries across multiple windows or after refresh.
+ [Fixed] Pause rendering the high-frequency updates of the floating toolbar following the node during node resizing, which caused page crashes.

## v0.12.1 - 2026-07-31

+ [Added] The Agent on the right side of the canvas supports selecting Codex models and reasoning effort within the current account's available scope.
+ [Improved] Canvas Agent upgraded to the latest Codex and checks for version updates at startup.
+ [Improved] Unified output of Info-and-above messages through the common logger, and prettified forwarded log timestamps.
+ [Improved] Agent high-speed streaming replies cancel the word-by-word animation queue and the offscreen placeholder for the current message.
+ [Fixed] Agent now immediately retains and displays user content when first sending a message, no longer appearing later than the thinking state.

## v0.12.0 - 2026-07-30

+ [Added] Canvas Agent supports three Codex permission levels and allows approving operations during conversation.
+ [Added] Canvas Agent supports `--debug` logging saved by date.
+ [Added] Agent adds collapsible task progress, showing the processing status of each step in real time.
+ [Changed] Moved the Agent tool confirmation mode to the input box and defaulted to auto-confirm.
+ [Changed] Entering the canvas now opens a blank conversation by default; historical conversations are restored explicitly.
+ [Fixed] Agent generates through nodes by default and only uses Codex built-in image generation when explicitly specified.
+ [Fixed] Agent local paths now locate in the file manager instead of concatenating localhost.
+ [Fixed] Agent enables Codex thinking summaries and fixes missing process records after history restoration.
+ [Fixed] Fixed extra blank lines appearing after opening the Agent image preview.
+ [Fixed] Stopping a Canvas Agent task only interrupts the turn without terminating the service process.
+ [Fixed] Agent fixed the running prompt flashing closed and replies requiring a tab switch to display.
+ [Fixed] Agent now ends waiting immediately when a task fails and displays the reason in Chinese in the conversation and history.
+ [Fixed] Agent fixed image attachment offset; history restoration keeps thumbnails and does not echo internal notes.
+ [Fixed] Fixed the canvas copy shortcut intercepting text copying in Agent conversations and node details.
+ [Improved] Agent "New Conversation" clears immediately and syncs in the background, no longer waiting for a Codex thread to be created.
+ [Improved] Agent "Read Canvas" displays a content overview categorized by node type and connections.
+ [Improved] Agent immediately clears the input box and displays the message after sending, avoiding lingering content or cleared drafts.
+ [Improved] Agent dynamic tool cards show name, status, and failure reason instead of "Tool Operation".
+ [Improved] Agent panel title, feature tabs, and new conversation actions are merged into a single-row top bar.
+ [Improved] Agent Markdown code blocks and external link confirmation dialogs now use a compact Chinese-style layout.
+ [Improved] Agent thinking summaries support Markdown rendering, improving list and code readability.
+ [Improved] Agent thinking summaries and commands are now borderless collapsible rows, retaining real-time returned content.
+ [Improved] Agent user images are now compact thumbnails supporting click-to-zoom.
+ [Improved] Canvas Agent's Codex CLI upgraded to 0.145.0.
+ [Improved] Canvas Agent Debug logs now use a plain-text single-line format.
+ [Improved] Streamlined Agent HTTP diagnostic logs, filtering polling, streaming duplicate events, and raw responses.
+ [Improved] Agent conversations remove avatars, display tool activity compactly, and support numeric animation for token usage.
+ [Improved] Canvas Agent streaming replies now use incremental transfer, reducing repeated rendering in long conversations.
+ [Improved] Agent adds a process timeline; tool cards now use Chinese summaries and readable details.
+ [Improved] Agent shows stage, duration, and stop hint during long waits, avoiding failures when reading empty conversations.
+ [Improved] Agent history supports multi-select batch deletion; clicking a record enters the conversation directly.
+ [Improved] Agent prioritizes operating on the current canvas, no longer querying lists or navigating repeatedly without reason.
+ [Improved] Canvas Agent maintains workspace instructions independently, no longer repeatedly concatenating prompts.
+ [Improved] Canvas Agent directory is split by responsibility into Agent, canvas, service, and tools.

## v0.11.0 - 2026-07-28

+ [Added] Canvas text generation adds a reasoning effort setting, supporting the default call and custom call scripts to read the selected level.
+ [Added] The reference assets area on the image and video workbench supports direct file drag-and-drop upload.
+ [Added] Configuration and user preferences support import and export via config files.
+ [Added] Model channels add the Volcengine Ark protocol.
+ [Improved] The canvas left element list adds an image zoom preview action.
+ [Improved] Image mask, slicing, and crop editing support common shortcuts, and fixed high-resolution image preview flickering.
+ [Improved] The prompt detail dialog now uses a vertical layout and limits display size.
+ [Fixed] The canvas prompt assembly overlay limits body height, and long prompts scroll within the area.
+ [Fixed] Fixed canvas node prompts not scrolling with the mouse wheel when too long.
+ [Fixed] Fixed duplicate prompt assembly on canvas retry and inconsistent models called when switching types.
+ [Fixed] Fixed prompts no longer being echoed when reselecting a canvas node after generation completes.

## v0.10.0 - 2026-07-25

+ [Added] Added BananaPromptQuicker as a prompt source and support for adding custom standard JSON sources.
+ [Added] Agent adds a unified status query supporting canvas, image workbench, and video workbench task progress.
+ [Changed] Built-in prompt sources now read unified ImagePrompts JSON data instead of being parsed separately by the canvas side.
+ [Changed] Prompt source configuration keeps card-style interaction and displays source count, sync status, and last success time.
+ [Improved] Prompt sources support independent caching and updating, keeping the last successful content when an update fails.
+ [Improved] Agent conversations distinguish user and AI messages and improve session switching and jump-to-latest-message interactions.
+ [Improved] Canvas generation keeps the prompt input after completion and improves interaction performance of the prompt library and asset panels.
+ [Improved] Prompt center centers the title, debounces search input, and uses a two-column layout with filters on the left and content on the right.
+ [Fixed] Local Agent improves multi-tab request isolation, result attribution, focus fallback, and Codex session state sync.
+ [Fixed] Image attachments uploaded to Local Agent correctly create canvas image nodes and connect to the generation flow.
+ [Fixed] Canvas prompt library supports cross-source search and preserves the prompt title when inserting a node.

## v0.9.0 - 2026-07-17

+ [Added] The "Assets" tab in the left panel supports uploading image/video assets and removing assets by hovering cards.
+ [Added] The left canvas panel supports drag-to-resize width and expand/collapse (with animation); a panel toggle button is added to the left of the top bar menu.
+ [Added] The top bar menu adds "Export Current Canvas", exporting a zip archive containing all resources.
+ [Added] The left canvas element list supports multi-select and batch export of selected elements as a zip archive.
+ [Added] Optional website analytics: supports Google Analytics 4 and Baidu Analytics.
+ [Changed] Canvas node names are hidden by default and appear only on select/hover/edit, keeping the canvas cleaner.
+ [Improved] The left panel "Canvas/Assets" switch is now animated with a sliding underline, and the gray background of non-image element icons is removed.
+ [Improved] When referencing images with `@` in the canvas node prompt panel, real thumbnails are displayed directly in the input box.
+ [Improved] Removed the "Image 1/Text 1" resource badge at the top-right of canvas nodes; references are now selected directly via `@` in the conversation panel.
+ [Fixed] Page crashes during high-frequency edits such as dragging node borders to resize after connecting the local Codex Agent.

## v0.8.2 - 2026-07-16

+ [Added] Image settings add a "Transparent Background" toggle; when enabled, generates transparent images without a background.
+ [Improved] Removed the gray background and border from the canvas node input area and refined its styling.
+ [Fixed] Added the hover text cursor to the canvas node prompt input box.

## v0.8.1 - 2026-07-16

+ [Added] Plugin SDK extensions: AI generation capabilities and panel control capabilities.
+ [Improved] 3D Panorama (1.1.0) supports upload and AI generation and upgrades the viewer.
+ [Improved] HTML Node (1.2.0) migrated to the unified interaction toggle.
+ [Improved] Sticky Note (1.1.0) can be dragged to move, choose colors, and removes the resource badge and derivative features.
+ [Improved] SVG Node (1.1.0) blends transparent background into the canvas, is draggable, and removes defaults.
+ [Improved] Canvas node rendering performance: memoized node callbacks, avoiding full re-renders during interaction.
+ [Fixed] Fixed Markdown nodes repeatedly rendering when clicking/moving the view, which caused repeated image requests.
+ [Fixed] Fixed plugin version numbers not updating and added an upgradable green dot reminder in the plugin panel.

## v0.8.0 - 2026-07-15

+ [Added] Canvas node plugin system: supports dynamically installing/enabling/updating/uninstalling remote node plugins via URL.
+ [Added] Plugin development SDK for building canvas node plugins in TypeScript.
+ [Added] Added example plugins including Markdown, SVG, HTML, 3D Panorama, and Sticky Note.
+ [Added] Official plugin registry: the node plugin panel can read the official plugin list from the project repository and install with one click.
+ [Added] Added "Node Plugins" entry to the canvas top-right toolbar.
+ [Added] Support for custom image/video API call methods to adapt to different relay providers.

## v0.7.1 - 2026-07-15

+ [Fixed] Fixed the page white-screen error.

## v0.7.0 - 2026-07-14

+ [Added] Agent conversation messages now use streamdown streaming rendering, improving Markdown content display.
+ [Added] Agent adds site-level tools for canvas, workbench, prompt library, and assets.
+ [Added] The Agent panel is now a persistent right sidebar across the site, pushing the top bar and page content when toggled.
+ [Added] Agent adds a `site_navigate` tool supporting page navigation.
+ [Added] Agent conversations support one-click stop while running, interrupting the current Codex turn.
+ [Added] Canvas nodes support a unified name field shown above the node by default, and the name can be edited by double-clicking directly.
+ [Added] Canvas adds group nodes, supporting dragging nodes into/out of groups, drag highlight snapping, and moving child nodes with the group.
+ [Added] Double-clicking blank canvas opens a node selection menu and creates the node at the clicked position.
+ [Changed] Codex sessions are now site-level continuous threads, keeping the same context across pages and canvases.
+ [Changed] Removed frontend-only calls to the OpenAI responses API, unifying on the MCP + local Codex path.
+ [Changed] The canvas node top toolbar now appears after clicking to select a node, avoiding frequent popups when the mouse passes over nodes.
+ [Improved] Local Agent connection instructions clearly state that only the plugin / manual MCP increases Codex token consumption.
+ [Improved] Improved local Agent connection instructions, distinguishing the Codex plugin startup and directly running the Agent.
+ [Fixed] Fixed generation failures in Gemini format image generation caused by false positives from the built-in aspect ratio list.

## v0.6.0 - 2026-07-09

+ [Added] Added Codex App plugin support.
+ [Added] Configuration and user preferences add independent pages and a Codex connection configuration tab.
+ [Added] Added a GitHub Pages frontend static site deployment workflow.
+ [Added] Image slicing supports dragging equal division lines directly, and adding, deleting, and resetting horizontal/vertical slice lines.
+ [Changed] The Docker runtime image is changed to nginx static hosting.
+ [Changed] Removed website Agent mode, focusing on connecting the Codex Agent to operate the canvas.
+ [Fixed] Fixed successful retry results in the image workbench being lost after refresh.
+ [Fixed] Fixed Gemini format image generation not passing size/aspect ratio configuration.
+ [Fixed] Fixed frontend TypeScript build errors.
+ [Fixed] Fixed the model still showing as an image model when switching text/video/audio modes in canvas generation config.
+ [Fixed] Compatible with relay providers whose video tasks directly return a video URL without a `/content` endpoint, and improved failure reason display.

## v0.5.0 - 2026-07-05

+ [Added] Channels are compatible with Gemini format.
+ [Changed] The frontend migrated from Next.js to Vite, and the project is now built as a static frontend.
+ [Changed] Removed the EvoLinkAI prompt source that returned 404.

## v0.4.0 - 2026-06-16

+ [Added] Added web Agent Loop mode.
+ [Added] Support for one-click Vercel deployment.
+ [Changed] Removed the backend; the project is positioned as a personal canvas tool.

## v0.3.0 - 2026-06-15

+ [Added] Added canvas-agent to operate the canvas via codex.

## v0.2.5 - 2026-06-08

+ [Added] Added image slicing.
+ [Added] Support WebDAV data sync.
+ [Fixed] Fixed canvas text node errors.

## v0.2.4 - 2026-06-04

+ [Added] Added image-to-prompt (reverse prompt) capability.

## v0.2.3 - 2026-06-04

+ [Added] Added image mask local editing.
+ [Improved] Improved node image @ reference in configuration.

## v0.2.2 - 2026-06-04

+ [Added] Added image upscaling tool.
+ [Improved] Improved the image toolbar and added custom functions.
+ [Fixed] Fixed port conflict issues and pg/mysql uninitialized issues.

## v0.2.1 - 2026-06-03

+ [Added] Added documentation site pages.
+ [Improved] Improved canvas connection interaction.
+ [Improved] Improved model selection user preferences.

## v0.2.0 - 2026-06-01

+ [Added] Support connecting via Volcengine Ark AgentPlan.
+ [Added] Video generation supports audio, watermark, and image/video/audio reference input.
+ [Added] Canvas adds audio nodes.
+ [Improved] Image/video assets support injecting numbered `Image 1` references into prompts.

## v0.1.1 - 2026-05-30

+ [Added] Support New API redirect and automatic filling of Base URL and API Key configuration.

## v0.1.0 - 2026-05-26

+ [Improved] Improved export for My Canvases and My Assets.
+ [Fixed] Fixed canvas undo, node configuration, and other bugs.

## v0.0.9 - 2026-05-26

+ [Added] Added the video creation workbench page.
+ [Fixed] Fixed image node size parameter passing.

## v0.0.8 - 2026-05-24

+ [Added] Added user accounts and compute point system, supporting account/password registration and login, and Linux.do OAuth.
+ [Added] Admin console public configuration supports setting model compute points and billing queries.
+ [Added] The canvas top-right shows the user's compute point balance, and the generate button shows the estimated compute point cost.
+ [Added] Added video generation nodes.

## v0.0.7 - 2026-05-23

+ [Added] Admin console prompt management supports multi-select batch deletion.
+ [Added] Added the ability to define and pull GitHub prompt sources.
+ [Added] Added awesome-gpt-image2-prompts prompt source.
+ [Improved] Improved model dropdown styling and image generation/edit settings.

## v0.0.6 - 2026-05-22

+ [Added] Admin console supports configuring model channels; the frontend can now directly use backend channel capabilities without authentication.
+ [Improved] Unified and cleaned up backend error messages, AI proxy, image node generation and retry, and missing reference image handling.
+ [Improved] Adjusted backend model proxy paths to OpenAI style.

## v0.0.5 - 2026-05-20

+ [Added] The version number in the top-right is clickable to open a version update dialog showing the current version, latest version, and a timeline of changelogs.
+ [Added] The settings dialog supports configuring a system prompt, automatically included in AI image generation, image editing, and text requests.

## v0.0.4 - 2026-05-20

+ [Changed] The Docker entrypoint now uses Next.js to serve pages, with `/api/*` proxied by Next.js to the internal Go service.
+ [Fixed] Fixed text copying potentially failing when accessed via LAN IP.

## v0.0.3 - 2026-05-19

+ [Fixed] Updated the nanoid dependency and changed ID generation to prevent ID generation failures when other IPs cannot use the crypto module.

## v0.0.2 - 2026-05-19

+ [Added] Added the image generation workbench with text-to-image, image-to-image, history viewing, and mobile adaptation.
+ [Fixed] The canvas generation size control supports selecting more common ratios and entering custom ratios directly.
+ [Fixed] Restored drag operations for generation config nodes, preventing panel controls from intercepting whole-node dragging.
+ [Docs] Added Render deployment instructions.

## v0.0.1 - 2026-05-19

+ [Added] First open-source release, featuring infinite canvas capabilities: multiple canvas projects, node drag and resize, connections, minimap, undo/redo, import/export.
+ [Added] AI creation capabilities: text-to-image, image-to-image, reference image editing, and text Q&A via OpenAI-compatible APIs.
+ [Added] Canvas assistant capabilities: chat and image generation around selected nodes and upstream nodes, inserting results back into the canvas.
+ [Added] Prompt library capabilities: fetches multiple open-source GitHub projects and organizes hundreds of image prompts by example.
