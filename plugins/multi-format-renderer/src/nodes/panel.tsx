import { useRef, useState } from "react";
import { ArrowUp, Square } from "lucide-react";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Textarea } from "@infinite-canvas/plugin-sdk/ui/textarea";
import type { CanvasNodePanelProps } from "@infinite-canvas/plugin-sdk";
import { formatOf, formats, type Format } from "./format";

const systems: Record<Format, string> = {
    html: "You are a frontend engineer. Based on the user's request, output a complete, self-contained HTML document with all styles and scripts inline and no external resources. Output only code, with no explanation and no code fences.",
    markdown: "Output Markdown body text based on the user's request. Output only Markdown, with no explanation, and do not wrap the entire output in code fences.",
    svg: "Based on the user's request, output a complete, self-contained SVG starting with <svg and including a viewBox. Output only SVG code, with no explanation and no code fences.",
};

// Strip a whole-body code fence the model occasionally adds.
const stripFence = (text: string) => text.trim().replace(/^```[a-z]*\n([\s\S]*?)\n?```$/i, "$1").trim();

export function RendererPanel({ ctx }: CanvasNodePanelProps) {
    const format = formatOf(ctx.node);
    const content = (ctx.node.metadata?.content as string | undefined) ?? "";
    const [prompt, setPrompt] = useState("");
    const [running, setRunning] = useState(false);
    const [error, setError] = useState("");
    const controller = useRef<AbortController | null>(null);

    const run = async () => {
        if (!prompt.trim() || running) return;
        const upstream = ctx.getUpstream().map((node) => node.metadata?.content).filter((text): text is string => typeof text === "string" && Boolean(text)).join("\n\n");
        const parts = [prompt, content ? `Current ${formats[format]} content (modify it based on this):\n${content}` : "", upstream ? `Reference content:\n${upstream}` : ""].filter(Boolean);
        const abort = new AbortController();
        controller.current = abort;
        setRunning(true);
        setError("");
        try {
            const { text } = await ctx.plugin.models.generateText({ prompt: parts.join("\n\n"), system: systems[format], signal: abort.signal });
            abort.signal.throwIfAborted();
            await ctx.updateMetadata({ content: stripFence(text), prompt, editing: false });
            setPrompt("");
        } catch (cause) {
            if (!abort.signal.aborted && !ctx.scope.signal.aborted) {
                console.error("[multi-format-renderer] generate", cause);
                setError("Generation did not complete. Check your text model settings and try again.");
            }
        } finally {
            if (controller.current === abort) controller.current = null;
            setRunning(false);
        }
    };

    return (
        <div
            data-canvas-no-zoom
            className="rounded-2xl border p-3 shadow-2xl backdrop-blur"
            style={{ background: ctx.theme.toolbar.panel, borderColor: ctx.theme.toolbar.border, color: ctx.theme.node.text }}
            onMouseDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            onWheel={(event) => event.stopPropagation()}
        >
            <Textarea
                rows={4}
                value={prompt}
                disabled={running}
                placeholder={content ? `Describe how to modify the current ${formats[format]} content` : `Describe the ${formats[format]} content to generate`}
                aria-label="Generation instructions"
                className="resize-none border-0 bg-transparent px-1 shadow-none focus-visible:ring-0"
                onChange={(event) => setPrompt(event.target.value)}
                onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void run(); }
                }}
            />
            <div className="mt-2 flex items-center justify-between gap-2">
                <span role={error ? "alert" : "status"} className="min-w-0 truncate text-xs" style={{ color: ctx.theme.node.muted }}>{error || (running ? "Generating…" : `Generate ${formats[format]} with the default text model`)}</span>
                <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    className="shrink-0 rounded-full"
                    aria-label={running ? "Stop generation" : "Start generation"}
                    disabled={!running && !prompt.trim()}
                    onClick={() => running ? controller.current?.abort() : void run()}
                >
                    {running ? <Square className="size-4" /> : <ArrowUp className="size-4" />}
                </Button>
            </div>
        </div>
    );
}
