import type { TextLayerMetadata, TextLayerShadow } from "./schema.js";

export type TextLayerShadowCanvasSettings = { color: string; offsetX: number; offsetY: number; blur: number };

/** Canvas 2D shadow offsets and blur are in canvas pixel units (not scaled by the CTM), so scale them explicitly. */
export function textLayerShadowCanvasSettings(shadows: readonly TextLayerShadow[], scale: number): TextLayerShadowCanvasSettings[] {
    return shadows.map((shadow) => {
        const hex = /^#[0-9a-fA-F]{6}$/.test(shadow.color) ? shadow.color.slice(1) : "000000";
        return {
            color: `rgba(${Number.parseInt(hex.slice(0, 2), 16)}, ${Number.parseInt(hex.slice(2, 4), 16)}, ${Number.parseInt(hex.slice(4, 6), 16)}, ${shadow.alpha})`,
            offsetX: shadow.offsetX * scale,
            offsetY: shadow.offsetY * scale,
            blur: shadow.blur * scale,
        };
    });
}

export type TextLayerMeasure = (font: string, text: string) => number;

export type TextLayerLayoutLine = { text: string; x: number; y: number; width: number };

export type TextLayerLayout = {
    font: string;
    originX: number;
    originY: number;
    blockWidth: number;
    blockHeight: number;
    fontSizePx: number;
    lineHeightPx: number;
    color: string;
    opacity: number;
    shadowEnabled: boolean;
    shadows: readonly TextLayerShadow[];
    hasText: boolean;
    lines: readonly TextLayerLayoutLine[];
};

/** Pure text layout shared by live preview and full-resolution render so both use identical wrapping and positions. */
export function layoutTextLayer(
    layer: TextLayerMetadata,
    naturalWidth: number,
    naturalHeight: number,
    font: string,
    measure: TextLayerMeasure,
): TextLayerLayout {
    const width = Math.max(1, naturalWidth);
    const height = Math.max(1, naturalHeight);
    const fontSizePx = Math.max(1, layer.fontSize * height);
    const lineHeightPx = fontSizePx * layer.lineHeight;
    const maxWidthPx = Math.max(1, layer.maxWidth * width);
    const measureWidth = (text: string) => measure(font, text);
    const wrapped: string[] = [];
    for (const paragraph of layer.text.split("\n")) {
        if (!layer.wrap) {
            wrapped.push(paragraph);
            continue;
        }
        const words = paragraph.trim().split(/\s+/).filter(Boolean);
        if (!words.length) {
            wrapped.push("");
            continue;
        }
        let current = "";
        for (const word of words) {
            const candidate = current ? `${current} ${word}` : word;
            if (measureWidth(candidate) <= maxWidthPx) {
                current = candidate;
                continue;
            }
            if (current) {
                wrapped.push(current);
                current = "";
            }
            if (measureWidth(word) <= maxWidthPx) {
                current = word;
                continue;
            }
            let chunk = "";
            for (const char of word) {
                const next = chunk + char;
                if (chunk && measureWidth(next) > maxWidthPx) {
                    wrapped.push(chunk);
                    chunk = char;
                } else {
                    chunk = next;
                }
            }
            current = chunk;
        }
        if (current) wrapped.push(current);
    }
    if (!wrapped.length) wrapped.push("");
    const measured = wrapped.map((text, index) => ({ text, width: text ? measureWidth(text) : 0, y: index * lineHeightPx }));
    const blockWidth = Math.max(0, ...measured.map((line) => line.width));
    const originX = layer.x * width;
    const originY = layer.y * height;
    return {
        font,
        originX,
        originY,
        blockWidth,
        blockHeight: measured.length * lineHeightPx,
        fontSizePx,
        lineHeightPx,
        color: layer.color,
        opacity: layer.opacity,
        shadowEnabled: layer.shadowEnabled,
        shadows: layer.shadows,
        hasText: measured.some((line) => line.text.length > 0),
        lines: measured.map((line) => ({
            ...line,
            x: layer.align === "center" ? (blockWidth - line.width) / 2 : layer.align === "right" ? blockWidth - line.width : 0,
        })),
    };
}
