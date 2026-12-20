import { ModelTasks } from "../models/tasks.js";
import type { PluginManager } from "../plugins/manager.js";
import { mountPlugins } from "./plugins.js";
import express, { type NextFunction, type Request, type RequestHandler, type Response } from "express";
import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer, type WebSocket } from "ws";
import { StorageError } from "@infinite-canvas/shared/storage-data";
import type { FsStorage } from "../storage/fs-storage.js";
import { mountStorage, watchStorage } from "./storage.js";
import { mountGallery } from "./gallery.js";
import { mountModels } from "./models.js";
import { requestSignal } from "./request-signal.js";
import { mountNetwork } from "./network.js";
import { mountWorkspaceConfig } from "./workspace-config.js";
import { mountQuota } from "./quota.js";
import { mountUpscale, UpscaleService } from "./upscale.js";
import { mountJobs } from "./jobs.js";
import type { JobQueue } from "../jobs/queue.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

import { AGENT_PROTOCOL_VERSION, CanvasRequestError, CanvasSession } from "../canvas/session.js";
import { allowedHostSet, isAllowedHost, isSameOrigin, isSameOriginRequest, type ServerConfig } from "../config.js";
import { logger } from "../utils/logger.js";
import { createCanvasMcpServer } from "./mcp.js";
import { canvasToolError } from "@infinite-canvas/shared/canvas/tools/errors";
import { z } from "zod";
import { AuthService, type UpgradeAuthState } from "./auth.js";

const canvasStateRequestSchema = z.object({
    snapshot: z.object({ projectId: z.string().min(1), title: z.string() }).strict().nullable(),
    pluginTools: z.boolean().optional(),
}).strict();

function requireQueryClientId(req: Request) {
    const parsed = z.string().min(1).safeParse(req.query.clientId);
    if (!parsed.success) throw new CanvasRequestError("INVALID_REQUEST", "The clientId query parameter is required.");
    return parsed.data;
}

export function createCanvasHttpApp(config: ServerConfig, session: CanvasSession, options?: { storage: FsStorage; tasks?: ModelTasks; web?: RequestHandler; plugins?: PluginManager; upscale?: UpscaleService; jobs?: JobQueue; auth?: AuthService }) {
    const app = express();
    const allowedHosts = allowedHostSet(config.allowedHosts);
    const auth = options?.auth ?? new AuthService();
    app.disable("x-powered-by");
    app.use((req, res, next) => {
        if (!isAllowedHost(req.headers.host, allowedHosts)) return void res.sendStatus(403);
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("X-Frame-Options", "DENY");
        res.setHeader("Referrer-Policy", "same-origin");
        res.setHeader("Content-Security-Policy", "frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
        next();
    });
    app.get("/login", auth.loginPage);
    app.post("/login", express.urlencoded({ extended: false, limit: "8kb" }), auth.login);
    app.use(auth.gate);
    app.post("/api/auth/logout", auth.logout);
    app.use((req, res, next) => {
        const origin = req.headers.origin;
        const sameOrigin = isSameOriginRequest(req.headers);
        const storageRequest = /^\/api\/(?:gallery|archive|jobs|storage|storage-inspection|assets|models|channels|network|workspace-config|plugins|quota|tools\/upscale)(?:\/|$)/i.test(req.path);
        if (storageRequest && !sameOrigin) return void res.sendStatus(403);
        res.setHeader("Vary", "Origin");
        res.setHeader("Access-Control-Allow-Headers", "content-type,x-canvas-client-id,x-canvas-project-id,mcp-protocol-version,mcp-session-id,x-csrf-token");
        res.setHeader("Access-Control-Allow-Methods", "GET,POST,DELETE,OPTIONS");
        if (origin && sameOrigin) res.setHeader("Access-Control-Allow-Origin", origin);
        if (req.method === "OPTIONS" && (req.headers["access-control-request-method"] || !/^\/api\/network\/sync\/?$/i.test(req.path))) return void res.sendStatus(204);
        const protectedRoute = storageRequest || /^\/(?:mcp|api\/tools(?:\/list)?)\/?$/i.test(req.path) || ["/canvas/state", "/canvas/activate", "/canvas/result"].includes(req.path) && req.method === "POST";
        if (protectedRoute && !sameOrigin) return void res.sendStatus(403);
        next();
    });
    if (options) mountStorage(app, options.storage);
    if (options) mountGallery(app, options.storage);
    if (options) mountNetwork(app);
    if (options) mountUpscale(app, options.upscale ?? new UpscaleService());
    app.use(express.json({ limit: "30mb" }));
    if (options?.plugins) mountPlugins(app, options.plugins);
    if (options) mountModels(app, options.storage, options.tasks ?? new ModelTasks(options.storage));
    if (options) mountQuota(app, options.storage);
    if (options) mountWorkspaceConfig(app, options.storage);
    if (options?.jobs) mountJobs(app, options.jobs);
    app.get("/health", (_req, res) => res.json(session.health()));
    app.get("/config", (_req, res) => res.json({ ok: true, protocolVersion: AGENT_PROTOCOL_VERSION, url: config.url, mcp: config.mcp }));
    app.post("/canvas/state", (req, res) => {
        const clientId = requireQueryClientId(req);
        const parsed = canvasStateRequestSchema.safeParse(req.body);
        if (!parsed.success) throw new CanvasRequestError("INVALID_REQUEST", "The canvas state request body is invalid.");
        session.updateState(clientId, parsed.data.snapshot, parsed.data.pluginTools ?? false);
        res.json({ ok: true });
    });
    app.post("/canvas/activate", (req, res) => {
        session.activateClient(requireQueryClientId(req));
        res.json({ ok: true });
    });
    app.post("/canvas/result", (req, res) => {
        const ok = session.resolveResult(req.query.clientId as string, req.body);
        res.status(ok ? 200 : 409).json({ ok });
    });
    app.post("/api/tools/list", async (req, res) => {
        res.json({ ok: true, result: await session.listPluginTools(req.body.clientId, req.body.projectId, requestSignal(res)) });
    });
    app.post("/api/tools", async (req, res) => {
        res.json({ ok: true, result: await session.callTool(req.body.name, req.body.input, req.body.clientId, req.body.projectId, requestSignal(res)) });
    });
    app.post("/mcp", async (req, res) => {
        const targetClientId = req.headers["x-canvas-client-id"] as string | undefined;
        const projectId = req.headers["x-canvas-project-id"] as string | undefined;
        const connection = requestSignal(res);
        const server = createCanvasMcpServer(
            (name, input, clientId, requestedProjectId, signal) => session.callTool(name, input, targetClientId ?? clientId, projectId ?? requestedProjectId, signal ? AbortSignal.any([connection, signal]) : connection),
            signal => session.listPluginTools(targetClientId, projectId, AbortSignal.any([connection, signal])),
        );
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
        res.on("close", () => { void transport.close(); void server.close(); });
        await server.connect(transport);
        await transport.handleRequest(req, res, req.body);
    });
    app.get("/mcp", (_req, res) => res.sendStatus(405));
    app.delete("/mcp", (_req, res) => res.sendStatus(405));
    if (options?.web) {
        const web = options.web;
        app.use((req, res, next) => req.path === "/api" || req.path.startsWith("/api/") ? next() : web(req, res, next));
    }
    app.use((_req, res) => res.status(404).json({ ok: false, error: "This operation does not exist." }));
    app.use((error: Error, req: Request, res: Response, _next: NextFunction) => {
        logger.error("Canvas MCP request failed", { path: req.path, name: req.body?.name, clientId: req.body?.clientId, error });
        if (error && typeof error === "object" && "type" in error && error.type === "entity.too.large") return void res.status(413).json({ ok: false, error: { code: "REQUEST_TOO_LARGE" } });
        if (error instanceof StorageError) return void res.status(400).json({ ok: false, error: { code: error.code, message: error.message } });
        if (error instanceof CanvasRequestError) {
            const info = error.code === "INVALID_REQUEST" ? { code: error.code, message: error.message } : canvasToolError(error);
            return void res.status(error.status).json({ ok: false, error: info });
        }
        if (error instanceof z.ZodError) return void res.status(400).json({ ok: false, error: canvasToolError(error) });
        res.status(500).json({ ok: false, error: canvasToolError(error) });
    });
    return app;
}

// Push uses WebSocket: browsers allow at most 6 regular connections per address, long-lived polling can stall multiple open pages, and WebSocket does not count against that limit.
export function mountEventSockets(http: Server, session: CanvasSession, storage: FsStorage, allowedHosts?: readonly string[], auth?: AuthService) {
    const sockets = new WebSocketServer({ noServer: true });
    const hosts = allowedHostSet(allowedHosts);
    const eventAuth = auth ?? new AuthService();
    const clients = new Set<WebSocket>();
    const socketStates = new Map<WebSocket, UpgradeAuthState>();
    const closeSessionSockets = (key: string) => {
        for (const [client, state] of socketStates) {
            if (state.kind !== "session" || state.key !== key) continue;
            socketStates.delete(client);
            client.close(1008, "Session ended");
        }
    };
    const unsubscribeSessionEnd = eventAuth.onSessionEnd(closeSessionSockets);
    const revalidationTimer = setInterval(() => {
        for (const [client, state] of socketStates) {
            if (state.kind !== "session") continue;
            if (eventAuth.isSessionActive(state.key)) continue;
            socketStates.delete(client);
            client.close(1008, "Session ended");
        }
    }, eventAuth.revalidationIntervalMs);
    revalidationTimer.unref?.();
    const upgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
        const url = new URL(req.url!, "http://127.0.0.1");
        if (url.pathname !== "/events" && url.pathname !== "/api/storage/events") return;
        // WebSocket is not subject to browser CORS restrictions, so only allowed addresses and same-origin pages are accepted.
        if (!isAllowedHost(req.headers.host, hosts) || !req.headers.origin || !isSameOrigin(req.headers.origin, req.headers.host)) return void socket.destroy();
        const authState = eventAuth.authorizeUpgradeState(req);
        if (!authState) {
            socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
            socket.destroy();
            return;
        }
        sockets.handleUpgrade(req, socket, head, (client) => {
            clients.add(client);
            socketStates.set(client, authState);
            client.once("close", () => {
                clients.delete(client);
                socketStates.delete(client);
            });
            if (url.pathname === "/api/storage/events") return watchStorage(client, storage);
            const clientId = url.searchParams.get("clientId");
            if (!clientId) return void client.close(1008);
            session.openEvents(clientId, client);
        });
    };
    http.on("upgrade", upgrade);
    return {
        /** Terminates open event sockets so http.close() does not wait for upgraded connections. */
        close() {
            clearInterval(revalidationTimer);
            unsubscribeSessionEnd();
            http.off("upgrade", upgrade);
            for (const client of clients) client.terminate();
            clients.clear();
            socketStates.clear();
            sockets.close();
        },
    };
}
