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

describe("Tables drawn by the kit", () => {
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

  const picked = (page: Page) => page.locator(".picked").textContent();
  const all = "Mercury,Venus,Earth,Mars,Jupiter,Saturn,Uranus,Neptune";

  it("selects rows by checkbox, shift-click and keyboard, and names every control", async () => {
    const { page, errors, outside } = await visit(browser, server.origin, "/table/");
    await page.locator(".picked").waitFor();
    // Nothing selected: every row (required), the radio table's initial row, no rows (not required).
    expect(await picked(page)).toBe(`picked ${all} one Earth many 0`);
    const planets = page.locator("form.sw-input-table").first();
    await planets.getByRole("checkbox", { name: "Select row 2" }).click();
    await expect.poll(() => picked(page)).toBe("picked Venus one Earth many 0");
    await planets.getByRole("checkbox", { name: "Select row 4" }).click({ modifiers: ["Shift"] });
    await expect.poll(() => picked(page)).toBe("picked Venus,Earth,Mars one Earth many 0");
    const allRows = planets.getByRole("checkbox", { name: "Select all rows" });
    expect(await allRows.evaluate((e: HTMLInputElement) => e.indeterminate)).toBe(true);
    await planets.getByRole("checkbox", { name: "Select row 1" }).press("Space");
    await expect.poll(() => picked(page)).toBe("picked Venus,Earth,Mars,Mercury one Earth many 0");
    await allRows.click(); // clears a partial selection
    await expect.poll(() => picked(page)).toBe(`picked ${all} one Earth many 0`);
    await allRows.click();
    expect(await allRows.isChecked()).toBe(true);

    const one = page.locator("form.sw-input-table").nth(1);
    expect(await one.getByRole("radio", { name: "Select row 3" }).isChecked()).toBe(true);
    await one.getByRole("radio", { name: "Select row 6" }).click();
    await expect.poll(() => picked(page)).toContain("one Saturn ");

    expect(errors).toEqual([]);
    expect(outside).toEqual([]);
    await page.close();
  });

  it("sorts by a header button, which tells its order", async () => {
    const { page } = await visit(browser, server.origin, "/table/");
    await page.locator(".picked").waitFor();
    const planets = page.locator("form.sw-input-table").first();
    const moons = planets.getByRole("button", { name: "moons" });
    const firstName = () => planets.locator("tbody tr td:nth-child(2)").first().textContent();
    await moons.click();
    expect(await moons.locator("xpath=..").getAttribute("aria-sort")).toBe("ascending");
    expect(await firstName()).toBe("Mercury");
    await moons.press("Enter");
    expect(await moons.locator("xpath=..").getAttribute("aria-sort")).toBe("descending");
    expect(await firstName()).toBe("Saturn");
    // Numbers are right-aligned and shown in the locale.
    const radius = planets.locator("tbody tr").first().locator("td").nth(3);
    expect(await radius.textContent()).toBe("58,232");
    expect(await radius.evaluate((e) => getComputedStyle(e).textAlign)).toBe("right");
    // The value lists the rows in the order they were selected, as Observable's does.
    await planets.getByRole("checkbox", { name: "Select row 3" }).click();
    await planets.getByRole("checkbox", { name: "Select row 6" }).click();
    await expect.poll(() => picked(page)).toContain("picked Earth,Saturn ");
    await page.close();
  });

  it("draws more rows as it scrolls, and sets the selection from code", async () => {
    const { page } = await visit(browser, server.origin, "/table/");
    await page.locator(".picked").waitFor();
    const many = page.locator("form.sw-input-table").nth(2);
    const drawn = () => many.locator("tbody tr").count();
    const before = await drawn();
    expect(before).toBeLessThan(200);
    await many.evaluate((e) => e.scrollTo(0, e.scrollHeight));
    await expect.poll(drawn).toBeGreaterThan(before);
    const chosen = await page.evaluate(() => {
      const [planets, one] = document.querySelectorAll<HTMLFormElement & { value: unknown }>(
        "form.sw-input-table",
      );
      const rows = planets.value as { name: string }[];
      planets.value = [rows[0], rows[7]];
      one.value = (one.value as unknown[] | null) ?? null;
      return {
        names: (planets.value as { name: string }[]).map((d) => d.name),
        boxes: [...planets.querySelectorAll<HTMLInputElement>("tbody input")]
          .filter((b) => b.checked)
          .map((b) => b.getAttribute("aria-label")),
      };
    });
    expect(chosen).toEqual({
      names: ["Mercury", "Neptune"],
      boxes: ["Select row 1", "Select row 8"],
    });
    await page.close();
  });

  it("passes axe in light and dark", async () => {
    const { page } = await visit(browser, server.origin, "/table/");
    await page.locator(".picked").waitFor();
    expect(await checkAccessibility(page, "/table/")).toEqual([]);
    await page.close();
  });
});

describe("Pickers drawn by the kit", () => {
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

  const pickers = (page: Page) => page.locator(".pickers").textContent();

  it("gives date, datetime, color and file values to the cells, and works in Inputs.form", async () => {
    const { page, errors, outside } = await visit(browser, server.origin, "/pickers/");
    await page.locator(".pickers").waitFor();
    expect(await pickers(page)).toBe("day 2026-12-24 when 18:30 tint #4682b4 upload  a 2 b false");
    expect(await page.locator("form.sw-input").count()).toBe(6); // two inside Inputs.form

    await page.getByLabel("Day").fill("2027-01-05");
    await expect.poll(() => pickers(page)).toContain("day 2027-01-05 ");
    await page.getByLabel("When").fill("2027-01-05T09:15");
    await expect.poll(() => pickers(page)).toContain("when 9:15 ");
    await page.getByLabel("Tint").fill("#ff0000");
    await expect.poll(() => pickers(page)).toContain("tint #ff0000 ");
    expect(await page.locator("form.sw-input-color output").textContent()).toBe("#ff0000");
    await page.getByLabel("Upload").setInputFiles({
      name: "notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("hi"),
    });
    await expect.poll(() => pickers(page)).toContain("upload notes.txt ");

    await page.getByRole("slider", { name: "A" }).press("ArrowRight");
    await expect.poll(() => pickers(page)).toContain("a 3 ");
    await page.getByRole("switch", { name: "B" }).press("Space");
    await expect.poll(() => pickers(page)).toContain("b true");

    expect(errors).toEqual([]);
    expect(outside).toEqual([]);
    await page.close();
  });

  it("sets dates from code, as Observable's do", async () => {
    const { page } = await visit(browser, server.origin, "/pickers/");
    await page.locator(".pickers").waitFor();
    const read = await page.evaluate(() => {
      const f = (kind: string) =>
        document.querySelector<HTMLFormElement & { value: unknown }>(`form.sw-input-${kind}`)!;
      f("date").value = "2025-03-04";
      const day = (f("date").value as Date).toISOString();
      f("date").value = "not a date"; // no date: the field empties, and its value with it
      f("color").value = "#00ff00";
      const shown = f("color").querySelector("output")?.textContent;
      return { day, cleared: f("date").value, tint: f("color").value, shown };
    });
    expect(read).toEqual({
      day: "2025-03-04T00:00:00.000Z",
      cleared: null,
      tint: "#00ff00",
      shown: "#00ff00",
    });
    await page.close();
  });

  it("passes axe in light and dark", async () => {
    const { page } = await visit(browser, server.origin, "/pickers/");
    await page.locator(".pickers").waitFor();
    expect(await checkAccessibility(page, "/pickers/")).toEqual([]);
    await page.close();
  });
});
