import { create } from "zustand";

interface ComposerStore {
  draft: string;
  focusRequestKey: number;
  setDraft: (draft: string) => void;
  clearDraft: () => void;
  requestFocus: () => void;
  primeWorkflowCommand: (name: string) => void;
}

export const useComposerStore = create<ComposerStore>((set) => ({
  draft: "",
  focusRequestKey: 0,
  setDraft: (draft) => {
    set({ draft });
  },
  clearDraft: () => {
    set({ draft: "" });
  },
  requestFocus: () => {
    set((state) => ({ focusRequestKey: state.focusRequestKey + 1 }));
  },
  primeWorkflowCommand: (name) => {
    set((state) => ({
      draft: `/${name} `,
      focusRequestKey: state.focusRequestKey + 1,
    }));
  },
}));
