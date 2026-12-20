import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Input } from "@infinite-canvas/plugin-sdk/ui/input";
import { Copy, LoaderCircle, Network, Wifi } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { useCopyText } from "@workbench/hooks/use-copy-text";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { testLocalProxy } from "@workbench/services/api/local-proxy";
import { DEFAULT_LOCAL_PROXY_URL, LOCAL_PROXY_PACKAGE, normalizeLocalProxyUrl, useConfigStore } from "@workbench/stores/use-config-store";
import { SettingsNetworkSwitch } from "./settings-network-controls";
import "./config-network.css";

export function ConfigLocalProxy({ signal }: { signal: AbortSignal }) {
    const copyText = useCopyText();
    const [testing, setTesting] = useState(false);
    const pending = useRef<AbortController | null>(null);
    const config = useConfigStore((state) => state.config);
    const updateConfig = useConfigStore((state) => state.updateConfig);
    const address = config.proxyUrl;
    const command = localProxyCommand(address);
    useLayoutEffect(() => {
        setTesting(false);
        return () => { pending.current?.abort(); pending.current = null; };
    }, [signal, address]);

    const testProxy = async () => {
        if (signal.aborted || pending.current) return;
        const request = new AbortController();
        const requestSignal = AbortSignal.any([signal, request.signal]);
        pending.current = request;
        setTesting(true);
        try {
            const result = await testLocalProxy(config.proxyUrl, requestSignal);
            if (!requestSignal.aborted) toast.success(`Local proxy connection is working (${result})`, workbenchMessageOptions.success);
        } catch {
            if (!requestSignal.aborted) toast.error("Unable to connect to the local proxy. Make sure the command is running and the address is correct.", workbenchMessageOptions.error);
        } finally {
            if (pending.current === request) pending.current = null;
            if (!requestSignal.aborted) setTesting(false);
        }
    };

    return (
        <div className="settings-network">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <div id="local-proxy-title" className="flex items-center gap-2 font-heading text-base font-light">
                        <Network aria-hidden className="size-4 text-muted-foreground" />
                        Local proxy
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">Enable the local proxy when some services cannot be reached directly from the web page, so you can connect to models, sync files, and read remote assets.</div>
                </div>
                <SettingsNetworkSwitch aria-labelledby="local-proxy-title" checked={config.proxyEnabled} onCheckedChange={(checked) => updateConfig("proxyEnabled", checked)} />
            </div>
            <div className="fd-well mt-3 rounded-none border border-border px-3 py-2">
                <div className="mb-1 text-xs text-muted-foreground">First run the command below in a terminal and keep it running while using the canvas:</div>
                <div className="flex items-center justify-between gap-3">
                    <code className="min-w-0 truncate font-mono text-xs text-foreground">{command}</code>
                    <Button type="button" variant="ghost" size="xs" className="settings-command-copy" aria-label="Copy proxy start command" title="Copy proxy start command" onClick={() => void copyText(command)}><Copy aria-hidden className="size-3.5" /></Button>
                </div>
            </div>
            <div className="mb-6">
                <label htmlFor="local-proxy-address" className="mb-2 block w-fit text-sm text-label">Proxy address</label>
                <Input
                    id="local-proxy-address"
                    className="settings-network-field"
                    aria-describedby="local-proxy-address-hint"
                    value={address}
                    placeholder={DEFAULT_LOCAL_PROXY_URL}
                    onChange={(event) => updateConfig("proxyUrl", event.target.value)}
                    onBlur={(event) => {
                        updateConfig("proxyUrl", normalizeLocalProxyUrl(event.target.value) || DEFAULT_LOCAL_PROXY_URL);
                    }}
                />
                <p id="local-proxy-address-hint" className="min-h-6 text-sm text-muted-foreground">Must match the address printed after starting the command above.</p>
            </div>
            <Button type="button" variant="outline" className="mt-3" aria-busy={testing} aria-disabled={testing} onClick={() => void testProxy()}>
                {testing ? <LoaderCircle aria-hidden className="size-4 animate-spin motion-reduce:animate-none" /> : <Wifi aria-hidden className="size-4" />}Test connection
            </Button>
            <div className="mt-3 text-xs text-muted-foreground">For channels and WebDAV, still enter the real address, not the proxy address; turn off the switch to restore direct connections.</div>
        </div>
    );
}

function localProxyCommand(proxyUrl: string) {
    // Pinned to @latest because npx otherwise reuses whatever version it already cached.
    const args = [`pnpm dlx ${LOCAL_PROXY_PACKAGE}@latest`];
    try {
        const port = new URL(normalizeLocalProxyUrl(proxyUrl) || DEFAULT_LOCAL_PROXY_URL).port;
        if (port && port !== new URL(DEFAULT_LOCAL_PROXY_URL).port) args.push(`--port ${port}`);
    } catch {
        // Fall back to the default port.
    }
    if (/^https?:\/\//i.test(window.location.origin)) args.push(`--allow-origin ${window.location.origin}`);
    return args.join(" ");
}
