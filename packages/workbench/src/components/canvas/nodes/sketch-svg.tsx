import { memo } from "react";
import { formatSketchNumber, sketchArrowHeadPath, sketchPenOutlinePath } from "@infinite-canvas/shared/canvas/sketch/geometry";
import { SKETCH_COLOR_HEX, SKETCH_STROKE_WIDTH, SKETCH_TEXT_SIZE, type SketchElement, type SketchMetadata } from "@infinite-canvas/shared/canvas/sketch/schema";
import { sketchUnderlayHeight } from "@infinite-canvas/shared/canvas/sketch/underlay";

export const SKETCH_FONT_FAMILY = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, 'Noto Sans', sans-serif";

export type SketchArtworkProps = {
    sketch: SketchMetadata;
    elements?: readonly SketchElement[];
    underlayHref?: string;
    className?: string;
};

function strokeAttributes(element: { color: SketchElement["color"]; size: SketchElement["size"] }) {
    return {
        fill: "none",
        stroke: SKETCH_COLOR_HEX[element.color],
        strokeWidth: formatSketchNumber(SKETCH_STROKE_WIDTH[element.size]),
        strokeLinecap: "round",
        strokeLinejoin: "round",
    } as const;
}

function renderSketchElement(element: SketchElement) {
    if (element.kind === "pen") {
        return <path key={element.id} d={sketchPenOutlinePath(element.points, SKETCH_STROKE_WIDTH[element.size])} fill={SKETCH_COLOR_HEX[element.color]} />;
    }
    if (element.kind === "text") {
        return (
            <text
                key={element.id}
                x={formatSketchNumber(element.x)}
                y={formatSketchNumber(element.y)}
                fill={SKETCH_COLOR_HEX[element.color]}
                fontSize={formatSketchNumber(SKETCH_TEXT_SIZE[element.size])}
                fontWeight={600}
                fontFamily={SKETCH_FONT_FAMILY}
            >
                {element.text}
            </text>
        );
    }
    const stroke = strokeAttributes(element);
    if (element.kind === "rect") {
        const x = Math.min(element.x1, element.x2);
        const y = Math.min(element.y1, element.y2);
        const width = Math.abs(element.x2 - element.x1);
        const height = Math.abs(element.y2 - element.y1);
        return <rect key={element.id} x={formatSketchNumber(x)} y={formatSketchNumber(y)} width={formatSketchNumber(width)} height={formatSketchNumber(height)} {...stroke} />;
    }
    if (element.kind === "ellipse") {
        const cx = (element.x1 + element.x2) / 2;
        const cy = (element.y1 + element.y2) / 2;
        const rx = Math.abs(element.x2 - element.x1) / 2;
        const ry = Math.abs(element.y2 - element.y1) / 2;
        return <ellipse key={element.id} cx={formatSketchNumber(cx)} cy={formatSketchNumber(cy)} rx={formatSketchNumber(rx)} ry={formatSketchNumber(ry)} {...stroke} />;
    }
    if (element.kind === "line") {
        return (
            <line
                key={element.id}
                x1={formatSketchNumber(element.x1)}
                y1={formatSketchNumber(element.y1)}
                x2={formatSketchNumber(element.x2)}
                y2={formatSketchNumber(element.y2)}
                {...stroke}
            />
        );
    }
    const curve = `M ${formatSketchNumber(element.x1)} ${formatSketchNumber(element.y1)} L ${formatSketchNumber(element.x2)} ${formatSketchNumber(element.y2)} ${sketchArrowHeadPath(element.x1, element.y1, element.x2, element.y2, SKETCH_STROKE_WIDTH[element.size])}`;
    return <path key={element.id} d={curve} {...stroke} />;
}

export const SketchArtwork = memo(function SketchArtwork({ sketch, elements = sketch.elements, underlayHref, className }: SketchArtworkProps) {
    const underlay = sketch.underlay;
    const visibleUnderlay = underlay?.visible && underlayHref ? underlay : undefined;
    return (
        <svg data-sketch-artwork="" viewBox="0 0 556 312" preserveAspectRatio="none" className={className} style={{ display: "block" }}>
            {visibleUnderlay && underlayHref ? (
                <image
                    href={underlayHref}
                    x={formatSketchNumber(visibleUnderlay.x)}
                    y={formatSketchNumber(visibleUnderlay.y)}
                    width={formatSketchNumber(visibleUnderlay.width)}
                    height={formatSketchNumber(sketchUnderlayHeight(visibleUnderlay))}
                    opacity={formatSketchNumber(visibleUnderlay.opacity)}
                    preserveAspectRatio="none"
                />
            ) : null}
            {elements.map(renderSketchElement)}
        </svg>
    );
});
