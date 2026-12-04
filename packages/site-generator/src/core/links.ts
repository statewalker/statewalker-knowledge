// Relative links and media in pages. Markdown written for the repository (`docs/*.md`, a
// README) links its neighbours by relative path, and a page under `site/pages/` shows images
// that sit next to it. Neither path means anything once the page is served at `/<slug>/`, so each
// relative `href`/`src` of a page's HTML is resolved against the folder of the page's source file:
//
// - a Markdown file that is a page (a `site/pages/` file, a `repoFiles` entry) -> that page's URL,
//   the fragment kept;
// - any other file under `site/pages/` -> copied to the same path in the site (`site/pages/a/b.png`
//   is `/a/b.png`);
// - a media file elsewhere in the repository -> copied under `/_media/<repository path>`;
// - any other repository file -> `<repository>/<path>`, the config's `repository` (a problem when
//   it is not set);
// - a target that does not exist -> a problem (`broken link: <as written>`).
//
// Absolute paths, URLs with a scheme, protocol-relative URLs and fragments are left alone.
import type { FilesApi } from "@statewalker/webrun-files";
import type { SiteConfig } from "../config.ts";
import type { PageModel, Problem } from "./pages.ts";

/** What the site needs copied: site path -> repository path (both without a leading slash). */
export type MediaCopies = Map<string, string>;

const MEDIA =
  /\.(png|jpe?g|gif|svg|webp|avif|ico|bmp|mp4|webm|ogg|mp3|wav|pdf|woff2?|ttf|otf|json|csv|txt)$/i;

/** The repository path `ref` names from the folder `dir`, or undefined when it climbs out. */
function resolvePath(dir: string, ref: string): string | undefined {
  const parts = dir ? dir.split("/") : [];
  for (const seg of ref.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") {
      if (!parts.length) return undefined;
      parts.pop();
    } else parts.push(seg);
  }
  return parts.join("/");
}

function isRelative(url: string): boolean {
  return !(
    url === "" ||
    url.startsWith("/") ||
    url.startsWith("#") ||
    url.startsWith("?") ||
    /^[a-z][a-z0-9+.-]*:/i.test(url)
  );
}

const pageUrl = (slug: string) => `/${slug}${slug ? "/" : ""}`;

/**
 * Rewrites the relative links of every page's HTML in place and returns the media files to copy.
 * Problems are reported under the page's source file.
 */
export async function resolveRelativeLinks(
  pages: PageModel[],
  project: FilesApi,
  config: SiteConfig,
  problems: Problem[],
): Promise<MediaCopies> {
  const bySource = new Map(pages.map((p) => [p.source, p.slug]));
  const repository = config.repository?.replace(/\/+$/, "");
  const media: MediaCopies = new Map();
  const isFile = new Map<string, Promise<boolean>>();
  const fileExists = (path: string) => {
    let found = isFile.get(path);
    if (!found) {
      found = project.stats(`/${path}`).then((s) => s?.kind === "file");
      isFile.set(path, found);
    }
    return found;
  };

  for (const page of pages) {
    const dir = page.source.includes("/") ? page.source.slice(0, page.source.lastIndexOf("/")) : "";
    const attrs = [...page.html.matchAll(/(\s(?:href|src))="([^"]*)"/g)];
    if (!attrs.some((m) => isRelative(m[2] ?? ""))) continue;
    const replacements = new Map<string, string>();
    for (const m of attrs) {
      const raw = m[2] ?? "";
      if (!isRelative(raw) || replacements.has(raw)) continue;
      const url = raw.replaceAll("&amp;", "&");
      const cut = url.search(/[#?]/);
      const pathPart = cut < 0 ? url : url.slice(0, cut);
      const suffix = cut < 0 ? "" : url.slice(cut);
      let decoded: string;
      try {
        decoded = decodeURIComponent(pathPart);
      } catch {
        decoded = pathPart;
      }
      let target = resolvePath(dir, decoded);
      // A folder stands for its index page: `guide/` is `guide/index.md` when that is a page.
      if (target !== undefined && !(await fileExists(target))) {
        const index = target === "" ? "index.md" : `${target}/index.md`;
        target = bySource.has(index) ? index : undefined;
      }
      if (target === undefined) {
        problems.push({ page: page.source, message: `broken link: ${url}` });
        continue;
      }
      const slug = bySource.get(target);
      let to: string | undefined;
      if (slug !== undefined) {
        to = pageUrl(slug) + suffix;
      } else if (target.startsWith("site/pages/") && !target.endsWith(".md")) {
        const at = target.slice("site/pages/".length);
        media.set(at, target);
        to = `/${at}${suffix}`;
      } else if (MEDIA.test(target) && !target.startsWith("site/")) {
        media.set(`_media/${target}`, target);
        to = `/_media/${target}${suffix}`;
      } else if (repository) {
        to = `${repository}/${target}${suffix}`;
      } else {
        problems.push({
          page: page.source,
          message: `link to a repository file that is not a page: ${url} (set \`repository\` in site.config.ts)`,
        });
        continue;
      }
      replacements.set(raw, to.replaceAll("&", "&amp;").replaceAll('"', "&quot;"));
    }
    page.html = page.html.replace(
      /(\s(?:href|src))="([^"]*)"/g,
      (all, attr: string, value: string) => {
        const to = replacements.get(value);
        return to === undefined ? all : `${attr}="${to}"`;
      },
    );
  }
  return media;
}
