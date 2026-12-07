import { docsSchema } from "@astrojs/starlight/schema";
import { z } from "astro/zod";

/** Neutral front matter: what a page is, never how it looks. */
export const contentSchema = () =>
  docsSchema({
    extend: z.object({
      kind: z.enum(["page", "landing"]).default("page"),
      /** A landing page's headline is `title` + `subtitle`; `eyebrow` is a short line above it. */
      subtitle: z.string().optional(),
      eyebrow: z.string().optional(),
      tagline: z.string().optional(),
      cta: z.object({ text: z.string(), link: z.string() }).optional(),
      links: z.array(z.object({ text: z.string(), link: z.string() })).optional(),
      tags: z.array(z.string()).optional(),
    }),
  });
