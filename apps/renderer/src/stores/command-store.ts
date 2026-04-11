import { create } from "zustand";
import type { SlashCommandInfo } from "@picode/shared";

const api = window.piCode;

interface CommandStore {
  commands: SlashCommandInfo[];
  loading: boolean;
  loadCommands: (sessionPath: string) => Promise<void>;
  clear: () => void;
}

export const useCommandStore = create<CommandStore>((set) => ({
  commands: [],
  loading: false,
  loadCommands: async (sessionPath) => {
    set({ loading: true });
    try {
      const commands = await api.getCommands(sessionPath);
      set({ commands, loading: false });
    } catch {
      set({ commands: [], loading: false });
    }
  },
  clear: () => set({ commands: [], loading: false }),
}));
