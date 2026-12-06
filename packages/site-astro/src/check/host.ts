// What the static host does with a build's `_headers` and `_redirects` (Netlify and Cloudflare
// Pages format, which the httpeers `sites` app follows): `sw-site check` serves the site so.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export interface HostRules {
  /** Every header of the blocks whose path matches, lower-cased names; later blocks win. */
  headersFor(path: string): Record<string, string>;
  /** The first redirect whose path matches, `:splat` filled in. */
  redirectFor(path: string): { to: string; status: number } | undefined;
}

/** A path pattern: `*` matches the rest (the splat), `:name` one segment. */
function matcher(
  pattern: string,
): (path: string) => { splat: string; [k: string]: string } | undefined {
  const names: string[] = [];
  const source = pattern
    .split(/(\*|:\w+)/)
    .map((part) => {
      if (part === "*") {
        names.push("splat");
        return "(.*)";
      }
      if (/^:\w+$/.test(part)) {
        names.push(part.slice(1));
        return "([^/]+)";
      }
      return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    })
    .join("");
  const re = new RegExp(`^${source}$`);
  return (path) => {
    const m = re.exec(path);
    if (!m) return undefined;
    return Object.fromEntries(names.map((n, i) => [n, m[i + 1] ?? ""])) as { splat: string };
  };
}

export function parseHeaders(
  text: string,
): { match: ReturnType<typeof matcher>; headers: Record<string, string> }[] {
  const blocks: { match: ReturnType<typeof matcher>; headers: Record<string, string> }[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trimStart().startsWith("#")) continue;
    if (!/^\s/.test(line)) blocks.push({ match: matcher(line.trim()), headers: {} });
    else {
      const at = line.indexOf(":");
      const block = blocks.at(-1);
      if (block && at > 0)
        block.headers[line.slice(0, at).trim().toLowerCase()] = line.slice(at + 1).trim();
    }
  }
  return blocks;
}

export function parseRedirects(
  text: string,
): { match: ReturnType<typeof matcher>; to: string; status: number }[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"))
    .map((l) => {
      const [from = "", to = "", status = "301"] = l.split(/\s+/);
      return { match: matcher(from), to, status: Number.parseInt(status, 10) || 301 };
    });
}

/** The host's rules from a build folder (none when it has no `_headers` or `_redirects`). */
export function hostRules(outDir: string): HostRules {
  const read = (name: string) =>
    existsSync(join(outDir, name)) ? readFileSync(join(outDir, name), "utf8") : "";
  const headers = parseHeaders(read("_headers"));
  const redirects = parseRedirects(read("_redirects"));
  return {
    headersFor(path) {
      const out: Record<string, string> = {};
      for (const block of headers) if (block.match(path)) Object.assign(out, block.headers);
      return out;
    },
    redirectFor(path) {
      for (const r of redirects) {
        const params = r.match(path);
        if (params)
          return {
            status: r.status,
            to: r.to.replace(/:(\w+)/g, (all, name: string) => params[name] ?? all),
          };
      }
      return undefined;
    },
  };
}
