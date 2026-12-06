// Relative links in Markdown (`docs/guide.md#install`, `../README.md`) are written for the
// repository. On the site they go to the page the target file became, else to the file on
// GitHub when it is in the repository; anything else is left as written.
import { existsSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { isSatteriProcessor } from "@astrojs/markdown-satteri";
import type { AstroIntegration } from "astro";

export interface LinkTargets {
  /** Page URL by absolute file path. */
  pages: Map<string, string>;
  repoRoot: string;
  /** `https://github.com/<owner>/<name>/blob/<branch>/`, when the site names its repository. */
  blobBase?: string;
}

/** Where a link written in `fromFile` goes on the site, or `undefined` to leave it as it is. */
export function rewriteLink(
  url: string,
  fromFile: string,
  targets: LinkTargets,
): string | undefined {
  // Absolute paths, fragments, URLs with a scheme and protocol-relative ones stay.
  if (!url || /^([a-z][a-z0-9+.-]*:|#|\/)/i.test(url)) return undefined;
  const at = url.search(/[?#]/);
  const path = at < 0 ? url : url.slice(0, at);
  const rest = at < 0 ? "" : url.slice(at);
  if (!path) return undefined;
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return undefined;
  }
  const target = resolve(dirname(fromFile), decoded);
  const candidates = [
    target,
    `${target}.md`,
    `${target}.mdx`,
    join(target, "README.md"),
    join(target, "index.md"),
  ];
  for (const file of candidates) {
    const page = targets.pages.get(file);
    if (page !== undefined) return page + rest;
  }
  const inRepo = relative(targets.repoRoot, target);
  if (targets.blobBase && inRepo && !inRepo.startsWith("..") && existsSync(target)) {
    const kind = statSync(target).isDirectory() ? "tree" : "blob";
    const base =
      kind === "tree" ? targets.blobBase.replace(/\/blob\//, "/tree/") : targets.blobBase;
    return base + inRepo.split(sep).map(encodeURIComponent).join("/") + rest;
  }
  return undefined;
}

const attr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
const unattr = (s: string) =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

/**
 * The same for the `href`s of `<a>` elements in raw HTML (an API page's README, rendered by the
 * generator), written double-quoted.
 */
export function rewriteHtmlLinks(html: string, fromFile: string, targets: LinkTargets): string {
  return html.replace(/(<a\s[^>]*?\bhref=")([^"]*)(")/gi, (all, before, href, after) => {
    const url = rewriteLink(unattr(href), fromFile, targets);
    return url === undefined ? all : `${before}${attr(url)}${after}`;
  });
}

type Link = { type: "link"; url: string };
type Html = { type: "html"; value: string };
type Visit = { replaceNode(node: unknown, replacement: unknown): void };

/** A Sätteri plugin rewriting the links of every Markdown page (see {@link rewriteLink}). */
export function repoLinks(targets: LinkTargets): AstroIntegration {
  const plugin = (ctx: { fileURL?: URL }) => {
    const file = ctx.fileURL ? fileURLToPath(ctx.fileURL) : undefined;
    return {
      name: "@statewalker/site-astro/links",
      link(node: Link, c: Visit) {
        const url = file ? rewriteLink(node.url, file, targets) : undefined;
        if (url !== undefined && url !== node.url) c.replaceNode(node, { ...node, url });
      },
      html(node: Html, c: Visit) {
        const value = file ? rewriteHtmlLinks(node.value, file, targets) : node.value;
        if (value !== node.value) c.replaceNode(node, { ...node, value });
      },
    };
  };
  return {
    name: "@statewalker/site-astro/links",
    hooks: {
      "astro:config:setup"({ config, logger }) {
        const processor = config.markdown.processor;
        if (isSatteriProcessor(processor)) processor.options.mdastPlugins.push(plugin as never);
        else logger.warn("Markdown is not processed by Sätteri: repository links stay as written");
      },
    },
  };
}
