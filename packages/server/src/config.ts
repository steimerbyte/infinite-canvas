import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const DEFAULT_PORT = 17371;
export const CONFIG_DIR = path.join(os.homedir(), ".infinite-canvas");
export const CONFIG_FILE = path.join(CONFIG_DIR, "canvas-mcp.json");
export const VERSION = readPackageVersion();
export const AGENT_PROMPT = fs.readFileSync(new URL("../agent-instructions.md", import.meta.url), "utf8");

export type ServerConfig = { url: string; mcp?: { command: string; args: string[] } };

/** Reads the local service config, creating a default config if it does not exist. */
export function loadConfig(create = false): ServerConfig {
    try {
        const { url } = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8")) as ServerConfig;
        return { url };
    } catch {
        const config = { url: `http://127.0.0.1:${Number(process.env.PORT) || DEFAULT_PORT}` };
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
