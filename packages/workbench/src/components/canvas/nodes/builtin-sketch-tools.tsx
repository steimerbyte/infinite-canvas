import { CanvasNodeType } from "@infinite-canvas/shared/canvas/schema/canvas";
import { nodeDeleteTool, nodeInfoTool, registerBuiltinToolGroup } from "./builtin-tool-registry";

export function registerBuiltinSketchTools() {
    return registerBuiltinToolGroup({
        prefix: "sketch",
        appliesTo: [CanvasNodeType.Sketch],
        tools: [nodeInfoTool(), nodeDeleteTool()],
    });
}
