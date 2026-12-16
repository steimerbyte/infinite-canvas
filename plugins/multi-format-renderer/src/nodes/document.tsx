// Content rendering node: the same node renders HTML, Markdown, or SVG based on metadata.format; switch formats at the top in edit mode.
import { FileCode } from "lucide-react";
import type { CanvasNodeContentProps, CanvasNodeDefinition } from "@infinite-canvas/plugin-sdk";
import { formatOf, formats, type Format } from "./format";
import { RendererPanel } from "./panel";
import { HtmlEditor, HtmlPreview } from "./html";
import { MarkdownEditor, MarkdownPreview } from "./markdown";
import { EmptyHint, SvgEditor, SvgPreview } from "./svg";

function FormatTabs({ ctx, format }: CanvasNodeContentProps & { format: Format }) {
    return (
        <div role="tablist" aria-label="Content format" style={{ display: "inline-flex", gap: 2, padding: 2, borderRadius: 8, background: ctx.theme.toolbar.itemHover }} onMouseDown={(e) => e.stopPropagation()}>
            {(Object.keys(formats) as Format[]).map((key) => (
                <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={key === format}
                    onClick={() => void ctx.updateMetadata({ format: key }).catch((error) => { if (!ctx.scope.signal.aborted) console.error("[multi-format-renderer] switch format", error); })}
                    style={{ padding: "2px 12px", borderRadius: 6, border: "none", cursor: "pointer", fontSize: 12, lineHeight: "20px", background: key === format ? ctx.theme.toolbar.panel : "transparent", color: key === format ? ctx.theme.node.text : ctx.theme.node.placeholder, boxShadow: key === format ? "0 1px 2px rgba(0,0,0,.18)" : "none" }}
                >
                    {formats[key]}
                </button>
            ))}
        </div>
    );
}

function DocumentContent({ ctx }: CanvasNodeContentProps) {
    const format = formatOf(ctx.node);
    const content = (ctx.node.metadata?.content as string | undefined) || "";
    if (ctx.node.metadata?.status === "loading") return <p role="status">Generating…</p>;
    if (ctx.node.metadata?.status === "error") return <p>Content was not generated. Please try again.</p>;
    if (ctx.node.metadata?.editing) {
        const editor = format === "html" ? <HtmlEditor ctx={ctx} value={content} /> : format === "markdown" ? <MarkdownEditor ctx={ctx} /> : <SvgEditor ctx={ctx} />;
        return (
            <div style={{ display: "flex", flexDirection: "column", height: "100%", width: "100%", overflow: "hidden", borderRadius: 16, background: ctx.theme.node.fill, border: `1px solid ${ctx.theme.node.stroke}`, boxSizing: "border-box" }}>
                <div style={{ flex: "0 0 auto", padding: "8px 10px", borderBottom: `1px solid ${ctx.theme.node.stroke}` }}><FormatTabs ctx={ctx} format={format} /></div>
                <div style={{ flex: "1 1 auto", minHeight: 0 }}>{editor}</div>
            </div>
        );
    }
    if (!content && format !== "svg") return <EmptyHint ctx={ctx} />;
    return format === "html" ? <HtmlPreview ctx={ctx} /> : format === "markdown" ? <MarkdownPreview ctx={ctx} /> : <SvgPreview ctx={ctx} />;
}

export const renderer: CanvasNodeDefinition = {
    type: "multi-format-renderer:document",
    title: "Content Renderer",
    icon: <FileCode />,
    description: "HTML, Markdown, or SVG",
    defaultSize: { width: 380, height: 320 },
    defaultMetadata: { content: "", format: "markdown" },
    minimapColor: "#6366f1",
    // Single-clicking the node opens the panel below to generate content in the current format with a text model
    autoOpenPanel: true,
    Panel: RendererPanel,
    // SVG background and border are transparent so vector graphics blend directly into the canvas
    appearance: (node) => formatOf(node) === "svg" ? { background: "transparent", border: "none", bottomGradient: false } : { background: "fill", border: "normal", bottomGradient: true },
    // Host provides the unified Interact ⇄ Move toggle; edit mode forces interactive and hides the toggle
    interactionToggle: true,
    forceInteractive: (node) => Boolean(node.metadata?.editing),
    Content: DocumentContent,
};
