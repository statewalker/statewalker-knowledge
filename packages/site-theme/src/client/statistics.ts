// The theme's statistics events: npm and GitHub clicks, demo launches, snippet copies and outbound
// links, recorded through the page's Umami script (`window.umami.track`). Elements an author marks
// with `data-umami-event` are left to Umami itself, so nothing is counted twice. Without a
// statistics script on the page (a preview build) nothing is installed.

/** One statistics event: its name and properties. */
export interface StatisticsEvent {
  name: string;
  data: Record<string, string>;
}

/** The event names the theme records. */
export const EVENTS = {
  npm: "npm-click",
  github: "github-click",
  demo: "demo-launch",
  snippet: "snippet-copy",
  outbound: "outbound-link",
} as const;

/**
 * The event a click on `target` records, or none. `origin` is the page's: links within the site
 * are no events. Marks: `data-demo="<name>"` on a demo's link or button, `data-snippet-copy` on a
 * snippet's copy button (its value names the file).
 */
export function eventOf(target: Element, origin: string): StatisticsEvent | undefined {
  if (target.closest("[data-umami-event]")) return undefined;
  const demo = target.closest<HTMLElement>("[data-demo]");
  if (demo) return { name: EVENTS.demo, data: { demo: demo.dataset.demo ?? "" } };
  const copy = target.closest<HTMLElement>("[data-snippet-copy]");
  if (copy) return { name: EVENTS.snippet, data: { file: copy.dataset.snippetCopy ?? "" } };
  const link = target.closest<HTMLAnchorElement>("a[href]");
  if (!link) return undefined;
  let url: URL;
  try {
    url = new URL(link.href, origin);
  } catch {
    return undefined;
  }
  if (!/^https?:$/.test(url.protocol) || url.origin === origin) return undefined;
  const host = url.hostname.replace(/^www\./, "");
  const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  if (host === "npmjs.com" && parts[0] === "package" && parts[1]) {
    // Scoped names take two segments: /package/@scope/name.
    const name = parts[1].startsWith("@") && parts[2] ? `${parts[1]}/${parts[2]}` : parts[1];
    return { name: EVENTS.npm, data: { package: name } };
  }
  if (host === "github.com" && parts[0] && parts[1]) {
    return { name: EVENTS.github, data: { repo: `${parts[0]}/${parts[1]}` } };
  }
  return { name: EVENTS.outbound, data: { url: url.href } };
}

type Umami = { track(name: string, data?: Record<string, string>): unknown };

/** Sends an event once Umami's script (loaded with `defer`) has defined `window.umami`. */
function send(event: StatisticsEvent, attempts = 25) {
  const umami = (window as unknown as { umami?: Umami }).umami;
  if (umami) {
    umami.track(event.name, event.data);
    return;
  }
  if (attempts > 0) setTimeout(() => send(event, attempts - 1), 200);
}

/** Records the theme's events while the page has a statistics script (`data-website-id`). */
export function installStatistics(doc: Document = document): void {
  if (!doc.querySelector("script[data-website-id]")) return;
  const origin = doc.location.origin;
  // Captured, so a handler that stops the click (or navigates) does not hide it.
  doc.addEventListener(
    "click",
    (e) => {
      if (!(e.target instanceof Element)) return;
      const event = eventOf(e.target, origin);
      if (event) send(event);
    },
    true,
  );
}
