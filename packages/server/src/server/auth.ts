import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { BlockList, isIP } from "node:net";
import type { Request, RequestHandler, Response } from "express";
import { hash as argon2Hash, verify as argon2Verify } from "@node-rs/argon2";
import { LOCAL_HOSTNAMES, isSameOriginRequest, type ServerConfig } from "../config.js";

export type AuthOptions = {
    passwordHash?: string;
    trustedProxies?: string[];
    idleTimeoutMs?: number;
    absoluteTimeoutMs?: number;
    maxFailures?: number;
    maxConcurrentVerifications?: number;
    failureWindowMs?: number;
    loopbackBypass?: boolean;
    revalidationIntervalMs?: number;
    now?: () => number;
};

export type UpgradeAuthState = { kind: "session"; key: string } | { kind: "loopback" };

const SESSION_COOKIE = "__Host-ic_session";
const CSRF_COOKIE = "__Host-ic_csrf";
const SESSION_MAP_CAP = 100;
const FAILURE_MAP_CAP = 1024;
const DEFAULT_IDLE_TIMEOUT_MS = 30 * 60_000;
const DEFAULT_ABSOLUTE_TIMEOUT_MS = 12 * 60 * 60_000;
const DEFAULT_MAX_FAILURES = 5;
const DEFAULT_MAX_CONCURRENT_VERIFICATIONS = 2;
const DEFAULT_FAILURE_WINDOW_MS = 15 * 60_000;
const DEFAULT_REVALIDATION_INTERVAL_MS = 15_000;
const MAX_NEXT_LENGTH = 2048;
const PASSWORD_MIN_BYTES = 1;
const PASSWORD_MAX_BYTES = 1024;
const LOGIN_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
const NOT_CONFIGURED_HINT = "Login is not configured. Set INFINITE_CANVAS_AUTH_PASSWORD_HASH or run the auth set-password command.";
const LOCAL_HOST_SET = new Set(LOCAL_HOSTNAMES.map((host) => host.toLowerCase()));

const PASSWORD_HASH_PATTERN = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+={0,2})\$([A-Za-z0-9+/]+={0,2})$/;
const ARGON2_MEMORY_COST = 19456;
const ARGON2_TIME_COST = 2;
const ARGON2_PARALLELISM = 1;

const LOOPBACK_BLOCK_LIST = new BlockList();
LOOPBACK_BLOCK_LIST.addSubnet("127.0.0.0", 8, "ipv4");
LOOPBACK_BLOCK_LIST.addAddress("::1", "ipv6");

function normalizeIp(address: string): string | null {
    const trimmed = address.trim();
    if (!trimmed) return null;
    const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(trimmed);
    if (mappedHex) {
        const high = Number.parseInt(mappedHex[1], 16);
        const low = Number.parseInt(mappedHex[2], 16);
        return `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`;
    }
    const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(trimmed);
    const candidate = mapped ? mapped[1] : trimmed;
    const family = isIP(candidate);
    if (family === 4) return candidate;
    if (family === 6) return candidate.toLowerCase();
    return null;
}

function isValidPasswordHash(hash: string): boolean {
    const match = PASSWORD_HASH_PATTERN.exec(hash);
    if (!match) return false;
    const memoryCost = Number(match[1]);
    const timeCost = Number(match[2]);
    const parallelism = Number(match[3]);
    if (!Number.isSafeInteger(memoryCost) || memoryCost < ARGON2_MEMORY_COST) return false;
    if (!Number.isSafeInteger(timeCost) || timeCost < ARGON2_TIME_COST) return false;
    if (!Number.isSafeInteger(parallelism) || parallelism < ARGON2_PARALLELISM) return false;
    return true;
}

/** Hashes a password with Argon2id using the configured baseline parameters. */
export async function hashPassword(password: string): Promise<string> {
    // Argon2id is the default algorithm of @node-rs/argon2; passing the algorithm enum is avoided because it is a const enum in its typings.
    return argon2Hash(password, { memoryCost: ARGON2_MEMORY_COST, timeCost: ARGON2_TIME_COST, parallelism: ARGON2_PARALLELISM });
}

/** Verifies a password against a validated Argon2id PHC hash. */
export async function verifyPassword(password: string, hash: string): Promise<boolean> {
    if (!isValidPasswordHash(hash)) return false;
    try {
        return await argon2Verify(hash, password);
    } catch {
        return false;
    }
}

/** Returns true for IPv4 loopback (127.0.0.0/8) and IPv6 ::1, including IPv4-mapped IPv6 addresses. */
export function isLoopbackAddress(address: string | undefined): boolean {
    if (!address) return false;
    const normalized = normalizeIp(address);
    if (!normalized) return false;
    return LOOPBACK_BLOCK_LIST.check(normalized, isIP(normalized) === 4 ? "ipv4" : "ipv6");
}

type TrustedProxyMatcher = {
    isEmpty: boolean;
    isTrusted: (address: string) => boolean;
};

function compileTrustedProxies(entries: readonly string[]): TrustedProxyMatcher {
    const blockList = new BlockList();
    for (const raw of entries) {
        if (typeof raw !== "string") throw new Error("INVALID_TRUSTED_PROXIES");
        const entry = raw.trim();
        if (!entry) throw new Error("INVALID_TRUSTED_PROXIES");
        const slash = entry.indexOf("/");
        if (slash !== -1 && entry.indexOf("/", slash + 1) !== -1) throw new Error("INVALID_TRUSTED_PROXIES");
        const addressPart = slash === -1 ? entry : entry.slice(0, slash);
        const prefixPart = slash === -1 ? undefined : entry.slice(slash + 1);
        const normalized = normalizeIp(addressPart);
        if (!normalized) throw new Error("INVALID_TRUSTED_PROXIES");
        const family = isIP(normalized);
        const type = family === 4 ? "ipv4" : "ipv6";
        if (prefixPart === undefined) {
            blockList.addAddress(normalized, type);
        } else {
            if (!/^\d+$/.test(prefixPart)) throw new Error("INVALID_TRUSTED_PROXIES");
            const prefix = Number(prefixPart);
            const maxPrefix = family === 4 ? 32 : 128;
            if (!Number.isSafeInteger(prefix) || prefix < 0 || prefix > maxPrefix) throw new Error("INVALID_TRUSTED_PROXIES");
            blockList.addSubnet(normalized, prefix, type);
        }
    }
    const isEmpty = entries.length === 0;
    return {
        isEmpty,
        isTrusted(address: string): boolean {
            if (isEmpty) return false;
            const normalized = normalizeIp(address);
            if (!normalized) return false;
            return blockList.check(normalized, isIP(normalized) === 4 ? "ipv4" : "ipv6");
        },
    };
}

function isTrustedProxyMatcher(value: readonly string[] | TrustedProxyMatcher): value is TrustedProxyMatcher {
    return !Array.isArray(value);
}

/** Resolves the client address used for rate limiting, skipping trusted proxies from right to left. */
export function resolveClientAddress(
    remoteAddress: string | undefined,
    xForwardedFor: string | string[] | undefined,
    trustedProxies: readonly string[] | TrustedProxyMatcher = [],
): string {
    const peer = normalizeIp(remoteAddress ?? "");
    if (!peer) return remoteAddress ?? "";
    const matcher = isTrustedProxyMatcher(trustedProxies) ? trustedProxies : compileTrustedProxies(trustedProxies);
    if (matcher.isEmpty || !matcher.isTrusted(peer)) return peer;
    const header = Array.isArray(xForwardedFor) ? xForwardedFor.join(",") : xForwardedFor;
    if (!header) return peer;
    const addresses: string[] = [];
    for (const part of header.split(",")) {
        const trimmed = part.trim();
        if (!trimmed) return peer;
        const normalized = normalizeIp(trimmed);
        if (!normalized) return peer;
        addresses.push(normalized);
    }
    for (let index = addresses.length - 1; index >= 0; index -= 1) {
        if (!matcher.isTrusted(addresses[index])) return addresses[index];
    }
    return addresses[0] ?? peer;
}

/** Builds AuthOptions from persisted config and environment overrides. */
export function authOptionsFromConfig(config: Pick<ServerConfig, "auth" | "trustedProxies">, env: NodeJS.ProcessEnv = process.env): AuthOptions {
    const configuredHash = env.INFINITE_CANVAS_AUTH_PASSWORD_HASH !== undefined ? env.INFINITE_CANVAS_AUTH_PASSWORD_HASH : config.auth?.passwordHash;
    const passwordHash = configuredHash?.trim() || undefined;
    const envProxies = env.INFINITE_CANVAS_TRUSTED_PROXIES?.trim();
    const trustedProxies = envProxies ? envProxies.split(",").map((entry) => entry.trim()).filter(Boolean) : (config.trustedProxies ?? []);
    const loopbackBypass = env.INFINITE_CANVAS_AUTH_LOOPBACK_BYPASS !== "false";
    return { ...(passwordHash ? { passwordHash } : {}), trustedProxies, loopbackBypass };
}

function sha256(value: string): Buffer {
    return createHash("sha256").update(value, "utf8").digest();
}

function sha256Hex(value: string): string {
    return createHash("sha256").update(value, "utf8").digest("hex");
}

function timingSafeEqualText(left: string, right: string): boolean {
    return timingSafeEqual(sha256(left), sha256(right));
}

function cookieValue(header: string | undefined, name: string): string | undefined {
    if (!header) return undefined;
    for (const part of header.split(";")) {
        const index = part.indexOf("=");
        if (index < 0) continue;
        if (part.slice(0, index).trim() !== name) continue;
        return part.slice(index + 1).trim();
    }
    return undefined;
}

function serializeCookie(name: string, value: string, maxAgeSeconds: number, httpOnly: boolean): string {
    const parts = [`${name}=${value}`];
    if (httpOnly) parts.push("HttpOnly");
    parts.push("Secure", "SameSite=Lax", "Path=/", `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`);
    return parts.join("; ");
}

function isLocalHostHeader(hostHeader: string | undefined): boolean {
    if (!hostHeader) return false;
    try {
        const url = new URL(`http://${hostHeader}`);
        if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) return false;
        return LOCAL_HOST_SET.has(url.hostname.toLowerCase());
    } catch {
        return false;
    }
}

/** Requires Origin (preferred) or Referer to prove a same-origin request. */
function isRequestSameOrigin(req: Pick<Request, "headers">): boolean {
    if (req.headers.origin === undefined && req.headers.referer === undefined) return false;
    return isSameOriginRequest(req.headers);
}

/** Checks browser origin context only when present (local CLI/MCP requests omit those headers). */
function isSameOriginIfProvided(req: Pick<Request, "headers">): boolean {
    return isSameOriginRequest(req.headers);
}

/** Restricts post-login redirects to local absolute paths. */
export function safeNext(value: unknown): string {
    if (typeof value !== "string") return "/";
    if (value.length > MAX_NEXT_LENGTH) return "/";
    if (!value.startsWith("/") || value.startsWith("//")) return "/";
    if (value.includes("\\") || /[\u0000-\u001f\u007f]/.test(value)) return "/";
    return value;
}

function escapeHtml(value: string): string {
    return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);
}

function bodyField(req: Request, name: string): unknown {
    const body: unknown = req.body;
    if (!body || typeof body !== "object" || Array.isArray(body)) return undefined;
    return (body as Record<string, unknown>)[name];
}

function isNonNavigationalPath(pathname: string): boolean {
    const path = pathname.toLowerCase();
    return path === "/api" || path.startsWith("/api/")
        || path === "/mcp" || path.startsWith("/mcp/")
        || path === "/health" || path.startsWith("/health/")
        || path === "/config" || path.startsWith("/config/")
        || path === "/canvas/state" || path === "/canvas/activate" || path === "/canvas/result";
}

function renderLoginHtml(options: { csrf: string; next: string; configured: boolean; error?: string }): string {
    const disabled = options.configured ? "" : " disabled";
    const hint = options.configured ? "" : `<p class="hint">${NOT_CONFIGURED_HINT}</p>`;
    const error = options.error ? `<p class="error" role="alert">${escapeHtml(options.error)}</p>` : "";
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="same-origin">
<title>Sign in</title>
<style>
:root{
--fd-page:#08090b;--fd-surface:#1a1a1a;--fd-surface-2:#222222;--fd-well:#0c0c0c;
--fd-foreground:#ededed;--fd-muted:#ffffff80;--fd-label:#ffffffb3;
--fd-border:#ffffff14;--fd-border-strong:#ffffff29;
--fd-highlight:#34e3a0;--fd-highlight-fg:#04140d;--fd-highlight-soft:#34e3a01f;--fd-highlight-border:#34e3a040;
--fd-warning:#f5b14b;--fd-warning-soft:rgb(245 177 75 / 12%);--fd-warning-border:rgb(245 177 75 / 25%);
--fd-error:#ff6b6b;--fd-error-soft:rgb(255 107 107 / 12%);--fd-error-border:rgb(255 107 107 / 25%);
--fd-primary:#ffffff;--fd-primary-foreground:#08090b;--fd-primary-hover:#e6e8ec;--fd-primary-active:#d4d7dc;
--fd-ring:#ffffffb3;--fd-bevel:rgb(255 255 255 / 7%);--fd-well-shadow:rgb(0 0 0 / 15%);
--fd-font-sans:"Geist Sans Variable","Geist Sans","Inter",ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;
--fd-font-display:"Stack Sans Notch Variable","Stack Sans Notch","Inter",Arial,sans-serif;
--fd-font-mono:"Geist Mono Variable","Geist Mono","JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
color-scheme:dark;
}
@media (prefers-color-scheme:light){
:root{
--fd-page:#f5f5f4;--fd-surface:#ffffff;--fd-surface-2:#efeeec;--fd-well:#eceae7;
--fd-foreground:#0c0a09;--fd-muted:#0c0a0994;--fd-label:#6f6862;
--fd-border:#0c0a0914;--fd-border-strong:#0c0a0929;
--fd-highlight:#08764f;--fd-highlight-fg:#ffffff;--fd-highlight-soft:#ecfbf4;--fd-highlight-border:#a7e9cd;
--fd-warning:#8a5300;--fd-warning-soft:#fdf6e7;--fd-warning-border:#e7d3a8;
--fd-error:#b42318;--fd-error-soft:#fef0ef;--fd-error-border:#f2c4bf;
--fd-primary:#0c0a09;--fd-primary-foreground:#fafaf9;--fd-primary-hover:#292524;--fd-primary-active:#171412;
--fd-ring:#0c0a09b3;--fd-bevel:rgb(255 255 255 / 70%);--fd-well-shadow:rgb(12 10 9 / 6%);
color-scheme:light;
}
}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:radial-gradient(120% 80% at 50% -10%,color-mix(in srgb,var(--fd-highlight) 8%,transparent),transparent 60%),var(--fd-page);color:var(--fd-foreground);font:14px/22px var(--fd-font-sans);-webkit-font-smoothing:antialiased}
main{width:min(400px,calc(100vw - 32px));padding:32px;border:1px solid var(--fd-border);border-radius:0;background:var(--fd-surface);box-shadow:inset 0 1px 0 var(--fd-bevel)}
.eyebrow{margin:0 0 12px;color:var(--fd-label);font:500 10px/14px var(--fd-font-mono);letter-spacing:.14em;text-transform:uppercase}
h1{margin:0 0 8px;color:var(--fd-foreground);font:300 28px/1.15 var(--fd-font-display);letter-spacing:-.01em}
.lede{margin:0 0 24px;color:var(--fd-muted);font-size:13px;line-height:1.6}
.hint,.error{margin:0 0 16px;padding:10px 12px;border-radius:0;font-size:12px;line-height:1.5}
.hint{border:1px solid var(--fd-border);background:var(--fd-well);color:var(--fd-muted)}
.error{border:1px solid var(--fd-error-border);background:var(--fd-error-soft);color:var(--fd-error)}
form{margin:0;display:flex;flex-direction:column;gap:16px}
.field{margin:0}
label{display:block;margin:0 0 6px;color:var(--fd-label);font:500 10px/14px var(--fd-font-mono);letter-spacing:.12em;text-transform:uppercase}
input[type=password]{display:block;width:100%;height:40px;padding:0 12px;border:1px solid var(--fd-border-strong);border-radius:0;background:var(--fd-well);box-shadow:inset 1px 1px 4px var(--fd-well-shadow),inset 0 -1px 0 var(--fd-bevel);color:var(--fd-foreground);font:inherit;font-size:14px;outline:none}
input[type=password]:focus-visible{outline:1px solid var(--fd-ring);outline-offset:2px;border-color:var(--fd-ring)}
button{display:block;width:100%;height:40px;padding:0 20px;border:1px solid transparent;border-radius:0;background:var(--fd-primary);color:var(--fd-primary-foreground);font:500 13px/1 var(--fd-font-sans);letter-spacing:.02em;cursor:pointer;transition:background-color 200ms cubic-bezier(.4,0,.2,1),color 200ms cubic-bezier(.4,0,.2,1)}
button:hover:enabled{background:var(--fd-primary-hover)}
button:active:enabled{background:var(--fd-primary-active)}
button:focus-visible{outline:1px solid var(--fd-ring);outline-offset:2px}
button:disabled,input:disabled{opacity:.5;cursor:not-allowed}
@media (prefers-reduced-motion:reduce){button{transition:none}}
</style>
</head>
<body>
<main>
<p class="eyebrow">// SIGN IN //</p>
<h1>Sign in to Infinite Canvas</h1>
<p class="lede">Enter your password to open the workbench.</p>
${hint}${error}
<form method="post" action="/login">
<input type="hidden" name="_csrf" value="${escapeHtml(options.csrf)}">
<input type="hidden" name="next" value="${escapeHtml(options.next)}">
<div class="field">
<label for="password">Password</label>
<input id="password" name="password" type="password" autocomplete="current-password" required autofocus${disabled}>
</div>
<button type="submit"${disabled}>Sign in</button>
</form>
</main>
</body>
</html>`;
}

type SessionRecord = {
    csrfHash: Buffer;
    createdAt: number;
    lastSeenAt: number;
};

type AuthState = { kind: "session"; key: string; record: SessionRecord } | { kind: "loopback" };

type FailureRecord = {
    failures: number;
    firstFailureAt: number;
    blockedUntil?: number;
};

export class AuthService {
    private readonly passwordHash: string | undefined;
    private readonly trustedProxies: TrustedProxyMatcher;
    private readonly idleTimeoutMs: number;
    private readonly absoluteTimeoutMs: number;
    private readonly maxFailures: number;
    private readonly maxConcurrentVerifications: number;
    private readonly failureWindowMs: number;
    private readonly loopbackBypass: boolean;
    readonly revalidationIntervalMs: number;
    private readonly now: () => number;
    private readonly sessions = new Map<string, SessionRecord>();
    private readonly failures = new Map<string, FailureRecord>();
    private readonly authStates = new WeakMap<Request, AuthState>();
    private readonly sessionEndListeners = new Set<(key: string) => void>();
    private verifying = 0;

    constructor(options: AuthOptions = {}) {
        if (options.passwordHash !== undefined && !isValidPasswordHash(options.passwordHash)) throw new Error("INVALID_PASSWORD_HASH");
        this.passwordHash = options.passwordHash;
        this.trustedProxies = compileTrustedProxies(options.trustedProxies ?? []);
        this.idleTimeoutMs = options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
        this.absoluteTimeoutMs = options.absoluteTimeoutMs ?? DEFAULT_ABSOLUTE_TIMEOUT_MS;
        this.maxFailures = options.maxFailures ?? DEFAULT_MAX_FAILURES;
        this.maxConcurrentVerifications = options.maxConcurrentVerifications ?? DEFAULT_MAX_CONCURRENT_VERIFICATIONS;
        this.failureWindowMs = options.failureWindowMs ?? DEFAULT_FAILURE_WINDOW_MS;
        this.loopbackBypass = options.loopbackBypass !== false;
        this.revalidationIntervalMs = options.revalidationIntervalMs ?? DEFAULT_REVALIDATION_INTERVAL_MS;
        this.now = options.now ?? (() => Date.now());
    }

    get configured(): boolean {
        return this.passwordHash !== undefined;
    }

    /** Deletes a session and notifies listeners so long-lived transports can be torn down. */
    private endSession(key: string) {
        if (!this.sessions.delete(key)) return;
        for (const listener of [...this.sessionEndListeners]) {
            try {
                listener(key);
            } catch {
                // Listener failures must not break session teardown.
            }
        }
    }

    /** Registers a callback invoked whenever a session ends; returns an unsubscribe function. */
    onSessionEnd(listener: (key: string) => void): () => void {
        this.sessionEndListeners.add(listener);
        return () => {
            this.sessionEndListeners.delete(listener);
        };
    }

    private isExpired(record: SessionRecord, now: number): boolean {
        return now - record.createdAt >= this.absoluteTimeoutMs || now - record.lastSeenAt >= this.idleTimeoutMs;
    }

    private appendSessionCookies(res: Response, token: string, csrfToken: string) {
        const maxAge = Math.floor(this.absoluteTimeoutMs / 1000);
        res.append("Set-Cookie", serializeCookie(SESSION_COOKIE, token, maxAge, true));
        res.append("Set-Cookie", serializeCookie(CSRF_COOKIE, csrfToken, maxAge, false));
    }

    private clearSessionCookie(res: Response) {
        res.append("Set-Cookie", serializeCookie(SESSION_COOKIE, "", 0, true));
    }

    private clearAuthCookies(res: Response) {
        res.append("Set-Cookie", serializeCookie(SESSION_COOKIE, "", 0, true));
        res.append("Set-Cookie", serializeCookie(CSRF_COOKIE, "", 0, false));
    }

    private createSession(now: number): { token: string; csrfToken: string; key: string; record: SessionRecord } {
        if (this.sessions.size >= SESSION_MAP_CAP) {
            let oldestKey: string | undefined;
            let oldestSeen = Number.POSITIVE_INFINITY;
            for (const [key, record] of this.sessions) {
                if (record.lastSeenAt < oldestSeen) {
                    oldestSeen = record.lastSeenAt;
                    oldestKey = key;
                }
            }
            if (oldestKey !== undefined) this.endSession(oldestKey);
        }
        const token = randomBytes(32).toString("base64url");
        const csrfToken = randomBytes(32).toString("base64url");
        const key = sha256Hex(token);
        const record: SessionRecord = { csrfHash: sha256(csrfToken), createdAt: now, lastSeenAt: now };
        this.sessions.set(key, record);
        return { token, csrfToken, key, record };
    }

    private authenticateSession(req: Pick<Request, "headers"> | IncomingMessage, now: number, touch: boolean): { key: string; record: SessionRecord } | null {
        const token = cookieValue(req.headers.cookie, SESSION_COOKIE);
        if (!token) return null;
        const key = sha256Hex(token);
        const record = this.sessions.get(key);
        if (!record) return null;
        if (this.isExpired(record, now)) {
            this.endSession(key);
            return null;
        }
        if (touch) record.lastSeenAt = now;
        return { key, record };
    }

    /** Checks whether a session key is still present and unexpired without extending its idle timeout. */
    isSessionActive(key: string): boolean {
        const record = this.sessions.get(key);
        if (!record) return false;
        if (this.isExpired(record, this.now())) {
            this.endSession(key);
            return false;
        }
        return true;
    }

    private hasForwardingHeaders(headers: IncomingMessage["headers"]): boolean {
        return headers["x-forwarded-for"] !== undefined
            || headers["x-forwarded-host"] !== undefined
            || headers["forwarded"] !== undefined
            || headers["x-real-ip"] !== undefined;
    }

    private isDirectLoopbackRequest(req: Pick<Request, "socket" | "headers"> | IncomingMessage): boolean {
        if (!isLoopbackAddress(req.socket?.remoteAddress)) return false;
        if (!isLocalHostHeader(req.headers.host)) return false;
        return !this.hasForwardingHeaders(req.headers);
    }

    private isLoopbackRequest(req: Pick<Request, "socket" | "headers"> | IncomingMessage): boolean {
        if (!this.loopbackBypass) return false;
        if (!this.isDirectLoopbackRequest(req)) return false;
        return !this.trustedProxies.isTrusted(req.socket?.remoteAddress ?? "");
    }

    private failureRetryAfter(key: string, now: number): number | undefined {
        const entry = this.failures.get(key);
        if (!entry) return undefined;
        if (entry.blockedUntil !== undefined) {
            if (now < entry.blockedUntil) return Math.max(1, Math.ceil((entry.blockedUntil - now) / 1000));
            this.failures.delete(key);
            return undefined;
        }
        if (now - entry.firstFailureAt >= this.failureWindowMs) {
            this.failures.delete(key);
            return undefined;
        }
        return undefined;
    }

    private recordFailure(key: string, now: number) {
        let entry = this.failures.get(key);
        if (entry?.blockedUntil !== undefined && now >= entry.blockedUntil) {
            this.failures.delete(key);
            entry = undefined;
        } else if (entry && entry.blockedUntil === undefined && now - entry.firstFailureAt >= this.failureWindowMs) {
            this.failures.delete(key);
            entry = undefined;
        }
        if (!entry) {
            while (this.failures.size >= FAILURE_MAP_CAP) {
                const oldest = this.failures.keys().next().value;
                if (oldest === undefined) break;
                this.failures.delete(oldest);
            }
            entry = { failures: 0, firstFailureAt: now };
            this.failures.set(key, entry);
        }
        entry.failures += 1;
        if (entry.failures >= this.maxFailures) entry.blockedUntil = now + this.failureWindowMs;
    }

    private hasValidCsrf(req: Request, record: SessionRecord): boolean {
        const header = req.headers["x-csrf-token"];
        const cookie = cookieValue(req.headers.cookie, CSRF_COOKIE);
        if (typeof header !== "string" || !header || !cookie) return false;
        if (!timingSafeEqualText(header, cookie)) return false;
        return timingSafeEqual(sha256(header), record.csrfHash);
    }

    private sendLoginPage(res: Response, status: number, options: { csrf: string; next: string; configured: boolean; error?: string }) {
        res.status(status);
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("Content-Security-Policy", LOGIN_CSP);
        res.setHeader("Referrer-Policy", "same-origin");
        res.setHeader("X-Frame-Options", "DENY");
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.end(renderLoginHtml(options));
    }

    readonly loginPage: RequestHandler = (req, res) => {
        const now = this.now();
        const sessionCookie = cookieValue(req.headers.cookie, SESSION_COOKIE);
        if (sessionCookie !== undefined) {
            if (this.authenticateSession(req, now, true)) return void res.redirect(303, "/");
            this.clearSessionCookie(res);
        }
        const csrfToken = randomBytes(32).toString("base64url");
        res.append("Set-Cookie", serializeCookie(CSRF_COOKIE, csrfToken, Math.floor(this.absoluteTimeoutMs / 1000), false));
        const next = safeNext(typeof req.query.next === "string" ? req.query.next : "/");
        this.sendLoginPage(res, 200, { csrf: csrfToken, next, configured: this.passwordHash !== undefined });
    };

    readonly login: RequestHandler = async (req, res) => {
        const csrfCookie = cookieValue(req.headers.cookie, CSRF_COOKIE);
        const csrfDisplay = csrfCookie ?? "";
        const next = safeNext(bodyField(req, "next"));
        const configured = this.passwordHash !== undefined;
        const fail = (status: number, error?: string, extra?: { retryAfter?: number }) => {
            if (extra?.retryAfter !== undefined) res.setHeader("Retry-After", String(extra.retryAfter));
            this.sendLoginPage(res, status, { csrf: csrfDisplay, next, configured, error });
        };
        if (!isRequestSameOrigin(req)) return void fail(403, "Invalid request.");
        const csrfBody = bodyField(req, "_csrf");
        if (typeof csrfBody !== "string" || !csrfCookie || !csrfBody || !timingSafeEqualText(csrfBody, csrfCookie)) return void fail(403, "Invalid request.");
        if (!configured) return void fail(503);

        const now = this.now();
        const clientAddress = resolveClientAddress(req.socket.remoteAddress, req.headers["x-forwarded-for"], this.trustedProxies);
        const retryAfter = this.failureRetryAfter(clientAddress, now);
        if (retryAfter !== undefined) return void fail(429, "Too many failed attempts. Try again later.", { retryAfter });

        const password = bodyField(req, "password");
        const passwordBytes = typeof password === "string" ? Buffer.byteLength(password, "utf8") : 0;
        const passwordIsValid = typeof password === "string" && passwordBytes >= PASSWORD_MIN_BYTES && passwordBytes <= PASSWORD_MAX_BYTES;
        let verified = false;
        if (passwordIsValid) {
            if (this.verifying >= this.maxConcurrentVerifications) return void fail(429, "Too many attempts. Try again later.", { retryAfter: 1 });
            this.verifying += 1;
            try {
                verified = await verifyPassword(password as string, this.passwordHash!);
            } finally {
                this.verifying -= 1;
            }
        }
        if (!passwordIsValid || !verified) {
            this.recordFailure(clientAddress, now);
            return void fail(401, "Incorrect password.");
        }

        this.failures.delete(clientAddress);
        const previousSession = cookieValue(req.headers.cookie, SESSION_COOKIE);
        if (previousSession) this.endSession(sha256Hex(previousSession));
        const created = this.createSession(now);
        this.appendSessionCookies(res, created.token, created.csrfToken);
        res.redirect(303, next);
    };

    readonly gate: RequestHandler = (req, res, next) => {
        const now = this.now();
        const sessionCookie = cookieValue(req.headers.cookie, SESSION_COOKIE);
        let state: AuthState | undefined;
        let sessionValid = false;
        if (sessionCookie) {
            const session = this.authenticateSession(req, now, true);
            if (session) {
                sessionValid = true;
                state = { kind: "session", key: session.key, record: session.record };
            }
        }
        if (sessionCookie !== undefined && !sessionValid) this.clearSessionCookie(res);
        if (!state && this.isLoopbackRequest(req)) state = { kind: "loopback" };
        if (!state && req.method === "GET" && /^\/health\/?$/i.test(req.path) && this.isDirectLoopbackRequest(req)) return void next();
        if (!state) {
            const accept = req.headers.accept;
            const acceptsHtml = typeof accept === "string" && accept.toLowerCase().includes("text/html");
            if ((req.method === "GET" || req.method === "HEAD") && acceptsHtml && !isNonNavigationalPath(req.path)) {
                const next = req.originalUrl && req.originalUrl !== "/" ? `?next=${encodeURIComponent(req.originalUrl)}` : "";
                return void res.redirect(302, `/login${next}`);
            }
            return void res.status(401).json({ ok: false, error: { code: "UNAUTHORIZED", message: "Authentication required." } });
        }
        if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS") {
            if (state.kind === "session") {
                if (!isRequestSameOrigin(req) || !this.hasValidCsrf(req, state.record)) {
                    return void res.status(403).json({ ok: false, error: { code: "CSRF_FAILED", message: "Invalid request origin or token." } });
                }
            } else if (!isSameOriginIfProvided(req)) {
                return void res.status(403).json({ ok: false, error: { code: "CSRF_FAILED", message: "Invalid request origin or token." } });
            }
        }
        this.authStates.set(req, state);
        next();
    };

    readonly logout: RequestHandler = (req, res) => {
        const state = this.authStates.get(req);
        if (state?.kind === "session") this.endSession(state.key);
        this.authStates.delete(req);
        this.clearAuthCookies(res);
        res.redirect(303, "/login");
    };

    authorizeUpgradeState(req: IncomingMessage): UpgradeAuthState | null {
        const now = this.now();
        const session = this.authenticateSession(req, now, true);
        if (session) return { kind: "session", key: session.key };
        if (this.isLoopbackRequest(req)) return { kind: "loopback" };
        return null;
    }

    authorizeUpgrade(req: IncomingMessage): boolean {
        return this.authorizeUpgradeState(req) !== null;
    }
}
