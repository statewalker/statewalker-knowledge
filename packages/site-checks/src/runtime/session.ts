// A Chromium session over a served site: pages opened with everything the checks watch recorded
// (page and console errors, off-origin requests, CSP violations, statistics requests).
import type { Browser, BrowserContext, Page } from "playwright";
import { chromium } from "playwright";
import pkg from "../../package.json" with { type: "json" };
import { type ServedSite, serveSite } from "./serve.ts";

/** Statistics hosts allowed off-origin (stubbed: nothing reaches them, see {@link FAKE_UMAMI}). */
export const DEFAULT_STATISTICS_HOSTS = ["stats.statewalker.com", "stats.httpeers.net"];

/** What the page sent the statistics host: a visit (no `name`) or a named event. */
export interface StatisticsHit {
  name?: string;
  data?: Record<string, string>;
  website?: string;
  url?: string;
}

/**
 * The stand-in for Umami's tracker that a statistics host's script request gets: Umami's public
 * interface (`window.umami.track(name, data)`, `data-umami-event` and `data-umami-event-*`
 * attributes on clicked elements, a visit on load) sending Umami's `/api/send` body to the script's
 * origin. Unlike Umami it ignores `data-domains`, so a site served from a test origin is counted.
 */
export const FAKE_UMAMI = `(() => {
  const script = document.currentScript;
  const host = new URL(script.src).origin;
  const website = script.getAttribute("data-website-id");
  const send = (payload) =>
    fetch(host + "/api/send", {
      method: "POST",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "event",
        payload: { website, hostname: location.hostname, url: location.pathname, ...payload },
      }),
    }).catch(() => {});
  window.umami = { track: (name, data) => send(typeof name === "string" ? { name, data } : {}) };
  document.addEventListener("click", (e) => {
    const el = e.target instanceof Element ? e.target.closest("[data-umami-event]") : null;
    if (!el) return;
    const data = {};
    for (const a of el.attributes) {
      const m = a.name.match(/^data-umami-event-(.+)$/);
      if (m) data[m[1]] = a.value;
    }
    window.umami.track(el.getAttribute("data-umami-event"), data);
  }, true);
  send({});
})();
`;

export interface OpenedPage {
  page: Page;
  path: string;
  status: number;
  errors: string[];
  offOrigin: string[];
  statistics: string[];
  /** What the page sent the (stubbed) statistics host, in order. */
  events: StatisticsHit[];
  /** Whether a URL is on a statistics host. */
  isStatistics(url: string): boolean;
  /** CSP violations: `<directive> blocked <uri>`. */
  violations(): Promise<string[]>;
  close(): Promise<void>;
}

export interface SiteSession {
  origin: string;
  browser: Browser;
  /** Opens `/<slug>/`, waits for the network to settle and the cells to run. */
  open(
    slug: string,
    opts?: { colorScheme?: "light" | "dark"; viewport?: { width: number; height: number } },
  ): Promise<OpenedPage>;
  close(): Promise<void>;
}

export interface SessionOptions {
  /** The built site's folder. */
  dir: string;
  statisticsHosts?: string[];
  /** Milliseconds to wait after the network settles, for cells to run. Default 500. */
  settle?: number;
  browser?: Browser;
}

const CSP_LISTENER = `
  window.__siteChecksViolations = [];
  document.addEventListener("securitypolicyviolation", (e) => {
    window.__siteChecksViolations.push(e.effectiveDirective + " blocked " + (e.blockedURI || "inline"));
  });
`;

const pathOf = (slug: string) => `/${slug}${slug ? "/" : ""}`;

export async function openSiteSession(opts: SessionOptions): Promise<SiteSession> {
  const served: ServedSite = await serveSite(opts.dir);
  const { origin } = served;
  const statsHosts = new Set(opts.statisticsHosts ?? DEFAULT_STATISTICS_HOSTS);
  const settle = opts.settle ?? 500;
  let browser: Browser;
  try {
    browser = opts.browser ?? (await chromium.launch());
  } catch (e) {
    await served.close();
    throw new Error(
      `Chromium did not start (${(e as Error).message.split("\n")[0]}). ` +
        "Install it with `site-checks install-browser`, or " +
        `\`pnpm dlx @statewalker/site-checks@${pkg.version} install-browser\`.`,
    );
  }
  const contexts = new Set<BrowserContext>();
  const isStats = (url: string) => {
    try {
      return statsHosts.has(new URL(url).hostname);
    } catch {
      return false;
    }
  };

  async function open(
    slug: string,
    o: { colorScheme?: "light" | "dark"; viewport?: { width: number; height: number } } = {},
  ): Promise<OpenedPage> {
    const context = await browser.newContext({
      viewport: o.viewport ?? { width: 1280, height: 900 },
      colorScheme: o.colorScheme ?? "light",
    });
    contexts.add(context);
    const errors: string[] = [];
    const offOrigin: string[] = [];
    const statistics: string[] = [];
    const events: StatisticsHit[] = [];
    // Nothing leaves the machine: a statistics host's script request gets the fake tracker, its
    // events are recorded and answered, the rest is aborted.
    await context.route(
      (url) => url.origin !== origin,
      (route) => {
        const request = route.request();
        const url = request.url();
        if (isStats(url)) {
          statistics.push(url);
          if (request.method() === "POST") {
            try {
              const body = JSON.parse(request.postData() ?? "{}") as { payload?: StatisticsHit };
              const { name, data, website, url: page } = body.payload ?? {};
              events.push({ name: name ?? undefined, data, website, url: page });
            } catch {
              events.push({});
            }
            return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
          }
          return route.fulfill({ status: 200, contentType: "text/javascript", body: FAKE_UMAMI });
        }
        return route.abort();
      },
    );
    await context.addInitScript(CSP_LISTENER);
    const page = await context.newPage();
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    page.on("console", (m) => {
      if (m.type() !== "error") return;
      const loc = m.location()?.url ?? "";
      // Blocked off-origin requests are reported by their own check.
      if (loc && !loc.startsWith(origin)) return;
      if (/ERR_FAILED|ERR_BLOCKED/.test(m.text()) || isStats(m.text())) return;
      errors.push(`console: ${m.text()}`);
    });
    page.on("request", (r) => {
      const u = r.url();
      if (!u.startsWith(origin) && !u.startsWith("data:") && !u.startsWith("blob:") && !isStats(u))
        offOrigin.push(u);
    });
    const path = pathOf(slug);
    const response = await page.goto(origin + path, { waitUntil: "networkidle" });
    await page.waitForTimeout(settle);
    return {
      page,
      path,
      status: response?.status() ?? 0,
      errors,
      offOrigin,
      statistics,
      events,
      isStatistics: isStats,
      violations: () =>
        page.evaluate(
          () => (window as unknown as { __siteChecksViolations: string[] }).__siteChecksViolations,
        ),
      close: async () => {
        contexts.delete(context);
        await context.close();
      },
    };
  }

  return {
    origin,
    browser,
    open,
    async close() {
      for (const c of contexts) await c.close().catch(() => {});
      if (!opts.browser) await browser.close();
      await served.close();
    },
  };
}
