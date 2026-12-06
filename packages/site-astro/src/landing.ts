import { relative, resolve, sep } from "node:path";
import { defineRouteMiddleware } from "@astrojs/starlight/route-data";

/**
 * Per page, whatever the design:
 * - the edit link points at the page's file in the repository: `SITE_EDIT_BASE` + its path in
 *   `content/`, or `SITE_REPO_EDIT_BASE` + its path from `SITE_REPO_ROOT` for a repository file
 *   (`files`, `sources`), none for a generated page; Starlight's own is resolved from the kit's
 *   root and climbs out of the site;
 * - `kind: landing` becomes Starlight's splash page (a design may restyle the hero).
 */
export const onRequest = defineRouteMiddleware(({ locals }) => {
  const route = locals.starlightRoute;
  const editBase = process.env.SITE_EDIT_BASE;
  const filePath = route.entry.filePath;
  const { SITE_DIR, SITE_PROJECT_DIR, SITE_REPO_ROOT, SITE_REPO_EDIT_BASE } = process.env;
  if (editBase && filePath && SITE_DIR && SITE_PROJECT_DIR) {
    const file = resolve(SITE_PROJECT_DIR, filePath);
    const inside = (dir: string) => {
      const rel = relative(dir, file);
      return rel && !rel.startsWith("..") ? rel.split(sep).join("/") : undefined;
    };
    const inContent = inside(resolve(SITE_DIR, "content"));
    const inRepo = SITE_REPO_ROOT && SITE_REPO_EDIT_BASE ? inside(SITE_REPO_ROOT) : undefined;
    // A generated page has no file to edit; a repository file is edited where it lies.
    route.editUrl = inside(resolve(SITE_DIR, ".cache"))
      ? undefined
      : inContent
        ? new URL(inContent, editBase)
        : inRepo
          ? new URL(inRepo, SITE_REPO_EDIT_BASE)
          : undefined;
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
