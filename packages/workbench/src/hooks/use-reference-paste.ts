import { useEffect, useRef } from "react";

/** Convert in-page pasted images into reference images so the browser does not paste them directly into the prompt input. */
export function useReferencePaste(addFiles: (files: File[]) => void, pasteImage: () => void) {
    // Callbacks change on every render; keep the latest in a ref so the paste listener is registered once.
    const handlers = useRef({ addFiles, pasteImage });
    handlers.current = { addFiles, pasteImage };
    useEffect(() => {
        const onPaste = (event: ClipboardEvent) => {
            const data = event.clipboardData;
            if (!data) return;
            const files = Array.from(data.files).filter((file) => file.type.startsWith("image/"));
            if (files.length) {
                event.preventDefault();
                handlers.current.addFiles(files);
                return;
            }
            // When a system screenshot only provides a bitmap, the paste event has no files; fall back to async clipboard reading.
            if (data.types.includes("text/plain") || data.types.includes("text/html")) return;
            event.preventDefault();
            handlers.current.pasteImage();
        };
        document.addEventListener("paste", onPaste);
        return () => document.removeEventListener("paste", onPaste);
    }, []);
}
