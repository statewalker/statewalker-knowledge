// The theme renders to static HTML with react-dom/server; its stylesheet carries light and dark tokens.
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Layout, type LayoutProps } from "../src/Layout.tsx";

const props: LayoutProps = {
  page: {
    title: "Live cells",
    description: "Cells that run.",
    slug: "guide/live",
    source: "site/pages/guide/live.md",
  },
  nav: [
    { title: "Home", href: "/" },
    { title: "Guide", children: [{ title: "Live cells", href: "/guide/live/" }] },
  ],
  site: { title: "Demo", url: "https://demo.example.com", lang: "en", repo: "" },
  html: `<div id="cell-1" class="cell"></div>`,
  assets: { css: "/_assets/site-1.css", script: "/_assets/page-1.js" },
};

describe("Layout", () => {
  const html = renderToString(createElement(Layout, props));

  it("renders the page's head: title, description, canonical URL, stylesheet and cell module", () => {
    expect(html).toContain("<title>Live cells · Demo</title>");
    expect(html).toContain('<meta name="description" content="Cells that run."/>');
    expect(html).toContain('<link rel="canonical" href="https://demo.example.com/guide/live/"/>');
    expect(html).toContain('<link rel="stylesheet" href="/_assets/site-1.css"/>');
    expect(html).toContain('<script type="module" src="/_assets/page-1.js">');
  });

  it("renders the navigation with the current page marked, and the body HTML as given", () => {
    expect(html).toMatch(/<a href="\/guide\/live\/" class="[^"]*font-medium[^"]*">Live cells<\/a>/);
    expect(html).toMatch(/<a href="\/" class="block rounded px-2 py-1 hover:bg-muted">Home<\/a>/);
    expect(html).toContain(`<div id="cell-1" class="cell"></div>`);
  });

  it("follows the visitor's colour scheme before the first paint", () => {
    expect(html).toContain(
      'classList.toggle("dark", matchMedia("(prefers-color-scheme: dark)").matches)',
    );
  });
});

describe("theme.css", () => {
  const css = readFileSync(new URL("../src/theme.css", import.meta.url), "utf8");
  const block = (selector: string) =>
    css.match(new RegExp(`^${selector} \\{([^}]*)\\}`, "m"))?.[1] ?? "";

  it("defines every colour token for light (:root) and dark (.dark)", () => {
    const tokens = [
      "--background",
      "--foreground",
      "--muted",
      "--muted-foreground",
      "--border",
      "--primary",
      "--primary-foreground",
    ];
    for (const t of tokens) {
      expect(block(":root")).toContain(`${t}:`);
      expect(block("\\.dark")).toContain(`${t}:`);
    }
  });
});
