import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Search } from "lucide-react";
import { Input } from "@infinite-canvas/plugin-sdk/ui/input";
import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";
import { CanvasNodeType, type CanvasNodeData } from "@infinite-canvas/shared/canvas/schema/canvas";
import { assetKindLabels } from "@workbench/constant/labels";
import { getNodeDefinition } from "@workbench/lib/canvas/node-registry";
import { CanvasDialog } from "./canvas-dialog";

export type QuickOpenCommand = {
    id: string;
    title: string;
    disabled?: boolean;
    run: () => void;
};

type CanvasQuickOpenProps = {
    open: boolean;
    onClose: () => void;
    nodes: readonly CanvasNodeData[];
    commands: readonly QuickOpenCommand[];
    onSelectNode: (nodeId: string) => void;
};

type QuickOpenResult =
    | { kind: "node"; key: string; node: CanvasNodeData }
    | { kind: "command"; key: string; command: QuickOpenCommand };

function nodeTypeLabel(type: string) {
    return type === CanvasNodeType.Group ? "Group" : [CanvasNodeType.Image, CanvasNodeType.Video, CanvasNodeType.Audio, CanvasNodeType.Text].includes(type as CanvasNodeType)
        ? assetKindLabels[type]
        : getNodeDefinition(type)?.title || type;
}

function isSelectable(result: QuickOpenResult | undefined) {
    return Boolean(result && (result.kind === "node" || !result.command.disabled));
}

function firstSelectableIndex(results: readonly QuickOpenResult[]) {
    return results.findIndex(isSelectable);
}

export function CanvasQuickOpen({ open, onClose, nodes, commands, onSelectNode }: CanvasQuickOpenProps) {
    return (
        <CanvasDialog title="Quick open" hideTitle width={520} open={open} onClose={onClose}>
            {open ? <QuickOpenBody onClose={onClose} nodes={nodes} commands={commands} onSelectNode={onSelectNode} /> : null}
        </CanvasDialog>
    );
}

function QuickOpenBody({ onClose, nodes, commands, onSelectNode }: Omit<CanvasQuickOpenProps, "open">) {
    const baseId = useId().replace(/:/g, "");
    const listboxId = `${baseId}-listbox`;
    const inputRef = useRef<HTMLInputElement>(null);
    const optionRefs = useRef<Array<HTMLDivElement | null>>([]);
    const [query, setQuery] = useState("");
    const normalizedQuery = query.trim().toLowerCase();
    const matchedNodes = useMemo(() => nodes.filter((node) => {
        if (!normalizedQuery) return true;
        return [node.title, node.type, node.metadata?.content, node.metadata?.prompt].some((value) => value && value.toLowerCase().includes(normalizedQuery));
    }), [nodes, normalizedQuery]);
    const matchedCommands = useMemo(() => commands.filter((command) => !normalizedQuery || command.title.toLowerCase().includes(normalizedQuery)), [commands, normalizedQuery]);
    const results = useMemo<QuickOpenResult[]>(() => [
        ...matchedNodes.map((node): QuickOpenResult => ({ kind: "node", key: `node:${node.id}`, node })),
        ...matchedCommands.map((command): QuickOpenResult => ({ kind: "command", key: `command:${command.id}`, command })),
    ], [matchedNodes, matchedCommands]);
    const [selectedIndex, setSelectedIndex] = useState(() => firstSelectableIndex(results));
    const activeIndex = isSelectable(results[selectedIndex]) ? selectedIndex : firstSelectableIndex(results);
    const optionId = (index: number) => `${baseId}-option-${index}`;

    useEffect(() => {
        inputRef.current?.focus();
    }, []);

    useEffect(() => {
        if (activeIndex < 0) return;
        optionRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" });
    }, [activeIndex]);

    const execute = (result: QuickOpenResult | undefined) => {
        if (!result || !isSelectable(result)) return;
        onClose();
        if (result.kind === "node") onSelectNode(result.node.id);
        else result.command.run();
    };

    const moveSelection = (direction: 1 | -1) => {
        if (!results.length) return;
        for (let index = activeIndex + direction; index >= 0 && index < results.length; index += direction) {
            if (isSelectable(results[index])) {
                setSelectedIndex(index);
                return;
            }
        }
    };

    const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "ArrowDown") {
            event.preventDefault();
            moveSelection(1);
        } else if (event.key === "ArrowUp") {
            event.preventDefault();
            moveSelection(-1);
        } else if (event.key === "Home") {
            event.preventDefault();
            const index = firstSelectableIndex(results);
            if (index >= 0) setSelectedIndex(index);
        } else if (event.key === "End") {
            event.preventDefault();
            const index = results.findLastIndex(isSelectable);
            if (index >= 0) setSelectedIndex(index);
        } else if (event.key === "Enter") {
            event.preventDefault();
            execute(results[activeIndex]);
        }
    };

    const renderOption = (result: QuickOpenResult, index: number) => {
        const disabled = result.kind === "command" && Boolean(result.command.disabled);
        const selected = index === activeIndex;
        return (
            <div
                key={result.key}
                id={optionId(index)}
                ref={(element) => { optionRefs.current[index] = element; }}
                role="option"
                aria-selected={selected}
                aria-disabled={disabled || undefined}
                className={cn("flex cursor-pointer items-center justify-between gap-3 rounded-none border-l-2 border-transparent px-2 py-1.5 text-sm transition-colors duration-200 ease-[var(--ease-terminal)]", selected && "border-highlight bg-highlight-soft text-foreground", disabled && "cursor-default opacity-45")}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => execute(result)}
            >
                {result.kind === "node" ? (
                    <>
                        <span className="line-clamp-1 min-w-0 flex-1">{result.node.title || "Untitled node"}</span>
                        <span className="shrink-0 font-mono text-[11px] fd-nums text-faint">{nodeTypeLabel(result.node.type)}</span>
                    </>
                ) : <span className="line-clamp-1 min-w-0 flex-1">{result.command.title}</span>}
            </div>
        );
    };

    const nodeCount = matchedNodes.length;
    const hasResults = results.length > 0;

    return (
        <>
            <div className="mb-2 pr-12">
                <h2 className="fd-display text-xl leading-tight text-foreground">Quick open</h2>
            </div>
            <div className="relative">
                <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                    ref={inputRef}
                    autoFocus
                    role="combobox"
                    aria-expanded={true}
                    aria-controls={listboxId}
                    aria-activedescendant={activeIndex >= 0 ? optionId(activeIndex) : undefined}
                    aria-autocomplete="list"
                    aria-label="Search nodes and commands"
                    placeholder="Search nodes and commands…"
                    className="h-9 pl-8 text-sm"
                    value={query}
                    onChange={(event) => { setQuery(event.target.value); setSelectedIndex(0); }}
                    onKeyDown={handleKeyDown}
                />
            </div>
            <div className="thin-scrollbar mt-3 max-h-[60vh] overflow-y-auto border-t border-border pt-2">
                <div id={listboxId} role="listbox" aria-label="Quick open results" className="space-y-1">
                    {matchedNodes.length ? (
                        <div role="group" aria-label="Nodes">
                            <div aria-hidden className="px-2 pb-1 pt-1.5 fd-micro text-faint">Nodes</div>
                            {results.slice(0, nodeCount).map((result, index) => renderOption(result, index))}
                        </div>
                    ) : null}
                    {matchedCommands.length ? (
                        <div role="group" aria-label="Commands">
                            <div aria-hidden className="px-2 pb-1 pt-1.5 fd-micro text-faint">Commands</div>
                            {results.slice(nodeCount).map((result, offset) => renderOption(result, nodeCount + offset))}
                        </div>
                    ) : null}
                    {!hasResults ? <div className="px-2 py-6 text-center text-sm text-muted-foreground">No matching nodes or commands</div> : null}
                </div>
            </div>
        </>
    );
}
