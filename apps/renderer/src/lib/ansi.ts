export interface AnsiSegment {
  text: string;
  style?: string;
}

const ANSI_PATTERN = /\x1b\[([0-9;]*)m/g;

const COLOR_CLASS_MAP: Record<number, string> = {
  30: "text-zinc-200",
  31: "text-red-400",
  32: "text-green-400",
  33: "text-yellow-400",
  34: "text-blue-400",
  35: "text-fuchsia-400",
  36: "text-cyan-400",
  37: "text-white",
};

export function parseAnsi(text: string): AnsiSegment[] {
  if (!text) {
    return [];
  }

  const segments: AnsiSegment[] = [];
  let lastIndex = 0;
  let colorClass: string | undefined;
  let bold = false;

  const currentStyle = () => {
    const classes = [bold ? "font-semibold" : "", colorClass ?? ""].filter(Boolean);
    return classes.length > 0 ? classes.join(" ") : undefined;
  };

  for (const match of text.matchAll(ANSI_PATTERN)) {
    const matchIndex = match.index ?? 0;
    const chunk = text.slice(lastIndex, matchIndex);
    if (chunk) {
      segments.push({ text: chunk, style: currentStyle() });
    }

    const codes = (match[1] || "0")
      .split(";")
      .map((part) => Number(part))
      .filter((code) => Number.isFinite(code));

    for (const code of codes.length > 0 ? codes : [0]) {
      if (code === 0) {
        colorClass = undefined;
        bold = false;
        continue;
      }

      if (code === 1) {
        bold = true;
        continue;
      }

      if (code === 22) {
        bold = false;
        continue;
      }

      if (code === 39) {
        colorClass = undefined;
        continue;
      }

      if (code in COLOR_CLASS_MAP) {
        colorClass = COLOR_CLASS_MAP[code];
      }
    }

    lastIndex = matchIndex + match[0].length;
  }

  const tail = text.slice(lastIndex);
  if (tail) {
    segments.push({ text: tail, style: currentStyle() });
  }

  return segments;
}
