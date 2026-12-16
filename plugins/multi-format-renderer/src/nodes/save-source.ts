import type { CanvasNodeContext } from "@infinite-canvas/plugin-sdk";

/** React does not await the Promise returned by input events; show a hint in the still-open editor when the write is rejected. */
export function saveSource(ctx: CanvasNodeContext, input: HTMLTextAreaElement) {
    input.setCustomValidity("");
    void ctx.updateMetadata({ content: input.value }).catch((error) => {
        if (ctx.scope.signal.aborted || !input.isConnected) return;
        console.error("[multi-format-renderer] save source", error);
        input.setCustomValidity("Content could not be saved. Please edit again.");
        input.reportValidity();
    });
}
