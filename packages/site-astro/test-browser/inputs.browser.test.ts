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
    expect(await checkAccessibility(page, "/inputs/")).toEqual([]);
    await page.close();
  });
});

describe("Fields drawn by the kit", () => {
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

  const fields = (page: Page) => page.locator(".fields").textContent();
  const initial =
    "fruit banana picks y level 4 count 7 name Ada mail ada@example.com note  found alpha,beta,gamma,alphabet";

  it("gives select, range, number, text, textarea and search values to the cells", async () => {
    const { page, errors, outside } = await visit(browser, server.origin, "/fields/");
    await page.locator(".fields").waitFor();
    expect(await fields(page)).toBe(initial);
    expect(await page.locator("form.sw-input").count()).toBe(9);
    // A required field left empty is not marked as an error before the reader changes it.
    const borders = () =>
      page.evaluate(() =>
        ["Blank", "Count"].map((name) => {
          const label = [...document.querySelectorAll("label")].find((l) => l.textContent === name);
          return getComputedStyle(document.getElementById(label!.htmlFor)!).borderColor;
        }),
      );
    const [blank, count] = await borders();
    expect(blank).toBe(count);

    await page.getByRole("combobox", { name: "Fruit" }).selectOption("cherry");
    await expect.poll(() => fields(page)).toContain("fruit cherry ");
    await page.getByRole("listbox", { name: "Picks" }).selectOption(["x", "z"]);
    await expect.poll(() => fields(page)).toContain("picks x,z ");

    // The slider and its number field carry the label's name, and move together.
    const slider = page.getByRole("slider", { name: "Level" });
    await slider.focus();
    await slider.press("ArrowRight");
    await slider.press("ArrowRight");
    await expect.poll(() => fields(page)).toContain("level 6 ");
    expect(await page.getByRole("spinbutton", { name: "Level" }).inputValue()).toBe("6");
    await page.getByRole("spinbutton", { name: "Level" }).fill("9");
    await expect.poll(() => fields(page)).toContain("level 9 ");
    expect(await slider.inputValue()).toBe("9");
    // An invalid number leaves the value as it was.
    await page.getByRole("spinbutton", { name: "Count" }).fill("500");
    await page.waitForTimeout(200);
    expect(await fields(page)).toContain("count 7 ");
    expect((await borders())[1]).not.toBe(blank);
    await page.getByRole("spinbutton", { name: "Count" }).fill("42");
    await expect.poll(() => fields(page)).toContain("count 42 ");

    await page.getByRole("textbox", { name: "Name" }).fill("Grace");
    await expect.poll(() => fields(page)).toContain("name Grace ");
    // An invalid email is not given to the cells.
    await page.getByRole("textbox", { name: "Email" }).fill("not an email");
    await page.waitForTimeout(200);
    expect(await fields(page)).toContain("mail ada@example.com ");

    // A textarea with a submit button changes on submit only.
    const note = page.getByRole("textbox", { name: "Note" });
    const submit = page.getByRole("button", { name: "Submit" });
    expect(await submit.isDisabled()).toBe(true);
    await note.fill("hello");
    await page.waitForTimeout(200);
    expect(await fields(page)).toContain("note  found");
    expect(await submit.isDisabled()).toBe(false);
    await submit.click();
    await expect.poll(() => fields(page)).toContain("note hello found");
    expect(await submit.isDisabled()).toBe(true);
    await note.fill("again");
    await note.press("Control+Enter");
    await expect.poll(() => fields(page)).toContain("note again found");

    const find = page.getByRole("searchbox", { name: "Find" });
    await find.fill("alp");
    await expect.poll(() => fields(page)).toContain("found alpha,alphabet");
    expect(await page.locator("form.sw-input-search output").textContent()).toBe("2 results");

    expect(errors).toEqual([]);
    expect(outside).toEqual([]);
    await page.close();
  });

  it("sets values from code, as Observable's do", async () => {
    const { page } = await visit(browser, server.origin, "/fields/");
    await page.locator(".fields").waitFor();
    const read = await page.evaluate(() => {
      const f = (kind: string) =>
        document.querySelector<HTMLFormElement & { value: unknown; query?: string }>(
          `form.sw-input-${kind}`,
        )!;
      f("select").value = "apple";
      const fruit = f("select").value;
      // A select set to a value it has not clears, as its native value does.
      f("select").value = "durian";
      const cleared = f("select").value;
      f("range").value = 12; // past the extent: clamped
      const level = f("range").value;
      f("range").value = 2.6; // rounded to the step
      const stepped = f("range").value;
      f("text").value = "Linus";
      const search = f("search");
      search.query = "gam";
      return { fruit, cleared, level, stepped, name: f("text").value, found: search.value };
    });
    expect(read).toEqual({
      fruit: "apple",
      cleared: null,
      level: 10,
      stepped: 3,
      name: "Linus",
      found: ["gamma"],
    });
    await page.close();
  });

  it("passes axe in light and dark", async () => {
    const { page } = await visit(browser, server.origin, "/fields/");
    await page.locator(".fields").waitFor();
    expect(await checkAccessibility(page, "/fields/")).toEqual([]);
    await page.close();
  });
});
