const messages: Record<string, string> = {
    CANVAS_DISCONNECTED: "The target page has disconnected. Reconnect and try again.",
    CANVAS_NOT_OPEN: "Open a specific canvas before performing this operation.",
    CANVAS_CHANGED: "The current canvas has changed. Read the target canvas again before continuing.",
    CANVAS_TIMEOUT: "The canvas has not returned a result yet. Check its actual state first and do not submit the generation again.",
    UNKNOWN_TOOL: "This tool does not exist. Reload the tool list.",
    TOOL_CANCELLED: "This tool call has been stopped.",
    INVALID_ARGUMENTS: "The arguments do not meet the tool's requirements. Adjust them according to the tool description.",
    INVALID_PATH: "Provide a path for a page on this site.",
    NODE_NOT_FOUND: "Some nodes no longer exist. Read the canvas again and use existing node IDs.",
    STORAGE_UNAVAILABLE: "The canvas has not been saved yet. Make sure the save location is available and try again.",
    CONNECTION_ID_EXISTS: "The connection ID already exists. Use a new ID.",
    NODE_ID_EXISTS: "The node ID already exists. Use a new ID.",
    GROUP_NOT_FOUND: "The specified group does not exist, or the selected nodes are not grouped.",
    GROUP_REQUIRES_MEMBERS: "A group needs at least two members. Add more nodes.",
    GROUP_MEMBER_INVALID: "Members must be regular nodes that exist on the current canvas; groups cannot be members.",
    GROUP_CONNECTION_TARGET: "A group can only be a connection source. Connect to a node that should be generated.",
    ASSET_NOT_FOUND: "The specified asset does not exist. Query the asset list again.",
    REFERENCE_IMAGE_MISSING: "This reference image cannot be found in the current project. Select or upload it again.",
    CANVAS_TOOL_FAILED: "The operation did not complete. Check the current canvas and arguments and try again.",
};

export function canvasToolError(error: unknown) {
    const value = error instanceof Error ? error.name === "ZodError" ? "INVALID_ARGUMENTS" : "code" in error && typeof error.code === "string" ? error.code : error.message : "CANVAS_TOOL_FAILED";
    const code = Object.hasOwn(messages, value) ? value : "CANVAS_TOOL_FAILED";
    return { code, message: messages[code] };
}
