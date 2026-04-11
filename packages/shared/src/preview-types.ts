// ── Preview IPC channels ──────────────────────────────────────────

export const PI_PREVIEW_CHANNEL_PREFIX = "pi:preview:" as const;
export const PI_PREVIEW_ELEMENT_HOVERED_CHANNEL = "pi:preview:element-hovered" as const;
export const PI_PREVIEW_ELEMENT_SELECTED_CHANNEL = "pi:preview:element-selected" as const;

// ── Element & Annotation data models ─────────────────────────────

export interface ElementInfo {
  /** Unique CSS selector generated via shortest-unique-selector */
  selector: string;
  /** Element tag name (lowercase) */
  tagName: string;
  /** Text content (truncated to 200 chars) */
  textContent: string;
  /** CSS class list */
  classList: string[];
  /** Bounding rect relative to viewport */
  boundingRect: { x: number; y: number; width: number; height: number };
  /** Subset of computed styles */
  computedStyles: Record<string, string>;
  /** Human-readable breadcrumb path (e.g., "body > main > .card > h2") */
  breadcrumb: string;
}

export interface Annotation {
  id: string;
  element: ElementInfo;
  comment: string;
  /** Base64 JPEG of the element region */
  screenshotCrop?: string;
  isStale: boolean;
  createdAt: number;
}

export interface PreviewStatus {
  state: "closed" | "loading" | "ready" | "crashed" | "unresponsive";
  url: string | null;
}
