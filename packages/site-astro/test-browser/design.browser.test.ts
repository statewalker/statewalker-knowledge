import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildSite } from "../src/index.ts";
import { copyFixture } from "../test/support.ts";
import { launch, serve } from "./support.ts";

// The base design in a browser: shadcn/ui's `.dark` follows Starlight's theme, and the page's
// colours come from the theme's tokens.
describe("the base design in a browser", () => {
  let site: ReturnType<typeof copyFixture>;
  let server: Awaited<ReturnType<typeof serve>>;
  beforeAll(async () => {
    site = copyFixture("basic");
    await buildSite({ siteDir: site.dir, logLevel: "error" });
    server = await serve("preview", site.dir);
  });
  afterAll(() => {
    server?.stop();
    site?.done();
  });

  it("keeps .dark in step with the theme picker, and paints with the theme's tokens", async () => {
    const browser = await launch();
    try {
      const context = await browser.newContext({ colorScheme: "dark" });
      const page = await context.newPage();
      await page.goto(`${server.origin}/guides/start/`);
      const state = () =>
        page.evaluate(() => {
          const root = document.documentElement;
          const probe = document.createElement("div");
          probe.style.color = "var(--background)";
          document.body.append(probe);
          const background = getComputedStyle(probe).color;
          probe.remove();
          return {
            theme: root.dataset.theme,
            dark: root.classList.contains("dark"),
            body: getComputedStyle(document.body).backgroundColor,
            background,
          };
        });
      const dark = await state();
      expect(dark).toMatchObject({ theme: "dark", dark: true });
      expect(dark.body).toBe(dark.background);

      await page.locator("starlight-theme-select select").first().selectOption("light");
      const light = await state();
      expect(light).toMatchObject({ theme: "light", dark: false });
      expect(light.body).toBe(light.background);
      expect(light.body).not.toBe(dark.body);

      // The choice is kept: the next page starts light, before it paints.
      await page.goto(`${server.origin}/guides/more/`);
      expect(await state()).toMatchObject({ theme: "light", dark: false });
    } finally {
      await browser.close();
    }
  });
});
