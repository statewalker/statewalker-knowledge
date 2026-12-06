// The kit's base design (statewalker-root#581): shadcn/ui's tokens, Starlight's derived from
// them, shadcn/ui components and styles in Starlight's chrome; a site swaps the theme alone.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildSite, SHADCN_TOKENS, STARLIGHT_DERIVED_TOKENS } from "../src/index.ts";
import { builtCss, copyFixture, fixtures, mainText, read } from "./support.ts";

const design = new URL("../design/", import.meta.url).pathname;

/** The custom properties a CSS block (`:root { ... }`, `.dark { ... }`) defines. */
function blockVars(css: string, selector: string): Map<string, string> {
  const at = css.search(new RegExp(`(^|\\n)${selector.replace(/[.[\]]/g, "\\$&")}\\s*\\{`));
  if (at < 0) return new Map();
  const body = css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at));
  return new Map(
    [...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1] ?? "", (m[2] ?? "").trim()]),
  );
}

describe("the base design's tokens", () => {
  const tokens = readFileSync(join(design, "tokens.css"), "utf8");

  it("defines every shadcn/ui token for light (:root) and dark (.dark)", () => {
    const light = blockVars(tokens, ":root");
    const dark = blockVars(tokens, ".dark");
    expect([...light.keys()].sort()).toEqual([...SHADCN_TOKENS].sort());
    // `--radius` is the one token a theme sets once, for both.
    expect([...dark.keys()].sort()).toEqual(SHADCN_TOKENS.filter((t) => t !== "--radius").sort());
  });

  it("derives every Starlight token from shadcn/ui's", () => {
    const starlight = blockVars(readFileSync(join(design, "starlight.css"), "utf8"), ":root");
    for (const token of STARLIGHT_DERIVED_TOKENS) {
      const value = starlight.get(token);
      expect(value, token).toBeDefined();
      expect(value, token).toMatch(/var\(\s*--(?!sl-)[\w-]+/);
    }
  });
});

describe("a site under the base design and under a pasted theme", () => {
  let site: ReturnType<typeof copyFixture>;
  let base: string;
  let rose: string;
  beforeAll(async () => {
    site = copyFixture("basic");
    base = (await buildSite({ siteDir: site.dir, logLevel: "error" })).outDir;
    rose = (
      await buildSite({
        siteDir: site.dir,
        design: join(fixtures, "designs/rose"),
        outDir: join(site.dir, "dist-rose"),
        logLevel: "error",
      })
    ).outDir;
  }, 240_000);
  afterAll(() => site?.done());

  it("has the same page text and each theme's colours", () => {
    for (const page of ["index.html", "guides/start/index.html", "fr/guides/start/index.html"])
      expect(mainText(read(join(rose, page))), page).toBe(mainText(read(join(base, page))));
    // Rose's primary-foreground (hue 12.422), however the minifier writes it.
    const rose12 = /--primary-foreground:\s*oklch\([^)]*12\.422\)/;
    expect(builtCss(rose)).toMatch(rose12);
    expect(builtCss(base)).not.toMatch(rose12);
    // Both derive Starlight's accent from the theme's primary.
    for (const out of [base, rose])
      expect(builtCss(out)).toMatch(/--sl-color-accent:\s*var\(--primary\)/);
  });

  it("keeps shadcn/ui's .dark class in step with Starlight's data-theme", () => {
    const head = /<head>([\s\S]*?)<\/head>/.exec(read(join(base, "guides/start/index.html")))?.[1];
    expect(head).toContain('classList.toggle("dark"');
    expect(head).toContain("MutationObserver");
  });

  it("renders pagination and the landing page's actions as shadcn/ui buttons", () => {
    const start = read(join(base, "guides/start/index.html"));
    const pagination =
      /<div class="pagination-links[\s\S]*?<\/div>\s*<\/footer>|<nav[^>]*sw-pagination[\s\S]*?<\/nav>/.exec(
        start,
      )?.[0] ?? "";
    expect(pagination).toMatch(
      /<a[^>]*data-slot="button"[^>]*href="\/guides\/more\/"|<a[^>]*href="\/guides\/more\/"[^>]*data-slot="button"/,
    );
    const home = read(join(base, "index.html"));
    expect(home).toMatch(
      /<a[^>]*data-slot="button"[^>]*href="\/guides\/start\/"|<a[^>]*href="\/guides\/start\/"[^>]*data-slot="button"/,
    );
    // Static HTML: no island, no React on the client.
    expect(home).not.toContain("<astro-island");
  });

  it("styles the header, search, theme picker and sidebar with shadcn/ui's tokens", () => {
    const css = builtCss(base);
    expect(css).toMatch(/site-search[^{]*button[^{]*\{[^}]*var\(--input\)/);
    expect(css).toMatch(/starlight-theme-select[^{]*select[^{]*\{[^}]*var\(--input\)/);
    expect(css).toMatch(/\[aria-current=["']?page["']?\][^{]*\{[^}]*var\(--sidebar-accent\)/);
    // Tailwind's utilities, as the components use them.
    expect(css).toMatch(/\.inline-flex\s*\{/);
  });
});
