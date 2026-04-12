import { create } from "zustand";

interface UiStore {
  sidebarOpen: boolean;
  sidebarWidth: number;
  settingsOpen: boolean;
  commandPaletteOpen: boolean;
  extensionDialogOpen: boolean;
  utilityStatus: "ready" | "crashed" | "restarting";
  setSidebarOpen: (open: boolean) => void;
  toggleSidebar: () => void;
  setSidebarWidth: (width: number) => void;
  setSettingsOpen: (open: boolean) => void;
  toggleSettings: () => void;
  setCommandPaletteOpen: (open: boolean) => void;
  toggleCommandPalette: () => void;
  setExtensionDialogOpen: (open: boolean) => void;
  setUtilityStatus: (status: "ready" | "crashed" | "restarting") => void;
}

export const useUiStore = create<UiStore>((set) => ({
  sidebarOpen: true,
  sidebarWidth: 280,
  settingsOpen: false,
  commandPaletteOpen: false,
  extensionDialogOpen: false,
  utilityStatus: "ready",
  setSidebarOpen: (sidebarOpen) => {
    set({ sidebarOpen });
  },
  toggleSidebar: () => {
    set((state) => ({ sidebarOpen: !state.sidebarOpen }));
  },
  setSidebarWidth: (sidebarWidth) => {
    set({ sidebarWidth: Math.max(200, Math.min(500, sidebarWidth)) });
  },
  setSettingsOpen: (settingsOpen) => {
    set({ settingsOpen });
  },
  toggleSettings: () => {
    set((state) => ({ settingsOpen: !state.settingsOpen }));
  },
  setCommandPaletteOpen: (commandPaletteOpen) => {
    set({ commandPaletteOpen });
  },
  toggleCommandPalette: () => {
    set((state) => ({ commandPaletteOpen: !state.commandPaletteOpen }));
  },
  setExtensionDialogOpen: (extensionDialogOpen) => {
    set({ extensionDialogOpen });
  },
  setUtilityStatus: (utilityStatus) => {
    set({ utilityStatus });
  },
}));
