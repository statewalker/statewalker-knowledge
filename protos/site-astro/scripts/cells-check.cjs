const { chromium } = require("playwright");
(async () => {
  const [url, shot] = process.argv.slice(2);
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1200, height: 1700 } });
  const logs = [];
  p.on("console", (m) => logs.push(`${m.type()}: ${m.text()}`));
  p.on("pageerror", (e) => logs.push(`pageerror: ${e.message}`));
  p.on("requestfailed", (r) => logs.push(`failed: ${r.url()}`));
  await p.goto(url);
  await p.waitForTimeout(2500);
  const cells = await p.$$eval(".sw-cell", (els) =>
    els.map(
      (e) =>
        `${e.dataset.cell}: ${e.className.replace("sw-cell", "").trim()} | ${(e.querySelector("svg") ? "[svg] " : "") + e.textContent.trim().replace(/\s+/g, " ").slice(0, 90)}`,
    ),
  );
  console.log(cells.join("\n"));
  // move the slider and see dependents change
  await p.$eval("input[type=range]", (el) => {
    el.value = "120";
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await p.waitForTimeout(800);
  console.log(
    "after slider -> 120:",
    await p.$eval(".sw-cell--inline", (e) => e.textContent),
    "| circles:",
    await p.$$eval(".sw-cell svg circle", (c) => c.length),
  );
  await p.click(".sw-cell button");
  await p.click(".sw-cell button");
  console.log("counter:", await p.$eval(".sw-cell button", (e) => e.textContent));
  await p.screenshot({ path: shot, fullPage: true });
  console.log(logs.join("\n") || "no console messages");
  await b.close();
})();
