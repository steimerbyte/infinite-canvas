import { runPluginCommand } from "./plugins.js";
import path from "node:path";
import { homedir } from "node:os";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import open from "open";
import { startLocalServer, type LocalWeb } from "@infinite-canvas/server";
import { startMcpServer } from "@infinite-canvas/server/server/mcp";
import { DEFAULT_PORT, loadConfig, parseAllowedHosts, saveConfig } from "@infinite-canvas/server/config";
import { authOptionsFromConfig, hashPassword } from "@infinite-canvas/server/server/auth";
import { StorageError } from "@infinite-canvas/shared/storage-data";

async function runAuthCommand(args: string[]) {
    const [command] = args;
    if (command === "hash") {
        const password = await readPasswordLine("Password: ");
        validatePassword(password);
        console.log(await hashPassword(password));
        return;
    }
    if (command === "set-password") {
        const password = await readPasswordLine("Password: ");
        validatePassword(password);
        if (process.stdin.isTTY) {
            const repeated = await readPasswordLine("Confirm password: ");
            if (password !== repeated) throw new Error("AUTH_PASSWORD_MISMATCH");
        }
        const hash = await hashPassword(password);
        const persistedConfig = loadConfig();
        saveConfig({ ...persistedConfig, auth: { ...persistedConfig.auth, passwordHash: hash } });
        console.log("Password login saved.");
        return;
    }
    throw new Error("INVALID_COMMAND");
}

function validatePassword(password: string) {
    const length = [...password].length;
    if (length < 8) throw new Error("AUTH_PASSWORD_TOO_SHORT");
    if (length > 256 || Buffer.byteLength(password, "utf8") > 1024) throw new Error("AUTH_PASSWORD_TOO_LONG");
}

async function readPasswordLine(promptText: string): Promise<string> {
    if (!process.stdin.isTTY) return readPasswordFromPipe();
    return readPasswordFromTerminal(promptText);
}

async function readPasswordFromPipe(): Promise<string> {
    let data = "";
    for await (const chunk of process.stdin) {
        data += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
        const match = /\r?\n/.exec(data);
        if (match?.index !== undefined) {
            data = data.slice(0, match.index);
            break;
        }
    }
    const match = /\r?\n/.exec(data);
    return match?.index !== undefined ? data.slice(0, match.index) : data;
}

function readPasswordFromTerminal(promptText: string): Promise<string> {
    const { promise, resolve, reject } = Promise.withResolvers<string>();
    const stdin = process.stdin;
    const stderr = process.stderr;
    let buffer = "";
    let settled = false;
    const wasRaw = typeof stdin.isRaw === "boolean" ? stdin.isRaw : false;
    const cleanup = () => {
        stdin.off("data", onData);
        stdin.off("end", onEnd);
        stdin.off("error", onError);
        if (typeof stdin.setRawMode === "function") stdin.setRawMode(wasRaw);
        stdin.pause();
        stderr.write("\n");
    };
    const finish = (error?: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (error) reject(error);
        else resolve(buffer);
    };
    const onData = (chunk: Buffer | string) => {
        const text = typeof chunk === "string" ? chunk : chunk.toString("utf8");
        for (const character of text) {
            if (character === "\r" || character === "\n") { finish(); return; }
            if (character === "\u0003") { finish(new Error("AUTH_CANCELLED")); return; }
            if (character === "\u007f" || character === "\b") { buffer = buffer.slice(0, -1); continue; }
            if (character === "\u0015") { buffer = ""; continue; }
            if (character < " ") continue;
            buffer += character;
        }
    };
    const onEnd = () => finish();
    const onError = (error: Error) => finish(error);
    stderr.write(promptText);
    if (typeof stdin.setRawMode === "function") stdin.setRawMode(true);
    stdin.resume();
    stdin.on("data", onData);
    stdin.once("end", onEnd);
    stdin.once("error", onError);
    return promise;
}

export async function runCli(web: LocalWeb, entryUrl: string) {
    const desktop = process.env.INFINITE_CANVAS_DESKTOP_HOST === "1" && typeof process.send === "function";
    try {
        const { values, positionals } = parseArgs({
            allowPositionals: true,
            options: { registry: { type: "string" }, "data-dir": { type: "string", default: path.join(homedir(), ".infinite-canvas", "workspace") }, port: { type: "string", default: String(DEFAULT_PORT) }, host: { type: "string", default: "127.0.0.1" }, "allowed-hosts": { type: "string" }, open: { type: "boolean" }, "skip-plugins": { type: "boolean" }, help: { type: "boolean", short: "h" }, debug: { type: "boolean" } },
        });
        if (values.help) {
            console.log("Usage: infinite-canvas serve [--data-dir <directory>] [--port <port>] [--host <address>] [--allowed-hosts <hosts>] [--open] [--skip-plugins]\n      infinite-canvas mcp\n      infinite-canvas plugin add|update|remove|enable|disable|list|registry\n      infinite-canvas auth hash|set-password\n\nserve starts the canvas and stores business data in the directory; mcp connects to an already running service.\n--skip-plugins skips starting third-party plugins for this run, preserving their data and enabled selections; re-enable them individually in plugin settings.\n--host sets the listen address (default 127.0.0.1). Password login (Argon2id) protects non-loopback access; loopback (127.0.0.1/localhost/::1) bypasses login by default. Use --host only for container port binding.\n--allowed-hosts accepts additional Host names/IPs (comma-separated) for LAN or reverse-proxy addresses; defaults to allowedHosts in ~/.infinite-canvas/canvas-mcp.json or INFINITE_CANVAS_ALLOWED_HOSTS.\nauth hash reads a password from stdin (without echo in a terminal) and prints an Argon2id hash; auth set-password saves the hash to ~/.infinite-canvas/canvas-mcp.json. INFINITE_CANVAS_AUTH_PASSWORD_HASH overrides the configured hash; INFINITE_CANVAS_TRUSTED_PROXIES sets trusted proxy IPs/CIDRs (comma-separated).\nRequires Node.js 22 or newer. Press Ctrl+C to stop the service.");
        } else if (positionals[0] === "auth") {
            await runAuthCommand(positionals.slice(1));
        } else if (positionals[0] === "plugin") {
            await runPluginCommand(positionals.slice(1), path.resolve(values["data-dir"]), values.registry);
        } else if (positionals.length === 1 && positionals[0] === "mcp") {
            await startMcpServer();
        } else if (positionals.length === 0 || positionals.length === 1 && positionals[0] === "serve") {
            const port = Number(values.port);
            if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("INVALID_PORT");
            const development = entryUrl.endsWith(".ts");
            const dataDirectory = path.resolve(values["data-dir"]);
            const persistedConfig = loadConfig();
            const allowedHosts = parseAllowedHosts(values["allowed-hosts"] ?? process.env.INFINITE_CANVAS_ALLOWED_HOSTS ?? persistedConfig.allowedHosts);
            const auth = authOptionsFromConfig(persistedConfig);
            const mcp = development ? { command: process.execPath, args: ["--import", import.meta.resolve("tsx"), fileURLToPath(entryUrl), "mcp"] } : { command: process.execPath, args: [fileURLToPath(entryUrl), "mcp"] };
            const urlFile = path.join(dataDirectory, ".canvas.url");
            const service = await startLocalServer({ dataDirectory, web, port, host: values.host, allowedHosts, skipThirdPartyPlugins: values["skip-plugins"], mcp: development ? mcp : undefined, auth }).catch(async (error) => {
                // Reuse an existing service running on the same directory instead of starting a second process.
                if (desktop || !(error instanceof StorageError && error.code === "WORKSPACE_LOCKED")) throw error;
                const url = await readFile(urlFile, "utf8").catch(() => "");
                if (!url || !await fetch(`${url}/health`).then((response) => response.ok, () => false)) throw error;
                return url;
            });
            if (typeof service === "string") {
                console.log(`Infinite Canvas is already running; using the existing service\nOpen address: ${service}\nData directory: ${dataDirectory}`);
                if (values.open) await open(service).catch(() => console.error("Could not open the browser automatically; copy the address above to open it."));
                return;
            }
            try {
                await writeFile(urlFile, service.url);
                saveConfig({ ...persistedConfig, url: service.url });
            } catch (error) {
                await service.close();
                throw error;
            }
            const stop = () => { void service.close().catch(() => { console.error("Something went wrong while saving on shutdown; keep the data directory and try again."); process.exitCode = 1; }).finally(() => { if (desktop && process.connected) process.disconnect(); }); };
            process.once("SIGINT", stop);
            process.once("SIGTERM", stop);
            if (desktop) {
                process.once("disconnect", stop);
                if (!process.connected) { await service.close(); return; }
                process.send!({ type: "ready", url: service.url }, (error: Error | null) => { if (error) stop(); });
                return;
            }
            console.log(`Infinite Canvas\nOpen address: ${service.url}\nData directory: ${dataDirectory}\nMCP address: ${service.url}/mcp`);
            console.log(JSON.stringify({ mcpServers: { "infinite-canvas": mcp } }, null, 2));
            if (values.open) await open(service.url).catch(() => console.error("Could not open the browser automatically; copy the address above to open it."));
        } else {
            throw new Error("INVALID_COMMAND");
        }
    } catch (error) {
        const code = error instanceof Error && "code" in error ? error.code : error instanceof Error ? error.message : "";
        const messages: Record<string, string> = {
            EADDRINUSE: "Port is already in use; stop the existing program or choose another port with --port.",
            ENOENT: "Required startup files were not found; check that the installation is complete.",
            INVALID_PORT: "Port must be an integer between 1 and 65535.",
            INVALID_COMMAND: "Unknown command; run infinite-canvas --help for usage.",
            AUTH_NOT_CONFIGURED: "Password login is not configured. Set INFINITE_CANVAS_AUTH_PASSWORD_HASH or run infinite-canvas auth set-password before serving on a non-loopback host or with non-local allowed hosts.",
            INVALID_PASSWORD_HASH: "The configured password hash is invalid; run infinite-canvas auth hash or infinite-canvas auth set-password to create a valid Argon2id hash.",
            INVALID_TRUSTED_PROXIES: "The configured trusted proxies contain an invalid IP address or CIDR range.",
            AUTH_PASSWORD_TOO_SHORT: "Password must be at least 8 characters long.",
            AUTH_PASSWORD_TOO_LONG: "Password must be at most 256 characters and 1024 bytes long.",
            AUTH_PASSWORD_MISMATCH: "Passwords do not match.",
            AUTH_CANCELLED: "Password entry cancelled.",
        };
        const message = error instanceof StorageError ? error.message : messages[String(code)] ?? "Could not start the canvas; check the command arguments and data directory permissions.";
        console.error(message);
        if (desktop && process.connected) process.send!({ type: "failed", code: String(code) }, () => { if (process.connected) process.disconnect(); });
        process.exitCode = 1;
    }
}

if (import.meta.url.endsWith("/cli.ts") && process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    await runCli({ directory: fileURLToPath(new URL("./ui/", import.meta.url)) }, import.meta.url);
}
