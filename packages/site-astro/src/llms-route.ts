// The endpoint behind /llms.txt and /llms-full.txt (see llms.ts), injected by `llmsRoutes`: it
// reads the pages Starlight reads, from the `docs` collection, so titles, drafts and generated
// pages are the site's own.

// @ts-expect-error: Astro's virtual module, resolved when the site builds
import { getCollection } from "astro:content";
import { join, resolve } from "node:path";
import type { APIRoute, GetStaticPaths } from "astro";
import { expandNav, readGeneratedNav, repoRootOf } from "./generators.ts";
import { type LlmsPage, llmsFullTxt, llmsTxt } from "./llms.ts";
import { readSiteConfig } from "./site-config.ts";

export const prerender = true;

export const getStaticPaths: GetStaticPaths = () => [
  { params: { llms: "llms" } },
  { params: { llms: "llms-full" } },
];

interface DocsEntry {
  id: string;
  body?: string;
  filePath?: string;
  data: { title: string; description?: string; agentSummary?: string; draft?: boolean };
}

export const GET: APIRoute = async ({ params }) => {
  const { SITE_DIR: siteDir, SITE_PROJECT_DIR: projectDir } = process.env;
  if (!siteDir) throw new Error("SITE_DIR is not set: run the site through sw-site");
  const config = readSiteConfig(siteDir);
  const site = {
    ...config,
    nav: expandNav(config, readGeneratedNav(siteDir), join(siteDir, "site.json"), {
      strict: false,
    }),
  };
  const entries = (await getCollection("docs")) as DocsEntry[];
  const pages: LlmsPage[] = entries
    .filter((e) => !e.data.draft && e.id !== "404")
    .map((e) => ({
      id: e.id,
      title: e.data.title,
      description: e.data.description,
      agentSummary: e.data.agentSummary,
      body: e.body ?? "",
      file: e.filePath ? resolve(projectDir ?? process.cwd(), e.filePath) : undefined,
    }));
  const input = { site, pages, contentDir: join(siteDir, "content") };
  const text =
    params.llms === "llms-full"
      ? llmsFullTxt({
          ...input,
          repoRoot: repoRootOf(siteDir, site),
          blobBase: site.repo
            ? `https://github.com/${site.repo}/blob/${site.branch ?? "main"}/`
            : undefined,
        })
      : llmsTxt(input);
  return new Response(text, { headers: { "content-type": "text/plain; charset=utf-8" } });
};
