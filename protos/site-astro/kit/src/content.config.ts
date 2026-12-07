import { defineCollection } from "astro:content";
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { i18nSchema } from "@astrojs/starlight/schema";
import { repoDocsLoader } from "@statewalker/site-base/loader";
import { contentSchema } from "@statewalker/site-base/schema";

const siteDir = resolve(process.env.SITE_DIR ?? ".");
const site = JSON.parse(readFileSync(join(siteDir, "site.json"), "utf8"));
if (site.repoRoot) site.repoRoot = realpathSync(resolve(siteDir, site.repoRoot));

export const collections = {
  docs: defineCollection({
    loader: repoDocsLoader(
      join(siteDir, "content"),
      (site.sources ?? []).map((s: { base: string }) => ({ ...s, base: resolve(siteDir, s.base) })),
      site.files ?? [],
      site.repoRoot,
      join(siteDir, ".cache", "generated", "content"),
    ),
    schema: contentSchema(),
  }),
  // UI strings: Starlight's own, overridable per site in <site>/i18n/<lang>.json.
  ...(existsSync(join(siteDir, "i18n"))
    ? {
        i18n: defineCollection({
          loader: siteStrings(join(siteDir, "i18n")),
          schema: i18nSchema(),
        }),
      }
    : {}),
};

/** <site>/i18n/<lang>.json, keyed by id only (Starlight keys by path when an entry has one). */
function siteStrings(dir: string) {
  return {
    name: "site-ui-strings",
    async load({ store, parseData }: any) {
      store.clear();
      for (const f of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
        const id = f.slice(0, -5);
        store.set({
          id,
          data: await parseData({ id, data: JSON.parse(readFileSync(join(dir, f), "utf8")) }),
        });
      }
    },
  };
}
