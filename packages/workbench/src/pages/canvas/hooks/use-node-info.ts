import { useLayoutEffect, useState } from "react";
import type { ScopeBinding } from "@infinite-canvas/plugin-sdk/runtime";
import { PluginError } from "@infinite-canvas/shared/plugins";
import type { CanvasSession } from "@workbench/lib/canvas/canvas-session";
import { bindHostActions } from "@workbench/lib/canvas/host-actions";

export type NodeInfoRecord = {
    // Target node whose info is read from the current session snapshot.
    nodeId: string;
    // Caller and project scope captured when the info was opened.
    scope: ScopeBinding;
    // Closes only the record opened this time; stale callbacks will not close a newer record.
    close: () => void;
};

export function registerNodeInfo(session: CanvasSession, onChange: (record: NodeInfoRecord | null) => void) {
    let current: NodeInfoRecord | null = null;
    const dispose = bindHostActions(session, {
        nodeOpenInfo: ({ nodeId }, context) => {
            context.signal.throwIfAborted();
            if (!context.canvas!.getNodes().some((node) => node.id === nodeId)) throw new PluginError("PLUGIN_NOT_FOUND");
            current?.close();
            const scope = Object.freeze({ ...context.scope, signal: AbortSignal.any([context.signal, session.signal]) });
            scope.signal.throwIfAborted();
            const record: NodeInfoRecord = { nodeId, scope, close: () => {
                if (current !== record) return;
                current = null;
                unsubscribe();
                scope.signal.removeEventListener("abort", record.close);
                onChange(null);
            } };
            const unsubscribe = session.on("document.committed", () => {
                if (!session.getSnapshot().nodes.some((node) => node.id === nodeId)) record.close();
            });
            scope.signal.addEventListener("abort", record.close, { once: true });
            current = record;
            onChange(record);
        },
    });
    return () => { dispose(); current?.close(); };
}

export function useNodeInfo(session: CanvasSession) {
    const [record, setRecord] = useState<NodeInfoRecord | null>(null);
    useLayoutEffect(() => registerNodeInfo(session, setRecord), [session]);
    return record;
}
