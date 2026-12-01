export interface HeaderRule {
  pattern: RegExp;
  headers: [string, string][];
}

/** `_headers` (Cloudflare/Netlify format): a path pattern, then indented `Name: value` lines. */
export function parseHeaders(text: string): HeaderRule[] {
  const rules: HeaderRule[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (!/^\s/.test(line)) {
      const glob = line
        .trim()
        .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
        .replace(/\*/g, ".*");
      rules.push({ pattern: new RegExp(`^${glob}$`), headers: [] });
    } else {
      const at = line.indexOf(":");
      rules.at(-1)?.headers.push([line.slice(0, at).trim(), line.slice(at + 1).trim()]);
    }
  }
  return rules;
}

/** The headers `_headers` gives a path, after the content type. */
export function headersFor(rules: HeaderRule[], urlPath: string, contentType: string) {
  const headers: Record<string, string> = { "Content-Type": contentType };
  for (const rule of rules) {
    if (rule.pattern.test(urlPath)) for (const [k, v] of rule.headers) headers[k] = v;
  }
  return headers;
}
