import { useEffect, useState } from "react";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Copy } from "lucide-react";

import { AgentBeam } from "@workbench/components/agent/agent-beam";
import { storage } from "@workbench/services/storage/runtime";
import { useCopyText } from "@workbench/hooks/use-copy-text";
import { useCanvasMcpStore } from "@workbench/stores/use-canvas-mcp-store";
import "./config-network.css";

const agentCommand = "npx -y @basketikun/infinite-canvas@latest serve";
const npxMcp = { command: "npx", args: ["-y", "@basketikun/infinite-canvas@latest", "mcp"] };

export function ConfigExternalAgent() {
    const copyText = useCopyText();
    const connected = useCanvasMcpStore((state) => state.connected);
    const enabled = useCanvasMcpStore((state) => state.enabled);
    const error = useCanvasMcpStore((state) => state.error);
    const [mcp, setMcp] = useState(npxMcp);
    useEffect(() => {
        if (storage.kind !== "server") return;
        const controller = new AbortController();
        fetch("/config", { signal: controller.signal })
            .then((response) => {
                if (!response.ok) throw new Error(`Config request failed with status ${response.status}`);
                return response.json();
            })
            .then((config) => { if (!controller.signal.aborted && config.mcp) setMcp(config.mcp); })
            .catch((loadError) => { if (!controller.signal.aborted) console.error("[settings] load agent config", loadError); });
        return () => controller.abort();
    }, []);
    const mcpConfig = JSON.stringify({ mcpServers: { "infinite-canvas": mcp } }, null, 2);
    const status = connected ? "Agent connection ready" : enabled && !error ? "Connecting…" : "Not connected";

    if (storage.kind !== "server") return (
        <div className="agent-connection settings-network generation-workspace-controls flex flex-col gap-4">
            <AgentBeam />
            <p className="text-muted-foreground">AI assistants such as Codex and Claude Code can only control the local-version canvas. Run the following command in a terminal on this machine, open the address it shows, then complete the setup in that page's Settings → Agent configuration.</p>
            <div className="flex min-w-0 items-start gap-1">
                <span className="min-w-0"><code className="break-all">{agentCommand}</code></span>
                <Button type="button" variant="ghost" size="xs" className="settings-command-copy" title="Copy start command" aria-label="Copy start command" onClick={() => void copyText(agentCommand, "Start command copied")}><Copy aria-hidden className="size-3.5" /></Button>
            </div>
            <p className="text-muted-foreground">Requires Node.js 22 or higher on this machine. Local-version works are saved in a local directory, separate from the works in this browser.</p>
        </div>
    );
    return (
        <div className="agent-connection settings-network generation-workspace-controls flex flex-col gap-4">
            <AgentBeam />
            <div className="flex flex-wrap items-center justify-between gap-2">
                <p role="status" className={`flex items-center gap-2 font-medium ${connected ? "text-(--canvas-status-success)" : enabled && !error ? "text-(--canvas-status-warning)" : "text-muted-foreground"}`}>
                    <span className={`size-2 rounded-full ${connected ? "bg-(--canvas-status-success)" : enabled && !error ? "motion-safe:animate-pulse bg-(--canvas-status-warning)" : "bg-muted-foreground/50"}`} />
                    {status}
                </p>
                <div className="flex gap-1">
                    <Button type="button" variant="ghost" size="sm" onClick={() => copyText(`Please help me connect the MCP for the current local canvas. Canvas address: ${window.location.origin}. The local program is already running; please reuse it and do not start a second service. Use the following mcpServers configuration and keep existing MCP configuration:\n${mcpConfig}\nAfter completing, call canvas_get_state to confirm the target page, and pass clientId and projectId in subsequent calls.`, "Setup instructions copied. Paste and send them to your AI.")}><Copy aria-hidden className="size-4" />Copy setup instructions</Button>
                    <Button type="button" variant="ghost" size="sm" aria-label={connected ? "Disconnect" : "Connect"} onClick={() => connected ? useCanvasMcpStore.getState().disconnect() : useCanvasMcpStore.getState().connect()}>{connected ? "Disconnect" : "Connect"}</Button>
                </div>
            </div>
            {error && <div role="alert" className="text-sm text-destructive">{error}</div>}
            <p className="text-muted-foreground">Add the following MCP configuration in your AI assistant, reload the AI assistant, and keep the current canvas open.</p>
            <section className="flex min-w-0 flex-col gap-2" aria-labelledby="local-agent-manual-setup">
                <div className="flex items-center justify-between gap-2">
                    <h3 id="local-agent-manual-setup" className="text-sm font-semibold">Manual setup</h3>
                    <Button type="button" variant="ghost" size="xs" onClick={() => void copyText(mcpConfig, "MCP configuration copied")}><Copy aria-hidden className="size-3.5" />Copy JSON</Button>
                </div>
                <pre className="whitespace-pre-wrap break-all text-xs leading-5">{mcpConfig}</pre>
                <p className="text-muted-foreground">Requires Node.js 22 or higher on this machine. When developing from source, you can also use the configuration printed in the startup terminal.</p>
            </section>
        </div>
    );
}
