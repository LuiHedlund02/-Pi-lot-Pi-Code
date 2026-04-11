export type ProviderMeta = {
  id: string;
  label: string;
  description: string;
};

// Well-known providers with display labels. This is NOT a filter —
// all providers that Pi returns via get_available_models are shown.
const PROVIDER_LABELS: Record<string, string> = {
  anthropic: "Anthropic",
  "openai-codex": "OpenAI Codex",
  openai: "OpenAI",
  google: "Google",
  "google-gemini-cli": "Gemini CLI",
  openrouter: "OpenRouter",
  xai: "xAI",
  mistral: "Mistral",
  groq: "Groq",
  "azure-openai-responses": "Azure OpenAI",
  cerebras: "Cerebras",
  huggingface: "HuggingFace",
};

// Known providers shown in the API Keys settings UI
export const KNOWN_PROVIDERS: ProviderMeta[] = [
  { id: "anthropic", label: "Anthropic", description: "Claude models for coding and reasoning." },
  { id: "openai-codex", label: "OpenAI Codex", description: "GPT Codex models for code generation." },
  { id: "openai", label: "OpenAI", description: "GPT models for general and advanced workflows." },
  { id: "google", label: "Google", description: "Gemini models with large context windows." },
  { id: "openrouter", label: "OpenRouter", description: "Access many models through a single API." },
  { id: "xai", label: "xAI", description: "Grok models from xAI." },
];

export function getProviderLabel(provider: string): string {
  return PROVIDER_LABELS[provider] ?? provider.charAt(0).toUpperCase() + provider.slice(1).replace(/-/g, " ");
}

// No longer filters — all providers from Pi are valid
export function isKnownProvider(_provider: string): boolean {
  return true;
}
