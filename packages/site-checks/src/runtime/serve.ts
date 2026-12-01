// A static server for a built site that applies its `_headers` file (the Netlify/Cloudflare format
// the httpeers host reads): a path pattern line, then indented `Name: value` lines.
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
  headers: [string, string][];
}

/** Parses `_headers`: `/path/*` lines, each followed by indented `Name: value` lines. */
export function parseHeaders(text: string): HeaderRule[] {
  const rules: HeaderRule[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (/^\s/.test(line)) {
      const m = line.trim().match(/^([^:]+):\s*(.*)$/);
      const rule = rules.at(-1);
      if (m && rule) rule.headers.push([(m[1] ?? "").trim(), (m[2] ?? "").trim()]);
    } else rules.push({ pattern: line.trim(), headers: [] });
  }
  return rules;
}

/** Whether a `_headers` pattern (`*` splat, `:name` placeholder) matches a URL path. */
export function matchesPattern(pattern: string, path: string): boolean {
  const source = pattern
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/:[A-Za-z_]\w*/g, "[^/]+"))
    .join(".*");
  return new RegExp(`^${source}$`).test(path);
}

/** The headers `_headers` gives a path, later rules adding to earlier ones. */
export function headersFor(rules: HeaderRule[], path: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rule of rules) {
    if (!matchesPattern(rule.pattern, path)) continue;
    for (const [name, value] of rule.headers) {
      out[name] =
        out[name] && name.toLowerCase() !== "content-security-policy"
          ? `${out[name]}, ${value}`
          : value;
    }
  }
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
        res.writeHead(404, {
          "Content-Type": "text/html; charset=utf-8",
          ...headersFor(rules, urlPath),
        });
        res.end(readFileSync(notFound));
        return;
      }
      res.writeHead(404, { "Content-Type": "text/plain" }).end("not found");
      return;
    }
    res.writeHead(200, {
      "Content-Type": TYPES[extname(path)] ?? "application/octet-stream",
      ...headersFor(rules, urlPath),
    });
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
