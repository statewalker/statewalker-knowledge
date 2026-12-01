// The fixtures' statistics hosts, stubbed: their script request gets an empty script, so nothing
// leaves the machine. Requests to them are the statistics' own, not off-origin fetches.
import type { Page } from "playwright";

const HOSTS = new Set(["stats.example.com", "stats.httpeers.net"]);

export const isStatistics = (url: string) => URL.canParse(url) && HOSTS.has(new URL(url).hostname);

export async function stubStatistics(page: Page): Promise<void> {
  await page.route(
    (url) => HOSTS.has(url.hostname),
    (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: "" }),
  );
}
