// The files generators serve (`<site>/.cache/generated/public/`), beside the site's own
// `public/`, which stays Astro's public folder so files added to it during `dev` are served at
// once. In dev a middleware serves a generator's file when the site's `public/` has none; a build
// copies them into the output, never over the site's own.
import { cpSync, createReadStream, existsSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { AstroIntegration } from "astro";
import { contentType } from "./mime.ts";

/** The file a request path names under `dir`, or `undefined` (never outside `dir`). */
function fileUnder(dir: string, urlPath: string): string | undefined {
  let path: string;
  try {
    path = decodeURIComponent(urlPath.split(/[?#]/)[0] ?? "");
  } catch {
    return undefined;
  }
  const file = join(dir, path);
  const rel = relative(dir, file);
  if (!rel || rel.startsWith("..") || rel.split(sep).includes("..")) return undefined;
  return existsSync(file) && statSync(file).isFile() ? file : undefined;
}

/** Every file of a folder, as paths relative to it. */
const filesOf = (dir: string) =>
  existsSync(dir)
    ? (readdirSync(dir, { recursive: true }) as string[]).filter((f) =>
        statSync(join(dir, f)).isFile(),
      )
    : [];

export function generatedPublic({
  siteDir,
  dir,
}: {
  siteDir: string;
  /** The generators' public folder. */
  dir: string;
}): AstroIntegration {
  const sitePublic = join(siteDir, "public");
  return {
    name: "@statewalker/site-astro/generated-public",
    hooks: {
      "astro:server:setup"({ server }) {
        server.middlewares.use((req, res, next) => {
          const url = req.url ?? "/";
          // The site's own file wins: Vite serves it.
          if (fileUnder(sitePublic, url)) return next();
          const file = fileUnder(dir, url);
          if (!file || (req.method !== "GET" && req.method !== "HEAD")) return next();
          res.setHeader("content-type", contentType(file));
          if (req.method === "HEAD") return res.end();
          createReadStream(file).pipe(res);
        });
      },
      "astro:build:done"({ dir: out, logger }) {
        const outDir = fileURLToPath(out);
        const shadowed = filesOf(dir).filter((f) => existsSync(join(sitePublic, f)));
        for (const f of shadowed)
          logger.warn(`public/${f.split(sep).join("/")} hides the generated file of that name`);
        if (existsSync(dir))
          cpSync(dir, outDir, {
            recursive: true,
            filter: (src) => {
              const rel = relative(dir, src);
              return !rel || !existsSync(join(sitePublic, rel)) || statSync(src).isDirectory();
            },
          });
      },
    },
  };
}
