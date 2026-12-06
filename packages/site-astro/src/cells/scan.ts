// `${…}` in prose, scanned as cellb.dev's notebooks scan it (packages/notebooks portable-text.ts):
// an expression may hold `}` inside strings, template literals, objects and comments.

/**
 * The index just after the `}` closing a JavaScript expression that starts at `from` (just
 * after a `${`), or -1 when it never closes. Knows strings, template literals (nested `${}`
 * included) and comments; not regular-expression literals.
 */
export function scanExpression(src: string, from: number): number {
  let depth = 0;
  let i = from;
  while (i < src.length) {
    const c = src[i];
    if (c === "'" || c === '"') {
      i = skipString(src, i, c);
      if (i < 0) return -1;
      continue;
    }
    if (c === "`") {
      i = skipTemplate(src, i);
      if (i < 0) return -1;
      continue;
    }
    if (c === "/" && src[i + 1] === "/") {
      const nl = src.indexOf("\n", i);
      if (nl < 0) return -1;
      i = nl + 1;
      continue;
    }
    if (c === "/" && src[i + 1] === "*") {
      const end = src.indexOf("*/", i + 2);
      if (end < 0) return -1;
      i = end + 2;
      continue;
    }
    if (c === "{") depth++;
    else if (c === "}") {
      if (depth === 0) return i + 1;
      depth--;
    }
    i++;
  }
  return -1;
}

function skipString(src: string, at: number, quote: string): number {
  for (let i = at + 1; i < src.length; i++) {
    if (src[i] === "\\") i++;
    else if (src[i] === quote) return i + 1;
    else if (src[i] === "\n") return -1;
  }
  return -1;
}

function skipTemplate(src: string, at: number): number {
  for (let i = at + 1; i < src.length; i++) {
    if (src[i] === "\\") i++;
    else if (src[i] === "`") return i + 1;
    else if (src[i] === "$" && src[i + 1] === "{") {
      const end = scanExpression(src, i + 2);
      if (end < 0) return -1;
      i = end - 1;
    }
  }
  return -1;
}

export type TextPart = { text: string } | { expr: string; offset: number };

/**
 * Splits prose text at its `${…}` expressions; `undefined` when it has none. An unterminated
 * `${` stays text. `offset` is where the expression's source starts in `text`.
 */
export function splitExpressions(text: string): TextPart[] | undefined {
  if (!text.includes("${")) return undefined;
  const parts: TextPart[] = [];
  let last = 0;
  let i = text.indexOf("${");
  while (i >= 0) {
    const end = scanExpression(text, i + 2);
    if (end < 0) break;
    const raw = text.slice(i + 2, end - 1);
    if (raw.trim()) {
      if (i > last) parts.push({ text: text.slice(last, i) });
      parts.push({ expr: raw.trim(), offset: i + 2 + (raw.length - raw.trimStart().length) });
      last = end;
    }
    i = text.indexOf("${", end);
  }
  if (!parts.some((p) => "expr" in p)) return undefined;
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}
