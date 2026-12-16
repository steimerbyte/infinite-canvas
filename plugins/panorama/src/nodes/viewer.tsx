// 3D panorama node: equirectangular 360° panorama viewer.
// Three ways to get an image: ① select an upstream image ② upload locally ③ AI generation (reuses the host's built-in generation panel). The original image is only read after entering panorama mode.
// three.js is bundled with the plugin package. AI generation is declared via useBuiltinPanel and results are written back to this node.
import { Globe, Image as ImageIcon, Move3d } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { CanvasNodeDefinition, CanvasNodeContentProps, CanvasNodeContext } from "@infinite-canvas/plugin-sdk";

// three is bundled with the browser entry and initialized the first time the node opens.
let threePromise: Promise<any> | undefined;
function loadThree(): Promise<any> {
    if (!threePromise) threePromise = import("three").catch((error) => { threePromise = undefined; throw error; });
    return threePromise;
}

// Fixed prefix prompt for AI generation: constrains the model to produce an equirectangular panorama usable as a spherical texture.
// The user only needs to describe the scene; this text is prepended automatically to ensure 2:1, seamless, no distorted text, etc.
const PANORAMA_SYSTEM_PROMPT =
    "A seamless 360-degree equirectangular panorama photo, 2:1 aspect ratio, full spherical projection covering 360 degrees horizontally and 180 degrees vertically. " +
    "The left and right edges connect seamlessly with no visible seam, the horizon is level at the vertical center, vertical lines stay straight, " +
    "sky or ceiling at the top and ground or floor at the bottom with natural spherical stretching. " +
    "No text, no watermark, no border, no frame, no split panels, no collage. Scene: ";

// ---------------------------------------------------------------------------
// Panorama viewer: equirectangular texture mapped onto the inside of a sphere; drag to rotate the view, scroll to zoom fov.
// Adapts to container size (ResizeObserver); images exceeding GPU limits are downsampled first to avoid load failures.
// ---------------------------------------------------------------------------
function PanoramaViewer({ src, ctx, signal }: { src: string; ctx: CanvasNodeContext; signal: AbortSignal }) {
    const mountRef = useRef<HTMLDivElement>(null);
    const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

    useLayoutEffect(() => {
        const mount = mountRef.current;
        if (!mount || !src || signal.aborted) return;
        let disposed = false;
        let frame = 0;
        let renderer: any = null;
        let geometry: any = null;
        let material: any = null;
        let texture: any = null;
        let resizeObserver: ResizeObserver | null = null;
        let cleanupEvents = () => {};
        let image: HTMLImageElement | null = null;

        setStatus("loading");

        loadThree()
            .then((THREE: any) => {
                if (disposed || !mountRef.current) return;

                const scene = new THREE.Scene();
                const camera = new THREE.PerspectiveCamera(70, 1, 1, 1100);
                const target = new THREE.Vector3();

                renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
                renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
                renderer.setClearColor(0x000000, 1);
                const canvas: HTMLCanvasElement = renderer.domElement;
                canvas.style.width = "100%";
                canvas.style.height = "100%";
                canvas.style.display = "block";
                canvas.style.cursor = "grab";
                mount.appendChild(canvas);
                const maxTextureSide = Math.min(renderer.capabilities.maxTextureSize || 4096, 4096);

                geometry = new THREE.SphereGeometry(500, 96, 64);
                geometry.scale(-1, 1, 1); // Flip normals to look inward from the center of the sphere
                material = new THREE.MeshBasicMaterial({ color: 0xffffff });
                scene.add(new THREE.Mesh(geometry, material));

                // View state
                let lon = 0;
                let lat = 0;
                let fov = 70;
                let dragging = false;
                let startX = 0;
                let startY = 0;
                let startLon = 0;
                let startLat = 0;

                const onDown = (event: PointerEvent) => {
                    dragging = true;
                    startX = event.clientX;
                    startY = event.clientY;
                    startLon = lon;
                    startLat = lat;
                    canvas.style.cursor = "grabbing";
                    canvas.setPointerCapture?.(event.pointerId);
                };
                const onMove = (event: PointerEvent) => {
                    if (!dragging) return;
                    lon = startLon - (event.clientX - startX) * 0.12;
                    lat = Math.max(-84, Math.min(84, startLat + (event.clientY - startY) * 0.12));
                };
                const onUp = (event: PointerEvent) => {
                    const wasDragging = dragging;
                    dragging = false;
                    canvas.style.cursor = "grab";
                    // A click without dragging counts as clicking the node: open the panel below.
                    if (wasDragging && event.type === "pointerup" && Math.hypot(event.clientX - startX, event.clientY - startY) < 4) ctx.openPanel();
                };
                const onWheel = (event: WheelEvent) => {
                    event.preventDefault();
                    fov = Math.max(38, Math.min(86, fov + event.deltaY * 0.035));
                };
                canvas.addEventListener("pointerdown", onDown);
                canvas.addEventListener("pointermove", onMove);
                canvas.addEventListener("pointerup", onUp);
                canvas.addEventListener("pointercancel", onUp);
                canvas.addEventListener("wheel", onWheel, { passive: false });
                cleanupEvents = () => {
                    canvas.removeEventListener("pointerdown", onDown);
                    canvas.removeEventListener("pointermove", onMove);
                    canvas.removeEventListener("pointerup", onUp);
                    canvas.removeEventListener("pointercancel", onUp);
                    canvas.removeEventListener("wheel", onWheel);
                };

                const resize = () => {
                    if (!renderer || !mountRef.current) return;
                    const width = Math.max(1, mountRef.current.clientWidth);
                    const height = Math.max(1, mountRef.current.clientHeight);
                    renderer.setSize(width, height, false);
                    camera.aspect = width / height;
                    camera.updateProjectionMatrix();
                };
                resizeObserver = new ResizeObserver(resize);
                resizeObserver.observe(mount);
                resize();

                const render = () => {
                    if (disposed || !renderer) return;
                    if (!dragging) lon += 0.02; // Slow auto-rotation
                    camera.fov = fov;
                    camera.updateProjectionMatrix();
                    const phi = THREE.MathUtils.degToRad(90 - lat);
                    const theta = THREE.MathUtils.degToRad(lon);
                    target.set(500 * Math.sin(phi) * Math.cos(theta), 500 * Math.cos(phi), 500 * Math.sin(phi) * Math.sin(theta));
                    camera.lookAt(target);
                    renderer.render(scene, camera);
                    frame = requestAnimationFrame(render);
                };
                render();

                // Load texture: downsample large images to the GPU limit to avoid black screens/failures from exceeding it
                image = new Image();
                image.crossOrigin = "anonymous";
                image.onload = () => {
                    if (disposed || !material || !image) return;
                    try {
                        const w = image.naturalWidth || image.width;
                        const h = image.naturalHeight || image.height;
                        const scale = Math.min(1, maxTextureSide / w, maxTextureSide / h);
                        let source: HTMLImageElement | HTMLCanvasElement = image;
                        if (scale < 1) {
                            const c = document.createElement("canvas");
                            c.width = Math.max(1, Math.round(w * scale));
                            c.height = Math.max(1, Math.round(h * scale));
                            c.getContext("2d")?.drawImage(image, 0, 0, c.width, c.height);
                            source = c;
                        }
                        texture = source instanceof HTMLCanvasElement ? new THREE.CanvasTexture(source) : new THREE.Texture(source);
                        texture.colorSpace = THREE.SRGBColorSpace;
                        texture.minFilter = THREE.LinearFilter;
                        texture.needsUpdate = true;
                        material.map = texture;
                        material.needsUpdate = true;
                        setStatus("ready");
                    } catch {
                        setStatus("error");
                    }
                };
                image.onerror = () => !disposed && setStatus("error");
                image.src = src;
            })
            .catch(() => !disposed && setStatus("error"));

        const release = () => {
            if (disposed) return;
            disposed = true;
            signal.removeEventListener("abort", release);
            cleanupEvents();
            if (image) { image.onload = null; image.onerror = null; image.src = ""; }
            resizeObserver?.disconnect();
            if (frame) cancelAnimationFrame(frame);
            texture?.dispose?.();
            material?.dispose?.();
            geometry?.dispose?.();
            if (renderer) {
                renderer.domElement?.remove?.();
                renderer.dispose?.();
                renderer.forceContextLoss?.();
            }
        };
        signal.addEventListener("abort", release, { once: true });
        return release;
    }, [src, signal]);

    return (
        <div style={{ position: "relative", height: "100%", width: "100%", overflow: "hidden", borderRadius: 16, background: "#000" }}>
            <div ref={mountRef} data-canvas-no-zoom onMouseDown={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()} style={{ position: "absolute", inset: 0 }} />
            {status !== "ready" ? (
                <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", pointerEvents: "none", color: ctx.theme.node.placeholder, fontSize: 13, background: status === "error" ? "rgba(0,0,0,0.6)" : `linear-gradient(135deg, ${ctx.theme.node.fill}, #000)` }}>
                    {status === "error" ? "Failed to load the panorama. Please use a 2:1 JPG/PNG panorama" : "Loading panorama…"}
                </div>
            ) : null}
        </div>
    );
}

// ---------------------------------------------------------------------------
// Empty state: provides an "Upload panorama" button; AI generation happens in the panel opened below after clicking the node.
// The whole block is non-clickable to avoid accidental activation; dragging the node works as usual.
// ---------------------------------------------------------------------------
function PanoramaEmpty({ ctx }: { ctx: CanvasNodeContext }) {
    const [failed, setFailed] = useState(false);
    const fileRef = useRef<HTMLInputElement>(null);

    // Local upload: store in the host image library; the node only records the image reference
    const onPick = useCallback(
        (file: File | undefined) => {
            if (!file) return;
            setFailed(false);
            void ctx.images.store(file, ctx.scope.signal).then((image) => ctx.updateMetadata({ content: image.url, storageKey: image.storageKey })).catch((error) => {
                if (ctx.scope.signal.aborted) return;
                console.error("[panorama] save image", error);
                setFailed(true);
            });
        },
        [ctx],
    );

    const t = ctx.theme;
    const baseBtn = {
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        cursor: "pointer",
        borderRadius: 999,
        padding: "9px 18px",
        fontSize: 13,
        fontWeight: 600,
        border: `1px solid ${t.node.stroke}`,
        background: t.node.fill,
        color: t.node.text,
    } as const;

    return (
        <div style={{ height: "100%", width: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 14, padding: 20, borderRadius: 16, boxSizing: "border-box", background: t.node.fill }}>
            {failed && <p role="alert">The panorama could not be saved. Please choose again.</p>}
            <Globe size={34} aria-hidden />
            <div data-canvas-no-zoom onMouseDown={(e) => e.stopPropagation()} style={{ display: "flex", gap: 10 }}>
                <input ref={fileRef} type="file" accept="image/*" style={{ display: "none" }} onChange={(e) => onPick(e.target.files?.[0])} />
                <button type="button" style={baseBtn} onClick={() => fileRef.current?.click()}>
                    <ImageIcon size={16} aria-hidden style={{ marginRight: 6, verticalAlign: "-3px" }} />Upload panorama
                </button>
            </div>
            <span style={{ fontSize: 12, color: t.node.placeholder, textAlign: "center" }}>Upload a 2:1 equirectangular panorama, or describe a scene in the panel below to generate one</span>
        </div>
    );
}

type PanoramaSource = { nodeId: string; storageKey?: string; url?: string };
type PanoramaRead = { source: PanoramaSource; signal: AbortSignal; preview?: string; original?: string; pending?: boolean };

function getPanoramaSource(ctx: CanvasNodeContext): PanoramaSource | null {
    const current = ctx.getNode(ctx.node.id);
    if (!current) return null;
    const node = current.metadata?.storageKey || current.metadata?.content ? current : ctx.getUpstream().find((item) => item.metadata?.storageKey || item.metadata?.content);
    return node ? { nodeId: node.id, storageKey: node.metadata?.storageKey, url: node.metadata?.content } : null;
}

function PanoramaContent({ ctx }: CanvasNodeContentProps) {
    useSyncExternalStore(ctx.subscribe, ctx.getSnapshot);
    const source = getPanoramaSource(ctx);
    const active = useRef<PanoramaRead | null>(null);
    const [view, setView] = useState<PanoramaRead | null>(null);
    const [loading, setLoading] = useState(false);
    const [failed, setFailed] = useState(false);
    useLayoutEffect(() => {
        setView(null);
        setLoading(false);
        setFailed(false);
        if (!source || ctx.scope.signal.aborted) return;
        const controller = new AbortController();
        const signal = AbortSignal.any([ctx.scope.signal, controller.signal]);
        const record: PanoramaRead = { source, signal };
        active.current = record;
        const unsubscribe = ctx.subscribe(() => {
            if (signal.aborted) return;
            try {
                const current = getPanoramaSource(ctx);
                if (!current || current.nodeId !== source.nodeId || current.storageKey !== source.storageKey || current.url !== source.url) controller.abort();
            } catch (error) { controller.abort(error); }
        });
        const release = () => {
            signal.removeEventListener("abort", release);
            unsubscribe();
            controller.abort();
            if (record.preview) { URL.revokeObjectURL(record.preview); record.preview = undefined; }
            if (record.original) { URL.revokeObjectURL(record.original); record.original = undefined; }
            if (active.current === record) { active.current = null; setView(null); setLoading(false); }
        };
        signal.addEventListener("abort", release, { once: true });
        setView(record);
        if (source.storageKey) void ctx.images.preview(source.storageKey, signal).then((blob) => {
            if (!blob || signal.aborted) return;
            record.preview = URL.createObjectURL(blob);
            setView({ ...record });
        }).catch((error) => { if (!signal.aborted) console.error("[panorama] image preview", error); });
        return release;
    }, [ctx.images, ctx.scope.signal, source?.nodeId, source?.storageKey, source?.url]);
    const open = async () => {
        const record = active.current;
        if (!record || record.signal.aborted || record.pending || record.original) return;
        record.pending = true;
        setLoading(true);
        setFailed(false);
        try {
            const blob = await ctx.images.read(record.source.storageKey, record.source.url, record.signal);
            record.signal.throwIfAborted();
            record.original = URL.createObjectURL(blob);
            setView({ ...record });
        } catch (error) {
            if (!record.signal.aborted) { console.error("[panorama] open image", error); setFailed(true); }
        } finally { record.pending = false; if (active.current === record) setLoading(false); }
    };
    // The original image is only loaded and panorama view entered in Interact state; Move state shows only the preview. Switch via "Interact" in the toolbar or by double-clicking the node.
    const interactive = Boolean(ctx.node.metadata?.interactive);
    useEffect(() => {
        if (interactive && view) void open();
    }, [interactive, view?.source.nodeId, view?.source.storageKey, view?.source.url]);
    if (ctx.node.metadata?.status === "loading") return <p role="status">Generating panorama…</p>;
    if (ctx.node.metadata?.status === "error") return <p>Panorama was not generated. Open the generation panel and try again.</p>;
    if (!source) return <PanoramaEmpty ctx={ctx} />;
    if (interactive && view?.original && !view.signal.aborted) return <PanoramaViewer src={view.original} ctx={ctx} signal={view.signal} />;
    const hint = failed ? "Unable to open the panorama right now. Please try again." : interactive || loading ? "Loading panorama…" : "Double-click the node to enter panorama view";
    return <div style={{ position: "relative", height: "100%", width: "100%", display: "grid", placeItems: "center", color: ctx.theme.node.text }}>
        {view?.preview && <img src={view.preview} onError={() => setView((current) => current && ({ ...current, preview: undefined }))} alt="Panorama preview" style={{ position: "absolute", width: "100%", height: "100%", objectFit: "cover", pointerEvents: "none" }} />}
        <div role={failed ? "alert" : "status"} style={{ position: "relative", display: "inline-flex", alignItems: "center", gap: 6, border: `1px solid ${ctx.theme.node.stroke}`, borderRadius: 999, padding: "6px 14px", fontSize: 12, background: ctx.theme.toolbar.panel, color: ctx.theme.node.text, pointerEvents: "none" }}><Move3d size={14} aria-hidden />{hint}</div>
    </div>;
}

export const viewer: CanvasNodeDefinition = {
    type: "panorama:viewer",
    title: "3D Panorama",
    icon: <Globe />,
    description: "360° panorama viewer",
    defaultSize: { width: 480, height: 240 },
    // Equirectangular panoramas are always 2:1; keep the ratio when resizing the node.
    keepAspectRatio: () => true,
    defaultMetadata: { mediaKind: "image" },
    minimapColor: "#0ea5e9",
    // Host automatically provides the Interact ⇄ Move toggle: default is Move (drag node); switch to Interact to rotate the panorama view
    interactionToggle: true,
    // Reuses the host's built-in generation panel (model selection/settings/prompt library are identical); results are written back to this node.
    // The prefix constrains the model to produce an equirectangular panorama usable as a spherical texture.
    useBuiltinPanel: { mode: "image", promptPrefix: PANORAMA_SYSTEM_PROMPT, writeBackToSelf: true, imageAspectRatio: "2:1" },
    // Double-click toggles between Move and Interact (enter panorama view), consistent with the toolbar toggle.
    onDoubleClick: (ctx) => {
        if (!getPanoramaSource(ctx)) return false;
        void ctx.updateMetadata({ interactive: !ctx.node.metadata?.interactive }).catch((error) => { if (!ctx.scope.signal.aborted) console.error("[panorama] toggle interactive", error); });
        return true;
    },
    Content: PanoramaContent,
};
