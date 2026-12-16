import { saveSource } from "./save-source";
// Markdown format: edit and render Markdown. marked is bundled with the npm package.
// Anti-flicker: parse results are cached at module level by source, and only written to the DOM when the HTML actually changes—
//   any canvas re-render will not re-parse or reload images in Markdown.
import { useEffect, useRef, useState } from "react";
import DOMPurify from "dompurify";
import type { CanvasNodeContentProps } from "@infinite-canvas/plugin-sdk";

type Marked = { parse: (src: string) => string };

// Links open in a new window so clicking them does not leave the workbench.
DOMPurify.addHook("afterSanitizeAttributes", (node) => {
    if (node.tagName === "A") { node.setAttribute("target", "_blank"); node.setAttribute("rel", "noopener noreferrer"); }
});

let marked: Marked | undefined; // marked instance after loading, cached at module level for subsequent synchronous renders
let markedPromise: Promise<Marked> | undefined;
function loadMarked(): Promise<Marked> {
    if (marked) return Promise.resolve(marked);
    if (!markedPromise) markedPromise = import("marked").then((mod) => (marked = { parse: (src) => DOMPurify.sanitize(mod.marked.parse(src, { async: false }), { FORBID_TAGS: ["style", "link", "meta", "base", "form"], FORBID_ATTR: ["style"] }) }));
    return markedPromise;
}

// Parse results cached by source (module level): the same Markdown is parsed only once, and repeated renders/remounts hit the cache.
// The same string reference is returned, which together with the "don't write DOM if unchanged" logic below avoids re-requesting images.
const htmlCache = new Map<string, string>();
function renderMarkdown(source: string): string {
    if (!marked) return "";
    const key = source;
    let out = htmlCache.get(key);
    if (out === undefined) {
        out = marked.parse(key);
        htmlCache.set(key, out);
    }
    return out;
}

// Preview mode: manually write innerHTML via ref, and only write when the HTML actually changes.
// This way any host re-render (clicks, panning, selection changes, etc.) won't touch the rendered DOM, so images aren't reloaded.
export function MarkdownPreview({ ctx }: CanvasNodeContentProps) {
    const [, force] = useState(0);
    const ref = useRef<HTMLDivElement>(null);
    const lastHtml = useRef<string | null>(null);

    // Load marked on demand when not ready; trigger one re-render to fill content once loaded
    useEffect(() => {
        if (marked) return;
        let alive = true;
        loadMarked().then(() => alive && force((n) => n + 1));
        return () => {
            alive = false;
        };
    }, []);

    const source = (ctx.node.metadata?.content as string | undefined) || "";
    const html = renderMarkdown(source);

    useEffect(() => {
        const el = ref.current;
        if (!el || lastHtml.current === html) return; // Content unchanged: don't touch the DOM, loaded images stay as-is
        el.innerHTML = html;
        lastHtml.current = html;
    }, [html]);

    return <div ref={ref} className="cnv-md" data-canvas-no-zoom onWheel={(e) => e.stopPropagation()} style={{ height: "100%", width: "100%", color: ctx.theme.node.text }} />;
}

export function MarkdownEditor({ ctx }: CanvasNodeContentProps) {
    const value = (ctx.node.metadata?.content as string | undefined) || "";
    return (
        <textarea
            autoFocus
            value={value}
            placeholder="# Enter Markdown"
            onChange={(event) => saveSource(ctx, event.currentTarget)}
            onMouseDown={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
            style={{ height: "100%", width: "100%", resize: "none", background: "transparent", boxSizing: "border-box", padding: 16, fontFamily: "monospace", fontSize: 14, outline: "none", border: "none", color: ctx.theme.node.text }}
        />
    );
}
