// The site's own page actions: `sw-site check` calls this on every page once its cells ran.
import type { CheckContext } from "../../../../src/check/index.ts";

export default async function check({ page, path, expect }: CheckContext) {
  if (path === "/inputs/") return checkInputs(page);
  if (path === "/expected/") {
    expect("console", /logged, expected on purpose/);
    expect("page-error", "thrown, expected on purpose");
    return;
  }
  if (path !== "/live/") return;
  await page.locator("button.more").click();
  const n = await page.locator("button.more").getAttribute("data-n");
  if (n !== "3") throw new Error(`the button counted ${n}, not 3`);
}

/** The standard site's Inputs page: the button counts, and the module built from a blob ran. */
async function checkInputs(page: CheckContext["page"]) {
  await page.getByRole("button", { name: "Go" }).click();
  await page.locator("output.clicks", { hasText: "1" }).waitFor();
  const built = await page.locator("output.built").textContent();
  if (built !== "42") throw new Error(`the module built from a blob gave ${built}`);
}
