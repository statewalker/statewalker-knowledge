// The kit's own Inputs (statewalker/statewalker-root#601): each widget gives the cells its value
// on click and on keys, is named for assistive technology, and passes axe in both schemes.
import type { Browser, Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkAccessibility } from "../src/check/a11y.ts";
import { copyFixture } from "../test/support.ts";
import { buildCli, launch, serve, visit } from "./support.ts";

describe("Inputs drawn by the kit", () => {
  let site: ReturnType<typeof copyFixture>;
  let server: Awaited<ReturnType<typeof serve>>;
  let browser: Browser;
  beforeAll(async () => {
    site = copyFixture("cells");
    buildCli(site.dir);
    server = await serve("preview", site.dir);
    browser = await launch();
  });
  afterAll(async () => {
    await browser?.close();
    server?.stop();
    site?.done();
  });

  const state = (page: Page) => page.locator(".state").textContent();

  it("gives each widget's value to the cells, from clicks and keys", async () => {
    const { page, errors, outside } = await visit(browser, server.origin, "/inputs/");
    await page.locator(".state").waitFor();
    expect(await state(page)).toBe("clicks 0 step 0 on true colors green size 2");
    // The kit's widgets, not Observable's.
    expect(await page.locator("form.sw-input").count()).toBe(5);

    await page.getByRole("button", { name: "Clicks" }).click();
    await page.getByRole("button", { name: "Clicks" }).press("Enter");
    await expect.poll(() => state(page)).toContain("clicks 2 ");

    const step = page.getByRole("group", { name: "Step" });
    await step.getByRole("button", { name: "Up" }).click();
    await step.getByRole("button", { name: "Up" }).click();
    await step.getByRole("button", { name: "Down" }).click();
    await expect.poll(() => state(page)).toContain("step 1 ");

    const toggle = page.getByRole("switch", { name: "Enabled" });
    expect(await toggle.isChecked()).toBe(true);
    await toggle.press("Space");
    await expect.poll(() => state(page)).toContain("on false ");

    const colors = page.getByRole("group", { name: "Colors" });
    await colors.getByRole("checkbox", { name: "blue" }).click();
    await colors.getByRole("checkbox", { name: "green" }).press("Space");
    await expect.poll(() => state(page)).toContain("colors blue ");

    const size = page.getByRole("radiogroup", { name: "Size" });
    expect(await size.getByRole("radio", { name: "Medium" }).isChecked()).toBe(true);
    await size.getByRole("radio", { name: "Medium" }).press("ArrowDown");
    await expect.poll(() => state(page)).toContain("size 3");
    await size.getByRole("radio", { name: "Small" }).click();
    await expect.poll(() => state(page)).toContain("size 1");

    expect(errors).toEqual([]);
    expect(outside).toEqual([]);
    await page.close();
  });

  it("sets a widget's value from code, and passes on a script's change as input", async () => {
    const { page } = await visit(browser, server.origin, "/inputs/");
    await page.locator(".state").waitFor();
    await page.evaluate(() => {
      const forms = document.querySelectorAll<HTMLFormElement & { value: unknown }>(
        "form.sw-input",
      );
      const [, , toggle, colors, size] = forms;
      toggle.value = false;
      colors.value = ["red", "blue"];
      size.value = 3;
      for (const f of [toggle, colors, size])
        f.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await expect.poll(() => state(page)).toBe("clicks 0 step 0 on false colors red,blue size 3");
    // A value no radio has keeps the choice (Observable's, which Inputs.form relies on).
    const kept = await page.evaluate(() => {
      const size = document.querySelector<HTMLFormElement & { value: unknown }>(
        "form.sw-input-radio",
      );
      size!.value = undefined;
      return size!.value;
    });
    expect(kept).toBe(3);
    await page.evaluate(() => {
      const red = document.querySelector<HTMLInputElement>(
        'form.sw-input-checkbox input[value="0"]',
      );
      red!.checked = false;
      red!.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await expect.poll(() => state(page)).toBe("clicks 0 step 0 on false colors blue size 3");
    await page.close();
  });

  it("paints with the theme's tokens and passes axe in light and dark", async () => {
    const { page } = await visit(browser, server.origin, "/inputs/");
    await page.locator(".state").waitFor();
    const paint = await page.evaluate(() => {
      const probe = document.createElement("span");
      probe.style.color = "var(--primary)";
      document.body.append(probe);
      const primary = getComputedStyle(probe).color;
      probe.remove();
      const button = document.querySelector("form.sw-input-button button")!;
      return { primary, button: getComputedStyle(button).backgroundColor };
    });
    expect(paint.button).toBe(paint.primary);
    // Observable's own textarea, whose submit button the ButtonText rule keeps readable in dark.
    expect(await page.locator('.sw-cell form[class^="inputs-"] button').count()).toBe(1);
    expect(await checkAccessibility(page, "/inputs/")).toEqual([]);
    await page.close();
  });
});
