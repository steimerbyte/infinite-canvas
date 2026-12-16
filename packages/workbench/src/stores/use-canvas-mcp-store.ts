import { create } from "zustand";
import { storage } from "@workbench/services/storage/runtime";

export const canvasMcpClientId = crypto.randomUUID();

/** Only pages served by the local service can be operated by external agents; connect to the same-origin service. */
type CanvasMcpStore = {
    enabled: boolean;
    connected: boolean;
    error: string;
    attempt: number;
    setState: (patch: Partial<Pick<CanvasMcpStore, "connected" | "error">>) => void;
    connect: () => void;
    disconnect: () => void;
};

export const useCanvasMcpStore = create<CanvasMcpStore>()((set) => ({
    enabled: storage.kind === "server",
    connected: false,
    error: "",
    attempt: 0,
    setState: (patch) => set(patch),
    connect: () => set((state) => ({ enabled: true, connected: false, error: "", attempt: state.attempt + 1 })),
    disconnect: () => set({ enabled: false, connected: false, error: "" }),
}));
