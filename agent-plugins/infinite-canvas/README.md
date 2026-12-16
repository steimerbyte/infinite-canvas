# Infinite Canvas Plugin

Lets Codex / ZCode open and operate Infinite Canvas.

## Installation

### Codex

```bash
codex plugin marketplace add basketikun/infinite-canvas --sparse .agents/plugins --sparse agent-plugins/infinite-canvas
codex plugin add infinite-canvas@infinite-canvas-local
```

To update the plugin, run `codex plugin marketplace upgrade infinite-canvas-local`.

### ZCode

- Open **Settings → Plugin Management → Discover** and click **`+`** in the top-right corner to add a marketplace.
- Select the `agent-plugins/infinite-canvas/` directory in the repository (contains `marketplace.json`), then find `infinite-canvas` and install it.
- Or load the plugin directory directly as a local directory in the ZCode UI.

After installation, create a new task and enter:

```text
Help me open and connect to Infinite Canvas
```
