---
name: open-canvas
description: Start the Infinite Canvas local service and open the canvas so MCP tools can connect to the current web page. Use when the user asks to open, start, enter, or use the Infinite Canvas canvas.
---

# Open Infinite Canvas

The canvas page is served by the local service; MCP tools can only operate pages opened by the local service, not the hosted web version.

## Start and Open

1. Start the local service and keep it running:

```bash
npx -y @basketikun/infinite-canvas@latest
```

When the user explicitly asks to use the local project within the Infinite Canvas source repository, run `pnpm dev` in the repository root instead.

2. Get the service address from the "Open URL" shown in the startup output (default `http://127.0.0.1:17371`), and open it in the current Agent client's built-in browser:

```text
<open-url>/canvas?mode=new
```

## MCP

The plugin automatically starts `npx -y @basketikun/infinite-canvas@latest mcp` in new tasks. It reads the address saved by the local service and connects to the service started above, so the user does not need to enter an address or token.

## Open Mode

When the user does not explicitly specify an open mode, always use `mode=new` to create a new canvas. Replace it only when the user explicitly requests:

- Recent canvas: `mode=recent`
- Choose your own: `mode=choose`
