import { defineCollection } from "astro:content";
// @ts-expect-error: the kit's built module (types in dist/content.d.mts)
import { siteCollections } from "../../dist/content.mjs";

export const collections = siteCollections(defineCollection);
