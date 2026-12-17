#!/usr/bin/env node
import { lookup } from "node:dns/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { isIP } from "node:net";
import { hostname as osHostname } from "node:os";
import { Readable } from "node:stream";

const pkg = createRequire(import.meta.url)("./package.json");

const CORS_METHODS = "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS, PROPFIND, PROPPATCH, MKCOL, COPY, MOVE, LOCK, UNLOCK";

/** Headers that describe the hop to this proxy rather than the upstream request. */
const SKIP_REQUEST_HEADERS = new Set(["host", "connection", "content-length", "accept-encoding", "cookie", "cookie2", "sec-fetch-dest", "sec-fetch-mode", "sec-fetch-site"]);
/** Sync requests must not carry browser origin or local workspace credentials. */
const SCOPED_SKIP_REQUEST_HEADERS = new Set(["origin", "referer", "proxy-authorization", "x-canvas-token", "x-canvas-client-id", "x-canvas-project-id", "x-canvas-sync-proxy"]);
/** fetch() already decoded and re-framed the body, so the upstream framing headers no longer apply. */
const SKIP_RESPONSE_HEADERS = new Set(["content-encoding", "content-length", "transfer-encoding", "connection", "keep-alive"]);
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const BLOCKED_HOSTNAMES = new Set(["localhost", "localhost.localdomain"]);

function readArgs(args, name) {
    const values = [];
    for (let index = 0; index < args.length; index += 1) {
        if (args[index] === `--${name}` && args[index + 1]) values.push(args[index + 1]);
        else if (args[index]?.startsWith(`--${name}=`)) values.push(args[index].slice(name.length + 3));
    }
    return values;
}

function readArg(args, name, fallback) {
    const values = readArgs(args, name);
    return values.length ? values[values.length - 1] : fallback;
}

function normalizeOrigin(value) {
    if (!value) return "";
    try {
        const url = new URL(value);
        return url.protocol === "http:" || url.protocol === "https:" ? url.origin : "";
    } catch {
        return "";
    }
}

function parseOrigins(values) {
    const origins = [];
    for (const value of values) {
        for (const part of String(value).split(",")) {
            const origin = normalizeOrigin(part.trim());
            if (origin && !origins.includes(origin)) origins.push(origin);
        }
    }
    return origins;
}

function hostWithoutBrackets(hostname) {
    return hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
}

function isBlockedIPv4(address) {
    const first = Number(address.split(".")[0]);
    return first === 127 || first === 0;
}

function isLoopbackAddress(address) {
    const value = address.toLowerCase();
    if (value === "::1" || value === "::") return true;
    if (isIP(value) === 4) return isBlockedIPv4(value);
    const mapped = value.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    return Boolean(mapped) && (parseInt(mapped[1], 16) >> 8 === 127 || parseInt(mapped[1], 16) >> 8 === 0);
}

function isBlockedHostname(hostname) {
    const host = hostWithoutBrackets(hostname);
    if (!host || BLOCKED_HOSTNAMES.has(host) || host.endsWith(".localhost")) return true;
    const local = osHostname().toLowerCase();
    if (local && (host === local || host === `${local}.local`)) return true;
    return Boolean(isIP(host)) && isLoopbackAddress(host);
}

function isLoopbackBindHost(host) {
    const value = hostWithoutBrackets(host);
    if (value === "localhost") return true;
    const family = isIP(value);
    return family === 4 ? value.startsWith("127.") : family === 6 && value === "::1";
}

function blockedTargetError() {
    const error = new Error("Target address is not allowed.");
    error.statusCode = 403;
    return error;
}

async function assertAllowedTarget(target) {
    const url = new URL(target);
    if ((url.protocol !== "http:" && url.protocol !== "https:") || !url.hostname || isBlockedHostname(url.hostname)) throw blockedTargetError();
    let addresses;
    try {
        addresses = await lookup(hostWithoutBrackets(url.hostname), { all: true, verbatim: true });
    } catch {
        // Let fetch report the lookup failure instead of masking it as a blocked target.
        return;
    }
    if (addresses.some(({ address }) => isLoopbackAddress(address))) throw blockedTargetError();
}

function readBody(req) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        req.on("data", (chunk) => chunks.push(chunk));
        req.on("end", () => resolve(Buffer.concat(chunks)));
        req.on("error", reject);
    });
}

function readTarget(url, scoped) {
    const raw = url.slice(1);
    if (scoped) {
        try {
            const target = decodeURIComponent(url.slice("/_sync/".length));
            return /^https?:\/\/[^/]/i.test(target) ? target : "";
        } catch { return ""; }
    }
    // decodeURI undoes the escaping browsers apply to the path while keeping intentional encodeURIComponent escapes.
    let target = raw;
    try {
        target = decodeURI(raw);
    } catch {
        // Malformed escape sequence: forward the raw form instead of failing.
    }
    // Some clients collapse the "//" in the embedded target URL, so restore it before parsing.
    target = target.replace(/^(https?:)\/*/i, "$1//");
    return /^https?:\/\/[^/]/i.test(target) ? target : "";
}

function requestHeaders(req, scoped, stripSensitive) {
    const headers = {};
    for (const [key, value] of Object.entries(req.headers)) {
        if (SKIP_REQUEST_HEADERS.has(key) || value === undefined) continue;
        if (scoped && SCOPED_SKIP_REQUEST_HEADERS.has(key)) continue;
        if (stripSensitive && (key === "authorization" || key === "proxy-authorization")) continue;
        headers[key] = Array.isArray(value) ? value.join(", ") : value;
    }
    return headers;
}

function responseHeaders(upstream, scoped, cors) {
    const headers = {};
    upstream.headers.forEach((value, key) => {
        if (SKIP_RESPONSE_HEADERS.has(key) || key.startsWith("access-control-") || key === "x-canvas-sync-proxy") return;
        if (scoped && (key === "set-cookie" || key === "set-cookie2")) return;
        headers[key] = value;
    });
    if (cors) {
        const upstreamVary = headers.vary;
        Object.assign(headers, cors);
        if (upstreamVary && !/\borigin\b/i.test(upstreamVary)) headers.vary = `${upstreamVary}, Origin`;
    }
    return headers;
}

function sendJson(res, status, payload, cors) {
    res.writeHead(status, { ...(cors || {}), "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(payload));
}

function logForward(method, target, outcome, startedAt) {
    console.log(`${new Date().toLocaleTimeString()} ${method} ${target} -> ${outcome} ${((Date.now() - startedAt) / 1000).toFixed(1)}s`);
}

async function forward(req, res, target, scoped, cors) {
    const controller = new AbortController();
    if (scoped) {
        req.once("aborted", () => controller.abort());
        res.once("close", () => { if (!res.writableEnded) controller.abort(); });
    }
    await assertAllowedTarget(target);
    let method = req.method;
    let body = method === "GET" || method === "HEAD" ? undefined : await readBody(req);
    let headers = requestHeaders(req, scoped, false);
    let currentTarget = target;
    for (let redirects = 0; ; redirects += 1) {
        if (redirects > 0) await assertAllowedTarget(currentTarget);
        const upstream = await fetch(currentTarget, { method, headers, body, redirect: scoped ? "error" : "manual", signal: controller.signal });
        if (!scoped && REDIRECT_STATUSES.has(upstream.status) && upstream.headers.has("location")) {
            if (redirects >= 10) {
                await upstream.body?.cancel().catch(() => {});
                throw new Error("Too many redirects");
            }
            const nextTarget = new URL(upstream.headers.get("location"), currentTarget);
            await upstream.body?.cancel().catch(() => {});
            if (nextTarget.origin !== new URL(currentTarget).origin) headers = requestHeaders(req, scoped, true);
            if (upstream.status === 303 || ((upstream.status === 301 || upstream.status === 302) && method !== "GET" && method !== "HEAD")) {
                method = "GET";
                body = undefined;
                delete headers["content-type"];
                delete headers["content-length"];
            }
            currentTarget = nextTarget.href;
            continue;
        }
        // Logged as soon as the status line arrives, so a long SSE stream still shows up immediately.
        res.writeHead(upstream.status, responseHeaders(upstream, scoped, cors));
        if (!upstream.body) {
            res.end();
            return upstream.status;
        }
        // Streamed so that SSE responses (text generation) reach the browser chunk by chunk.
        const stream = Readable.fromWeb(upstream.body);
        stream.once("error", () => res.destroy());
        res.on("close", () => stream.destroy());
        stream.pipe(res);
        return upstream.status;
    }
}

export function createProxyServer({ allowedOrigins = [] } = {}) {
    const origins = new Set(allowedOrigins);
    return createServer((req, res) => {
        const scoped = req.url?.startsWith("/_sync/");
        if (scoped) res.setHeader("x-canvas-sync-proxy", "1");
        const rawOrigin = req.headers.origin;
        const origin = normalizeOrigin(rawOrigin);
        const allowed = Boolean(origin) && origins.has(origin);
        if (rawOrigin !== undefined && !allowed) {
            sendJson(res, 403, { error: "Origin not allowed." });
            return;
        }
        const cors = allowed ? {
            "access-control-allow-origin": origin,
            "access-control-allow-methods": CORS_METHODS,
            "access-control-expose-headers": "x-canvas-sync-proxy",
            "access-control-max-age": "86400",
            vary: "Origin",
        } : null;
        if (req.method === "OPTIONS" && (!scoped || req.headers["access-control-request-method"])) {
            if (!allowed) {
                sendJson(res, 403, { error: "Origin not allowed." });
                return;
            }
            const requested = req.headers["access-control-request-headers"];
            const headers = { ...cors };
            if (requested) {
                headers["access-control-allow-headers"] = requested;
                headers.vary = "Origin, Access-Control-Request-Headers";
            }
            res.writeHead(204, headers);
            res.end();
            return;
        }
        const target = readTarget(req.url || "/", scoped);
        if (!target) {
            if (scoped) return sendJson(res, 400, { error: "Invalid sync address." }, cors);
            sendJson(res, 200, { app: "infinite-canvas", proxy: pkg.name, version: pkg.version, usage: "/<full-target-url>" }, cors);
            return;
        }
        const startedAt = Date.now();
        const method = req.method || "GET";
        forward(req, res, target, scoped, cors)
            .then((status) => logForward(method, target, status, startedAt))
            .catch((error) => {
                const reason = error instanceof Error ? error.message : String(error);
                logForward(method, target, `failed (${reason})`, startedAt);
                if (res.headersSent) {
                    res.destroy();
                    return;
                }
                const status = Number(error?.statusCode) || 502;
                sendJson(res, status, { error: status === 403 ? reason : scoped ? "Sync request did not complete; check the connection and try again." : reason }, cors);
            });
    });
}

const args = process.argv.slice(2);
if (args.includes("--help") || args.includes("-h")) {
    console.log(`${pkg.name} v${pkg.version}\n\nUsage: npx ${pkg.name}@latest [--port 23210] [--host 127.0.0.1] [--allow-origin <origin>]...\n\nForwards http://<host>:<port>/<full-target-url> to <full-target-url>. Cross-origin browser requests are only allowed from explicitly configured origins (--allow-origin, repeatable or comma-separated, or ALLOWED_ORIGINS). Loopback targets are rejected.`);
    process.exit(0);
}

const port = Number(readArg(args, "port", process.env.PORT || 23210));
const host = readArg(args, "host", process.env.HOST || "127.0.0.1");
const allowedOrigins = parseOrigins([...(process.env.ALLOWED_ORIGINS ? [process.env.ALLOWED_ORIGINS] : []), ...readArgs(args, "allow-origin")]);
const server = createProxyServer({ allowedOrigins });
server.listen(port, host, () => {
    const address = `http://${host}:${server.address().port}`;
    console.log(`${pkg.name} v${pkg.version} listening on ${address}`);
    if (allowedOrigins.length) console.log(`Allowed origins: ${allowedOrigins.join(", ")}`);
    else console.log("No allowed origins configured; browser cross-origin requests will be rejected. Start with --allow-origin <origin> or set ALLOWED_ORIGINS.");
    if (!isLoopbackBindHost(host)) console.warn(`Warning: ${host} is not a loopback address; this unauthenticated forwarding proxy is reachable from the network.`);
    console.log(`Fill this address into Infinite Canvas → Settings → Local Proxy: ${address}`);
});
