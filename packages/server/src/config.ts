import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const DEFAULT_PORT = 17371;
export const CONFIG_DIR = path.join(os.homedir(), ".infinite-canvas");
export const CONFIG_FILE = path.join(CONFIG_DIR, "canvas-mcp.json");
export const VERSION = readPackageVersion();
export const AGENT_PROMPT = fs.readFileSync(new URL("../agent-instructions.md", import.meta.url), "utf8");
export const LOCAL_HOSTNAMES = ["127.0.0.1", "localhost", "[::1]"] as const;

export type ServerConfig = { url: string; mcp?: { command: string; args: string[] }; allowedHosts?: string[]; auth?: { passwordHash?: string }; trustedProxies?: string[] };

function defaultUrl() {
    return `http://127.0.0.1:${Number(process.env.PORT) || DEFAULT_PORT}`;
}

function normalizeHostname(value: string): string | null {
    const raw = value.trim();
    if (!raw) return null;
    const candidate = raw.includes("://") ? raw : raw.startsWith("[") || raw.split(":").length > 2 ? `http://${raw.startsWith("[") ? raw : `[${raw}]`}` : `http://${raw}`;
    try {
        const url = new URL(candidate);
        if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) return null;
        const hostname = url.hostname.toLowerCase();
        return hostname === "*" ? null : hostname;
    } catch {
        return null;
    }
}

/** Normalizes configured host names/IPs; schemes, ports and trailing slashes are accepted and ignored. */
export function parseAllowedHosts(value: unknown): string[] {
    const entries = Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : [];
    const hosts = new Set<string>();
    for (const entry of entries) {
        if (typeof entry !== "string") continue;
        const host = normalizeHostname(entry);
        if (host) hosts.add(host);
    }
    return [...hosts];
}

/** Normalizes configured trusted proxy IPs/CIDR ranges; values are validated when the auth service is created. */
export function parseTrustedProxies(value: unknown): string[] {
    const entries = Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : [];
    const proxies = new Set<string>();
    for (const entry of entries) {
        if (typeof entry !== "string") continue;
        const proxy = entry.trim();
        if (proxy) proxies.add(proxy);
    }
    return [...proxies];
}

export function allowedHostSet(value?: readonly string[]) {
    return new Set<string>([...LOCAL_HOSTNAMES, ...parseAllowedHosts(value)]);
}

export function isAllowedHost(hostHeader: string | undefined, hosts: ReadonlySet<string>) {
    if (!hostHeader) return false;
    try {
        const url = new URL(`http://${hostHeader}`);
        if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) return false;
        return hosts.has(url.hostname.toLowerCase());
    } catch {
        return false;
    }
}

export function isSameOrigin(origin: string | undefined, hostHeader: string | undefined) {
    if (!origin) return true;
    if (!hostHeader) return false;
    try {
        const originUrl = new URL(origin);
        if (originUrl.protocol !== "http:" && originUrl.protocol !== "https:") return false;
        if (originUrl.username || originUrl.password || originUrl.pathname !== "/" || originUrl.search || originUrl.hash) return false;
        const hostUrl = new URL(`${originUrl.protocol}//${hostHeader}`);
        if (hostUrl.username || hostUrl.password || hostUrl.pathname !== "/" || hostUrl.search || hostUrl.hash) return false;
        return originUrl.host === hostUrl.host;
    } catch {
        return false;
    }
}

type OriginHeaders = {
    host?: string;
    origin?: string | string[];
    referer?: string | string[];
    "sec-fetch-site"?: string | string[];
};

function headerText(value: string | string[] | undefined): string | undefined {
    return Array.isArray(value) ? value.join(",") : value;
}

/** Allows browser requests only when any Origin, Referer or Sec-Fetch-Site context proves same-origin; headerless CLI/MCP requests pass. */
export function isSameOriginRequest(headers: OriginHeaders): boolean {
    const secFetchSite = headerText(headers["sec-fetch-site"]);
    if (secFetchSite !== undefined) {
        const site = secFetchSite.trim().toLowerCase();
        if (site !== "same-origin" && site !== "none") return false;
    }
    const origin = headerText(headers.origin);
    if (origin !== undefined) return origin !== "" && isSameOrigin(origin, headers.host);
    const referer = headerText(headers.referer);
    if (referer !== undefined) {
        try {
            const refererUrl = new URL(referer);
            if (refererUrl.protocol !== "http:" && refererUrl.protocol !== "https:") return false;
            if (refererUrl.username || refererUrl.password) return false;
            return isSameOrigin(refererUrl.origin, headers.host);
        } catch {
            return false;
        }
    }
    return true;
}

/** Reads the local service config, creating a default config if it does not exist. */
export function loadConfig(create = false): ServerConfig {
    try {
        const data = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8")) as Partial<ServerConfig>;
        const allowedHosts = parseAllowedHosts(data.allowedHosts);
        const trustedProxies = parseTrustedProxies(data.trustedProxies);
        const passwordHash = typeof data.auth?.passwordHash === "string" ? data.auth.passwordHash.trim() : "";
        return {
            url: typeof data.url === "string" ? data.url : defaultUrl(),
            ...(allowedHosts.length ? { allowedHosts } : {}),
            ...(passwordHash ? { auth: { passwordHash } } : {}),
            ...(trustedProxies.length ? { trustedProxies } : {}),
        };
    } catch {
        const config: ServerConfig = { url: defaultUrl() };
        if (create) saveConfig(config);
        return config;
    }
}

/** Writes the local service config to the user config directory. */
export function saveConfig(config: ServerConfig) {
    writeConfigFile(CONFIG_DIR, CONFIG_FILE, config);
}

/** Writes the config and enforces mode 0700 for the directory and 0600 for the file, including fixing existing permissive permissions. */
export function writeConfigFile(dir: string, file: string, config: ServerConfig) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(file, JSON.stringify(config, null, 2), { mode: 0o600 });
    fs.chmodSync(dir, 0o700);
    fs.chmodSync(file, 0o600);
}

/** Reads the local service version from the current package metadata. */
function readPackageVersion() {
    try {
        const pkg = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version?: string };
        return pkg.version || "0.0.0";
    } catch {
        return "0.0.0";
    }
}
