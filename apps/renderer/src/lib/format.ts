const costFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const trimDecimal = (value: number): string => value.toFixed(1).replace(/\.0$/, "");

export function formatCost(cost: number): string {
  const safeCost = Number.isFinite(cost) ? cost : 0;
  return costFormatter.format(safeCost);
}

export function formatTokens(tokens: number): string {
  const safeTokens = Number.isFinite(tokens) ? Math.max(tokens, 0) : 0;

  if (safeTokens >= 1_000_000) {
    return `${trimDecimal(safeTokens / 1_000_000)}M`;
  }

  if (safeTokens >= 1_000) {
    const thousands = safeTokens / 1_000;
    return `${thousands >= 10 ? Math.round(thousands) : trimDecimal(thousands)}k`;
  }

  return `${Math.round(safeTokens)}`;
}

export function formatTimeAgo(isoDate: string): string {
  const timestamp = new Date(isoDate).getTime();
  if (Number.isNaN(timestamp)) {
    return "";
  }

  const diffMs = Date.now() - timestamp;
  const diffSeconds = Math.max(0, Math.round(diffMs / 1000));

  if (diffSeconds < 45) {
    return "just now";
  }

  const minutes = Math.floor(diffSeconds / 60);
  if (minutes < 60) {
    return `${minutes}m ago`;
  }

  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours}h ago`;
  }

  const days = Math.floor(hours / 24);
  if (days < 7) {
    return `${days}d ago`;
  }

  const weeks = Math.floor(days / 7);
  if (weeks < 5) {
    return `${weeks}w ago`;
  }

  const months = Math.floor(days / 30);
  if (months < 12) {
    return `${months}mo ago`;
  }

  const years = Math.floor(days / 365);
  return `${years}y ago`;
}
