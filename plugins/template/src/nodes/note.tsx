import { FileText } from "lucide-react";
import type { CanvasNodeDefinition } from "@infinite-canvas/plugin-sdk";
import { Textarea } from "@infinite-canvas/plugin-sdk/ui/textarea";

// Custom node; colors follow the current canvas theme, and the panel only edits this node.
export const note: CanvasNodeDefinition = {
    type: "template:note",
    title: "Template Note",
    icon: <FileText size={16} />,
    description: "Edit a piece of text that can connect to downstream nodes",
    defaultSize: { width: 240, height: 120 },
    defaultMetadata: { content: "" },
    Content: ({ ctx }) => <p style={{ color: ctx.theme.node.text }}>{ctx.node.metadata?.content || "Double-click to edit note"}</p>,
    Panel: ({ ctx, onClose }) => <div data-canvas-no-zoom>
        <Textarea value={ctx.node.metadata?.content ?? ""} onChange={({ currentTarget }) => void ctx.updateMetadata({ content: currentTarget.value }).catch((error) => { if (!ctx.scope.signal.aborted) console.error("[template] save note", error); })} />
        <button type="button" onClick={onClose}>Done</button>
    </div>,
    onDoubleClick: (ctx) => { ctx.openPanel(); return true; },
};
