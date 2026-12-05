import { defineRouteMiddleware } from "@astrojs/starlight/route-data";

/** `kind: landing` becomes Starlight's splash page; a design may restyle the hero. */
export const onRequest = defineRouteMiddleware(({ locals }) => {
  const route = locals.starlightRoute;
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
