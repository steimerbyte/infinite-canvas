import { Box } from "lucide-react";
import type { CanvasNodeDefinition } from "@infinite-canvas/plugin-sdk";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Studio } from "../components/studio";
export const studio: CanvasNodeDefinition = {
    type: "director-desk:studio", title: "3D Director Desk", description: "Build 3D scenes, take photos, or record videos", icon: <Box />, defaultSize: { width: 350, height: 350 },
    appearance: { background: "fill", border: "normal", bottomGradient: false },
    panelPresentation: "fullscreen",
    Content: ({ ctx }) => <div className="flex h-full w-full flex-col items-center justify-center gap-4" style={{ color: ctx.theme.node.text }}>
        <Box size={36} aria-hidden style={{ color: ctx.theme.node.muted }} />
        <p className="text-sm">Build 3D scenes, take photos, or record videos</p>
        <Button type="button" variant="outline" onPointerDown={event => event.stopPropagation()} onMouseDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); ctx.openPanel(); }}>Open Director Desk</Button>
    </div>,
    Panel: ({ ctx, onClose }) => <Studio ctx={ctx.plugin} node={ctx} onClose={onClose} />,
};
