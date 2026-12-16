# Themes Plugin

Provides twelve themes—"Default Light", "Default Dark", and Catppuccin Latte / Mocha, Tokyo Night, Nord, Gruvbox Dark, Dracula, Rosé Pine / Dawn, Solarized Light, GitHub Light—and one "Sidebar Navigation" layout. They are registered under the `themes` and `layouts` extension points and listed and selected together by the host's "Settings → Appearance". Default themes use the host's original colors directly.

The plugin itself keeps only two settings (`settings` tab): custom colors, which re-register the corresponding theme after saving; and visibility and ordering of navigation entries, applied through the `navigation` transform.

## Development

Run `pnpm install` at the repository root, then `pnpm --dir plugins/themes dev`. Development output is automatically synced to the workbench plugins directory; enable "Themes" in "Settings → Plugins". After changes, use the plugin's reload action.

## Color Sources

The backgrounds, text, and accent colors of the ten new themes come from [Jiqize's PR #294](https://github.com/basketikun/infinite-canvas/pull/294); the remaining semantic colors were supplemented according to the current plugin structure. Original theme names are kept for recognition; main app changes from the original PR and the Ghostty import feature were not included.
