// The prototype's browser checks (protos/site-generator/test/verify.ts, its "76 checks": 75 as
// the file counts them), ported one test each onto the runtime package. A check whose feature is
// not built yet is skipped and names the ticket that builds it:
//   statewalker-root#501  live cells beyond js, packages, components, data, snippets, repoFiles, _redirects
//   statewalker-root#503  _headers, sitemap.xml, robots.txt
//   statewalker-root#508  the statistics script
// They are written against the full fixture; un-skip them as those tickets land.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type OpenedPage, openSiteSession, type SiteSession } from "../src/runtime/index.ts";
import { buildProject } from "./build.ts";
import { todayProject } from "./today.ts";

const PAGES: { slug: string; title: string; needs?: string }[] = [
  { slug: "", title: "Demo project" },
  { slug: "guide/getting-started", title: "Getting started", needs: "#501" },
  { slug: "guide/live-cells", title: "Live cells", needs: "#501" },
  { slug: "guide/data", title: "Data", needs: "#501" },
  { slug: "readme", title: "Demo project", needs: "#501" },
  { slug: "glossary", title: "Glossary", needs: "#501" },
  { slug: "changelog", title: "Changelog", needs: "#501" },
];

let dist: string;
let session: SiteSession;
let build: { pages: { slug: string; cells: unknown[] }[] };
const opened = new Map<string, OpenedPage>();

beforeAll(async () => {
  dist = await buildProject(todayProject());
  build = JSON.parse(readFileSync(join(dist, "build.json"), "utf8"));
  session = await openSiteSession({ dir: dist });
}, 600_000);

afterAll(async () => {
  for (const o of opened.values()) await o.close();
  await session?.close();
});

/** The page, opened once in light mode and shared by its checks. */
async function page(slug: string): Promise<OpenedPage> {
  let o = opened.get(slug);
  if (!o) {
    o = await session.open(slug);
    opened.set(slug, o);
  }
  return o;
}

const text = (p: Page, id: string) =>
  p
    .getByTestId(id)
    .first()
    .textContent()
    .then((t) => t?.trim());

/** One ported check: skipped, naming its ticket, while the feature it needs is not built. */
function check(name: string, needs: string | undefined, fn: () => Promise<void>) {
  if (needs) it.skip(`${name} [needs statewalker-root${needs}]`, fn);
  else it(name, fn);
}

/** verify.ts's `common()`: four checks of an opened page. */
function common(
  label: string,
  needs: string | undefined,
  open: () => Promise<OpenedPage>,
  slug: string,
) {
  check(`${label}: no failed cells`, needs, async () => {
    expect(
      await (await open()).page.locator(".observablehq--error, .cell-error").allTextContents(),
    ).toEqual([]);
  });
  check(`${label}: no page or console errors`, needs, async () => {
    expect((await open()).errors).toEqual([]);
  });
  check(`${label}: nothing fetched off-origin`, needs, async () => {
    expect((await open()).offOrigin).toEqual([]);
  });
  check(`${label}: one live cell root per cell`, needs, async () => {
    const expected = build.pages.find((p) => p.slug === slug)!.cells.length;
    expect(await (await open()).page.locator("main .cell").count()).toBe(expected);
  });
}

for (const p of PAGES) {
  describe(`page /${p.slug}`, () => {
    common(p.slug || "/", p.needs, () => page(p.slug), p.slug);
    check(`title is "${p.title}"`, p.needs, async () => {
      expect((await (await page(p.slug)).page.title()).startsWith(p.title)).toBe(true);
    });
    check("canonical link present", p.needs, async () => {
      expect(await (await page(p.slug)).page.locator('link[rel="canonical"]').count()).toBe(1);
    });
    check("statistics script tag present", "#508", async () => {
      const o = await page(p.slug);
      expect(await o.page.locator('script[src*="stats.httpeers.net"]').count()).toBe(1);
    });

    if (p.slug === "") {
      check("Generators.now cell ticks", undefined, async () => {
        const o = await page("");
        const a = Number(await text(o.page, "alive"));
        await o.page.waitForTimeout(1500);
        const b = Number(await text(o.page, "alive"));
        expect(b > a || b >= 1).toBe(true);
      });
    }
    if (p.slug === "guide/getting-started") {
      check("ts cell imports the workspace package and displays its result", p.needs, async () => {
        const o = await page(p.slug);
        expect(await o.page.locator("main").textContent()).toContain("Hello, site generator!");
      });
      check("snippet cut from packages/greeter/src/index.ts#greet", p.needs, async () => {
        const o = await page(p.slug);
        expect(await o.page.locator("figure.snippet code").first().textContent()).toContain(
          "export function greet",
        );
      });
    }
    if (p.slug === "guide/live-cells") {
      // In verify.ts order: the first four read the page as loaded, the rest interact with it.
      check("ts cell: greeting from the text input", p.needs, async () => {
        expect(await text((await page(p.slug)).page, "greeting")).toBe("Hello, world!");
      });
      check("js expression cell: fibonacci(5)", p.needs, async () => {
        expect(await text((await page(p.slug)).page, "fib-list")).toBe("0, 1, 1, 2, 3");
      });
      check("jsx cell: theme Card renders", p.needs, async () => {
        expect(await text((await page(p.slug)).page, "card-value")).toBe("3");
      });
      check("tsx cell: site Counter starts at n", p.needs, async () => {
        const o = await page(p.slug);
        expect(await o.page.getByTestId("counter").getByRole("button").first().textContent()).toBe(
          "Clicked 5 times",
        );
      });
      const interact = async () => {
        const o = await page(p.slug);
        if (o.page.url().endsWith("#moved")) return o;
        const range = o.page.locator('input[type="range"]').first();
        await range.fill("10");
        await range.dispatchEvent("input");
        const name = o.page.locator('input[type="text"]').first();
        await name.fill("statewalker");
        await name.dispatchEvent("input");
        await o.page.waitForTimeout(400);
        await o.page.evaluate(() => history.replaceState(null, "", "#moved"));
        return o;
      };
      check("slider → js cell recomputes fibonacci(10)", p.needs, async () => {
        expect((await text((await interact()).page, "fib-list"))!.endsWith("21, 34")).toBe(true);
      });
      check("slider → jsx cell re-renders", p.needs, async () => {
        expect(await text((await interact()).page, "card-value")).toBe("34");
      });
      check("text input → ts cell recomputes", p.needs, async () => {
        expect(await text((await interact()).page, "greeting")).toBe("Hello, statewalker!");
      });
      check("slider → tsx Counter remounts at 10", p.needs, async () => {
        const counter = (await interact()).page.getByTestId("counter");
        expect(await counter.getByRole("button").first().textContent()).toBe("Clicked 10 times");
      });
      check("Counter's own React state updates on click", p.needs, async () => {
        const counter = (await interact()).page.getByTestId("counter");
        await counter.getByRole("button").first().click();
        await counter.getByRole("button").first().click();
        expect(await counter.getByRole("button").first().textContent()).toBe("Clicked 12 times");
      });
      check("Counter calls the workspace fibonacci (fib(12) = 144)", p.needs, async () => {
        expect(await text((await interact()).page, "fib")).toBe("fib: 144");
      });
    }
    if (p.slug === "guide/data") {
      const rows = (o: OpenedPage) => o.page.locator("main table tbody tr").count();
      check("Plot chart rendered from site/data/sales.csv", p.needs, async () => {
        expect(
          await (await page(p.slug)).page.locator("main svg[class*=plot]").count(),
        ).toBeGreaterThanOrEqual(1);
      });
      check("Inputs.table shows the 8 CSV rows", p.needs, async () => {
        expect(await rows(await page(p.slug))).toBe(8);
      });
      check("radio → filtered table shows 4 rows", p.needs, async () => {
        const o = await page(p.slug);
        await o.page.getByLabel("north").check();
        await o.page.waitForTimeout(300);
        expect(await rows(o)).toBe(4);
      });
      check("data loader output (build-stats.json) loaded", p.needs, async () => {
        expect(await text((await page(p.slug)).page, "built-at")).toMatch(/^\d{4}-\d\d-\d\dT/);
      });
    }
  });
}

describe("dark mode", () => {
  let dark: OpenedPage | undefined;
  const open = async () => {
    dark ??= await session.open("guide/live-cells", { colorScheme: "dark" });
    return dark;
  };
  afterAll(() => dark?.close());
  common("guide/live-cells", "#501", open, "guide/live-cells");
});

describe("mobile", () => {
  check("no horizontal page scroll at 390 px", "#501", async () => {
    const o = await session.open("guide/data", { viewport: { width: 390, height: 844 } });
    const overflow = await o.page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    await o.close();
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

describe("generated files", () => {
  const file = (name: string) => readFileSync(join(dist, name), "utf8");
  check("_headers carries the config's headers", "#503", async () => {
    expect(file("_headers")).toContain("Cross-Origin-Opener-Policy: same-origin");
  });
  check("_redirects from site.config.ts", "#501", async () => {
    expect(file("_redirects")).toContain("/docs/* /guide/getting-started/ 301");
  });
  check("sitemap.xml lists the pages", "#503", async () => {
    expect(file("sitemap.xml")).toContain("https://demo.statewalker.com/guide/live-cells/");
  });
  check("robots.txt points at the sitemap", "#503", async () => {
    expect(file("robots.txt")).toContain("Sitemap:");
  });
});
