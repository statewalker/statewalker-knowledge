import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkSite } from "../src/check/index.ts";
import { copyFixture, fixtures } from "../test/support.ts";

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
      // Each page in a browser of its own: the isolated pages find no storage the other left.
      expect(report.pages).toEqual(expect.arrayContaining(["/isolated-a/", "/isolated-b/"]));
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
      // A cell held for its Run button: the check presses it, so its error is found too.
      page("held", '```js cell echo run\nthrow new Error("held boom on purpose");\n```');
      page("logs", '```js cell\nconsole.error("logged on purpose");\n```');
      page("outside", '```js cell\nfetch("https://example.com/beacon").catch(() => {});\n```');
      // The policy allows the host, so the request is made: the check refuses it all the same.
      const config = join(site.dir, "site.json");
      writeFileSync(
        config,
        JSON.stringify({
          ...JSON.parse(readFileSync(config, "utf8")),
          csp: { "connect-src": ["https://example.com"] },
          // The host answers _redirects before files: this page is never served
          // (statewalker/statewalker-knowledge#95).
          redirects: { "/shadowed/*": "/live/" },
        }),
      );
      page("shadowed", "A page a redirect covers.");
      page("links", "A [page that is gone](/gone/) and a [missing anchor](/live/#nowhere).");
      // An image without a text alternative (axe's image-alt), and a block wider than a phone
      // (statewalker/statewalker-root#600).
      page("unlabelled", '<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">');
      page("wide", '<div class="wide-on-purpose" style="width: 900px">wide</div>');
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
          "/shadowed/ redirected",
          "/throws/ cell",
          "/held/ cell",
          "/unlabelled/ a11y",
          "/wide/ phone-width",
        ].sort(),
      );
      const message = (kind: string) =>
        report.problems.find((p: { kind: string }) => p.kind === kind).message;
      const cellAt = (page: string) =>
        report.problems.find(
          (p: { page: string; kind: string }) => p.kind === "cell" && p.page === page,
        ).message;
      expect(cellAt("/throws/")).toMatch(/throws\.md:\d+.*boom on purpose/);
      expect(cellAt("/held/")).toMatch(/held\.md:\d+.*held boom on purpose/);
      expect(message("console")).toContain("logged on purpose");
      expect(message("outside-request")).toContain("https://example.com/beacon");
      expect(message("broken-link")).toContain("/gone/");
      expect(message("missing-anchor")).toContain("/live/#nowhere");
      expect(message("check-hook")).toContain("counted 6, not 3");
      expect(message("a11y")).toMatch(/^image-alt \(critical\): .*img/);
      expect(message("phone-width")).toMatch(
        /^\d+px wide on a 360px screen: div\.wide-on-purpose$/,
      );
      expect(message("redirected")).toBe("never served: _redirects sends it to /live/ (301)");
      // One line per problem on stdout: page, reason, message.
      expect(r.stdout).toMatch(/^\/throws\/ cell: .*boom on purpose/m);
    } finally {
      site.done();
    }
  });
});

describe("sw-site check under the site standard", () => {
  /** The `checked` fixture with statistics, a privacy page, redirects and a URL. */
  function standardSite() {
    const site = copyFixture("checked");
    const file = join(site.dir, "site.json");
    const config = JSON.parse(readFileSync(file, "utf8"));
    writeFileSync(
      file,
      JSON.stringify({
        ...config,
        url: "https://checked.example.com",
        analytics: { websiteId: "fixture" },
        privacy: "https://statewalker.com/privacy/",
        redirects: { "/old/": "/live/" },
        // Modules the page's own code builds (blob: URLs) may run.
        csp: { "script-src": ["blob:"] },
      }),
    );
    // Observable Inputs: htl sets their event handlers as properties, which the policy allows.
    // And a page whose errors the site's check module expects.
    for (const page of ["inputs.md", "expected.md"])
      copyFileSync(join(fixtures, "checked", "standard", page), join(site.dir, "content", page));
    // A file the site serves as it is (a project's page shown in a frame): not one of the site's
    // pages, so it needs no privacy link.
    mkdirSync(join(site.dir, "public", "served"), { recursive: true });
    writeFileSync(
      join(site.dir, "public", "served", "frame.html"),
      "<!doctype html><title>Served</title><p>a project's own page</p>\n",
    );
    return site;
  }

  it("passes a site whose cells, search and statistics run under its CSP", async () => {
    const site = standardSite();
    try {
      for (const preview of [false, true]) {
        const report = await checkSite({ siteDir: site.dir, preview });
        expect(report.problems, preview ? "preview" : "published").toEqual([]);
      }
    } finally {
      site.done();
    }
  });

  it("reports what the CSP refuses, and pages without the privacy link", async () => {
    const site = standardSite();
    try {
      writeFileSync(
        join(site.dir, "content", "evals.md"),
        '# evals\n\n```js cell\nconst f = new Function("return 1");\ndisplay(f());\n```\n',
      );
      // A design whose footer leaves the privacy link out.
      mkdirSync(join(site.dir, "design"));
      writeFileSync(join(site.dir, "design", "Footer.astro"), "<footer>no privacy here</footer>\n");
      writeFileSync(
        join(site.dir, "design", "index.ts"),
        `export default {
  name: "fixture-design-footer",
  hooks: {
    "config:setup"({ updateConfig }) {
      updateConfig({ components: { Footer: new URL("./Footer.astro", import.meta.url).pathname } });
    },
  },
};
`,
      );
      const report = await checkSite({ siteDir: site.dir });
      const found = report.problems.map((p) => `${p.page} ${p.kind}`);
      expect(found).toContain("/evals/ csp");
      expect(report.problems.find((p) => p.kind === "csp")?.message).toMatch(/script-src.*eval/);
      expect(found).toEqual(expect.arrayContaining(["/ privacy", "/live/ privacy"]));
      expect(found).not.toContain("/served/frame.html privacy");
      // Nothing else: the policy refuses only what it should.
      expect(found.filter((f) => !/ privacy$/.test(f) && f !== "/evals/ csp")).toEqual([
        "/evals/ cell",
      ]);
    } finally {
      site.done();
    }
  });
});
