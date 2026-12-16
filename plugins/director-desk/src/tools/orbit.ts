import { defineCommand } from "@infinite-canvas/plugin-sdk";
import type { PluginAgentTool } from "@infinite-canvas/plugin-sdk";
import { z } from "zod";
import { applySceneLayout, sceneTargets } from "../api/camera-layouts";
import { orbitParameters } from "../layouts/orbit";

export const targetsTool: PluginAgentTool = { command: sceneTargets, readOnly: true, description: "List the IDs and names of objects in the current Director Desk scene that can be focused by cameras." };

export const orbitTool: PluginAgentTool = {
    description: "Add orbit cameras around the specified object in the current Director Desk scene. Read camera targets first to get the scene and object IDs.",
    command: defineCommand({ ...applySceneLayout, input: z.object({
        sceneId: z.string(), layoutId: z.literal("director-desk:orbit"), parameters: orbitParameters,
    }).strict() }),
};
