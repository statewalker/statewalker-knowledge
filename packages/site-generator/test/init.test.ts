// Seam 1: the site `initSite` writes into an empty in-memory project builds without problems,
// its described tag vocabulary included.
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { expect, it } from "vitest";
import { generate, initSite } from "../src/index.ts";
import { readText as read } from "./read.ts";
import { seamEnv } from "./seam-env.ts";

it("builds the site init writes, with a page per tag of its described vocabulary", async () => {
  const source = new MemFilesApi();
  const { written } = await initSite(source, { title: "my-lib" });
  expect(written).toContain("site/site.config.ts");
  const out = new MemFilesApi();
  const { problems, pages } = await generate({
    source,
    out,
    theme: seamEnv.theme,
    cache: seamEnv.cache,
    esbuild: seamEnv.esbuild,
  });
  expect(problems).toEqual([]);
  expect(pages.map((p) => p.slug).sort()).toEqual([
    "",
    "api",
    "architecture",
    "concepts",
    "getting-started",
    "glossary",
  ]);
  expect(await read(out, "/concepts/index.html")).toContain("<title>Concepts");
  expect(await read(out, "/tags/reference/index.html")).toContain("Architecture");
}, 300_000);

it("builds the site init writes for titles YAML would misread unquoted", async () => {
  for (const title of ["Cellb: durable objects", "[draft] lib", "it's #1 'lib'"]) {
    const source = new MemFilesApi();
    await initSite(source, { title });
    const out = new MemFilesApi();
    const { problems } = await generate({
      source,
      out,
      theme: seamEnv.theme,
      cache: seamEnv.cache,
      esbuild: seamEnv.esbuild,
    });
    expect(problems, title).toEqual([]);
    expect(await read(out, "/index.html"), title).toContain("<h1");
  }
}, 300_000);
