import { useEffect } from "react";
import { CanvasNodeType } from "@infinite-canvas/shared/canvas/schema/canvas";
import { normalizeProcessingOps, processingMetadataFromOps } from "@infinite-canvas/shared/canvas/image-ops/normalize";
import { processingOpsSignature } from "@infinite-canvas/shared/canvas/image-ops/signature";
import type { ImageOp } from "@infinite-canvas/shared/canvas/image-ops/types";
import type { CanvasSession } from "@workbench/lib/canvas/canvas-session";
import { canvasBinding } from "@workbench/lib/plugins/runtime";
import { imageMetadata } from "@workbench/lib/canvas/canvas-node-factory";
import { prepareImage } from "@workbench/lib/canvas/canvas-session-media";
import { findImageUpstream, loadProcessingSourceBlob, lutErrorMessage, type ProcessingImageSource } from "@workbench/lib/canvas/lut/apply";
import { bakeOpsFromBlob, resolveOpsLuts } from "@workbench/lib/canvas/image-ops/apply";

const SOURCE = { kind: "system", id: "processing" } as const;

type ActiveRun = { controller: AbortController; signature: string };

function sourceSignatureFields(source: ProcessingImageSource) {
    return {
        sourceNodeId: source.node.id,
        storageKey: source.resource.storageKey,
        url: source.resource.url,
        sourceTransform: source.node.metadata?.imageTransform,
    };
}

/** Watches processing nodes and bakes their op stack whenever ops or the upstream image (incl. orientation) change. */
export function useProcessingNodes(session: CanvasSession) {
    useEffect(() => {
        const scope = canvasBinding(session);
        const runs = new Map<string, ActiveRun>();
        const handled = new Map<string, string>();
        let disposed = false;

        const abortRun = (nodeId: string) => {
            const run = runs.get(nodeId);
            if (!run) return;
            runs.delete(nodeId);
            run.controller.abort(new DOMException("Superseded", "AbortError"));
        };

        const markLoading = (nodeId: string) => {
            session.updateDocument((document) => ({
                ...document,
                nodes: document.nodes.map((node) => node.id === nodeId && node.type === CanvasNodeType.Processing
                    ? { ...node, metadata: { ...node.metadata, status: "loading", errorDetails: undefined } }
                    : node),
            }), { source: SOURCE, history: false });
        };

        const start = (nodeId: string, signature: string, ops: ImageOp[], source: ProcessingImageSource) => {
            const controller = new AbortController();
            runs.set(nodeId, { controller, signature });
            handled.set(nodeId, signature);
            const signal = AbortSignal.any([session.signal, controller.signal]);
            const current = session.getSnapshot().nodes.find((node) => node.id === nodeId);
            if (current?.type === CanvasNodeType.Processing && current.metadata?.status !== "loading") markLoading(nodeId);

            void (async () => {
                try {
                    signal.throwIfAborted();
                    const resourceSignal = source.resource.signal;
                    const blob = await loadProcessingSourceBlob(source, resourceSignal ? AbortSignal.any([signal, resourceSignal]) : signal);
                    signal.throwIfAborted();
                    const resolvedLuts = await resolveOpsLuts(ops, signal);
                    signal.throwIfAborted();
                    const png = await bakeOpsFromBlob(blob, ops, {
                        signal,
                        sourceTransform: source.node.metadata?.imageTransform,
                        resolvedLuts,
                    });
                    signal.throwIfAborted();
                    const image = await prepareImage(png, signal);
                    signal.throwIfAborted();
                    if (disposed || session.signal.aborted) return;
                    const snapshot = session.getSnapshot();
                    const node = snapshot.nodes.find((item) => item.id === nodeId);
                    if (!node || node.type !== CanvasNodeType.Processing) return;
                    const liveSource = findImageUpstream(snapshot, nodeId, scope);
                    if (!liveSource) return;
                    const liveOps = normalizeProcessingOps(node.metadata);
                    if (!liveOps.length) return;
                    const liveSignature = processingOpsSignature({ ...sourceSignatureFields(liveSource), ops: liveOps });
                    if (liveSignature !== signature) return;
                    session.updateDocument((document) => ({
                        ...document,
                        nodes: document.nodes.map((item) => item.id === nodeId && item.type === CanvasNodeType.Processing
                            ? {
                                ...item,
                                metadata: {
                                    ...item.metadata,
                                    ...imageMetadata(image),
                                    ...processingMetadataFromOps(liveOps),
                                    mediaKind: "image",
                                    imageTransform: undefined,
                                    processingSignature: signature,
                                    status: "success",
                                    errorDetails: undefined,
                                },
                            }
                            : item),
                    }), { source: SOURCE, history: false });
                } catch (error) {
                    if (disposed || signal.aborted || session.signal.aborted) return;
                    const message = lutErrorMessage(error);
                    try {
                        const snapshot = session.getSnapshot();
                        if (!snapshot.nodes.some((item) => item.id === nodeId && item.type === CanvasNodeType.Processing)) return;
                        session.updateDocument((document) => ({
                            ...document,
                            nodes: document.nodes.map((item) => item.id === nodeId && item.type === CanvasNodeType.Processing
                                ? { ...item, metadata: { ...item.metadata, status: "error", errorDetails: message } }
                                : item),
                        }), { source: SOURCE, history: false });
                    } catch {
                        // The session closed while reporting the failure.
                    }
                } finally {
                    if (runs.get(nodeId)?.controller === controller) runs.delete(nodeId);
                }
            })().catch(() => {});
        };

        const evaluate = () => {
            if (disposed || session.signal.aborted) return;
            const snapshot = session.getSnapshot();
            const present = new Set<string>();
            for (const node of snapshot.nodes) {
                if (node.type !== CanvasNodeType.Processing) continue;
                present.add(node.id);
                const metadata = node.metadata;
                const ops = normalizeProcessingOps(metadata);
                if (!ops.length) {
                    abortRun(node.id);
                    handled.delete(node.id);
                    continue;
                }
                const source = findImageUpstream(snapshot, node.id, scope);
                if (!source) {
                    abortRun(node.id);
                    handled.delete(node.id);
                    continue;
                }
                const signature = processingOpsSignature({ ...sourceSignatureFields(source), ops });
                const active = runs.get(node.id);
                if (active) {
                    if (active.signature === signature) continue;
                    active.controller.abort(new DOMException("Superseded", "AbortError"));
                    runs.delete(node.id);
                }
                const outputPresent = Boolean(metadata?.storageKey || metadata?.content);
                const needsBake = metadata?.status === "loading" || metadata?.status === "error" || signature !== metadata?.processingSignature || !outputPresent;
                if (!needsBake) {
                    handled.delete(node.id);
                    continue;
                }
                if (handled.get(node.id) === signature && metadata?.status !== "loading") continue;
                start(node.id, signature, ops, source);
            }
            for (const [nodeId, run] of runs) {
                if (present.has(nodeId)) continue;
                runs.delete(nodeId);
                run.controller.abort(new DOMException("Removed", "AbortError"));
            }
            for (const nodeId of [...handled.keys()]) if (!present.has(nodeId)) handled.delete(nodeId);
        };

        const unsubscribe = session.on("document.committed", evaluate);
        evaluate();
        return () => {
            disposed = true;
            unsubscribe();
            for (const run of runs.values()) run.controller.abort();
            runs.clear();
            handled.clear();
        };
    }, [session]);
}
