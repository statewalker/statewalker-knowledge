// The demo status file: one per site, `<out>/_status/<site>.json`. The runner keeps it, and the
// site build reads it for the site's demos index, which lists every demo with a published build
// (a failing one marked: its last passing build is what its domain still serves).

export interface DemoStatusEntry {
  domain: string;
  title: string;
  description?: string;
  /** The last run's verdict: a failing demo keeps its last passing output, if any. */
  status: "passing" | "failing";
  /** Why the last run failed. */
  error?: string;
  /** The hash of the demo's declaration and of the files under its paths, at the last run. */
  inputs: string;
  /** The project commit of the last run, when known. */
  commit?: string;
  checkedAt: string;
  /** What `<out>/<domain>/` holds: the last passing run. */
  published?: { inputs: string; commit?: string; at: string };
}

export interface DemoStatusFile {
  site: string;
  updatedAt: string;
  demos: Record<string, DemoStatusEntry>;
}

/** A demo as the site's index shows it. */
export interface ListedDemo {
  name: string;
  title: string;
  description?: string;
  url: string;
  /** Its latest run failed: the domain still serves its last passing build. */
  failing?: boolean;
}

/** The status file's path under the runner's output folder. */
export const statusPath = (site: string) => `_status/${site}.json`;

/** Parses a status file's text; an unreadable one counts as no demo passing. */
export function parseDemoStatus(text: string | undefined): DemoStatusFile | undefined {
  if (text === undefined) return undefined;
  try {
    const json = JSON.parse(text) as DemoStatusFile;
    if (typeof json !== "object" || json === null || typeof json.demos !== "object")
      return undefined;
    return json;
  } catch {
    return undefined;
  }
}

/** The demos the index lists: those whose last run passed, in the status file's order. */
/**
 * The demos the site's index lists: every demo with a published build. A failing one stays listed,
 * marked `failing`, since its domain still serves its last passing build.
 */
export function listedDemos(status: DemoStatusFile | undefined): ListedDemo[] {
  return Object.entries(status?.demos ?? {})
    .filter(([, d]) => d.published)
    .map(([name, d]) => ({
      name,
      title: d.title,
      description: d.description,
      url: `https://${d.domain}/`,
      ...(d.status === "passing" ? {} : { failing: true }),
    }));
}
