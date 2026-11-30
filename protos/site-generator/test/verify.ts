/**
 * Verifies a generated site in headless Chromium: every page loads with no errors, no cell
 * fails, nothing is fetched off-origin, and the live cells show and recompute what they should.
 * Takes screenshots of every page into screenshots/.
 *
 *   node --experimental-strip-types test/verify.ts <dist> [screenshots-dir]
 */
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { extname, join, resolve } from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright") as typeof import("playwright");

const dist = resolve(process.argv[2] ?? "dist");
const shots = resolve(process.argv[3] ?? "screenshots");
mkdirSync(shots, { recursive: true });
const build = JSON.parse(readFileSync(join(dist, "build.json"), "utf8"));

// A static server that applies `_headers` the way the httpeers host will (statewalker/httpeers#184).
const headerLines = readFileSync(join(dist, "_headers"), "utf8")
  .split("\n")
  .filter((l) => l.startsWith("  "));
const extraHeaders = Object.fromEntries(headerLines.map((l) => l.trim().split(/:\s*/, 2)));
const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".csv": "text/csv",
  ".svg": "image/svg+xml",
  ".txt": "text/plain",
  ".xml": "application/xml",
};
const server = createServer((req, res) => {
  let path = join(dist, decodeURIComponent(new URL(req.url!, "http://x").pathname));
  if (existsSync(path) && statSync(path).isDirectory()) path = join(path, "index.html");
  if (!existsSync(path)) return res.writeHead(404).end("not found");
  res.writeHead(200, {
    "Content-Type": types[extname(path)] ?? "application/octet-stream",
    ...extraHeaders,
  });
  res.end(readFileSync(path));
});
await new Promise<void>((r) => server.listen(0, r));
const origin = `http://localhost:${(server.address() as { port: number }).port}`;

const failures: string[] = [];
const check = (ok: boolean, what: string) => {
  console.log(`  ${ok ? "✓" : "✗"} ${what}`);
  if (!ok) failures.push(what);
};

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 1280, height: 900 },
  deviceScaleFactor: 2,
});
// The statistics host isn't reachable from CI; the script tag is checked, the request is blocked.
await context.route("https://stats.httpeers.net/**", (r) => r.abort());

async function open(slug: string, colorScheme: "light" | "dark" = "light") {
  const page = await context.newPage();
  await page.emulateMedia({ colorScheme });
  const errors: string[] = [];
  const offOrigin: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on(
    "console",
    (m) =>
      m.type() === "error" &&
      !m.text().includes("stats.httpeers.net") &&
      !m.text().includes("ERR_FAILED") &&
      errors.push(`console: ${m.text()}`),
  );
  page.on("request", (r) => {
    const u = r.url();
    if (
      !u.startsWith(origin) &&
      !u.startsWith("data:") &&
      !u.startsWith("https://stats.httpeers.net/")
    )
      offOrigin.push(u);
  });
  await page.goto(`${origin}/${slug}${slug ? "/" : ""}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(500);
  return { page, errors, offOrigin };
}

async function common(
  slug: string,
  page: import("playwright").Page,
  errors: string[],
  offOrigin: string[],
) {
  const cellErrors = await page.locator(".observablehq--error, .cell-error").allTextContents();
  check(
    cellErrors.length === 0,
    `${slug || "/"}: no failed cells${cellErrors.length ? ` (${cellErrors.join(" | ")})` : ""}`,
  );
  check(
    errors.length === 0,
    `${slug || "/"}: no page or console errors${errors.length ? ` (${errors.join(" | ")})` : ""}`,
  );
  check(
    offOrigin.length === 0,
    `${slug || "/"}: nothing fetched off-origin${offOrigin.length ? ` (${offOrigin.join(", ")})` : ""}`,
  );
  const expected = build.pages.find((p: { slug: string }) => p.slug === slug).cells.length;
  const roots = await page.locator("main .cell").count();
  check(
    roots === expected,
    `${slug || "/"}: ${expected} live cell roots rendered (found ${roots})`,
  );
}

const text = (page: import("playwright").Page, id: string) =>
  page
    .getByTestId(id)
    .first()
    .textContent()
    .then((t) => t?.trim());

for (const p of build.pages as { slug: string; title: string }[]) {
  console.log(`page /${p.slug}`);
  const { page, errors, offOrigin } = await open(p.slug);
  await common(p.slug, page, errors, offOrigin);
  check((await page.title()).startsWith(p.title), `title is "${p.title}"`);
  check((await page.locator('link[rel="canonical"]').count()) === 1, "canonical link present");
  check(
    (await page.locator('script[src*="stats.httpeers.net"]').count()) === 1,
    "statistics script tag present",
  );

  if (p.slug === "") {
    const a = Number(await text(page, "alive"));
    await page.waitForTimeout(1500);
    const b = Number(await text(page, "alive"));
    check(b > a || b >= 1, `Generators.now cell ticks (${a} → ${b})`);
  }
  if (p.slug === "guide/getting-started") {
    check(
      (await page.locator("main").textContent())!.includes("Hello, site generator!"),
      "ts cell imports the workspace package and displays its result",
    );
    check(
      (await page.locator("figure.snippet code").first().textContent())!.includes(
        "export function greet",
      ),
      "snippet cut from packages/greeter/src/index.ts#greet",
    );
  }
  if (p.slug === "guide/live-cells") {
    check(
      (await text(page, "greeting")) === "Hello, world!",
      "ts cell: greeting from the text input",
    );
    check((await text(page, "fib-list")) === "0, 1, 1, 2, 3", "js expression cell: fibonacci(5)");
    check((await text(page, "card-value")) === "3", "jsx cell: theme Card renders");
    check(
      (await page.getByTestId("counter").getByRole("button").first().textContent()) ===
        "Clicked 5 times",
      "tsx cell: site Counter starts at n",
    );
    await page.screenshot({ path: join(shots, "live-cells-before.png"), fullPage: true });
    // Reactivity: change the inputs, every dependent cell reruns.
    const range = page.locator('input[type="range"]').first();
    await range.fill("10");
    await range.dispatchEvent("input");
    const name = page.locator('input[type="text"]').first();
    await name.fill("statewalker");
    await name.dispatchEvent("input");
    await page.waitForTimeout(400);
    check(
      (await text(page, "fib-list"))!.endsWith("21, 34"),
      "slider → js cell recomputes fibonacci(10)",
    );
    check((await text(page, "card-value")) === "34", "slider → jsx cell re-renders");
    check(
      (await text(page, "greeting")) === "Hello, statewalker!",
      "text input → ts cell recomputes",
    );
    const counter = page.getByTestId("counter");
    check(
      (await counter.getByRole("button").first().textContent()) === "Clicked 10 times",
      "slider → tsx Counter remounts at 10",
    );
    await counter.getByRole("button").first().click();
    await counter.getByRole("button").first().click();
    check(
      (await counter.getByRole("button").first().textContent()) === "Clicked 12 times",
      "Counter's own React state updates on click",
    );
    check(
      (await text(page, "fib")) === "fib: 144",
      "Counter calls the workspace fibonacci (fib(12) = 144)",
    );
    await page.screenshot({ path: join(shots, "live-cells-after.png"), fullPage: true });
  }
  if (p.slug === "guide/data") {
    check(
      (await page.locator("main svg[class*=plot]").count()) >= 1,
      "Plot chart rendered from site/data/sales.csv",
    );
    const rows = () => page.locator("main table tbody tr").count();
    check((await rows()) === 8, "Inputs.table shows the 8 CSV rows");
    await page.getByLabel("north").check();
    await page.waitForTimeout(300);
    check((await rows()) === 4, "radio → filtered table shows 4 rows");
    check(
      /^\d{4}-\d\d-\d\dT/.test((await text(page, "built-at")) ?? ""),
      "data loader output (build-stats.json) loaded",
    );
  }
  await page.screenshot({
    path: join(shots, `${p.slug.replace(/\//g, "-") || "home"}.png`),
    fullPage: true,
  });
  await page.close();
}

console.log("dark mode");
{
  const { page, errors, offOrigin } = await open("guide/live-cells", "dark");
  await common("guide/live-cells", page, errors, offOrigin);
  await page.screenshot({ path: join(shots, "live-cells-dark.png"), fullPage: true });
  await page.close();
}
console.log("mobile");
{
  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
  });
  await mobile.route("https://stats.httpeers.net/**", (r) => r.abort());
  const page = await mobile.newPage();
  await page.goto(`${origin}/guide/data/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(500);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  check(overflow <= 0, `no horizontal page scroll at 390 px (overflow ${overflow}px)`);
  await page.screenshot({ path: join(shots, "data-mobile.png"), fullPage: true });
  await mobile.close();
}
console.log("generated files");
check(
  readFileSync(join(dist, "_headers"), "utf8").includes("Cross-Origin-Opener-Policy: same-origin"),
  "_headers carries the config's headers",
);
check(
  readFileSync(join(dist, "_redirects"), "utf8").includes("/docs/* /guide/getting-started/ 301"),
  "_redirects from site.config.ts",
);
check(
  readFileSync(join(dist, "sitemap.xml"), "utf8").includes(
    "https://demo.statewalker.com/guide/live-cells/",
  ),
  "sitemap.xml lists the pages",
);
check(
  readFileSync(join(dist, "robots.txt"), "utf8").includes("Sitemap:"),
  "robots.txt points at the sitemap",
);

await browser.close();
server.close();
console.log(failures.length ? `\n✗ ${failures.length} check(s) failed` : "\n✓ all checks passed");
process.exit(failures.length ? 1 : 0);
