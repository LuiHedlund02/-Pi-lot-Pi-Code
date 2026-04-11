/// <reference lib="dom" />

import { contextBridge, ipcRenderer } from "electron";
import type { ElementInfo } from "@picode/shared";

type HoverInfo = Pick<ElementInfo, "selector" | "tagName" | "breadcrumb" | "boundingRect">;

type PiAnnotationApi = {
  setInspectMode: (enabled: boolean) => void;
  clearHighlights: () => void;
};

declare global {
  interface Window {
    __piAnnotation: PiAnnotationApi;
  }
}

const HIGHLIGHT_ID = "__pi-preview-highlight__";
const STYLE_KEYS = [
  "color",
  "backgroundColor",
  "fontSize",
  "fontFamily",
  "padding",
  "margin",
  "display",
  "position",
  "width",
  "height",
] as const;

let inspectMode = false;
let hoveredElement: Element | null = null;
let overlayElement: HTMLDivElement | null = null;

function escapeIdentifier(value: string): string {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(value);
  }

  return value.replace(/[^a-zA-Z0-9_-]/g, (char) => `\\${char}`);
}

function truncateText(value: string | null | undefined, limit = 200): string {
  const text = value?.replace(/\s+/g, " ").trim() ?? "";
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
}

function getTargetElement(target: EventTarget | null): Element | null {
  if (target instanceof Element) {
    return target;
  }

  if (target instanceof Node) {
    return target.parentElement;
  }

  return null;
}

function getElementFromPoint(event: MouseEvent): Element | null {
  return document.elementFromPoint(event.clientX, event.clientY) ?? getTargetElement(event.target);
}

function getNthChildSelector(element: Element): string {
  const parent = element.parentElement;
  if (!parent) {
    return "";
  }

  const index = Array.from(parent.children).indexOf(element) + 1;
  return index > 0 ? `:nth-child(${index})` : "";
}

function buildSelectorSegment(element: Element): string {
  const tagName = element.tagName.toLowerCase();
  const htmlElement = element as HTMLElement;

  if (htmlElement.id) {
    return `${tagName}#${escapeIdentifier(htmlElement.id)}`;
  }

  const classes = Array.from(htmlElement.classList)
    .filter(Boolean)
    .slice(0, 2)
    .map((className) => `.${escapeIdentifier(className)}`)
    .join("");

  return `${tagName}${classes}${getNthChildSelector(element)}`;
}

function getUniqueSelector(element: Element): string {
  const htmlElement = element as HTMLElement;
  if (htmlElement.id) {
    return `#${escapeIdentifier(htmlElement.id)}`;
  }

  const segments: string[] = [];
  let current: Element | null = element;

  while (current) {
    segments.unshift(buildSelectorSegment(current));
    const selector = segments.join(" > ");

    try {
      if (document.querySelectorAll(selector).length === 1) {
        return selector;
      }
    } catch {
      // Ignore selector parsing errors and continue building a safer path.
    }

    current = current.parentElement;
  }

  return segments.join(" > ");
}

function getBreadcrumb(element: Element): string {
  const segments: string[] = [];
  let current: Element | null = element;

  while (current) {
    const htmlElement = current as HTMLElement;
    const tagName = current.tagName.toLowerCase();
    const idPart = htmlElement.id ? `#${htmlElement.id}` : "";
    const classPart = Array.from(htmlElement.classList)
      .filter(Boolean)
      .slice(0, 2)
      .map((className) => `.${className}`)
      .join("");

    segments.unshift(`${tagName}${idPart}${classPart}`);

    if (tagName === "body") {
      break;
    }

    current = current.parentElement;
  }

  return segments.join(" > ");
}

function getBoundingRect(element: Element): ElementInfo["boundingRect"] {
  const rect = element.getBoundingClientRect();
  return {
    x: rect.x,
    y: rect.y,
    width: rect.width,
    height: rect.height,
  };
}

function getComputedStyleSubset(element: Element): Record<string, string> {
  const styles = window.getComputedStyle(element);

  return Object.fromEntries(STYLE_KEYS.map((key) => [key, styles[key]]));
}

function getElementInfo(element: Element): ElementInfo {
  const htmlElement = element as HTMLElement;

  return {
    selector: getUniqueSelector(element),
    tagName: element.tagName.toLowerCase(),
    textContent: truncateText(htmlElement.innerText || htmlElement.textContent),
    classList: Array.from(htmlElement.classList),
    boundingRect: getBoundingRect(element),
    computedStyles: getComputedStyleSubset(element),
    breadcrumb: getBreadcrumb(element),
  };
}

function getHoverInfo(element: Element): HoverInfo {
  const info = getElementInfo(element);
  return {
    selector: info.selector,
    tagName: info.tagName,
    breadcrumb: info.breadcrumb,
    boundingRect: info.boundingRect,
  };
}

function ensureOverlay(): HTMLDivElement {
  if (overlayElement?.isConnected) {
    return overlayElement;
  }

  const overlay = document.createElement("div");
  overlay.id = HIGHLIGHT_ID;
  overlay.setAttribute(
    "style",
    [
      "position: fixed",
      "pointer-events: none",
      "z-index: 2147483647",
      "border: 2px solid rgba(59, 130, 246, 0.95)",
      "background: rgba(59, 130, 246, 0.16)",
      "border-radius: 4px",
      "box-sizing: border-box",
      "display: none",
      "left: 0",
      "top: 0",
      "width: 0",
      "height: 0",
    ].join("; "),
  );

  (document.documentElement ?? document.body).appendChild(overlay);
  overlayElement = overlay;
  return overlay;
}

function hideOverlay(): void {
  if (!overlayElement) {
    return;
  }

  overlayElement.style.display = "none";
}

function removeOverlay(): void {
  overlayElement?.remove();
  overlayElement = null;
}

function updateOverlay(element: Element | null): void {
  if (!element) {
    hideOverlay();
    return;
  }

  const rect = element.getBoundingClientRect();
  const overlay = ensureOverlay();

  overlay.style.display = rect.width > 0 && rect.height > 0 ? "block" : "none";
  overlay.style.left = `${rect.left}px`;
  overlay.style.top = `${rect.top}px`;
  overlay.style.width = `${rect.width}px`;
  overlay.style.height = `${rect.height}px`;
}

function handleMouseMove(event: MouseEvent): void {
  if (!inspectMode) {
    return;
  }

  const element = getElementFromPoint(event);
  const previousElement = hoveredElement;
  hoveredElement = element;
  updateOverlay(element);

  if (element && element !== previousElement) {
    ipcRenderer.sendToHost("element-hovered", getHoverInfo(element));
  }
}

function handleClick(event: MouseEvent): void {
  if (!inspectMode) {
    return;
  }

  const element = getElementFromPoint(event);
  if (!element) {
    return;
  }

  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation();
  ipcRenderer.sendToHost("element-selected", getElementInfo(element));
}

function handleViewportChange(): void {
  if (!inspectMode) {
    return;
  }

  updateOverlay(hoveredElement);
}

function addInspectListeners(): void {
  document.addEventListener("mousemove", handleMouseMove, true);
  document.addEventListener("click", handleClick, true);
  window.addEventListener("scroll", handleViewportChange, true);
  window.addEventListener("resize", handleViewportChange);
}

function removeInspectListeners(): void {
  document.removeEventListener("mousemove", handleMouseMove, true);
  document.removeEventListener("click", handleClick, true);
  window.removeEventListener("scroll", handleViewportChange, true);
  window.removeEventListener("resize", handleViewportChange);
}

function clearHighlights(): void {
  hoveredElement = null;
  removeOverlay();
}

function setInspectMode(enabled: boolean): void {
  if (inspectMode === enabled) {
    return;
  }

  inspectMode = enabled;

  if (inspectMode) {
    addInspectListeners();
    ensureOverlay();
    return;
  }

  removeInspectListeners();
  hoveredElement = null;
  hideOverlay();
}

contextBridge.exposeInMainWorld("__piAnnotation", {
  setInspectMode,
  clearHighlights,
});

ipcRenderer.on("inspect-mode", (_event, enabled: boolean) => {
  setInspectMode(Boolean(enabled));
});

ipcRenderer.on("clear-highlights", () => {
  clearHighlights();
});
