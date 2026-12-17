import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { createServer, request as httpRequest, type IncomingHttpHeaders, type Server } from "node:http";
import { once } from "node:events";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { randomBytes } from "node:crypto";
import WebSocket from "ws";
import { CanvasSession } from "../canvas/session.js";
import { ModelTasks } from "../models/tasks.js";
import { FsStorage } from "../storage/fs-storage.js";
import { writeConfigFile } from "../config.js";
import { createCanvasHttpApp, mountEventSockets } from "./http.js";
import { createStaticWeb } from "./web.js";
import { AuthService, authOptionsFromConfig, hashPassword, isLoopbackAddress, resolveClientAddress, safeNext, verifyPassword, type AuthOptions } from "./auth.js";

const PASSWORD = "correct-horse-battery-staple";
const PASSWORD_HASH = await hashPassword(PASSWORD);
const SESSION_COOKIE = "__Host-ic_session";
const CSRF_COOKIE = "__Host-ic_csrf";

type ResponseData = {
    status: number;
    headers: IncomingHttpHeaders;
    setCookies: string[];
    text: string;
};

function request(port: number, options: { method?: string; path?: string; host?: string; headers?: Record<string, string>; body?: string | Buffer } = {}): Promise<ResponseData> {
    const { promise, resolve, reject } = Promise.withResolvers<ResponseData>();
    const method = options.method ?? "GET";
    const headers: Record<string, string | number> = { Host: options.host ?? "canvas.test", ...(options.headers ?? {}) };
    const body = options.body === undefined ? undefined : Buffer.isBuffer(options.body) ? options.body : Buffer.from(options.body, "utf8");
    if (body !== undefined) headers["Content-Length"] = body.byteLength;
    const req = httpRequest({ host: "127.0.0.1", port, method, path: options.path ?? "/", headers, agent: false }, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            setCookies: res.headers["set-cookie"] ?? [],
            text: Buffer.concat(chunks).toString("utf8"),
        }));
    });
    req.on("error", reject);
    req.end(body);
    return promise;
}

function findSetCookie(setCookies: string[], name: string): string | undefined {
    return setCookies.find((cookie) => cookie.startsWith(`${name}=`));
}

function cookieValueFromSetCookie(setCookies: string[], name: string): string | undefined {
    const cookie = findSetCookie(setCookies, name);
    if (!cookie) return undefined;
    return cookie.split(";", 1)[0].slice(name.length + 1);
}

function sessionFrom(response: ResponseData): string {
    const value = cookieValueFromSetCookie(response.setCookies, SESSION_COOKIE);
    assert.ok(value, "expected a session cookie");
    return value;
}

function csrfFrom(response: ResponseData): string {
    const value = cookieValueFromSetCookie(response.setCookies, CSRF_COOKIE);
    assert.ok(value, "expected a CSRF cookie");
    return value;
}

function formBody(fields: Record<string, string>): string {
    return new URLSearchParams(fields).toString();
}

async function getLoginCsrf(port: number): Promise<{ csrf: string; response: ResponseData }> {
    const response = await request(port, { path: "/login", headers: { accept: "text/html" } });
    const csrf = cookieValueFromSetCookie(response.setCookies, CSRF_COOKIE);
    assert.ok(csrf, "GET /login must set the CSRF cookie");
    return { csrf, response };
}

async function submitLogin(port: number, options: {
    csrfCookie?: string;
    csrfField?: string;
    password?: string;
    next?: string;
    origin?: string;
    referer?: string;
    sessionCookie?: string;
}): Promise<ResponseData> {
    const cookies: string[] = [];
    if (options.csrfCookie !== undefined) cookies.push(`${CSRF_COOKIE}=${options.csrfCookie}`);
    if (options.sessionCookie !== undefined) cookies.push(`${SESSION_COOKIE}=${options.sessionCookie}`);
    const fields: Record<string, string> = {};
    if (options.csrfField !== undefined) fields._csrf = options.csrfField;
    if (options.password !== undefined) fields.password = options.password;
    if (options.next !== undefined) fields.next = options.next;
    const headers: Record<string, string> = { "content-type": "application/x-www-form-urlencoded", accept: "text/html" };
    if (cookies.length) headers.cookie = cookies.join("; ");
    if (options.origin !== undefined) headers.origin = options.origin;
    if (options.referer !== undefined) headers.referer = options.referer;
    return request(port, { method: "POST", path: "/login", headers, body: formBody(fields) });
}

async function loginWithFreshCsrf(port: number, options: { password?: string; next?: string; sessionCookie?: string } = {}): Promise<{ response: ResponseData; csrf: string }> {
    const { csrf } = await getLoginCsrf(port);
    const response = await submitLogin(port, {
        csrfCookie: csrf,
        csrfField: csrf,
        password: options.password ?? PASSWORD,
        origin: "http://canvas.test",
        ...(options.next !== undefined ? { next: options.next } : {}),
        ...(options.sessionCookie !== undefined ? { sessionCookie: options.sessionCookie } : {}),
    });
    return { response, csrf };
}

function rawUpgrade(port: number, requestPath: string, headers: Record<string, string>): Promise<string> {
    const { promise, resolve } = Promise.withResolvers<string>();
    const socket = net.connect(port, "127.0.0.1", () => {
        const lines = [
            `GET ${requestPath} HTTP/1.1`,
            "Connection: Upgrade",
            "Upgrade: websocket",
            "Sec-WebSocket-Version: 13",
            `Sec-WebSocket-Key: ${randomBytes(16).toString("base64")}`,
            ...Object.entries(headers).map(([key, value]) => `${key}: ${value}`),
            "",
            "",
        ];
        socket.write(lines.join("\r\n"));
    });
    let data = "";
    let finished = false;
    const finish = () => {
        if (finished) return;
        finished = true;
        socket.destroy();
        resolve(data);
    };
    socket.on("data", (chunk) => {
        data += chunk.toString("utf8");
        if (data.includes("\r\n\r\n")) finish();
    });
    socket.on("end", finish);
    socket.on("close", finish);
    socket.on("error", finish);
    return promise;
}

function socketClosedWithin(socket: WebSocket, ms: number): Promise<{ code: number; reason: string }> {
    const { promise, resolve, reject } = Promise.withResolvers<{ code: number; reason: string }>();
    const timer = setTimeout(() => reject(new Error(`WebSocket did not close within ${ms} ms`)), ms);
    socket.once("close", (code: number, reason: Buffer) => {
        clearTimeout(timer);
        resolve({ code, reason: reason.toString("utf8") });
    });
    return promise;
}

async function startApp(t: TestContext, options: { auth?: AuthOptions; authService?: AuthService; allowedHosts?: string[]; sockets?: boolean } = {}) {
    const directory = await mkdtemp(path.join(tmpdir(), "canvas-auth-"));
    const webDirectory = await mkdtemp(path.join(tmpdir(), "canvas-auth-web-"));
    await writeFile(path.join(webDirectory, "index.html"), "<!doctype html><title>Canvas</title>");
    await writeFile(path.join(webDirectory, "logo.svg"), "<svg xmlns=\"http://www.w3.org/2000/svg\"/>");
    const storage = await FsStorage.open(directory);
    const tasks = new ModelTasks(storage);
    await tasks.ready;
    const session = new CanvasSession();
    const allowedHosts = options.allowedHosts ?? ["canvas.test"];
    const auth = options.authService ?? new AuthService({ passwordHash: PASSWORD_HASH, ...(options.auth ?? {}) });
    const app = createCanvasHttpApp({ url: "http://canvas.test", allowedHosts }, session, { storage, tasks, web: createStaticWeb(webDirectory), auth });
    const server: Server = createServer(app);
    let events: { close: () => void } | undefined;
    if (options.sockets) events = mountEventSockets(server, session, storage, allowedHosts, auth);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const port = (server.address() as AddressInfo).port;
    t.after(async () => {
        events?.close();
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
        await tasks.close();
        await storage.close();
        await rm(directory, { recursive: true, force: true });
        await rm(webDirectory, { recursive: true, force: true });
    });
    return { port, auth, session, storage, directory };
}

test("unauthenticated requests are redirected for SPA routes and rejected for API, MCP and static paths", async (t) => {
    const { port } = await startApp(t);
    for (const requestPath of ["/", "/canvas", "/canvas/x", "/assets", "/prompts", "/create", "/create/history", "/extensions/x"]) {
        const response = await request(port, { path: requestPath, headers: { accept: "text/html,application/xhtml+xml" } });
        assert.equal(response.status, 302, requestPath);
        const location = response.headers.location;
        assert.ok(location, requestPath);
        if (requestPath === "/") assert.equal(location, "/login");
        else assert.equal(location, `/login?next=${encodeURIComponent(requestPath)}`);
    }
    for (const requestPath of ["/api/storage/projects", "/api/plugins", "/api/assets/images/x", "/api/plugins/files/x", "/mcp", "/health", "/config"]) {
        const response = await request(port, { path: requestPath, headers: { accept: "application/json" } });
        assert.equal(response.status, 401, requestPath);
        assert.deepEqual(JSON.parse(response.text), { ok: false, error: { code: "UNAUTHORIZED", message: "Authentication required." } });
    }
    for (const requestPath of ["/api/models/execute", "/api/models/agent", "/canvas/state"]) {
        const response = await request(port, { method: "POST", path: requestPath, headers: { "content-type": "application/json", accept: "*/*" }, body: "{}" });
        assert.equal(response.status, 401, requestPath);
        assert.deepEqual(JSON.parse(response.text), { ok: false, error: { code: "UNAUTHORIZED", message: "Authentication required." } });
    }
    const asset = await request(port, { path: "/logo.svg", headers: { accept: "image/svg+xml" } });
    assert.equal(asset.status, 401);
    assert.deepEqual(JSON.parse(asset.text), { ok: false, error: { code: "UNAUTHORIZED", message: "Authentication required." } });
    for (const requestPath of ["/api", "/api/storage/projects", "/mcp", "/health", "/config", "/canvas/state", "/canvas/activate", "/canvas/result"]) {
        const response = await request(port, { path: requestPath, headers: { accept: "text/html" } });
        assert.equal(response.status, 401, `${requestPath} with Accept: text/html`);
        assert.deepEqual(JSON.parse(response.text), { ok: false, error: { code: "UNAUTHORIZED", message: "Authentication required." } });
    }
});

test("login page and cookie login establish a session and rotate CSRF", async (t) => {
    const { port } = await startApp(t);
    const page = await request(port, { path: "/login", headers: { accept: "text/html" } });
    assert.equal(page.status, 200);
    assert.equal(page.headers["content-type"], "text/html; charset=utf-8");
    assert.equal(page.headers["cache-control"], "no-store");
    assert.equal(page.headers["content-security-policy"], "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
    assert.equal(page.headers["x-frame-options"], "DENY");
    assert.equal(page.headers["x-content-type-options"], "nosniff");
    assert.equal(page.headers["referrer-policy"], "same-origin");
    const csrfHeader = findSetCookie(page.setCookies, CSRF_COOKIE);
    assert.ok(csrfHeader);
    assert.match(csrfHeader, /; Secure/);
    assert.match(csrfHeader, /SameSite=Lax/);
    assert.match(csrfHeader, /Path=\//);
    assert.match(csrfHeader, /Max-Age=43200/);
    assert.equal(csrfHeader.includes("HttpOnly"), false);
    const csrf = cookieValueFromSetCookie(page.setCookies, CSRF_COOKIE)!;
    assert.ok(csrf.length >= 32);
    assert.equal(page.text.includes(`name="_csrf" value="${csrf}"`), true);
    assert.equal(page.text.includes('<meta name="referrer" content="same-origin">'), true);
    assert.equal(page.text.includes('<form method="post" action="/login">'), true);
    assert.equal(page.text.includes('name="password"'), true);
    assert.equal(page.text.includes('type="password"'), true);
    assert.equal(page.text.includes('autocomplete="current-password"'), true);
    assert.equal(page.text.includes("required autofocus"), true);
    assert.equal(page.text.includes(">Sign in</button>"), true);
    assert.equal(/<script/i.test(page.text), false);

    const loginResponse = await submitLogin(port, { csrfCookie: csrf, csrfField: csrf, password: PASSWORD, origin: "http://canvas.test" });
    assert.equal(loginResponse.status, 303);
    assert.equal(loginResponse.headers.location, "/");
    const sessionHeader = findSetCookie(loginResponse.setCookies, SESSION_COOKIE);
    assert.ok(sessionHeader);
    assert.match(sessionHeader, /^__Host-ic_session=[A-Za-z0-9_-]+; HttpOnly; Secure; SameSite=Lax; Path=\/; Max-Age=43200$/);
    assert.equal(sessionHeader.includes("Domain="), false);
    const rotatedCsrfHeader = findSetCookie(loginResponse.setCookies, CSRF_COOKIE);
    assert.ok(rotatedCsrfHeader);
    assert.match(rotatedCsrfHeader, /^__Host-ic_csrf=[A-Za-z0-9_-]+; Secure; SameSite=Lax; Path=\/; Max-Age=43200$/);
    assert.equal(rotatedCsrfHeader.includes("HttpOnly"), false);
    const session = sessionFrom(loginResponse);
    const rotatedCsrf = csrfFrom(loginResponse);
    assert.notEqual(rotatedCsrf, csrf);
    assert.notEqual(session, csrf);

    const api = await request(port, { path: "/api/storage/projects", headers: { cookie: `${SESSION_COOKIE}=${session}`, accept: "application/json" } });
    assert.equal(api.status, 200);
    assert.deepEqual(JSON.parse(api.text), []);
    const home = await request(port, { path: "/", headers: { cookie: `${SESSION_COOKIE}=${session}`, accept: "text/html" } });
    assert.equal(home.status, 200);
    assert.equal(home.text.includes("<title>Canvas</title>"), true);
    const loginWithSession = await request(port, { path: "/login", headers: { cookie: `${SESSION_COOKIE}=${session}`, accept: "text/html" } });
    assert.equal(loginWithSession.status, 303);
    assert.equal(loginWithSession.headers.location, "/");
});

test("login page reports an unconfigured password and POST returns 503", async (t) => {
    const { port } = await startApp(t, { authService: new AuthService() });
    const hint = "Login is not configured. Set INFINITE_CANVAS_AUTH_PASSWORD_HASH or run the auth set-password command.";
    const page = await request(port, { path: "/login", headers: { accept: "text/html" } });
    assert.equal(page.status, 200);
    assert.equal(page.text.includes(hint), true);
    assert.equal(page.text.includes(" disabled"), true);
    const csrf = cookieValueFromSetCookie(page.setCookies, CSRF_COOKIE);
    assert.ok(csrf);
    const response = await submitLogin(port, { csrfCookie: csrf, csrfField: csrf, password: PASSWORD, origin: "http://canvas.test" });
    assert.equal(response.status, 503);
    assert.equal(response.text.includes(hint), true);
    assert.equal(findSetCookie(response.setCookies, SESSION_COOKIE), undefined);
});

test("wrong password is rejected with 401 and leaves the CSRF token unchanged", async (t) => {
    const { port } = await startApp(t);
    const { csrf } = await getLoginCsrf(port);
    const response = await submitLogin(port, { csrfCookie: csrf, csrfField: csrf, password: "wrong-password", origin: "http://canvas.test" });
    assert.equal(response.status, 401);
    assert.equal(response.setCookies.length, 0);
    assert.equal(findSetCookie(response.setCookies, SESSION_COOKIE), undefined);
    assert.equal(response.text.includes("Incorrect password."), true);
    assert.equal(response.text.includes(`name="_csrf" value="${csrf}"`), true);
    assert.equal(/name="user(name)?"/i.test(response.text), false);
});

test("login enforces same-origin and double-submit CSRF, and session mutations require CSRF token and origin", async (t) => {
    const { port } = await startApp(t, { sockets: true });
    const { csrf } = await getLoginCsrf(port);
    const noCsrf = await submitLogin(port, { csrfCookie: csrf, password: PASSWORD, origin: "http://canvas.test" });
    assert.equal(noCsrf.status, 403);
    assert.equal(noCsrf.text.includes("Invalid request."), true);
    const badCsrf = await submitLogin(port, { csrfCookie: csrf, csrfField: "wrong-csrf", password: PASSWORD, origin: "http://canvas.test" });
    assert.equal(badCsrf.status, 403);
    assert.equal(badCsrf.text.includes("Invalid request."), true);
    const crossOrigin = await submitLogin(port, { csrfCookie: csrf, csrfField: csrf, password: PASSWORD, origin: "http://evil.test" });
    assert.equal(crossOrigin.status, 403);
    const nullOrigin = await submitLogin(port, { csrfCookie: csrf, csrfField: csrf, password: PASSWORD, origin: "null" });
    assert.equal(nullOrigin.status, 403);
    const noOrigin = await submitLogin(port, { csrfCookie: csrf, csrfField: csrf, password: PASSWORD });
    assert.equal(noOrigin.status, 403);
    const refererLogin = await submitLogin(port, { csrfCookie: csrf, csrfField: csrf, password: PASSWORD, referer: "http://canvas.test/login" });
    assert.equal(refererLogin.status, 303);
    const session = sessionFrom(refererLogin);
    const token = csrfFrom(refererLogin);
    const baseCookie = `${SESSION_COOKIE}=${session}; ${CSRF_COOKIE}=${token}`;
    const csrfError = { ok: false, error: { code: "CSRF_FAILED", message: "Invalid request origin or token." } };
    const clientSocket = new WebSocket(`ws://127.0.0.1:${port}/events?clientId=x`, {
        headers: { Host: "canvas.test", Origin: "http://canvas.test", Cookie: `${SESSION_COOKIE}=${session}` },
    });
    await once(clientSocket, "open");

    const missingToken = await request(port, { method: "POST", path: "/canvas/activate?clientId=x", headers: { cookie: baseCookie, origin: "http://canvas.test" } });
    assert.equal(missingToken.status, 403);
    assert.deepEqual(JSON.parse(missingToken.text), csrfError);
    const wrongToken = await request(port, { method: "POST", path: "/canvas/activate?clientId=x", headers: { cookie: baseCookie, origin: "http://canvas.test", "x-csrf-token": "wrong-token" } });
    assert.equal(wrongToken.status, 403);
    assert.deepEqual(JSON.parse(wrongToken.text), csrfError);
    const crossOriginMutation = await request(port, { method: "POST", path: "/canvas/activate?clientId=x", headers: { cookie: baseCookie, origin: "http://evil.test", "x-csrf-token": token } });
    assert.equal(crossOriginMutation.status, 403);
    assert.deepEqual(JSON.parse(crossOriginMutation.text), csrfError);
    const noOriginMutation = await request(port, { method: "POST", path: "/canvas/activate?clientId=x", headers: { cookie: baseCookie, "x-csrf-token": token } });
    assert.equal(noOriginMutation.status, 403);
    assert.deepEqual(JSON.parse(noOriginMutation.text), csrfError);
    const refererMutation = await request(port, { method: "POST", path: "/canvas/activate?clientId=x", headers: { cookie: baseCookie, referer: "http://canvas.test/canvas", "x-csrf-token": token } });
    assert.equal(refererMutation.status, 200);
    assert.deepEqual(JSON.parse(refererMutation.text), { ok: true });
    clientSocket.close();
    await once(clientSocket, "close");

    const put = await request(port, {
        method: "PUT",
        path: "/api/assets/images/auth-test",
        headers: { cookie: baseCookie, origin: "http://canvas.test", "x-csrf-token": token, "content-type": "text/plain", "x-canvas-client-id": "auth-test" },
        body: "payload",
    });
    assert.equal(put.status, 200);
    const deleteWithoutToken = await request(port, { method: "DELETE", path: "/api/assets/images/auth-test", headers: { cookie: baseCookie, origin: "http://canvas.test", "x-canvas-client-id": "auth-test" } });
    assert.equal(deleteWithoutToken.status, 403);
    assert.deepEqual(JSON.parse(deleteWithoutToken.text), csrfError);
    const deletion = await request(port, { method: "DELETE", path: "/api/assets/images/auth-test", headers: { cookie: baseCookie, origin: "http://canvas.test", "x-csrf-token": token, "x-canvas-client-id": "auth-test" } });
    assert.equal(deletion.status, 204);
});

test("logout at POST /api/auth/logout invalidates the session server-side and clears both cookies", async (t) => {
    const { port } = await startApp(t);
    const { response: loginResponse } = await loginWithFreshCsrf(port);
    const session = sessionFrom(loginResponse);
    const csrf = csrfFrom(loginResponse);
    assert.equal((await request(port, { path: "/api/storage/projects", headers: { cookie: `${SESSION_COOKIE}=${session}` } })).status, 200);
    const logout = await request(port, {
        method: "POST",
        path: "/api/auth/logout",
        headers: { cookie: `${SESSION_COOKIE}=${session}; ${CSRF_COOKIE}=${csrf}`, origin: "http://canvas.test", "x-csrf-token": csrf },
    });
    assert.equal(logout.status, 303);
    assert.equal(logout.headers.location, "/login");
    const sessionClear = findSetCookie(logout.setCookies, SESSION_COOKIE);
    assert.ok(sessionClear);
    assert.match(sessionClear, /^__Host-ic_session=; HttpOnly; Secure; SameSite=Lax; Path=\/; Max-Age=0$/);
    const csrfClear = findSetCookie(logout.setCookies, CSRF_COOKIE);
    assert.ok(csrfClear);
    assert.match(csrfClear, /^__Host-ic_csrf=; Secure; SameSite=Lax; Path=\/; Max-Age=0$/);
    const replayApi = await request(port, { path: "/api/storage/projects", headers: { cookie: `${SESSION_COOKIE}=${session}`, accept: "application/json" } });
    assert.equal(replayApi.status, 401);
    assert.deepEqual(JSON.parse(replayApi.text), { ok: false, error: { code: "UNAUTHORIZED", message: "Authentication required." } });
    const replayHtml = await request(port, { path: "/", headers: { cookie: `${SESSION_COOKIE}=${session}`, accept: "text/html" } });
    assert.equal(replayHtml.status, 302);
    assert.equal(replayHtml.headers.location, "/login");
    const clearedHeader = findSetCookie(replayHtml.setCookies, SESSION_COOKIE);
    assert.ok(clearedHeader);
    assert.match(clearedHeader, /Max-Age=0/);
    const forged = await request(port, { path: "/api/storage/projects", headers: { cookie: `${SESSION_COOKIE}=forged-session`, accept: "application/json" } });
    assert.equal(forged.status, 401);
    assert.match(findSetCookie(forged.setCookies, SESSION_COOKIE) ?? "", /Max-Age=0/);
});

test("login rotates session and CSRF tokens and invalidates the previous session", async (t) => {
    const { port } = await startApp(t);
    const forgedCsrf = await getLoginCsrf(port);
    const forgedLogin = await submitLogin(port, { csrfCookie: forgedCsrf.csrf, csrfField: forgedCsrf.csrf, password: PASSWORD, origin: "http://canvas.test", sessionCookie: "attacker-forged-session" });
    assert.equal(forgedLogin.status, 303);
    const forgedSession = sessionFrom(forgedLogin);
    assert.notEqual(forgedSession, "attacker-forged-session");

    const secondCsrf = await getLoginCsrf(port);
    const secondLogin = await submitLogin(port, { csrfCookie: secondCsrf.csrf, csrfField: secondCsrf.csrf, password: PASSWORD, origin: "http://canvas.test", sessionCookie: forgedSession });
    assert.equal(secondLogin.status, 303);
    const secondSession = sessionFrom(secondLogin);
    const secondToken = csrfFrom(secondLogin);
    assert.notEqual(secondSession, forgedSession);
    assert.notEqual(secondToken, secondCsrf.csrf);
    assert.equal((await request(port, { path: "/api/storage/projects", headers: { cookie: `${SESSION_COOKIE}=${forgedSession}` } })).status, 401);
    assert.equal((await request(port, { path: "/api/storage/projects", headers: { cookie: `${SESSION_COOKIE}=${secondSession}` } })).status, 200);
});

test("concurrent password verifications are bounded and return 429 without counting as failures", async (t) => {
    const { port } = await startApp(t, { auth: { maxConcurrentVerifications: 1, maxFailures: 100 } });
    const { csrf } = await getLoginCsrf(port);
    const responses = await Promise.all(Array.from({ length: 8 }, (_, index) => submitLogin(port, {
        csrfCookie: csrf,
        csrfField: csrf,
        password: `wrong-password-${index}`,
        origin: "http://canvas.test",
    })));
    const statuses = responses.map((response) => response.status);
    assert.ok(statuses.every((status) => status === 401 || status === 429), `unexpected statuses: ${statuses.join(",")}`);
    assert.ok(statuses.includes(429), `expected at least one 429, got: ${statuses.join(",")}`);
    assert.ok(statuses.includes(401), `expected at least one 401, got: ${statuses.join(",")}`);
    for (const response of responses) {
        assert.equal(response.setCookies.length, 0);
        if (response.status === 429) {
            assert.equal(response.headers["retry-after"], "1");
            assert.equal(response.text.includes("Too many attempts. Try again later."), true);
        } else {
            assert.equal(response.text.includes("Incorrect password."), true);
        }
    }
});

test("idle timeout expires sessions and activity extends the idle timeout", async (t) => {
    let clock = 1_000_000;
    const { port } = await startApp(t, { auth: { idleTimeoutMs: 1000, absoluteTimeoutMs: 100_000, now: () => clock } });
    const { response: loginResponse } = await loginWithFreshCsrf(port);
    const headers = { cookie: `${SESSION_COOKIE}=${sessionFrom(loginResponse)}` };
    assert.equal((await request(port, { path: "/api/storage/projects", headers })).status, 200);
    clock += 999;
    assert.equal((await request(port, { path: "/api/storage/projects", headers })).status, 200);
    clock += 999;
    assert.equal((await request(port, { path: "/api/storage/projects", headers })).status, 200);
    clock += 1000;
    const expired = await request(port, { path: "/api/storage/projects", headers });
    assert.equal(expired.status, 401);
    assert.match(findSetCookie(expired.setCookies, SESSION_COOKIE) ?? "", /Max-Age=0/);
    const expiredHtml = await request(port, { path: "/canvas", headers: { ...headers, accept: "text/html" } });
    assert.equal(expiredHtml.status, 302);
});

test("absolute timeout expires sessions even with recent activity", async (t) => {
    let clock = 5_000_000;
    const { port } = await startApp(t, { auth: { idleTimeoutMs: 3000, absoluteTimeoutMs: 5000, now: () => clock } });
    const { response: loginResponse } = await loginWithFreshCsrf(port);
    const headers = { cookie: `${SESSION_COOKIE}=${sessionFrom(loginResponse)}` };
    clock += 2000;
    assert.equal((await request(port, { path: "/api/storage/projects", headers })).status, 200);
    clock += 2999;
    assert.equal((await request(port, { path: "/api/storage/projects", headers })).status, 200);
    clock += 1;
    assert.equal((await request(port, { path: "/api/storage/projects", headers })).status, 401);
});

test("failed logins are rate limited per client and reset after success or window expiry", async (t) => {
    let clock = 10_000_000;
    const { port } = await startApp(t, { auth: { maxFailures: 5, failureWindowMs: 10_000, now: () => clock } });
    const { csrf } = await getLoginCsrf(port);
    for (let attempt = 1; attempt <= 5; attempt += 1) {
        const response = await submitLogin(port, { csrfCookie: csrf, csrfField: csrf, password: `wrong-password-${attempt}`, origin: "http://canvas.test" });
        assert.equal(response.status, 401, `attempt ${attempt}`);
    }
    const blocked = await submitLogin(port, { csrfCookie: csrf, csrfField: csrf, password: PASSWORD, origin: "http://canvas.test" });
    assert.equal(blocked.status, 429);
    const retryAfter = Number(blocked.headers["retry-after"]);
    assert.equal(Number.isInteger(retryAfter), true);
    assert.ok(retryAfter >= 1 && retryAfter <= 10);
    assert.equal(blocked.text.includes("Too many failed attempts. Try again later."), true);
    assert.equal(findSetCookie(blocked.setCookies, SESSION_COOKIE), undefined);
    clock += 9_999;
    const stillBlocked = await submitLogin(port, { csrfCookie: csrf, csrfField: csrf, password: PASSWORD, origin: "http://canvas.test" });
    assert.equal(stillBlocked.status, 429);
    assert.equal(Number(stillBlocked.headers["retry-after"]), 1);
    clock += 1;
    const allowed = await submitLogin(port, { csrfCookie: csrf, csrfField: csrf, password: PASSWORD, origin: "http://canvas.test" });
    assert.equal(allowed.status, 303);
    let rotatedCsrf = csrfFrom(allowed);
    for (let attempt = 1; attempt <= 4; attempt += 1) {
        const response = await submitLogin(port, { csrfCookie: rotatedCsrf, csrfField: rotatedCsrf, password: "wrong-again", origin: "http://canvas.test" });
        assert.equal(response.status, 401);
    }
    const resetLogin = await submitLogin(port, { csrfCookie: rotatedCsrf, csrfField: rotatedCsrf, password: PASSWORD, origin: "http://canvas.test" });
    assert.equal(resetLogin.status, 303);
    rotatedCsrf = csrfFrom(resetLogin);
    for (let attempt = 1; attempt <= 4; attempt += 1) {
        const response = await submitLogin(port, { csrfCookie: rotatedCsrf, csrfField: rotatedCsrf, password: "wrong-again", origin: "http://canvas.test" });
        assert.equal(response.status, 401);
    }
    const finalLogin = await submitLogin(port, { csrfCookie: rotatedCsrf, csrfField: rotatedCsrf, password: PASSWORD, origin: "http://canvas.test" });
    assert.equal(finalLogin.status, 303);
});

test("loopback bypass requires socket loopback and a local Host header, ignoring forwarded headers", async (t) => {
    const { port } = await startApp(t);
    assert.equal((await request(port, { path: "/api/storage/projects", host: `127.0.0.1:${port}` })).status, 200);
    assert.equal((await request(port, { path: "/api/storage/projects", host: `localhost:${port}` })).status, 200);
    for (const headers of [
        { "x-forwarded-for": "127.0.0.1" },
        { "X-Forwarded-Host": "localhost" },
        { forwarded: "for=127.0.0.1" },
        { "x-real-ip": "127.0.0.1" },
    ]) {
        const proxied = await request(port, { path: "/api/storage/projects", host: `127.0.0.1:${port}`, headers });
        assert.equal(proxied.status, 401, JSON.stringify(headers));
    }
    assert.equal((await request(port, { path: "/health", host: `127.0.0.1:${port}`, headers: { "x-forwarded-for": "203.0.113.5" } })).status, 401);
    assert.equal((await request(port, { method: "POST", path: "/api/auth/logout", host: `127.0.0.1:${port}`, headers: { "sec-fetch-site": "cross-site" } })).status, 403);
    const spoofed = await request(port, { path: "/api/storage/projects", host: "canvas.test", headers: { "x-forwarded-for": "127.0.0.1", "x-forwarded-host": "localhost" } });
    assert.equal(spoofed.status, 401);
    const staleOnLoopback = await request(port, { path: "/api/storage/projects", host: `127.0.0.1:${port}`, headers: { cookie: `${SESSION_COOKIE}=stale-on-loopback` } });
    assert.equal(staleOnLoopback.status, 200);
    assert.match(findSetCookie(staleOnLoopback.setCookies, SESSION_COOKIE) ?? "", /Max-Age=0/);
    const trustedLoopback = await startApp(t, { auth: { trustedProxies: ["127.0.0.1/32"] } });
    assert.equal((await request(trustedLoopback.port, { path: "/api/storage/projects", host: `127.0.0.1:${trustedLoopback.port}` })).status, 401);
    assert.equal((await request(trustedLoopback.port, { path: "/health", host: `127.0.0.1:${trustedLoopback.port}` })).status, 200);
    const strict = await startApp(t, { auth: { loopbackBypass: false } });
    assert.equal((await request(strict.port, { path: "/api/storage/projects", host: `127.0.0.1:${strict.port}` })).status, 401);
    assert.equal((await request(strict.port, { path: "/health", host: `127.0.0.1:${strict.port}` })).status, 200);
    assert.equal((await request(strict.port, { path: "/health", host: `localhost:${strict.port}` })).status, 200);
    assert.equal((await request(strict.port, { path: "/health", host: "canvas.test" })).status, 401);
    assert.equal((await request(strict.port, { path: "/health", host: `127.0.0.1:${strict.port}`, headers: { "x-forwarded-for": "203.0.113.5" } })).status, 401);
    assert.equal((await request(strict.port, { method: "POST", path: "/health", host: `127.0.0.1:${strict.port}` })).status, 401);

    assert.equal(isLoopbackAddress("127.0.0.1"), true);
    assert.equal(isLoopbackAddress("127.42.0.1"), true);
    assert.equal(isLoopbackAddress("::1"), true);
    assert.equal(isLoopbackAddress("::ffff:127.0.0.1"), true);
    assert.equal(isLoopbackAddress("::ffff:7f00:1"), true);
    assert.equal(isLoopbackAddress("10.0.0.1"), false);
    assert.equal(isLoopbackAddress("::ffff:10.0.0.1"), false);
    assert.equal(isLoopbackAddress(undefined), false);
    assert.equal(resolveClientAddress("203.0.113.5", "198.51.100.1", ["10.0.0.1"]), "203.0.113.5");
    assert.equal(resolveClientAddress("10.0.0.1", "198.51.100.10, 10.0.0.2", ["10.0.0.1", "10.0.0.2"]), "198.51.100.10");
    assert.equal(resolveClientAddress("10.0.0.1", "198.51.100.10, 10.0.0.2", ["10.0.0.0/8"]), "198.51.100.10");
    assert.equal(resolveClientAddress("10.0.0.1", "not-an-ip", ["10.0.0.1"]), "10.0.0.1");
    assert.equal(resolveClientAddress("10.0.0.1", "", ["10.0.0.1"]), "10.0.0.1");
    assert.equal(resolveClientAddress("2001:db8::1", "2001:4860::1, 2001:db8::2", ["2001:db8::/32"]), "2001:4860::1");
});

test("auth configuration validates hashes and trusted proxies and applies environment overrides", async (t) => {
    assert.throws(() => new AuthService({ passwordHash: "plaintext" }), /INVALID_PASSWORD_HASH/);
    assert.throws(() => new AuthService({ passwordHash: "$argon2id$v=19$m=19455,t=2,p=1$c2FsdHNhbHRzYWx0$aGFzaA" }), /INVALID_PASSWORD_HASH/);
    assert.throws(() => new AuthService({ passwordHash: "$argon2id$v=19$m=19456,t=1,p=1$c2FsdHNhbHRzYWx0$aGFzaA" }), /INVALID_PASSWORD_HASH/);
    assert.throws(() => new AuthService({ passwordHash: "$argon2id$v=19$m=19456,t=2,p=0$c2FsdHNhbHRzYWx0$aGFzaA" }), /INVALID_PASSWORD_HASH/);
    assert.throws(() => new AuthService({ trustedProxies: ["not-an-ip"] }), /INVALID_TRUSTED_PROXIES/);
    assert.throws(() => new AuthService({ trustedProxies: ["10.0.0.0/33"] }), /INVALID_TRUSTED_PROXIES/);
    assert.throws(() => new AuthService({ trustedProxies: ["2001:db8::/129"] }), /INVALID_TRUSTED_PROXIES/);
    assert.doesNotThrow(() => new AuthService({ passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHRzYWx0$aGFzaA", trustedProxies: ["10.0.0.0/8", "2001:db8::/32", "::1"] }));
    assert.equal(PASSWORD_HASH.startsWith("$argon2id$v=19$m=19456,t=2,p=1$"), true);
    assert.equal(await verifyPassword(PASSWORD, PASSWORD_HASH), true);
    assert.equal(await verifyPassword("wrong-password", PASSWORD_HASH), false);
    assert.equal(await verifyPassword(PASSWORD, "invalid-hash"), false);
    assert.equal(safeNext("//evil.test"), "/");
    assert.equal(safeNext("/\\evil.test"), "/");
    assert.equal(safeNext("https://evil.test"), "/");
    assert.equal(safeNext("/canvas/abc?x=1#y"), "/canvas/abc?x=1#y");
    assert.equal(safeNext(`/${"a".repeat(2048)}`), "/");
    const fromEnv = authOptionsFromConfig(
        { auth: { passwordHash: "config-hash" }, trustedProxies: ["10.0.0.1"] },
        { INFINITE_CANVAS_AUTH_PASSWORD_HASH: " env-hash ", INFINITE_CANVAS_TRUSTED_PROXIES: "10.0.0.1, 10.0.0.2", INFINITE_CANVAS_AUTH_LOOPBACK_BYPASS: "false" },
    );
    assert.deepEqual(fromEnv, { passwordHash: "env-hash", trustedProxies: ["10.0.0.1", "10.0.0.2"], loopbackBypass: false });
    const fromConfig = authOptionsFromConfig({ auth: { passwordHash: " config-hash " }, trustedProxies: ["10.0.0.1"] }, {});
    assert.deepEqual(fromConfig, { passwordHash: "config-hash", trustedProxies: ["10.0.0.1"], loopbackBypass: true });
    assert.deepEqual(authOptionsFromConfig({}, { INFINITE_CANVAS_AUTH_PASSWORD_HASH: "  " }), { trustedProxies: [], loopbackBypass: true });
    assert.deepEqual(authOptionsFromConfig({ auth: { passwordHash: "config-hash" } }, { INFINITE_CANVAS_AUTH_PASSWORD_HASH: "" }), { trustedProxies: [], loopbackBypass: true });

    const directory = await mkdtemp(path.join(tmpdir(), "canvas-auth-config-"));
    t.after(async () => { await rm(directory, { recursive: true, force: true }); });
    const file = path.join(directory, "canvas-mcp.json");
    const config = { url: "http://127.0.0.1:17371", auth: { passwordHash: PASSWORD_HASH }, trustedProxies: ["10.0.0.1"] };
    writeConfigFile(directory, file, config);
    assert.deepEqual(JSON.parse(await readFile(file, "utf8")), config);
    assert.equal((await stat(file)).mode & 0o777, 0o600);
    assert.equal((await stat(directory)).mode & 0o777, 0o700);
});

test("post-login redirects only allow safe local paths", async (t) => {
    const { port } = await startApp(t);
    const cases: Array<[string | undefined, string]> = [
        [undefined, "/"],
        ["//evil.test", "/"],
        ["/canvas/abc?x=1", "/canvas/abc?x=1"],
        ["/\\evil.test", "/"],
        ["https://evil.test", "/"],
        ["/canvas\n/x", "/"],
    ];
    for (const [next, expected] of cases) {
        const { csrf } = await getLoginCsrf(port);
        const response = await submitLogin(port, {
            csrfCookie: csrf,
            csrfField: csrf,
            password: PASSWORD,
            origin: "http://canvas.test",
            ...(next !== undefined ? { next } : {}),
        });
        assert.equal(response.status, 303, String(next));
        assert.equal(response.headers.location, expected, String(next));
    }
});

test("event WebSocket upgrades require a valid session and same-origin", async (t) => {
    const { port } = await startApp(t, { sockets: true });
    const { response: loginResponse } = await loginWithFreshCsrf(port);
    const session = sessionFrom(loginResponse);
    const unauthenticated = await rawUpgrade(port, "/events?clientId=x", { Host: "canvas.test", Origin: "http://canvas.test" });
    assert.match(unauthenticated, /^HTTP\/1\.1 401 Unauthorized/);
    const unauthenticatedStorage = await rawUpgrade(port, "/api/storage/events", { Host: "canvas.test", Origin: "http://canvas.test" });
    assert.match(unauthenticatedStorage, /^HTTP\/1\.1 401 Unauthorized/);
    const crossOrigin = await rawUpgrade(port, "/events?clientId=x", { Host: "canvas.test", Origin: "http://evil.test", Cookie: `${SESSION_COOKIE}=${session}` });
    assert.equal(crossOrigin.startsWith("HTTP/1.1 101"), false);
    const accepted = await rawUpgrade(port, "/events?clientId=x", { Host: "canvas.test", Origin: "http://canvas.test", Cookie: `${SESSION_COOKIE}=${session}` });
    assert.match(accepted, /^HTTP\/1\.1 101/);
    const acceptedStorage = await rawUpgrade(port, "/api/storage/events", { Host: "canvas.test", Origin: "http://canvas.test", Cookie: `${SESSION_COOKIE}=${session}` });
    assert.match(acceptedStorage, /^HTTP\/1\.1 101/);

    const socket = new WebSocket(`ws://127.0.0.1:${port}/events?clientId=ws-client`, {
        headers: { Host: "canvas.test", Origin: "http://canvas.test", Cookie: `${SESSION_COOKIE}=${session}` },
    });
    await once(socket, "open");
    socket.close();
    await once(socket, "close");
});

test("logout closes existing session event WebSockets with code 1008", async (t) => {
    const { port } = await startApp(t, { sockets: true });
    const { response: loginResponse } = await loginWithFreshCsrf(port);
    const session = sessionFrom(loginResponse);
    const csrf = csrfFrom(loginResponse);
    const headers = { Host: "canvas.test", Origin: "http://canvas.test", Cookie: `${SESSION_COOKIE}=${session}` };
    const eventSocket = new WebSocket(`ws://127.0.0.1:${port}/events?clientId=logout-client`, { headers });
    const storageSocket = new WebSocket(`ws://127.0.0.1:${port}/api/storage/events`, { headers });
    await Promise.all([once(eventSocket, "open"), once(storageSocket, "open")]);
    const eventClosed = socketClosedWithin(eventSocket, 1000);
    const storageClosed = socketClosedWithin(storageSocket, 1000);
    const logout = await request(port, {
        method: "POST",
        path: "/api/auth/logout",
        headers: { cookie: `${SESSION_COOKIE}=${session}; ${CSRF_COOKIE}=${csrf}`, origin: "http://canvas.test", "x-csrf-token": csrf },
    });
    assert.equal(logout.status, 303);
    assert.deepEqual(await eventClosed, { code: 1008, reason: "Session ended" });
    assert.deepEqual(await storageClosed, { code: 1008, reason: "Session ended" });
});

test("expired sessions close existing event WebSockets during revalidation", async (t) => {
    let clock = 2_000_000;
    const { port } = await startApp(t, { sockets: true, auth: { idleTimeoutMs: 1000, absoluteTimeoutMs: 100_000, revalidationIntervalMs: 20, now: () => clock } });
    const { response: loginResponse } = await loginWithFreshCsrf(port);
    const session = sessionFrom(loginResponse);
    const socket = new WebSocket(`ws://127.0.0.1:${port}/events?clientId=expiry-client`, {
        headers: { Host: "canvas.test", Origin: "http://canvas.test", Cookie: `${SESSION_COOKIE}=${session}` },
    });
    await once(socket, "open");
    const closed = socketClosedWithin(socket, 1000);
    clock += 1001;
    const result = await closed;
    assert.deepEqual(result, { code: 1008, reason: "Session ended" });
});

test("model execute requires authentication and CSRF before reaching the SSE route", async (t) => {
    const { port } = await startApp(t);
    const unauthenticated = await request(port, { method: "POST", path: "/api/models/execute", headers: { "content-type": "application/json" }, body: "{}" });
    assert.equal(unauthenticated.status, 401);
    assert.equal((unauthenticated.headers["content-type"] ?? "").includes("application/json"), true);
    assert.equal((unauthenticated.headers["content-type"] ?? "").includes("text/event-stream"), false);
    assert.deepEqual(JSON.parse(unauthenticated.text), { ok: false, error: { code: "UNAUTHORIZED", message: "Authentication required." } });

    const { response: loginResponse } = await loginWithFreshCsrf(port);
    const session = sessionFrom(loginResponse);
    const csrf = csrfFrom(loginResponse);
    const baseHeaders = { cookie: `${SESSION_COOKIE}=${session}; ${CSRF_COOKIE}=${csrf}`, origin: "http://canvas.test", "content-type": "application/json" };
    const withoutCsrf = await request(port, { method: "POST", path: "/api/models/execute", headers: baseHeaders, body: "{}" });
    assert.equal(withoutCsrf.status, 403);
    const reached = await request(port, { method: "POST", path: "/api/models/execute", headers: { ...baseHeaders, "x-csrf-token": csrf }, body: "{}" });
    assert.equal(reached.status, 400);
    assert.equal((reached.headers["content-type"] ?? "").includes("text/event-stream"), false);
    assert.deepEqual(JSON.parse(reached.text), { error: { code: "MODEL_CONFIG_MISSING" } });
});
