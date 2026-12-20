import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { canvasThemes } from "../src/lib/canvas-theme";

const functionalCss = readFileSync(new URL("../src/styles/functional-design.css", import.meta.url), "utf8");
const globalsCss = readFileSync(new URL("../src/styles/globals.css", import.meta.url), "utf8");

function tokensFor(selector: string, css: string): Record<string, string> {
    const tokens: Record<string, string> = {};
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`, "g");
    for (const match of css.matchAll(pattern)) {
        for (const part of match[1].replace(/\/\*[\s\S]*?\*\//g, "").split(";")) {
            const decl = part.match(/^\s*(--[\w-]+)\s*:\s*([\s\S]+?)\s*$/);
            if (decl) tokens[decl[1]] = decl[2].trim();
        }
    }
    return tokens;
}

type Rgba = { r: number; g: number; b: number; a: number };

function parseHex(raw: string): Rgba {
    const hex = raw.slice(1);
    const expand = (s: string) => s.length === 1 ? s + s : s;
    if (hex.length === 3 || hex.length === 4) {
        return {
            r: parseInt(expand(hex[0]), 16),
            g: parseInt(expand(hex[1]), 16),
            b: parseInt(expand(hex[2]), 16),
            a: hex.length === 4 ? parseInt(expand(hex[3]), 16) / 255 : 1,
        };
    }
    return {
        r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16),
        a: hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1,
    };
}

function parseColor(rawInput: string, tokens: Record<string, string>, depth = 0): Rgba {
    const raw = rawInput.trim();
    if (depth > 8) throw new Error(`color recursion too deep: ${raw}`);
    if (raw === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
    if (raw.startsWith("#")) return parseHex(raw);
    const rgb = raw.match(/^rgb\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+%?))?\s*\)$/);
    if (rgb) {
        const alpha = rgb[4] === undefined ? 1 : rgb[4].endsWith("%") ? parseFloat(rgb[4]) / 100 : parseFloat(rgb[4]);
        return { r: parseFloat(rgb[1]), g: parseFloat(rgb[2]), b: parseFloat(rgb[3]), a: alpha };
    }
    const varRef = raw.match(/^var\((--[\w-]+)\)$/);
    if (varRef) {
        const value = tokens[varRef[1]];
        if (!value) throw new Error(`unknown token ${varRef[1]}`);
        return parseColor(value, tokens, depth + 1);
    }
    const mix = raw.match(/^color-mix\(in srgb,\s*(.+?)\s+([\d.]+)%,\s*(.+)\)$/);
    if (mix) {
        const first = parseColor(mix[1], tokens, depth + 1);
        const second = parseColor(mix[3], tokens, depth + 1);
        const weight = parseFloat(mix[2]) / 100;
        return {
            r: first.r * weight + second.r * (1 - weight),
            g: first.g * weight + second.g * (1 - weight),
            b: first.b * weight + second.b * (1 - weight),
            a: first.a * weight + second.a * (1 - weight),
        };
    }
    throw new Error(`unsupported color syntax: ${raw}`);
}

function composite(fg: Rgba, bg: Rgba): Rgba {
    if (fg.a >= 1) return fg;
    return {
        r: fg.r * fg.a + bg.r * (1 - fg.a),
        g: fg.g * fg.a + bg.g * (1 - fg.a),
        b: fg.b * fg.a + bg.b * (1 - fg.a),
        a: 1,
    };
}

function luminance(color: Rgba): number {
    const channel = (value: number) => {
        const c = value / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
}

function contrast(fg: Rgba, bg: Rgba): number {
    const solidBg = bg.a < 1 ? composite(bg, { r: 0, g: 0, b: 0, a: 1 }) : bg;
    const solidFg = composite(fg, solidBg);
    const a = luminance(solidFg);
    const b = luminance(solidBg);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const THEMES = [
    { name: "light", tokens: tokensFor(":root", functionalCss) },
    { name: "dark", tokens: tokensFor(".dark", functionalCss) },
] as const;

const REQUIRED_CANVAS_TOKENS = [
    "--canvas-status-success", "--canvas-status-warning", "--canvas-status-error",
    "--canvas-canvas-background", "--canvas-canvas-dot", "--canvas-canvas-line", "--canvas-canvas-selectionStroke", "--canvas-canvas-selectionFill",
    "--canvas-node-label", "--canvas-node-fill", "--canvas-node-panel", "--canvas-node-stroke", "--canvas-node-activeStroke", "--canvas-node-placeholder", "--canvas-node-text", "--canvas-node-muted", "--canvas-node-faint",
    "--canvas-toolbar-panel", "--canvas-toolbar-border", "--canvas-toolbar-item", "--canvas-toolbar-itemHover", "--canvas-toolbar-activeBg", "--canvas-toolbar-activeText", "--canvas-toolbar-shadow",
];

const REQUIRED_ROLES = [
    "--fd-page", "--fd-bg", "--fd-surface", "--fd-surface-2", "--fd-surface-3", "--fd-well", "--fd-popover",
    "--fd-foreground", "--fd-muted", "--fd-faint", "--fd-label", "--fd-icon", "--fd-struck",
    "--fd-border", "--fd-border-strong", "--fd-highlight", "--fd-highlight-strong", "--fd-highlight-fg",
    "--fd-highlight-soft", "--fd-highlight-border", "--fd-warning", "--fd-warning-soft", "--fd-warning-border",
    "--fd-error", "--fd-error-soft", "--fd-error-border", "--fd-primary", "--fd-primary-foreground",
    "--fd-primary-hover", "--fd-primary-active", "--fd-ring", "--fd-scrim", "--fd-ambient-1",
    "--fd-ambient-2", "--fd-ambient-3", "--fd-ambient-4",
];

test("defines every functional color role in light and dark themes", () => {
    for (const theme of THEMES) {
        for (const role of REQUIRED_ROLES) {
            assert.ok(theme.tokens[role], `${theme.name} theme is missing ${role}`);
        }
        assert.match(theme.tokens["--fd-foreground"], /^#[0-9a-f]{6}$/i);
        assert.match(theme.tokens["--fd-page"], /^#[0-9a-f]{6}$/i);
    }
    assert.notEqual(THEMES[0].tokens["--fd-page"], THEMES[1].tokens["--fd-page"]);
});

test("defines default canvas tokens derived from functional tokens in light and dark", () => {
    for (const theme of THEMES) {
        const defined = Object.keys(theme.tokens).filter((key) => key.startsWith("--canvas-")).sort();
        assert.deepEqual(defined, [...REQUIRED_CANVAS_TOKENS].sort(), `${theme.name} canvas token set`);
        for (const token of REQUIRED_CANVAS_TOKENS) {
            const value = theme.tokens[token];
            assert.ok(
                value === "none" || /^var\(--fd-[\w-]+\)$/.test(value) || /^color-mix\(in srgb, var\(--fd-[\w-]+\) \d+%, transparent\)$/.test(value),
                `${theme.name} ${token} must derive from functional tokens, got: ${value}`
            );
        }
        assert.equal(theme.tokens["--canvas-toolbar-shadow"], "none");
        assert.equal(theme.tokens["--canvas-canvas-background"], "var(--fd-page)");
        assert.equal(theme.tokens["--canvas-node-activeStroke"], "var(--fd-highlight)");
        assert.equal(theme.tokens["--canvas-status-success"], "var(--fd-highlight)");
    }
});

test("canvasThemes keeps its shape and uses functional-token fallbacks for every leaf", () => {
    assert.deepEqual(Object.keys(canvasThemes), ["light", "dark"]);
    for (const theme of Object.values(canvasThemes)) {
        assert.deepEqual(Object.keys(theme), ["status", "canvas", "node", "toolbar"]);
        const leaves = Object.values(theme).flatMap((group) => Object.entries(group));
        assert.equal(leaves.length, REQUIRED_CANVAS_TOKENS.length);
        for (const [key, value] of leaves) {
            assert.match(value, /^var\(--canvas-[A-Za-z-]+, /, `${key} must reference a --canvas-* override`);
            assert.doesNotMatch(value, /#[0-9a-f]{3,8}|\brgba?\(/i, `${key} must not keep stone hex/rgb fallbacks`);
            assert.ok(
                value.includes("var(--fd-") || value.endsWith(", none)"),
                `${key} fallback must be a functional token or none, got: ${value}`
            );
        }
        assert.equal(theme.toolbar.shadow, "var(--canvas-toolbar-shadow, none)");
    }
});

test("zero radius, motion tokens, and fonts resolve through the theme layer", () => {
    const base = tokensFor(":root", functionalCss);
    assert.equal(base["--radius"], "0px");
    assert.equal(base["--ease-terminal"], "cubic-bezier(.16, 1, .3, 1)");
    assert.equal(base["--ease-default"], "cubic-bezier(.4, 0, .2, 1)");
    assert.equal(base["--dur-fast"], "200ms");
    assert.equal(base["--dur-base"], "300ms");
    assert.equal(base["--dur-enter"], "850ms");
    assert.equal(base["--dur-ambient"], "26s");
    assert.match(base["--fd-font-sans"], /^"Inter"/);
    assert.match(base["--fd-font-mono"], /"Geist Mono".*"JetBrains Mono"/);
    assert.equal(base["--background"], "var(--fd-page)");
    assert.equal(base["--foreground"], "var(--fd-foreground)");
    assert.equal(base["--primary"], "var(--fd-primary)");
    const fontFaces = [...functionalCss.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1]);
    assert.ok(fontFaces.length >= 8);
    for (const face of fontFaces) {
        assert.match(face, /url\("\.\.\/assets\/fonts\/[^"]+\.woff2"\)/);
        assert.doesNotMatch(face, /https?:\/\//);
    }

    const themeBlock = globalsCss.match(/@theme inline\s*\{([^}]*)\}/)?.[1] ?? "";
    assert.ok(themeBlock, "@theme inline block missing from globals.css");
    const radii = [...themeBlock.matchAll(/--radius-[\w-]+\s*:\s*([^;]+);/g)];
    assert.ok(radii.length >= 6, "expected a full radius scale in @theme inline");
    for (const [, value] of radii) assert.equal(value.trim(), "var(--radius)");
    assert.match(themeBlock, /--color-highlight:\s*var\(--fd-highlight\)/);
    assert.match(themeBlock, /--color-error:\s*var\(--fd-error\)/);
    assert.match(themeBlock, /--color-surface:\s*var\(--fd-surface\)/);
    assert.match(themeBlock, /--font-heading:\s*var\(--fd-font-display\)/);
    assert.doesNotMatch(themeBlock, /--color-popover:\s*var\(--popover\)[\s\S]*--color-popover:\s*var\(--popover\)/);
});

test("reduced motion and ambient gradient switches are wired in CSS", () => {
    assert.match(functionalCss, /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\*,\s*\*::before,\s*\*::after\s*\{[^}]*transition-duration:\s*0\.01ms !important;[^}]*scroll-behavior:\s*auto !important;/);
    assert.match(functionalCss, /:root\[data-reduce-motion="on"\],\s*:root\[data-reduce-motion="on"\] \*,\s*:root\[data-reduce-motion="on"\] \*::before,\s*:root\[data-reduce-motion="on"\] \*::after\s*\{[^}]*transition-duration:\s*0\.01ms !important;[^}]*scroll-behavior:\s*auto !important;/);
    assert.match(functionalCss, /:root\[data-reduce-motion="on"\] \.fd-enter/);
    assert.match(functionalCss, /:root\[data-background-gradient="off"\] \.fd-ambient\s*\{\s*display:\s*none !important;/);
    assert.match(functionalCss, /\[data-slot="dialog-content"\][\s\S]*border-radius:\s*0;/);
});

test("text contrast stays readable on every surface in both themes", () => {
    for (const theme of THEMES) {
        const tokens = theme.tokens;
        const foreground = parseColor("var(--fd-foreground)", tokens);
        const surfaces = ["--fd-page", "--fd-surface", "--fd-surface-2", "--fd-surface-3", "--fd-popover"];
        for (const surface of surfaces) {
            const ratio = contrast(foreground, parseColor(`var(${surface})`, tokens));
            assert.ok(ratio >= 4.5, `${theme.name}: foreground on ${surface} is ${ratio.toFixed(2)}`);
        }
        for (const stop of ["--fd-ambient-1", "--fd-ambient-2", "--fd-ambient-3", "--fd-ambient-4"]) {
            const ratio = contrast(foreground, parseColor(`var(${stop})`, tokens));
            assert.ok(ratio >= 4.5, `${theme.name}: foreground on ${stop} is ${ratio.toFixed(2)}`);
        }
        for (const surface of ["--fd-page", "--fd-surface"]) {
            const mutedRatio = contrast(parseColor("var(--fd-muted)", tokens), parseColor(`var(${surface})`, tokens));
            assert.ok(mutedRatio >= 4.5, `${theme.name}: muted on ${surface} is ${mutedRatio.toFixed(2)}`);
        }
        for (const surface of ["--fd-page", "--fd-surface", "--fd-surface-2"]) {
            const highlightRatio = contrast(parseColor("var(--fd-highlight)", tokens), parseColor(`var(${surface})`, tokens));
            assert.ok(highlightRatio >= 4.5, `${theme.name}: highlight on ${surface} is ${highlightRatio.toFixed(2)}`);
        }
        const primaryRatio = contrast(parseColor("var(--fd-primary-foreground)", tokens), parseColor("var(--fd-primary)", tokens));
        assert.ok(primaryRatio >= 4.5, `${theme.name}: primary foreground on primary is ${primaryRatio.toFixed(2)}`);
        const highlightFgRatio = contrast(parseColor("var(--fd-highlight-fg)", tokens), parseColor("var(--fd-highlight)", tokens));
        assert.ok(highlightFgRatio >= 4.5, `${theme.name}: highlight fg on highlight is ${highlightFgRatio.toFixed(2)}`);
        for (const role of ["--fd-warning", "--fd-error"]) {
            for (const surface of ["--fd-page", "--fd-surface"]) {
                const ratio = contrast(parseColor(`var(${role})`, tokens), parseColor(`var(${surface})`, tokens));
                assert.ok(ratio >= 4.5, `${theme.name}: ${role} on ${surface} is ${ratio.toFixed(2)}`);
            }
        }
    }
});

test("theme store persists appearance switches and resolves auto/OS mode", async () => {
    const backing = new Map<string, string>();
    const mockStorage = {
        getItem: (key: string) => backing.get(key) ?? null,
        setItem: (key: string, value: string) => { backing.set(key, String(value)); },
        removeItem: (key: string) => { backing.delete(key); },
        clear: () => backing.clear(),
        key: (index: number) => [...backing.keys()][index] ?? null,
        get length() { return backing.size; },
    };
    Object.defineProperty(globalThis, "localStorage", { value: mockStorage, configurable: true });
    // zustand v5 persist resolves window.localStorage at module load.
    Object.defineProperty(globalThis, "window", { value: { localStorage: mockStorage }, configurable: true });

    // Static import cannot work: zustand persist binds localStorage when the module first loads.
    const { useThemeStore, resolveThemePreference } = await import("../src/stores/use-theme-store");
    const persisted = () => JSON.parse(backing.get("infinite-canvas-v1:theme_store") ?? "{}");

    assert.equal(useThemeStore.getState().backgroundGradient, true);
    assert.equal(useThemeStore.getState().reduceMotion, false);
    assert.equal(useThemeStore.getState().themeMode, "dark");

    useThemeStore.getState().setBackgroundGradient(false);
    assert.equal(useThemeStore.getState().backgroundGradient, false);
    assert.equal(persisted().version, 1);
    assert.equal(persisted().state.backgroundGradient, false);

    useThemeStore.getState().setReduceMotion(true);
    assert.equal(useThemeStore.getState().reduceMotion, true);
    assert.equal(persisted().state.reduceMotion, true);

    useThemeStore.getState().setThemeMode("light");
    assert.equal(useThemeStore.getState().themeMode, "light");
    assert.equal(useThemeStore.getState().baseTheme, "light");
    assert.equal(useThemeStore.getState().selection, null);
    assert.equal(persisted().state.themeMode, "light");

    useThemeStore.getState().setThemeMode("system");
    assert.equal(useThemeStore.getState().themeMode, "system");
    assert.equal(useThemeStore.getState().baseTheme, "dark");
    assert.equal(resolveThemePreference("system", "light"), "light");
    assert.equal(resolveThemePreference("light", "dark"), "light");

    useThemeStore.getState().syncSystemTheme("light");
    assert.equal(useThemeStore.getState().baseTheme, "light");

    useThemeStore.getState().setTheme("dark");
    assert.equal(useThemeStore.getState().themeMode, "dark");
    assert.equal(useThemeStore.getState().baseTheme, "dark");
    useThemeStore.getState().syncSystemTheme("light");
    assert.equal(useThemeStore.getState().baseTheme, "dark", "system sync must not override an explicit theme");

    useThemeStore.getState().setBackgroundGradient(true);
    useThemeStore.getState().setReduceMotion(false);
});
