// A static server for a built site that applies its `_headers` file (the Netlify/Cloudflare format
// the httpeers host reads, applied with its rules): a path pattern line, then indented
// `Name: value` and `! Name` lines.
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".csv": "text/csv",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".txt": "text/plain",
  ".xml": "application/xml",
  ".wasm": "application/wasm",
};

export interface HeaderRule {
  pattern: string;
  /** `[name, value]` in file order; a name may repeat. */
  headers: [string, string][];
  /** Names given as `! Name`, in file order. */
  remove: string[];
}

/** Parses `_headers`: `/path/*` lines, each followed by indented `Name: value` or `! Name` lines. */
export function parseHeaders(text: string): HeaderRule[] {
  const rules: HeaderRule[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    if (!/^\s/.test(line)) {
      rules.push({ pattern: trimmed, headers: [], remove: [] });
      continue;
    }
    const rule = rules.at(-1);
    if (!rule) continue;
    if (trimmed.startsWith("!")) {
      const name = trimmed.slice(1).trim();
      if (name) rule.remove.push(name);
      continue;
    }
    const colon = trimmed.indexOf(":");
    if (colon > 0)
      rule.headers.push([trimmed.slice(0, colon).trim(), trimmed.slice(colon + 1).trim()]);
  }
  return rules;
}

/**
 * What a `_headers` pattern binds for a path (`*` as `splat`, `:name` one segment), or undefined
 * when it does not match. Absolute-URL patterns name a host, never this local server.
 */
function bind(pattern: string, path: string): Record<string, string> | undefined {
  if (!pattern.startsWith("/")) return undefined;
  const names: string[] = [];
  let source = "";
  for (let i = 0; i < pattern.length; ) {
    const ch = pattern[i] ?? "";
    const name = ch === ":" ? /^[A-Za-z_]\w*/.exec(pattern.slice(i + 1))?.[0] : undefined;
    if (ch === "*") {
      names.push("splat");
      source += "(.*)";
      i++;
    } else if (name) {
      names.push(name);
      source += "([^/]+)";
      i += 1 + name.length;
    } else {
      source += ch.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
      i++;
    }
  }
  const m = new RegExp(`^${source}$`).exec(path);
  if (!m) return undefined;
  const bound: Record<string, string> = {};
  names.forEach((name, k) => {
    bound[name] = m[k + 1] ?? "";
  });
  return bound;
}

/** Whether a `_headers` pattern (`*` splat, `:name` placeholder) matches a URL path. */
export function matchesPattern(pattern: string, path: string): boolean {
  return bind(pattern, path) !== undefined;
}

/**
 * The headers a response to `path` gets: `base` (the server's own) with every matching rule
 * applied in file order, as the httpeers host applies them. Names are case-insensitive, a header
 * set twice is joined with `, ` (so two CSPs are both enforced), `! Name` removes one, and
 * `:name`/`:splat` in values are filled in from the pattern.
 */
export function headersFor(
  rules: HeaderRule[],
  path: string,
  base: Record<string, string> = {},
): Record<string, string> {
  const values = new Map<string, string>();
  const names = new Map<string, string>();
  for (const [name, value] of Object.entries(base)) {
    values.set(name.toLowerCase(), value);
    names.set(name.toLowerCase(), name);
  }
  const set = new Set<string>();
  for (const rule of rules) {
    const bound = bind(rule.pattern, path);
    if (!bound) continue;
    for (const raw of rule.remove) {
      const key = raw.toLowerCase();
      values.delete(key);
      set.delete(key);
    }
    for (const [raw, template] of rule.headers) {
      const key = raw.toLowerCase();
      const value = template.replace(/:([A-Za-z_]\w*)/g, (all, name: string) =>
        Object.hasOwn(bound, name) ? (bound[name] ?? "") : all,
      );
      const before = set.has(key) ? values.get(key) : undefined;
      values.set(key, before === undefined ? value : `${before}, ${value}`);
      set.add(key);
      if (!names.has(key)) names.set(key, raw);
    }
  }
  const out: Record<string, string> = {};
  for (const [key, value] of values) out[names.get(key) ?? key] = value;
  return out;
}

export interface ServedSite {
  origin: string;
  close(): Promise<void>;
}

/** Serves `dir` on 127.0.0.1 (a free port), `_headers` applied, `/x/` answered by `/x/index.html`. */
export async function serveSite(dir: string): Promise<ServedSite> {
  const root = resolve(dir);
  const headersFile = join(root, "_headers");
  const rules = existsSync(headersFile) ? parseHeaders(readFileSync(headersFile, "utf8")) : [];
  const server = createServer((req, res) => {
    // Nothing may escape the listener: an error there would end the process running the checks.
    try {
      respond(req, res);
    } catch {
      if (!res.headersSent) res.writeHead(500, { "Content-Type": "text/plain" });
      res.end();
    }
  });
  function respond(req: IncomingMessage, res: ServerResponse): void {
    let urlPath: string;
    try {
      urlPath = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
    } catch {
      res.writeHead(400, { "Content-Type": "text/plain" }).end("bad request");
      return;
    }
    let path = normalize(join(root, urlPath));
    if (path !== root && !path.startsWith(root + sep)) {
      res.writeHead(403).end();
      return;
    }
    if (existsSync(path) && statSync(path).isDirectory()) path = join(path, "index.html");
    if (!existsSync(path) || !statSync(path).isFile()) {
      const notFound = join(root, "404.html");
      if (existsSync(notFound)) {
        res.writeHead(
          404,
          headersFor(rules, urlPath, { "Content-Type": "text/html; charset=utf-8" }),
        );
        res.end(readFileSync(notFound));
        return;
      }
      res.writeHead(404, { "Content-Type": "text/plain" }).end("not found");
      return;
    }
    res.writeHead(
      200,
      headersFor(rules, urlPath, {
        "Content-Type": TYPES[extname(path)] ?? "application/octet-stream",
      }),
    );
    res.end(readFileSync(path));
  }
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as { port: number };
  return {
    origin: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
}
