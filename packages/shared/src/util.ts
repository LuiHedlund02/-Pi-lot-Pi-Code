import { nanoid } from "nanoid";

export function generateId(): string {
  return nanoid(12);
}

export function formatCost(cost: number): string {
  if (!Number.isFinite(cost)) {
    return "$0.00";
  }

  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(cost);
}

function formatCompactNumber(value: number, divisor: number, suffix: string): string {
  const shortened = value / divisor;
  const precision = shortened >= 10 ? 0 : 1;
  return `${shortened.toFixed(precision).replace(/\.0$/, "")}${suffix}`;
}

export function formatTokens(tokens: number): string {
  if (!Number.isFinite(tokens)) {
    return "0";
  }

  const abs = Math.abs(tokens);
  if (abs < 1_000) return `${Math.round(tokens)}`;
  if (abs < 1_000_000) return formatCompactNumber(tokens, 1_000, "k");
  if (abs < 1_000_000_000) return formatCompactNumber(tokens, 1_000_000, "M");
  return formatCompactNumber(tokens, 1_000_000_000, "B");
}

export function formatTimeAgo(value: string | number | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  const diffSeconds = Math.round((date.getTime() - Date.now()) / 1000);
  const absolute = Math.abs(diffSeconds);

  const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ["year", 60 * 60 * 24 * 365],
    ["month", 60 * 60 * 24 * 30],
    ["day", 60 * 60 * 24],
    ["hour", 60 * 60],
    ["minute", 60],
    ["second", 1],
  ];

  const formatter = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  for (const [unit, secondsPerUnit] of units) {
    if (absolute >= secondsPerUnit || unit === "second") {
      return formatter.format(Math.round(diffSeconds / secondsPerUnit), unit);
    }
  }

  return formatter.format(0, "second");
}
