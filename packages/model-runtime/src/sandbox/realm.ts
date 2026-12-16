import { CODEC_SOURCE } from "./codec.js";

/**
 * Node realm prelude: capture the IPC channel, then the shared body removes the `process` global, so the script
 * can neither reach the parent nor spawn anything. Node 22 has no network permission flag, so the realm can still
 * open unauthenticated connections; it holds no key, no filesystem access and no host memory.
 */
const NODE_PRELUDE = `
var __icSend = process.send.bind(process);
var __icOn = process.on.bind(process);
var __icExit = process.exit.bind(process);
__icOn("message", function (message) { __icHandle(message); });
__icOn("uncaughtException", function (error) { __icFatal(error); });
__icOn("unhandledRejection", function (error) { __icFatal(error); });
__icOn("disconnect", function () { __icExit(); });
`;

/**
 * Browser realm prelude: the worker talks to the page over postMessage; the shared body removes every network and
 * storage global before the script source is evaluated.
 */
const BROWSER_PRELUDE = `
var __icSend = function (message) { self.postMessage(message); };
var __icOn = function (handler) { self.onmessage = function (event) { handler(event.data); }; };
__icOn(function (message) { __icHandle(message); });
self.addEventListener("error", function (event) { __icFatal(event.error || event.message); });
self.addEventListener("unhandledrejection", function (event) { __icFatal(event.reason); });
`;

/**
 * Realm bootstrap shared by both transports. Everything the script can reach lives on `globalThis`, so the realm
 * removes the dangerous globals and keeps its own references in module scope. Host capabilities are reached over
 * RPC only; `poll`, `sleep` and the abort signal stay inside the realm.
 */
const REALM_BODY = `
var __icPending = new Map();
var __icNextId = 1;
var __icController = new AbortController();
var __icSettled = false;
var __icBaseUrl = "";

function __icAbortError() {
    return new DOMException("Aborted", "AbortError");
}

function __icPost(message) {
    try { __icSend(message); } catch (error) { /* the host already tore the realm down */ }
}

function __icErrorPayload(error) {
    var payload = { name: "Error", message: "" };
    if (error && typeof error === "object") {
        payload.name = String(error.name || "Error");
        payload.message = String(error.message !== undefined ? error.message : error);
        if (typeof error.code === "string") payload.code = error.code;
        if (typeof error.detail === "string") payload.detail = error.detail;
        if (typeof error.__icToken === "string") payload.token = error.__icToken;
    } else {
        payload.message = String(error);
    }
    return payload;
}

function __icReviveError(payload) {
    var error = new Error(payload && payload.message ? payload.message : "Script request failed");
    if (!payload) return error;
    if (typeof payload.name === "string") error.name = payload.name;
    if (typeof payload.code === "string") error.code = payload.code;
    if (typeof payload.detail === "string") error.detail = payload.detail;
    if (typeof payload.token === "string") Object.defineProperty(error, "__icToken", { value: payload.token, enumerable: false });
    if (payload.response) error.response = __icDecode(payload.response);
    return error;
}

function __icFatal(error) {
    // The host tears the realm down as soon as it settles; exiting here could drop the failure message.
    __icFinish("fail", { error: __icErrorPayload(error) });
}

function __icCall(name, args, onEvent) {
    return new Promise(function (resolve, reject) {
        var id = __icNextId++;
        __icPending.set(id, { resolve: resolve, reject: reject, onEvent: onEvent });
        Promise.all(args.map(__icEncode)).then(function (values) {
            __icPost({ t: "call", id: id, name: name, args: values });
        }, function (error) {
            __icPending.delete(id);
            reject(error);
        });
    });
}

function __icHandle(message) {
    if (!message || typeof message !== "object") return;
    if (message.t === "start") { __icStart(message); return; }
    if (message.t === "push" && message.kind === "abort") { __icController.abort(); return; }
    if (typeof message.id !== "number") return;
    var pending = __icPending.get(message.id);
    if (!pending) return;
    if (message.t === "result") {
        __icPending.delete(message.id);
        pending.resolve(__icDecode(message.value));
        return;
    }
    if (message.t === "error") {
        __icPending.delete(message.id);
        pending.reject(__icReviveError(message.error));
        return;
    }
    if (message.t === "stream" && pending.onEvent) {
        try {
            pending.onEvent(message.event);
        } catch (error) {
            __icPending.delete(message.id);
            pending.reject(error);
            __icPost({ t: "cancel", id: message.id });
        }
    }
}

function __icBuildUrl(path) {
    if (/^https?:/i.test(path)) return path;
    var base = __icBaseUrl.replace(/\\/+$/, "");
    var prefix = base.toLowerCase().endsWith("/v1") ? base : base + "/v1";
    return prefix + (path.startsWith("/") ? path : "/" + path);
}

function __icSleep(ms) {
    return new Promise(function (resolve, reject) {
        var signal = __icController.signal;
        if (signal.aborted) { reject(__icAbortError()); return; }
        var timer = setTimeout(function () { signal.removeEventListener("abort", onAbort); resolve(); }, ms);
        function onAbort() { clearTimeout(timer); reject(__icAbortError()); }
        signal.addEventListener("abort", onAbort, { once: true });
    });
}

async function __icPoll(request, extract, options) {
    var intervalMs = (options && options.intervalMs) || 2500;
    var timeoutMs = (options && options.timeoutMs) || 300000;
    var deadline = performance.now() + timeoutMs;
    for (;;) {
        if (__icController.signal.aborted) throw __icAbortError();
        var result = extract(await request());
        if (result !== null && result !== undefined && result !== false) return result;
        if (performance.now() >= deadline) throw new Error("Plugin polling timed out; check the call script or try again later");
        await __icSleep(intervalMs);
    }
}

function __icUtils(flags) {
    return {
        http: {
            url: __icBuildUrl,
            post: function (path, body, options) { return __icCall("http.post", [path, body, options]); },
            get: function (path, options) { return __icCall("http.get", [path, options]); }
        },
        request: function (requestConfig) { return __icCall("request", [requestConfig]); },
        stream: function (streamOptions, onEvent) { return __icCall("stream", [streamOptions], onEvent); },
        onDelta: flags.onDelta ? function (text) { __icPost({ t: "notify", name: "onDelta", args: [text] }); } : undefined,
        runTextAgent: flags.runTextAgent ? function (protocol, settings) { return __icCall("runTextAgent", [protocol, settings]); } : undefined,
        poll: __icPoll,
        sleep: __icSleep,
        toBlob: function (source) { return __icCall("toBlob", [source]); },
        toDataUrl: function (source) { return __icCall("toDataUrl", [source]); },
        toPublicUrl: function (source) { return __icCall("toPublicUrl", [source]); },
        markdownImages: function (source) { return __icCall("markdownImages", [source]); },
        markdownLinks: function (source) { return __icCall("markdownLinks", [source]); }
    };
}

async function __icStart(message) {
    try {
        var params = __icDecode(message.params);
        __icBaseUrl = typeof params.baseUrl === "string" ? params.baseUrl : "";
        var main = new Function('"use strict";\\n' + message.script + '\\nreturn typeof main === "function" ? main : undefined;')();
        if (typeof main !== "function") throw new Error("SCRIPT_ENTRY_REQUIRED");
        var result = await main(Object.assign({}, params, { signal: __icController.signal, utils: __icUtils(message.flags || {}) }));
        // Encoding happens before the run is marked settled, so an unserializable result still reports a failure.
        __icFinish("done", { value: await __icEncode(result) });
    } catch (error) {
        __icFinish("fail", { error: __icErrorPayload(error) });
    }
}

function __icFinish(type, payload) {
    if (__icSettled) return;
    __icSettled = true;
    __icPost(Object.assign({ t: type }, payload));
}

var __icRemoved = ["fetch", "XMLHttpRequest", "WebSocket", "EventSource", "importScripts", "Worker", "SharedWorker", "indexedDB", "caches"];
if (typeof process !== "undefined") __icRemoved.push("process");
__icRemoved.forEach(function (name) {
    try { Object.defineProperty(globalThis, name, { value: undefined, writable: true, configurable: true }); }
    catch (error) { /* an engine that refuses the removal keeps the global; the realm still holds no credentials */ }
});

var __icConsole = {};
["log", "info", "warn", "error", "debug"].forEach(function (level) {
    __icConsole[level] = function () {
        var args = Array.prototype.slice.call(arguments);
        try { __icPost({ t: "log", level: level, args: args }); }
        catch (error) { try { __icPost({ t: "log", level: level, args: args.map(String) }); } catch (ignored) { /* drop */ } }
    };
});
globalThis.console = __icConsole;
`;

/** Bootstrap evaluated with `node --experimental-permission --input-type=module -e`. */
export const NODE_REALM_SOURCE = `${NODE_PRELUDE}${CODEC_SOURCE}${REALM_BODY}`;

/** Bootstrap loaded into a Blob-URL Web Worker. */
export const BROWSER_REALM_SOURCE = `${BROWSER_PRELUDE}${CODEC_SOURCE}${REALM_BODY}`;
