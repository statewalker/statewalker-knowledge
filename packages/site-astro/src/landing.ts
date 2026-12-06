import { relative, resolve, sep } from "node:path";
import { defineRouteMiddleware } from "@astrojs/starlight/route-data";

/**
 * Per page, whatever the design:
 * - the edit link points at the page's file in the repository (`SITE_EDIT_BASE` + its path in
 *   `content/`); Starlight's own is resolved from the kit's root and climbs out of the site;
 * - `kind: landing` becomes Starlight's splash page (a design may restyle the hero).
 */
export const onRequest = defineRouteMiddleware(({ locals }) => {
  const route = locals.starlightRoute;
  const editBase = process.env.SITE_EDIT_BASE;
  const filePath = route.entry.filePath;
  if (editBase && filePath && process.env.SITE_DIR && process.env.SITE_PROJECT_DIR) {
    const file = resolve(process.env.SITE_PROJECT_DIR, filePath);
    const rel = relative(resolve(process.env.SITE_DIR, "content"), file);
    route.editUrl =
      rel && !rel.startsWith("..") ? new URL(rel.split(sep).join("/"), editBase) : undefined;
  }
  const data = route.entry.data as typeof route.entry.data & {
    kind?: string;
    tagline?: string;
    cta?: { text: string; link: string };
    links?: { text: string; link: string }[];
  };
  if (data.kind !== "landing") return;
  route.hasSidebar = false;
  route.toc = undefined;
  data.hero = {
    title: data.title,
    tagline: data.tagline,
    actions: [
      ...(data.cta
        ? [
            {
              text: data.cta.text,
              link: data.cta.link,
              variant: "primary",
              icon: { type: "icon", name: "right-arrow" },
            },
          ]
        : []),
      ...(data.links ?? []).map((l: { text: string; link: string }) => ({
        text: l.text,
        link: l.link,
        variant: "minimal",
      })),
    ],
  } as never;
});
