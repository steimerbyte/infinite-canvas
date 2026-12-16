import { FileText, Images, Maximize2, MessageSquare } from "lucide-react";

export const navigationTools = [
    {
        slug: "canvas",
        label: "Canvas",
        icon: Maximize2,
    },
    {
        slug: "create",
        label: "Create",
        icon: MessageSquare,
    },
    {
        slug: "assets",
        label: "Assets",
        icon: Images,
    },
    {
        slug: "prompts",
        label: "Prompts",
        icon: FileText,
    },
] as const;
