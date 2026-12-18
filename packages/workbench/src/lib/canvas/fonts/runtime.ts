import { TEXT_LAYER_DEFAULT_FONT_ID } from "@infinite-canvas/shared/canvas/text-layer/schema";
import { OFFLINE_FONTS, type OfflineFontDefinition } from "./manifest.generated";

export { OFFLINE_FONTS, type OfflineFontDefinition } from "./manifest.generated";

export type OfflineFontCategory = OfflineFontDefinition["category"];

export const OFFLINE_FONT_CATEGORIES: readonly { id: OfflineFontCategory; label: string }[] = [
    { id: "display-serif", label: "Display Serif" },
    { id: "slab-serif", label: "Slab Serif" },
    { id: "serif", label: "Serif" },
    { id: "grotesk", label: "Grotesk" },
    { id: "geometric-sans", label: "Geometric Sans" },
    { id: "humanist-sans", label: "Humanist Sans" },
    { id: "condensed", label: "Condensed" },
    { id: "script", label: "Script" },
    { id: "brush-marker", label: "Brush & Marker" },
    { id: "retro-display", label: "Retro Display" },
    { id: "techno", label: "Techno" },
    { id: "monospace", label: "Monospace" },
];

const WEIGHT_LABELS: Readonly<Record<number, string>> = {
    100: "Thin", 200: "Extra light", 300: "Light", 400: "Regular", 500: "Medium", 600: "Semibold", 700: "Bold", 800: "Extra bold", 900: "Black",
};

const DEFAULT_FONT: OfflineFontDefinition = OFFLINE_FONTS.find((font) => font.id === TEXT_LAYER_DEFAULT_FONT_ID) ?? OFFLINE_FONTS[0];
const fontFaceCache = new Map<string, Promise<void>>();

export type ResolvedOfflineFont = { font: OfflineFontDefinition; weight: number; cssFamily: string; fallback: boolean };

export function resolveOfflineFont(fontId: string | undefined): OfflineFontDefinition {
    return OFFLINE_FONTS.find((font) => font.id === fontId) ?? DEFAULT_FONT;
}

export function availableFontWeights(font: OfflineFontDefinition): number[] {
    return Object.keys(font.weights).map(Number).sort((a, b) => a - b);
}

export function nearestFontWeight(font: OfflineFontDefinition, requested: number) {
    const weights = availableFontWeights(font);
    const target = Number.isFinite(requested) ? requested : 400;
    return weights.reduce((best, weight) => Math.abs(weight - target) < Math.abs(best - target) ? weight : best, weights[0] ?? 400);
}

export function fontPreviewWeight(font: OfflineFontDefinition) {
    const weights = availableFontWeights(font);
    return weights.includes(700) ? 700 : weights.includes(400) ? 400 : weights[0] ?? 400;
}

export function fontWeightLabel(weight: number) {
    return WEIGHT_LABELS[weight] ?? `Weight ${weight}`;
}

export function filterOfflineFonts(query: string, category: OfflineFontCategory | "all"): OfflineFontDefinition[] {
    const needle = query.trim().toLowerCase();
    return OFFLINE_FONTS.filter((font) => (category === "all" || font.category === category)
        && (!needle || font.family.toLowerCase().includes(needle) || font.id.includes(needle)));
}

function genericFontFallback(category: OfflineFontCategory) {
    switch (category) {
        case "display-serif":
        case "slab-serif":
        case "serif":
            return "serif";
        case "script":
        case "brush-marker":
            return "cursive";
        case "monospace":
            return "monospace";
        default:
            return "sans-serif";
    }
}

function loadFontFace(font: OfflineFontDefinition, weight: number, sample: string) {
    const url = (font.weights as unknown as Readonly<Record<number, string | undefined>>)[weight];
    if (!url) return Promise.reject(new Error(`Font ${font.id} has no weight ${weight}.`));
    const cacheKey = `${font.id}:${weight}`;
    const cached = fontFaceCache.get(cacheKey);
    if (cached) return cached;
    const promise = (async () => {
        if (typeof document === "undefined" || typeof FontFace === "undefined") throw new Error("Browser fonts are not available.");
        const faceFamily = `ICFont-${font.id}`;
        const face = new FontFace(faceFamily, `url(${JSON.stringify(url)}) format("woff2")`, { weight: String(weight), style: "normal" });
        const loaded = await face.load();
        document.fonts.add(loaded);
        await document.fonts.load(`${weight} 24px "${faceFamily}"`, sample);
    })().catch((error) => {
        fontFaceCache.delete(cacheKey);
        throw error;
    });
    fontFaceCache.set(cacheKey, promise);
    return promise;
}

/** Lazily loads an offline WOFF2 face and resolves the CSS family stack; falls back to the default offline font, then a generic stack. */
export async function ensureOfflineFont(fontId: string | undefined, requestedWeight: number, sample = "Aa ÄÖÜäöüß … — €"): Promise<ResolvedOfflineFont> {
    const requested = resolveOfflineFont(fontId);
    const known = requested.id === fontId;
    const weight = nearestFontWeight(requested, requestedWeight);
    const requestedFamily = `"ICFont-${requested.id}", ${genericFontFallback(requested.category)}`;
    try {
        await loadFontFace(requested, weight, sample);
        return { font: requested, weight, cssFamily: requestedFamily, fallback: !known };
    } catch {
        if (requested.id !== DEFAULT_FONT.id) {
            const fallbackWeight = nearestFontWeight(DEFAULT_FONT, requestedWeight);
            try {
                await loadFontFace(DEFAULT_FONT, fallbackWeight, sample);
                return { font: DEFAULT_FONT, weight: fallbackWeight, cssFamily: `"ICFont-${DEFAULT_FONT.id}", ${genericFontFallback(DEFAULT_FONT.category)}`, fallback: true };
            } catch {}
        }
        return { font: requested, weight, cssFamily: genericFontFallback(requested.category), fallback: true };
    }
}
