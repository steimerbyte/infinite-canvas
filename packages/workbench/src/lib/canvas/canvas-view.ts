import type { CanvasSideTabView, CanvasSnapshot, PluginCanvas, PluginContext } from "@infinite-canvas/plugin-sdk";
import type { ScopeBinding } from "@infinite-canvas/plugin-sdk/runtime";
import { PluginError } from "@infinite-canvas/shared/plugins";
import type { CanvasNodeData, Position } from "@infinite-canvas/shared/canvas/schema/canvas";
import { workspaceBinding } from "@workbench/lib/plugins/registry";
import { bindCanvasScope, runPluginCallback } from "@workbench/lib/plugins/runtime";
import { focusViewportForNode } from "./canvas-node-geometry";
import { fitViewportForBounds, revealViewportForRect } from "./view-geometry";
import type { CanvasSession } from "./canvas-session";

export type CanvasViewSnapshot = Readonly<{ tool: "select" | "pan"; miniMapOpen: boolean }>;

export type CanvasViewOptions = {
    miniMapOpen?: boolean;
    onMiniMapChange?: (open: boolean) => void;
};

export type CanvasViewController = {
    readonly scope: ScopeBinding;
    getSnapshot(): CanvasViewSnapshot;
    subscribe(listener: () => void): () => void;
    setTool(tool: "select" | "pan"): void;
    setMiniMap(open: boolean): void;
    revealNode(nodeId: string, includeOverlays?: boolean): boolean;
    fitAll(): void;
    fitSelection(nodeIds: readonly string[]): void;
    resetView(): void;
    getCenter(): Position;
    focusNode(nodeId: string, callerSignal?: AbortSignal, canvas?: PluginCanvas): Promise<void>;
    setZoom(scale: number, canvas: PluginCanvas): CanvasSnapshot;
    resetViewport(canvas: PluginCanvas): CanvasSnapshot;
    bind(ctx: PluginContext, contributionId: string): CanvasSideTabView;
    dispose(): void;
};

function measureDockInset(container: HTMLElement) {
    const dockRect = document.querySelector<HTMLElement>("[data-canvas-bottom-toolbar]")?.getBoundingClientRect();
    return dockRect ? Math.max(0, container.getBoundingClientRect().bottom - dockRect.top) : 0;
}

function measureFocusFrame(container: HTMLElement, nodeId: string) {
    const nodeRect = container.querySelector<HTMLElement>(`[data-node-id="${nodeId}"]`)?.getBoundingClientRect();
    const panelRect = container.querySelector<HTMLElement>(`[data-node-id="${nodeId}"] [data-node-panel]`)?.getBoundingClientRect();
    const toolbarRect = document.querySelector<HTMLElement>(`[data-node-toolbar="${nodeId}"]`)?.getBoundingClientRect();
    const below = nodeRect && panelRect ? panelRect.bottom - nodeRect.bottom : 0;
    const above = nodeRect && toolbarRect ? nodeRect.top - toolbarRect.top : 0;
    const left = nodeRect ? Math.max(0, ...(panelRect ? [nodeRect.left - panelRect.left] : []), ...(toolbarRect ? [nodeRect.left - toolbarRect.left] : [])) : 0;
    const right = nodeRect ? Math.max(0, ...(panelRect ? [panelRect.right - nodeRect.right] : []), ...(toolbarRect ? [toolbarRect.right - nodeRect.right] : [])) : 0;
    return { above, below, left, right, bottomInset: below > 0 ? measureDockInset(container) : 0 };
}

function boundsOfNodes(nodes: readonly Pick<CanvasNodeData, "position" | "width" | "height">[]) {
    if (!nodes.length) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const node of nodes) {
        minX = Math.min(minX, node.position.x);
        minY = Math.min(minY, node.position.y);
        maxX = Math.max(maxX, node.position.x + node.width);
        maxY = Math.max(maxY, node.position.y + node.height);
    }
    return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function createCanvasView(session: CanvasSession, container: { readonly current: HTMLElement | null }, onHoverNode: (nodeId: string | null) => void, onFocus: () => void, options: CanvasViewOptions = {}): CanvasViewController {
    session.signal.throwIfAborted();
    const controller = new AbortController();
    const signal = AbortSignal.any([session.signal, controller.signal]);
    const scope: ScopeBinding = bindCanvasScope(Object.freeze({ ...workspaceBinding, kind: "project", projectId: session.projectId, signal }), session.signal);
    let snapshot: CanvasViewSnapshot = Object.freeze({ tool: "pan", miniMapOpen: options.miniMapOpen ?? false });
    const listeners = new Set<() => void>();
    let hover: { owner: object; nodeId: string } | null = null;
    let animation: { nodeId: string; controller: AbortController } | null = null;

    function getContainer() {
        signal.throwIfAborted();
        if (!container.current) throw new PluginError("PLUGIN_PROJECT_CHANGED");
        return container.current;
    }

    function getCenter() {
        const rect = getContainer().getBoundingClientRect();
        const viewport = session.getSnapshot().viewport;
        return { x: (rect.width / 2 - viewport.x) / viewport.k, y: (rect.height / 2 - viewport.y) / viewport.k };
    }

    function clearHover() {
        if (!hover) return;
        hover = null;
        onHoverNode(null);
    }

    function cancelAnimation() {
        if (!animation) return;
        animation.controller.abort(new PluginError("PLUGIN_INACTIVE"));
    }

    function revealNode(nodeId: string, includeOverlays = true) {
        signal.throwIfAborted();
        const current = session.getSnapshot();
        const element = container.current;
        if (!element) return false;
        const node = current.nodes.find((item) => item.id === nodeId);
        if (!node) return false;
        const measured = includeOverlays ? measureFocusFrame(element, nodeId) : undefined;
        const frame = { above: measured?.above ?? 0, below: measured?.below ?? 0, left: measured?.left ?? 0, right: measured?.right ?? 0, bottomInset: measureDockInset(element) };
        const next = revealViewportForRect({ x: node.position.x, y: node.position.y, width: node.width, height: node.height }, current.viewport, element.getBoundingClientRect(), frame);
        if (!next) return false;
        cancelAnimation();
        session.setViewport(next, { kind: "ui" });
        return true;
    }

    function fitAll() {
        signal.throwIfAborted();
        const current = session.getSnapshot();
        const element = container.current;
        if (!element) return;
        const bounds = boundsOfNodes(current.nodes);
        if (!bounds) { resetView(); return; }
        const next = fitViewportForBounds(bounds, element.getBoundingClientRect(), { bottomInset: measureDockInset(element) });
        cancelAnimation();
        session.setViewport(next, { kind: "ui" });
        onFocus();
    }

    function fitSelection(nodeIds: readonly string[]) {
        signal.throwIfAborted();
        if (!nodeIds.length) return;
        const current = session.getSnapshot();
        const element = container.current;
        if (!element) return;
        const ids = new Set(nodeIds);
        const bounds = boundsOfNodes(current.nodes.filter((node) => ids.has(node.id)));
        if (!bounds) return;
        const next = fitViewportForBounds(bounds, element.getBoundingClientRect(), { bottomInset: measureDockInset(element) });
        cancelAnimation();
        session.setViewport(next, { kind: "ui" });
        onFocus();
    }

    function resetView() {
        signal.throwIfAborted();
        const element = container.current;
        if (!element) return;
        const rect = element.getBoundingClientRect();
        cancelAnimation();
        session.setViewport({ x: rect.width / 2, y: rect.height / 2, k: 1 }, { kind: "ui" });
        onFocus();
    }

    function publish() {
        for (const listener of listeners) {
            if (signal.aborted) break;
            try { listener(); }
            catch (error) { console.error("[canvas] view subscriber", error); }
        }
    }

    async function focusNode(nodeId: string, callerSignal = signal, canvas?: PluginCanvas) {
        callerSignal.throwIfAborted();
        if (canvas && canvas.projectId !== session.projectId) throw new PluginError("PLUGIN_PROJECT_CHANGED");
        const element = getContainer();
        const graph = canvas ? canvas.getSnapshot() : session.getSnapshot();
        const node = graph.nodes.find((item) => item.id === nodeId);
        if (!node) throw new PluginError("PLUGIN_NOT_FOUND");
        const rect = element.getBoundingClientRect();
        const target = focusViewportForNode(node, rect, measureFocusFrame(element, nodeId));
        animation?.controller.abort(new PluginError("PLUGIN_INACTIVE"));
        const current = { nodeId, controller: new AbortController() };
        animation = current;
        const operationSignal = AbortSignal.any([signal, callerSignal, current.controller.signal, ...(canvas ? [canvas.signal] : [])]);
        return new Promise<void>((resolve, reject) => {
            let frame: number | null = null;
            let startTime: number | null = null;
            let finished = false;
            const finish = (error?: unknown) => {
                if (finished) return;
                finished = true;
                if (frame !== null) cancelAnimationFrame(frame);
                operationSignal.removeEventListener("abort", abort);
                if (animation === current) animation = null;
                if (error === undefined) resolve();
                else reject(error);
            };
            const abort = () => finish(operationSignal.reason);
            operationSignal.addEventListener("abort", abort, { once: true });
            const check = () => {
                operationSignal.throwIfAborted();
                if (!session.getSnapshot().nodes.some((item) => item.id === nodeId)) throw new PluginError("PLUGIN_NOT_FOUND");
            };
            const start = { ...graph.viewport };
            const step = (now: number) => {
                frame = null;
                try {
                    check();
                    if (startTime === null) startTime = now;
                    const progress = Math.min((now - startTime) / 450, 1);
                    const eased = 1 - Math.pow(1 - progress, 3);
                    const viewport = { x: start.x + (target.x - start.x) * eased, y: start.y + (target.y - start.y) * eased, k: start.k + (target.k - start.k) * eased };
                    if (canvas) canvas.setViewport(viewport);
                    else session.setViewport(viewport, { kind: "ui" });
                    check();
                    if (progress < 1) frame = requestAnimationFrame(step);
                    else finish();
                } catch (error) { finish(error); }
            };
            try {
                check();
                clearHover();
                check();
                if (canvas) canvas.setSelection({ nodeIds: [nodeId], connectionId: null });
                else session.setSelection({ nodeIds: [nodeId], connectionId: null }, { kind: "ui" });
                check();
                onFocus();
                check();
                frame = requestAnimationFrame(step);
            } catch (error) { finish(error); }
        });
    }

    const unsubscribe = session.on("document.committed", () => {
        const nodes = session.getSnapshot().nodes;
        if (hover && !nodes.some((node) => node.id === hover!.nodeId)) clearHover();
        if (animation && !nodes.some((node) => node.id === animation!.nodeId)) animation.controller.abort(new PluginError("PLUGIN_NOT_FOUND"));
    });
    signal.addEventListener("abort", () => { unsubscribe(); listeners.clear(); clearHover(); }, { once: true });

    return {
        scope,
        getSnapshot() {
            signal.throwIfAborted();
            session.getSnapshot();
            return snapshot;
        },
        subscribe(listener) {
            signal.throwIfAborted();
            session.getSnapshot();
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
        setTool(tool) {
            signal.throwIfAborted();
            session.getSnapshot();
            if (snapshot.tool === tool) return;
            snapshot = Object.freeze({ ...snapshot, tool });
            publish();
        },
        setMiniMap(open) {
            signal.throwIfAborted();
            session.getSnapshot();
            if (snapshot.miniMapOpen === open) return;
            snapshot = Object.freeze({ ...snapshot, miniMapOpen: open });
            options.onMiniMapChange?.(open);
            publish();
        },
        revealNode,
        fitAll,
        fitSelection,
        resetView,
        getCenter,
        focusNode,
        setZoom(scale, canvas) {
            if (canvas.projectId !== session.projectId) throw new PluginError("PLUGIN_PROJECT_CHANGED");
            const rect = getContainer().getBoundingClientRect();
            const viewport = canvas.getSnapshot().viewport;
            const k = Math.min(Math.max(scale, 0.05), 5);
            canvas.setViewport({ x: rect.width / 2 - ((rect.width / 2 - viewport.x) / viewport.k) * k, y: rect.height / 2 - ((rect.height / 2 - viewport.y) / viewport.k) * k, k });
            const result = canvas.getSnapshot();
            signal.throwIfAborted();
            onFocus();
            return result;
        },
        resetViewport(canvas) {
            if (canvas.projectId !== session.projectId) throw new PluginError("PLUGIN_PROJECT_CHANGED");
            const rect = getContainer().getBoundingClientRect();
            canvas.setViewport({ x: rect.width / 2, y: rect.height / 2, k: 1 });
            const result = canvas.getSnapshot();
            signal.throwIfAborted();
            onFocus();
            return result;
        },
        bind(ctx, contributionId) {
            signal.throwIfAborted();
            if (ctx.scope.kind !== "view" || ctx.scope.projectId !== session.projectId) throw new PluginError("PLUGIN_PROJECT_CHANGED");
            const canvas = ctx.canvas();
            if (canvas.projectId !== session.projectId) throw new PluginError("PLUGIN_PROJECT_CHANGED");
            const boundSignal = AbortSignal.any([signal, ctx.scope.signal, canvas.signal]);
            boundSignal.throwIfAborted();
            const owner = {};
            boundSignal.addEventListener("abort", () => { if (hover?.owner === owner) clearHover(); }, { once: true });
            return Object.freeze({
                getCenter: () => runPluginCallback(ctx, contributionId, "view.getCenter", () => {
                    boundSignal.throwIfAborted();
                    return getCenter();
                }),
                focusNode: async (nodeId: string) => runPluginCallback(ctx, contributionId, "view.focusNode", () => {
                    boundSignal.throwIfAborted();
                    return focusNode(nodeId, boundSignal, canvas);
                }),
                setHoverNode: (nodeId: string | null) => runPluginCallback(ctx, contributionId, "view.setHoverNode", () => {
                    boundSignal.throwIfAborted();
                    if (nodeId === null) {
                        if (hover?.owner === owner) clearHover();
                        return;
                    }
                    if (!canvas.getNodes().some((node) => node.id === nodeId)) throw new PluginError("PLUGIN_NOT_FOUND");
                    hover = { owner, nodeId };
                    onHoverNode(nodeId);
                }),
            });
        },
        dispose() { controller.abort(new PluginError("PLUGIN_SCOPE_CLOSED")); },
    };
}
