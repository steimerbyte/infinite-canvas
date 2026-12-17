import { Unzip, UnzipInflate, unzipSync } from "fflate";

export type ZipLimits = {
    maxCompressedBytes: number;
    maxUncompressedBytes: number;
    maxEntries: number;
};

// A deflate stream can expand at most ~1032x, so bounded input chunks bound the transient buffer before ondata runs.
const CHUNK_BYTES = 16 * 1024;

/** Reads the central directory first, then inflates entries with a hard limit on actual output bytes. */
export function unzipWithLimits(bytes: Uint8Array, limits: ZipLimits): Map<string, Uint8Array<ArrayBuffer>> {
    if (bytes.byteLength < 22) throw new Error("Invalid ZIP archive");
    if (bytes.byteLength > limits.maxCompressedBytes) throw new Error("ZIP archive exceeds compressed size limit");
    const central = new Map<string, { size: number; originalSize: number }>();
    let declaredBytes = 0;
    unzipSync(bytes, { filter: (file) => {
        if (central.has(file.name) || central.size >= limits.maxEntries) throw new Error("ZIP archive exceeds entry limit");
        declaredBytes += file.originalSize;
        if (declaredBytes > limits.maxUncompressedBytes) throw new Error("ZIP archive exceeds uncompressed size limit");
        central.set(file.name, { size: file.size, originalSize: file.originalSize });
        return false;
    } });
    if (!central.size) return new Map();
    const entries = new Map<string, Uint8Array<ArrayBuffer>>();
    const seen = new Set<string>();
    let totalBytes = 0;
    const unzip = new Unzip();
    unzip.register(UnzipInflate);
    unzip.onfile = (file) => {
        const meta = central.get(file.name);
        if (!meta || seen.has(file.name) || (file.size !== undefined && file.size !== meta.size) || (file.originalSize !== undefined && file.originalSize !== meta.originalSize)) throw new Error("Invalid ZIP archive");
        seen.add(file.name);
        let entryBytes = 0;
        const chunks: Uint8Array<ArrayBuffer>[] = [];
        file.ondata = (err, data, final) => {
            if (err) throw err;
            if (data.length) {
                entryBytes += data.length;
                totalBytes += data.length;
                if (entryBytes > meta.originalSize || totalBytes > limits.maxUncompressedBytes) throw new Error("ZIP archive exceeds uncompressed size limit");
                chunks.push(data);
            }
            if (final) {
                if (entryBytes !== meta.originalSize) throw new Error("Invalid ZIP archive");
                const out = new Uint8Array(entryBytes);
                let offset = 0;
                for (const chunk of chunks) {
                    out.set(chunk, offset);
                    offset += chunk.byteLength;
                }
                entries.set(file.name, out);
            }
        };
        file.start();
    };
    for (let offset = 0; offset < bytes.byteLength; offset += CHUNK_BYTES) {
        const end = Math.min(offset + CHUNK_BYTES, bytes.byteLength);
        unzip.push(bytes.subarray(offset, end), end === bytes.byteLength);
    }
    if (seen.size !== central.size || entries.size !== central.size) throw new Error("Invalid ZIP archive");
    return entries;
}
