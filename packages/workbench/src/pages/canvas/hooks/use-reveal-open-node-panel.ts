import { useLayoutEffect } from "react";
import type { CanvasSession } from "@workbench/lib/canvas/canvas-session";
import type { CanvasViewController } from "@workbench/lib/canvas/canvas-view";

/**
 * Pans the node of a newly opened dialog panel into view immediately, then once more after the next frame
 * so the mounted panel overlay is included. Stops if the node/panel is gone or the viewport moved externally.
 */
export function useRevealOpenNodePanel(session: CanvasSession, view: CanvasViewController | null, nodeId: string | null | undefined) {
    useLayoutEffect(() => {
        if (!view || !nodeId || view.scope.projectId !== session.projectId || session.signal.aborted || view.scope.signal.aborted) return;
        if (!session.getSnapshot().nodes.some((node) => node.id === nodeId)) return;
        view.revealNode(nodeId, false);
        if (session.signal.aborted || view.scope.signal.aborted || view.scope.projectId !== session.projectId) return;
        const expected = session.getSnapshot().viewport;
        let frame = requestAnimationFrame(() => {
            frame = 0;
            if (session.signal.aborted || view.scope.signal.aborted || view.scope.projectId !== session.projectId) return;
            const snapshot = session.getSnapshot();
            if (!snapshot.nodes.some((node) => node.id === nodeId)) return;
            const viewport = snapshot.viewport;
            if (viewport.x !== expected.x || viewport.y !== expected.y || viewport.k !== expected.k) return;
            if (!document.querySelector(`[data-node-id="${nodeId}"] [data-node-panel]`)) return;
            view.revealNode(nodeId, true);
        });
        return () => {
            if (frame) cancelAnimationFrame(frame);
        };
    }, [session, view, nodeId]);
}
