import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import type { ScopeBinding } from "@infinite-canvas/plugin-sdk/runtime";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { ArchivePublishError, importProjectArchive } from "@workbench/lib/canvas/work-archive";

export const CANVAS_IMPORT_ACCEPT = "application/zip,.zip";

export function isCanvasZipFile(file: File) {
    const type = file.type.toLowerCase();
    return file.name.toLowerCase().endsWith(".zip") || type === "application/zip" || type === "application/x-zip-compressed";
}

export function hasDraggedFiles(dataTransfer: DataTransfer | null) {
    return Boolean(dataTransfer && Array.from(dataTransfer.types).includes("Files"));
}

export function useCanvasImport(scope: ScopeBinding | null) {
    const inputRef = useRef<HTMLInputElement>(null);
    const busy = useRef(false);
    const [importing, setImporting] = useState(false);

    const openImportPicker = useCallback(() => {
        if (busy.current) return;
        inputRef.current?.click();
    }, []);

    const importCanvas = useCallback(async (file?: File | null) => {
        if (inputRef.current) inputRef.current.value = "";
        if (!file || busy.current || !scope || scope.signal.aborted) return false;
        if (!isCanvasZipFile(file)) {
            toast.error("Import failed. Please select a .zip canvas package.", workbenchMessageOptions.error);
            return false;
        }
        busy.current = true;
        setImporting(true);
        try {
            const ids = await importProjectArchive(file, scope.signal);
            if (!scope.signal.aborted) toast.success(`Imported ${ids.length} canvas${ids.length === 1 ? "" : "es"}`, workbenchMessageOptions.success);
            return !scope.signal.aborted;
        } catch (error) {
            console.error("[canvas] import", error);
            if (!scope.signal.aborted) toast.error(error instanceof ArchivePublishError ? error.message : "Import failed. Please select a canvas package containing complete files.", workbenchMessageOptions.error);
            return false;
        } finally {
            busy.current = false;
            setImporting(false);
        }
    }, [scope]);

    return { inputRef, importing, importCanvas, openImportPicker };
}
