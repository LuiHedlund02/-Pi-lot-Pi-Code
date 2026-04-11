export interface ModelRef {
  provider: string;
  modelId: string;
}

export interface ModelInfo {
  provider: string;
  modelId: string;
  name: string;
  reasoning: boolean;
  contextWindow: number;
  cost: { input: number; output: number };
  available: boolean;
}

export interface ProviderStatus {
  provider: string;
  configured: boolean;
  modelCount: number;
}
