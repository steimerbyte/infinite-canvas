import { ModelTasks } from "./models/tasks.js";
import { PluginManager } from "./plugins/manager.js";
import { access } from "node:fs/promises";
import path from "node:path";
import { createServer, type Server } from "node:http";
import type { RequestHandler } from "express";
import { FsStorage } from "./storage/fs-storage.js";
import { CanvasSession } from "./canvas/session.js";
import { createCanvasHttpApp, mountEventSockets } from "./server/http.js";
import { AuthService, isLoopbackAddress, type AuthOptions } from "./server/auth.js";
import { UpscaleService } from "./server/upscale.js";
import { createStaticWeb } from "./server/web.js";
import { JobQueue } from "./jobs/queue.js";
import { createOrphanAuditHandler, ORPHAN_AUDIT_JOB_TYPE } from "./jobs/handlers/orphan-audit.js";
import { parseAllowedHosts, type ServerConfig } from "./config.js";
import { logger } from "./utils/logger.js";

export type WebHost = { middleware: RequestHandler; close: () => Promise<void> };
export type LocalWeb = { directory: string } | { create: (http: Server) => Promise<WebHost> };

function isLocalHostName(hostname: string): boolean {
    const lower = hostname.trim().toLowerCase();
    if (lower === "localhost") return true;
    const unbracketed = lower.startsWith("[") && lower.endsWith("]") ? lower.slice(1, -1) : lower;
    return isLoopbackAddress(unbracketed);
}

export async function startLocalServer(options: { dataDirectory: string; web: LocalWeb; port: number; host?: string; allowedHosts?: string[]; skipThirdPartyPlugins?: boolean; mcp?: ServerConfig["mcp"]; auth?: AuthOptions }) {
    const host = options.host ?? "127.0.0.1";
    const allowedHosts = parseAllowedHosts(options.allowedHosts);
    const authOptions = options.auth ?? {};
    const auth = new AuthService(authOptions);
    const authRequired = !isLocalHostName(host) || authOptions.loopbackBypass === false || allowedHosts.some((hostname) => !isLocalHostName(hostname));
    if (authRequired && !auth.configured) throw new Error("AUTH_NOT_CONFIGURED");
    if ("directory" in options.web) await access(path.join(options.web.directory, "index.html"));
    const storage = await FsStorage.open(options.dataDirectory);
    const plugins = new PluginManager(storage, options.skipThirdPartyPlugins);
    const upscale = new UpscaleService();
    let tasks: ModelTasks | undefined;
    let jobs: JobQueue | undefined;
    const config: ServerConfig = { url: `http://127.0.0.1:${options.port}`, mcp: options.mcp, ...(allowedHosts.length ? { allowedHosts } : {}) };
    const http = createServer();
    let web: WebHost | undefined;
    let stopping: Promise<void> | undefined;
    let events: ReturnType<typeof mountEventSockets> | undefined;
    const close = () => stopping ??= (async () => {
        const closed = new Promise<void>((resolve) => http.close(() => resolve()));
        try {
            try {
                await tasks?.close();
            } finally {
                try {
                    await jobs?.close();
                } finally {
                    try {
                        await plugins.close();
                    } finally {
                        try {
                            await upscale.close();
                        } finally {
                            const results = await Promise.allSettled([storage.close(), web?.close()]);
                            for (const result of results) if (result.status === "rejected") throw result.reason;
                        }
                    }
                }
            }
        } finally {
            events?.close();
            http.closeAllConnections();
            await closed;
        }
    })();
    try {
        tasks = new ModelTasks(storage);
        await tasks.ready;
        jobs = new JobQueue(storage);
        jobs.register(ORPHAN_AUDIT_JOB_TYPE, createOrphanAuditHandler(storage), { concurrency: 1, recoverable: true });
        await jobs.ready;
        const middleware = "directory" in options.web ? createStaticWeb(options.web.directory) : (web = await options.web.create(http)).middleware;
        const session = new CanvasSession();
        http.on("request", createCanvasHttpApp(config, session, { storage, web: middleware, plugins, tasks, upscale, jobs, auth }));
        events = mountEventSockets(http, session, storage, allowedHosts, auth);
        await new Promise<void>((resolve, reject) => {
            http.once("error", reject);
            http.listen(options.port, host, () => { http.off("error", reject); resolve(); });
        });
        config.url = `http://127.0.0.1:${(http.address() as { port: number }).port}`;
    } catch (error) {
        try { await close(); } finally { throw error; }
    }
    return { url: config.url, close };
}
