/**
 * Wire codec shared by the host and the script realm.
 *
 * The realm runs in another process (Node) or another thread (browser worker), so every value that crosses the
 * boundary must survive structured cloning. This source is evaluated on both sides: the host reads it through
 * `new Function` (trusted first-party code, never script source), the realm receives it as part of its bootstrap.
 * Keep it free of template literals, imports and outer-scope references.
 *
 * Binary values never travel as Blob/File/FormData: they are encoded as `{ type, buffer: ArrayBuffer }`.
 */
export const CODEC_SOURCE = `
function __icIsPlain(value) {
    if (value === null || typeof value !== "object") return false;
    var proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
}

async function __icEncode(value) {
    if (typeof value === "function" || typeof value === "symbol") {
        throw new Error("SCRIPT_VALUE_NOT_SERIALIZABLE: functions and symbols cannot cross the script sandbox");
    }
    if (value === null || typeof value !== "object") return value;
    if (typeof Blob !== "undefined" && value instanceof Blob) {
        var binary = { __icBinary: true, type: value.type || "", buffer: await value.arrayBuffer() };
        if (typeof File !== "undefined" && value instanceof File) binary.name = value.name;
        return binary;
    }
    if (value instanceof ArrayBuffer) return { __icBinary: true, type: "application/octet-stream", buffer: value };
    if (ArrayBuffer.isView(value)) {
        return { __icBinary: true, type: "application/octet-stream", buffer: value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) };
    }
    if (typeof FormData !== "undefined" && value instanceof FormData) {
        var entries = [];
        for (var pair of value.entries()) entries.push([pair[0], await __icEncode(pair[1])]);
        return { __icForm: true, entries: entries };
    }
    if (Array.isArray(value)) {
        var items = [];
        for (var item of value) items.push(await __icEncode(item));
        return items;
    }
    if (__icIsPlain(value)) {
        var result = {};
        for (var key of Object.keys(value)) result[key] = await __icEncode(value[key]);
        return result;
    }
    try {
        return structuredClone(value);
    } catch (error) {
        throw new Error("SCRIPT_VALUE_NOT_SERIALIZABLE: " + (error && error.message ? error.message : String(error)));
    }
}

function __icDecode(value) {
    if (value === null || typeof value !== "object") return value;
    if (Array.isArray(value)) return value.map(__icDecode);
    if (value.__icBinary === true) {
        var type = typeof value.type === "string" ? value.type : "";
        if (typeof value.name === "string" && typeof File !== "undefined") return new File([value.buffer], value.name, { type: type });
        return new Blob([value.buffer], { type: type });
    }
    if (value.__icForm === true) {
        var form = new FormData();
        for (var pair of value.entries) {
            var item = __icDecode(pair[1]);
            if (typeof item === "string") form.append(pair[0], item);
            else form.append(pair[0], item, item && typeof item.name === "string" ? item.name : "file");
        }
        return form;
    }
    if (__icIsPlain(value)) {
        var result = {};
        for (var key of Object.keys(value)) result[key] = __icDecode(value[key]);
        return result;
    }
    return value;
}
`;

export type Codec = {
    encode: (value: unknown) => Promise<unknown>;
    decode: (value: unknown) => unknown;
};

let codec: Codec | undefined;

/** Both sides run the same codec source, so host and realm can never drift apart. */
export function getCodec(): Codec {
    if (!codec) codec = new Function(`${CODEC_SOURCE}\nreturn { encode: __icEncode, decode: __icDecode };`)() as Codec;
    return codec;
}
