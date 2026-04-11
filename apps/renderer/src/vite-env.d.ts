/// <reference types="vite/client" />

import type { PiCodeBridge } from "@picode/shared";

declare global {
  interface Window {
    piCode: PiCodeBridge;
  }
}

export {};
