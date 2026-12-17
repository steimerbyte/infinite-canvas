import { zipSync } from "fflate";
import { WORK_ARCHIVE_MAX_COMPRESSED_BYTES, WORK_ARCHIVE_MAX_ENTRIES, WORK_ARCHIVE_MAX_UNCOMPRESSED_BYTES } from "@infinite-canvas/shared/work-archive";
import { unzipWithLimits } from "@infinite-canvas/shared/zip";

type ZipFile = {
    name: string;
    data: BlobPart;
};

export async function createZip(files: ZipFile[]) {
    const results = await Promise.allSettled(
        files.map(async (file) => {
            const data = new Uint8Array(await new Blob([file.data]).arrayBuffer());
            return [file.name, data] as const;
        }),
    );
    const entries = results.map((result) => {
        if (result.status === "rejected") throw result.reason;
        return result.value;
    });
    return new Blob([zipSync(Object.fromEntries(entries), { level: 0 })], { type: "application/zip" });
}

export async function readZip(file: Blob) {
    if (file.size > WORK_ARCHIVE_MAX_COMPRESSED_BYTES) throw new Error("ZIP archive exceeds compressed size limit");
    const entries = unzipWithLimits(new Uint8Array(await file.arrayBuffer()), {
        maxCompressedBytes: WORK_ARCHIVE_MAX_COMPRESSED_BYTES,
        maxUncompressedBytes: WORK_ARCHIVE_MAX_UNCOMPRESSED_BYTES,
        maxEntries: WORK_ARCHIVE_MAX_ENTRIES,
    });
    const files = new Map<string, Blob>();
    for (const [name, data] of entries) files.set(name, new Blob([data]));
    return files;
}
