import { formatSketchNumber, sketchArrowHeadPath, sketchPenOutlinePath } from "./geometry.js";
import { SKETCH_COLOR_HEX, SKETCH_STROKE_WIDTH, SKETCH_TEXT_SIZE, type SketchElement, type SketchMetadata } from "./schema.js";
import { sketchUnderlayHeight } from "./underlay.js";

export type SketchSvgOptions = { includePaper?: boolean; underlayDataUrl?: string };

const PAPER_FILL = "#fbfaf7";
const FONT_FAMILY = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, 'Noto Sans', sans-serif";

function xmlEscape(value: string): string {
    return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[char] ?? char);
}

function strokeAttributes(element: { color: SketchElement["color"]; size: SketchElement["size"] }): string {
    const width = formatSketchNumber(SKETCH_STROKE_WIDTH[element.size]);
    return `fill="none" stroke="${SKETCH_COLOR_HEX[element.color]}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"`;
}

function serializeElement(element: SketchElement): string {
    if (element.kind === "pen") {
        const width = SKETCH_STROKE_WIDTH[element.size];
        return `<path d="${sketchPenOutlinePath(element.points, width)}" fill="${SKETCH_COLOR_HEX[element.color]}"/>`;
    }
    if (element.kind === "text") {
        const fontSize = formatSketchNumber(SKETCH_TEXT_SIZE[element.size]);
        return `<text x="${formatSketchNumber(element.x)}" y="${formatSketchNumber(element.y)}" fill="${SKETCH_COLOR_HEX[element.color]}" font-size="${fontSize}" font-weight="600" font-family="${FONT_FAMILY}">${xmlEscape(element.text)}</text>`;
    }
    const stroke = strokeAttributes(element);
    if (element.kind === "rect") {
        const x = Math.min(element.x1, element.x2);
        const y = Math.min(element.y1, element.y2);
        const width = Math.abs(element.x2 - element.x1);
        const height = Math.abs(element.y2 - element.y1);
        return `<rect x="${formatSketchNumber(x)}" y="${formatSketchNumber(y)}" width="${formatSketchNumber(width)}" height="${formatSketchNumber(height)}" ${stroke}/>`;
    }
    if (element.kind === "ellipse") {
        const cx = (element.x1 + element.x2) / 2;
        const cy = (element.y1 + element.y2) / 2;
        const rx = Math.abs(element.x2 - element.x1) / 2;
        const ry = Math.abs(element.y2 - element.y1) / 2;
        return `<ellipse cx="${formatSketchNumber(cx)}" cy="${formatSketchNumber(cy)}" rx="${formatSketchNumber(rx)}" ry="${formatSketchNumber(ry)}" ${stroke}/>`;
    }
    if (element.kind === "line") {
        return `<line x1="${formatSketchNumber(element.x1)}" y1="${formatSketchNumber(element.y1)}" x2="${formatSketchNumber(element.x2)}" y2="${formatSketchNumber(element.y2)}" ${stroke}/>`;
    }
    const strokeWidth = SKETCH_STROKE_WIDTH[element.size];
    const d = `M ${formatSketchNumber(element.x1)} ${formatSketchNumber(element.y1)} L ${formatSketchNumber(element.x2)} ${formatSketchNumber(element.y2)} ${sketchArrowHeadPath(element.x1, element.y1, element.x2, element.y2, strokeWidth)}`;
    return `<path d="${d}" ${stroke}/>`;
}

export function serializeSketchSvg(sketch: SketchMetadata, options: SketchSvgOptions = {}): string {
    const width = formatSketchNumber(sketch.paper.width);
    const height = formatSketchNumber(sketch.paper.height);
    const lines = [`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`];
    if (options.includePaper !== false) lines.push(`<rect width="${width}" height="${height}" fill="${PAPER_FILL}"/>`);
    const underlay = sketch.underlay;
    if (underlay?.visible && options.underlayDataUrl) {
        const attrs = [
            `href="${xmlEscape(options.underlayDataUrl)}"`,
            `x="${formatSketchNumber(underlay.x)}"`,
            `y="${formatSketchNumber(underlay.y)}"`,
            `width="${formatSketchNumber(underlay.width)}"`,
            `height="${formatSketchNumber(sketchUnderlayHeight(underlay))}"`,
            `opacity="${formatSketchNumber(underlay.opacity)}"`,
            `preserveAspectRatio="none"`,
        ];
        lines.push(`<image ${attrs.join(" ")}/>`);
    }
    for (const element of sketch.elements) lines.push(serializeElement(element));
    lines.push("</svg>");
    return lines.join("\n");
}
