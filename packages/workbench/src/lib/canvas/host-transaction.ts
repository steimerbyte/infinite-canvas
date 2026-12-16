import type { CanvasSnapshot, CanvasTransactionOptions, PluginCanvas } from "@infinite-canvas/plugin-sdk";
import type { CanvasDocumentOp } from "@infinite-canvas/shared/canvas/ops/apply";
import { PluginError } from "@infinite-canvas/shared/plugins";

// Only business commands registered by the host can synchronously receive files already validated by that command; the callback is not exposed on public plugin objects.
export const hostTransactions = new WeakMap<PluginCanvas, (ops: CanvasDocumentOp[], options?: CanvasTransactionOptions) => CanvasSnapshot>();

export function commitHostTransaction(canvas: PluginCanvas, ops: CanvasDocumentOp[], options?: CanvasTransactionOptions) {
    const commit = hostTransactions.get(canvas);
    if (!commit) throw new PluginError("PLUGIN_INACTIVE");
    return commit(ops, options);
}
