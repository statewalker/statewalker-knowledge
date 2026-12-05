// Site Markdown rules (Sätteri plugin) and the manifest as a virtual module for designs.
//  - the page's first `# H1` is dropped: the title (front matter, else that heading) is the page's;
//  - ```ts src="path/in/repo"``` shows a repository file (the code shown is the code that exists);
//  - `run=false` and other site-kit fence flags are dropped from the shown meta;
//  - relative links in repository Markdown go to the file's page when it has one, else to GitHub.
import { readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isSatteriProcessor } from "@astrojs/markdown-satteri";
import type { AstroIntegration } from "astro";
import type { SiteManifest } from "./index.ts";

export function siteMarkdown(site: SiteManifest): AstroIntegration {
  const root = site.repoRoot ?? "";
  const pages = new Map((site.files ?? []).map((f) => [resolve(root, f.path), f.page]));
  const plugin = (ctx: { fileURL?: URL }) => {
    const file = ctx.fileURL ? fileURLToPath(ctx.fileURL) : undefined;
    let sawH1 = false;
    return {
      name: "statewalker-site-markdown",
      heading(node: any, c: any) {
        if (node.depth !== 1 || sawH1) return;
        sawH1 = true;
        c.removeNode(node);
      },
      code(node: any, c: any) {
        const meta = String(node.meta ?? "");
        const src = /(?:^|\s)src="([^"]+)"/.exec(meta)?.[1];
        const cleaned = meta.replace(/(?:^|\s)(src="[^"]+"|run=false)/g, "").trim();
        if (!src && cleaned === meta) return;
        let value = node.value;
        if (src) {
          try {
            value = readFileSync(resolve(root, src), "utf8").replace(/\n$/, "");
          } catch {
            value = `// missing: ${src}`;
          }
        }
        c.replaceNode(node, {
          type: "code",
          lang: node.lang,
          meta:
            [cleaned, src ? `title="${src.split("/").slice(-3).join("/")}"` : ""]
              .filter(Boolean)
              .join(" ") || null,
          value,
        });
      },
      link(node: any, c: any) {
        const url: string = node.url;
        if (!file || !root || /^([a-z]+:|#|\/)/i.test(url)) return;
        const [path, hash] = url.split("#");
        const target = resolve(dirname(file), path);
        const page = pages.get(target);
        const href =
          page !== undefined
            ? `/${page}/`
            : target.startsWith(root)
              ? `https://github.com/${site.repo}/blob/main/${relative(root, target)}`
              : undefined;
        if (!href || href === url) return;
        c.replaceNode(node, { ...node, url: href + (hash ? `#${hash}` : "") });
      },
    };
  };
  return {
    name: "@statewalker/site-base/markdown",
    hooks: {
      "astro:config:setup"({ config, updateConfig }) {
        const processor = config.markdown.processor;
        if (isSatteriProcessor(processor)) processor.options.mdastPlugins.push(plugin as never);
        const id = "virtual:statewalker/site";
        updateConfig({
          vite: {
            plugins: [
              {
                name: "statewalker:site-manifest",
                resolveId: (s: string) => (s === id ? `\0${id}` : undefined),
                load: (s: string) =>
                  s === `\0${id}` ? `export default ${JSON.stringify(site)};` : undefined,
              },
            ],
          },
        });
      },
    },
  };
}
