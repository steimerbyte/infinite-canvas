import { useEffect, useRef, useState } from "react";
import { ImageOff } from "lucide-react";
import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";
import { requireGallery, type GalleryItem } from "@workbench/services/gallery/runtime";

export type GalleryImageState =
    | { status: "idle" | "loading"; url: null; blob: null }
    | { status: "ready"; url: string; blob: Blob }
    | { status: "error"; url: null; blob: null };

/**
 * Lazily resolves a gallery asset through the active gallery adapter into an object URL and revokes it on cleanup.
 * Disabled instances stay idle so grid cards only touch storage/network once they become visible.
 */
export function useGalleryImage(item: GalleryItem | null, kind: "thumbnail" | "original", enabled = true): GalleryImageState {
    const [state, setState] = useState<GalleryImageState>({ status: "idle", url: null, blob: null });
    const storageKey = item?.storageKey ?? null;
    const itemRef = useRef(item);
    itemRef.current = item;

    useEffect(() => {
        if (!enabled || !storageKey) {
            setState({ status: "idle", url: null, blob: null });
            return;
        }
        const controller = new AbortController();
        let objectUrl: string | null = null;
        setState({ status: "loading", url: null, blob: null });
        let request: Promise<Blob>;
        try {
            const adapter = requireGallery();
            const current = itemRef.current;
            if (!current) return;
            request = kind === "original" ? adapter.readOriginal(current, controller.signal) : adapter.readThumbnail(current, controller.signal);
        } catch (error) {
            console.error("[gallery] image request", error);
            setState({ status: "error", url: null, blob: null });
            return;
        }
        request.then((blob) => {
            if (controller.signal.aborted) return;
            objectUrl = URL.createObjectURL(blob);
            setState({ status: "ready", url: objectUrl, blob });
        }).catch((error: unknown) => {
            if (controller.signal.aborted) return;
            if (typeof error === "object" && error !== null && "name" in error && error.name === "AbortError") return;
            setState({ status: "error", url: null, blob: null });
        });
        return () => {
            controller.abort();
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        };
    }, [storageKey, kind, enabled]);

    return state;
}

/** Flips to true once the observed element approaches the viewport; without IntersectionObserver it becomes visible immediately. */
export function useGalleryVisibility<T extends Element>() {
    const ref = useRef<T | null>(null);
    const [visible, setVisible] = useState(false);

    useEffect(() => {
        if (visible) return;
        const node = ref.current;
        if (!node) return;
        if (typeof IntersectionObserver === "undefined") {
            setVisible(true);
            return;
        }
        const observer = new IntersectionObserver((entries) => {
            if (!entries.some((entry) => entry.isIntersecting)) return;
            setVisible(true);
            observer.disconnect();
        }, { rootMargin: "320px 0px" });
        observer.observe(node);
        return () => observer.disconnect();
    }, [visible]);

    return [ref, visible] as const;
}

export function GalleryImagePlaceholder({ label = "Preview unavailable", className }: { label?: string; className?: string }) {
    return (
        <div className={cn("flex h-full w-full flex-col items-center justify-center gap-2 bg-well px-3 text-center text-muted-foreground", className)}>
            <ImageOff aria-hidden className="size-5" />
            <span className="fd-micro">{label}</span>
        </div>
    );
}
