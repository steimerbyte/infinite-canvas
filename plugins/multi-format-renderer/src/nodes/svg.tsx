import { saveSource } from "./save-source";
// SVG format: render SVG with a transparent background that blends directly into the canvas; when it has no content of its own, preview SVG source from an upstream text node.
import type { CanvasNodeContentProps } from "@infinite-canvas/plugin-sdk";

export function SvgPreview({ ctx }: CanvasNodeContentProps) {
    const stored = ctx.node.metadata?.content as string | undefined;
    const upstream = ctx
        .getUpstream()
        .map((node) => node.metadata?.content)
        .find((text): text is string => typeof text === "string" && text.trim().startsWith("<svg"));
    const svg = stored?.trim() || upstream || "";

    // pointerEvents:none lets the whole block be dragged to move
    return svg
        // Load vector graphics as an image: scripts and styles are isolated and cannot affect the canvas page
        ? <img alt="" draggable={false} src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} style={{ height: "100%", width: "100%", objectFit: "contain", padding: 12, boxSizing: "border-box", pointerEvents: "none" }} />
        : <EmptyHint ctx={ctx} />;
}

export function SvgEditor({ ctx }: CanvasNodeContentProps) {
    const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();
    return (
        <textarea
            autoFocus
            value={(ctx.node.metadata?.content as string | undefined) ?? ""}
            placeholder="Paste SVG source, e.g. <svg …>…</svg>"
            onChange={(event) => saveSource(ctx, event.currentTarget)}
            onMouseDown={stop}
            onPointerDown={stop}
            onWheel={stop}
            style={{ height: "100%", width: "100%", resize: "none", background: "transparent", padding: 16, boxSizing: "border-box", fontFamily: "monospace", fontSize: 12, outline: "none", border: "none", color: ctx.theme.node.text }}
        />
    );
}

export function EmptyHint({ ctx }: CanvasNodeContentProps) {
    return <div style={{ height: "100%", width: "100%", display: "flex", alignItems: "center", justifyContent: "center", padding: 16, boxSizing: "border-box", color: ctx.theme.node.placeholder, fontSize: 13, textAlign: "center", pointerEvents: "none" }}>Select the node and click "Edit" in the toolbar above to choose HTML, Markdown, or SVG</div>;
}
