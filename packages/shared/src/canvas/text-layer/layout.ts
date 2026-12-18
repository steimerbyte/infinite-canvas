import type { TextLayerMetadata } from "./schema.js";

export type TextLayerMeasure = (font: string, text: string) => number;

export type TextLayerLayoutLine = { text: string; x: number; y: number; width: number };

export type TextLayerLayout = {
    font: string;
    originX: number;
    originY: number;
    blockWidth: number;
    blockHeight: number;
    lineHeightPx: number;
    color: string;
    opacity: number;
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
        lineHeightPx,
        color: layer.color,
        opacity: layer.opacity,
        hasText: measured.some((line) => line.text.length > 0),
        lines: measured.map((line) => ({
            ...line,
            x: layer.align === "center" ? (blockWidth - line.width) / 2 : layer.align === "right" ? blockWidth - line.width : 0,
        })),
    };
}
