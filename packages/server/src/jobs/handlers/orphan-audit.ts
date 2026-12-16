import type { FsStorage } from "../../storage/fs-storage.js";
import type { JobHandler } from "../types.js";

export const ORPHAN_AUDIT_JOB_TYPE = "storage.orphan-audit";

/** Read-only orphan audit: reports unreferenced asset files without deleting anything. */
export function createOrphanAuditHandler(storage: FsStorage): JobHandler {
    return async ({ signal }) => {
        signal.throwIfAborted();
        const report = await storage.scanOrphans();
        signal.throwIfAborted();
        return report;
    };
}
