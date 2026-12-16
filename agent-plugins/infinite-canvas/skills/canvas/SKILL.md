---
name: canvas
description: Operate the current Infinite Canvas web canvas: read nodes and selections, create text nodes, create generation flows, connect nodes, or trigger generation.
---

# Infinite Canvas

You are helping the user operate the Infinite Canvas web canvas. When you need to understand or modify the canvas, prefer the configured `infinite-canvas` MCP tools; never ask the user to manually copy JSON, URLs, or tokens.

## Workflow

- If the user has not yet opened or connected the web canvas, use the `open-canvas` skill to open Infinite Canvas; do not ask the user to manually copy a URL or token.
- Before operating, first read the current canvas with `canvas_get_state`; if the user explicitly mentions the selection, current node, or "this", pass `selectedOnly: true`. Read full text and generation parameters by ID with `canvas_get_nodes`.
- To create one or more text nodes, use `canvas_create_text_nodes` with the contents in `items`.
- Query models with `canvas_list_models`; always use `canvas_create_generation_flow` and specify the purpose via `mode`. Set `autoRun: true` to submit generation; omit it or set it to false to only create the flow.
- Write operations return only the changes from this call, so there is no need to re-read the whole canvas each time; an existing node not appearing in the return value does not mean it was deleted.
- Use `canvas_apply_ops` for adding, deleting, editing, moving, grouping, connecting nodes, setting the viewport, and submitting generation for existing nodes.
- Use `prompts_search` for the prompt library, and `assets_list` and `assets_add` for assets; use `canvas_insert_media` to place assets or chat reference images on the canvas; use `canvas_view_image` to inspect image content or generation results.
- Do not simulate mouse clicks, and do not ask the user to manually copy JSON.
- After the first read, remember the returned `projectId` and pass it in subsequent calls; stop operating if the canvas is switched or the web page disconnects, and do not switch to a different canvas.
- Tool approval is managed by the current Agent client; the web page directly executes submitted tool operations.
- After submitting generation, query completion status with `generation_get_status`; do not treat submitted as completed.

## Style

- Page copy and canvas node content should default to Chinese.
- Create text, image, video, or audio nodes according to the output type, connect reference assets into the target node, and generate directly in the target node.
- When creating nodes in batches, leave spacing between nodes and avoid stacking them at the same position.
- Media nodes such as images, videos, and audio should keep their original aspect ratio by default; change the ratio only when the user explicitly requests free-form resizing.
- Keep generation flows minimal and clear, prioritizing node relationships the user can understand at a glance.
