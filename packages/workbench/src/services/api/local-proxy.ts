import { parse } from "semver";
import { LOCAL_PROXY_PACKAGE, normalizeLocalProxyUrl } from "@workbench/stores/use-config-store";

/** The proxy answers its root path with its own identity payload, which doubles as a reachability check. */
export async function testLocalProxy(proxyUrl: string, signal: AbortSignal) {
    const base = normalizeLocalProxyUrl(proxyUrl);
    if (!base) throw new Error("Enter the local proxy address first.");
    const response = await fetch(`${base}/`, { cache: "no-store", signal }).catch((cause) => {
        signal.throwIfAborted();
        throw new Error("Could not connect to the local proxy. Run the command above first, confirm the proxy address is correct, and try again.", { cause });
    });
    const data = response.ok ? await response.json().catch(() => null) : null;
    signal.throwIfAborted();
    const version = typeof data?.version === "string" ? parse(data.version) : null;
    if (data?.app !== "infinite-canvas" || data.proxy !== LOCAL_PROXY_PACKAGE || !version) throw new Error("Could not connect to the local proxy. Make sure the command is running and the address is correct.");
    return `${LOCAL_PROXY_PACKAGE} v${version.major}.${version.minor}.${version.patch}`;
}
