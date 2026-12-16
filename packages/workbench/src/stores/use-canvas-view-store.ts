import { create } from "zustand";
import { persist } from "zustand/middleware";

type CanvasViewStore = {
    miniMapOpen: boolean;
    setMiniMapOpen: (open: boolean) => void;
    toggleMiniMap: () => void;
};

export const useCanvasViewStore = create<CanvasViewStore>()(persist((set, get) => ({
    miniMapOpen: false,
    setMiniMapOpen: (miniMapOpen) => set({ miniMapOpen }),
    toggleMiniMap: () => set({ miniMapOpen: !get().miniMapOpen }),
}), {
    name: "infinite-canvas:canvas_view_v1",
    partialize: ({ miniMapOpen }) => ({ miniMapOpen }),
}));
