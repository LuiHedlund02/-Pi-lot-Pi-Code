import { api } from "../api";
import type { Annotation, ElementInfo, PreviewUrlSource } from "@picode/shared";
import { create } from "zustand";

type SetUrlOptions = {
  source?: PreviewUrlSource;
  workspaceId?: string | null;
};

let detectRequestToken = 0;

interface PreviewStore {
  isOpen: boolean;
  url: string;
  urlSource: PreviewUrlSource | null;
  urlWorkspaceId: string | null;
  inspectMode: boolean;
  annotations: Annotation[];
  hoveredElement: ElementInfo | null;
  previewStatus: "closed" | "loading" | "ready" | "crashed" | "unresponsive";
  panelWidthPercent: number;
  preloadPath: string | null;
  detecting: boolean;
  lastError: string | null;

  openPreview: () => void;
  closePreview: () => void;
  togglePreview: () => void;
  setUrl: (url: string, options?: SetUrlOptions) => void;
  detectServer: (workspaceCwd: string, workspaceId?: string | null) => Promise<boolean>;
  setDetecting: (detecting: boolean) => void;
  setLastError: (error: string | null) => void;
  setInspectMode: (enabled: boolean) => void;
  toggleInspectMode: () => void;
  addAnnotation: (element: ElementInfo, comment: string, screenshotCrop?: string) => void;
  updateAnnotationComment: (id: string, comment: string) => void;
  removeAnnotation: (id: string) => void;
  clearAnnotations: () => void;
  markAnnotationStale: (id: string) => void;
  setHoveredElement: (element: ElementInfo | null) => void;
  setPreviewStatus: (status: PreviewStore["previewStatus"]) => void;
  setPanelWidthPercent: (width: number) => void;
  setPreloadPath: (path: string) => void;
}

export const usePreviewStore = create<PreviewStore>((set, get) => ({
  isOpen: false,
  url: "",
  urlSource: null,
  urlWorkspaceId: null,
  inspectMode: false,
  annotations: [],
  hoveredElement: null,
  previewStatus: "closed",
  panelWidthPercent: 50,
  preloadPath: null,
  detecting: false,
  lastError: null,
  openPreview: () => {
    set((state) => ({
      isOpen: true,
      previewStatus: state.url ? "loading" : state.previewStatus,
    }));
  },
  closePreview: () => {
    set({ isOpen: false, inspectMode: false, hoveredElement: null, previewStatus: "closed" });
  },
  togglePreview: () => {
    set((state) => ({
      isOpen: !state.isOpen,
      inspectMode: state.isOpen ? false : state.inspectMode,
      hoveredElement: state.isOpen ? null : state.hoveredElement,
      previewStatus: state.isOpen ? "closed" : (state.url ? "loading" : state.previewStatus),
    }));
  },
  setUrl: (url, options) => {
    const nextUrl = url.trim();
    set({
      url: nextUrl,
      urlSource: nextUrl ? options?.source ?? "manual" : null,
      urlWorkspaceId: nextUrl ? options?.workspaceId ?? null : null,
      lastError: null,
      previewStatus: nextUrl ? "loading" : "closed",
    });
  },
  detectServer: async (workspaceCwd, workspaceId) => {
    const requestToken = ++detectRequestToken;
    set({ detecting: true, lastError: null });

    try {
      const result = await api.detectDevServer(workspaceCwd);
      if (requestToken !== detectRequestToken) {
        return false;
      }

      if (result?.url) {
        get().setUrl(result.url, { source: "detected", workspaceId });
        return true;
      }

      set((state) => {
        if (requestToken !== detectRequestToken) {
          return state;
        }

        const shouldClearStaleDetectedUrl =
          state.urlSource === "detected"
          && state.url.trim().length > 0
          && (state.urlWorkspaceId ?? null) !== (workspaceId ?? null);

        return shouldClearStaleDetectedUrl
          ? {
              url: "",
              urlSource: null,
              urlWorkspaceId: null,
              previewStatus: "closed",
              lastError: "No dev server detected. Try ports 3000, 5173, 8080… or enter a URL manually.",
            }
          : {
              lastError: "No dev server detected. Try ports 3000, 5173, 8080… or enter a URL manually.",
            };
      });
      return false;
    } catch (error) {
      if (requestToken !== detectRequestToken) {
        return false;
      }

      const message = error instanceof Error ? error.message : "Failed to detect dev server.";
      set((state) => {
        if (requestToken !== detectRequestToken) {
          return state;
        }

        const shouldClearStaleDetectedUrl =
          state.urlSource === "detected"
          && state.url.trim().length > 0
          && (state.urlWorkspaceId ?? null) !== (workspaceId ?? null);

        return shouldClearStaleDetectedUrl
          ? {
              url: "",
              urlSource: null,
              urlWorkspaceId: null,
              previewStatus: "closed",
              lastError: message,
            }
          : {
              lastError: message,
            };
      });
      return false;
    } finally {
      if (requestToken === detectRequestToken) {
        set({ detecting: false });
      }
    }
  },
  setDetecting: (detecting) => {
    set({ detecting });
  },
  setLastError: (lastError) => {
    set({ lastError });
  },
  setInspectMode: (inspectMode) => {
    set({ inspectMode });
  },
  toggleInspectMode: () => {
    set((state) => ({ inspectMode: !state.inspectMode }));
  },
  addAnnotation: (element, comment, screenshotCrop) => {
    set((state) => ({
      annotations: [
        ...state.annotations,
        {
          id: crypto.randomUUID(),
          element,
          comment,
          screenshotCrop,
          isStale: false,
          createdAt: Date.now(),
        },
      ],
    }));
  },
  updateAnnotationComment: (id, comment) => {
    set((state) => ({
      annotations: state.annotations.map((annotation) =>
        annotation.id === id ? { ...annotation, comment } : annotation,
      ),
    }));
  },
  removeAnnotation: (id) => {
    set((state) => ({ annotations: state.annotations.filter((annotation) => annotation.id !== id) }));
  },
  clearAnnotations: () => {
    set({ annotations: [] });
  },
  markAnnotationStale: (id) => {
    set((state) => ({
      annotations: state.annotations.map((annotation) =>
        annotation.id === id ? { ...annotation, isStale: true } : annotation,
      ),
    }));
  },
  setHoveredElement: (hoveredElement) => {
    set({ hoveredElement });
  },
  setPreviewStatus: (previewStatus) => {
    set({ previewStatus });
  },
  setPanelWidthPercent: (panelWidthPercent) => {
    set({ panelWidthPercent: Math.max(20, Math.min(80, panelWidthPercent)) });
  },
  setPreloadPath: (preloadPath) => {
    set({ preloadPath });
  },
}));
