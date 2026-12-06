import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkSite } from "../src/check/index.ts";
import { copyFixture } from "../test/support.ts";

const cli = new URL("../dist/cli.mjs", import.meta.url).pathname;
const env = () => ({ ...process.env, VITEST: undefined, VITEST_WORKER_ID: undefined });

describe("sw-site check", () => {
  it("passes a site whose pages, cells, links and own actions all work", async () => {
    const site = copyFixture("checked");
    try {
      const report = await checkSite({ siteDir: site.dir });
      expect(report.problems).toEqual([]);
      expect(report.ok).toBe(true);
      expect(report.pages).toEqual(expect.arrayContaining(["/", "/live/", "/404.html"]));
    } finally {
      site.done();
    }
  });

  it("fails with the page and reason of each fault, and writes the report", () => {
    const site = copyFixture("checked");
    try {
      const page = (name: string, body: string) =>
        writeFileSync(join(site.dir, "content", `${name}.md`), `# ${name}\n\n${body}\n`);
      page("throws", '```js cell\nconst a = 1;\nthrow new Error("boom on purpose");\n```');
      page("logs", '```js cell\nconsole.error("logged on purpose");\n```');
      page("outside", '```js cell\nfetch("https://example.com/beacon").catch(() => {});\n```');
      page("links", "A [page that is gone](/gone/) and a [missing anchor](/live/#nowhere).");
      // The site's own action fails: the button now counts from 5.
      const live = join(site.dir, "content", "live.md");
      writeFileSync(
        live,
        readFileSync(live, "utf8").replace("const start = 2;", "const start = 5;"),
      );

      const reportFile = join(site.dir, "report.json");
      const r = spawnSync(process.execPath, [cli, "check", site.dir, "--report", reportFile], {
        env: env(),
        encoding: "utf8",
      });
      expect(r.status, r.stderr).toBe(1);

      const report = JSON.parse(readFileSync(reportFile, "utf8"));
      expect(report.ok).toBe(false);
      const found = report.problems.map(
        (p: { page: string; kind: string }) => `${p.page} ${p.kind}`,
      );
      expect(found.sort()).toEqual(
        [
          "/links/ broken-link",
          "/links/ missing-anchor",
          "/live/ check-hook",
          "/logs/ console",
          "/outside/ outside-request",
          "/throws/ cell",
        ].sort(),
      );
      const message = (kind: string) =>
        report.problems.find((p: { kind: string }) => p.kind === kind).message;
      expect(message("cell")).toMatch(/throws\.md:\d+.*boom on purpose/);
      expect(message("console")).toContain("logged on purpose");
      expect(message("outside-request")).toContain("https://example.com/beacon");
      expect(message("broken-link")).toContain("/gone/");
      expect(message("missing-anchor")).toContain("/live/#nowhere");
      expect(message("check-hook")).toContain("counted 6, not 3");
      // One line per problem on stdout: page, reason, message.
      expect(r.stdout).toMatch(/^\/throws\/ cell: .*boom on purpose/m);
    } finally {
      site.done();
    }
  });
});
