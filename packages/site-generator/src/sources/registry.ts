// The site registry (`sites.json`): which sites are built, from which repository, and where they
// are published. Plain JSON read from a URI by the host; parsed and checked here.
//
// {
//   "defaults": {
//     "statistics": { "src": "https://stats.statewalker.com/script.js" },
//     "privacy": "https://statewalker.com/privacy/"   // the page every footer links
//   },
//   "sites": [
//     {
//       "name": "httpeers",
//       "repo": "https://github.com/statewalker/httpeers.git",   // or a local path
//       "ref": "main",                 // default: the remote's default branch
//       "path": ".",                   // the folder that holds site/, default: the repository root
//       "domain": "httpeers.com",
//       "demos": ["demo.httpeers.com"],
//       "sources": { "root": "https://github.com/statewalker/statewalker-root.git" },
//       "statistics": "<umami website id>",
//       "tokenEnv": "SITES_HTTPEERS_TOKEN" // a private remote: the variable holding its token
//     }
//   ]
// }

/** A repository read as a source: a git URL or a local path, a ref and a folder in it. */
export interface SourceSpec {
  /** An `https://` (or `http://`) git URL, or a local path (relative to the registry's folder). */
  repo: string;
  /** A branch or tag name, or a full ref. Default: the remote's default branch. Git only. */
  ref?: string;
  /** The folder of the repository the site reads (`/`-separated). Default: the root. */
  path?: string;
  /**
   * The name of the host's secret (an environment variable in the Node CLI) holding a token for
   * a private remote. Only the git fetcher sees the token.
   */
  tokenEnv?: string;
}

export interface SiteEntry extends SourceSpec {
  /** The site's name: unique, also the folder of its output (`<out>/<name>/`). */
  name: string;
  /** The domain it is published at. */
  domain?: string;
  /** The domains of its demos. */
  demos?: string[];
  /** Extra repositories mounted read-only under `sources/<name>/`. */
  sources?: Record<string, SourceSpec>;
  /** The site's Umami website id: with `defaults.statistics.src`, the site's statistics. */
  statistics?: string;
}

export interface SiteRegistry {
  defaults: {
    /** The statistics script every site with a `statistics` id loads. */
    statistics?: { src: string };
    /** The privacy page every site's footer links (the hub's). */
    privacy?: string;
  };
  sites: SiteEntry[];
}

/** Whether `repo` names a remote read over git's smart HTTP (anything else is a local path). */
export function isGitUrl(repo: string): boolean {
  return /^https?:\/\//.test(repo);
}

const NAME = /^[a-z0-9][a-z0-9._-]*$/;

function fail(message: string): never {
  throw new Error(`sites.json: ${message}`);
}

function optionalString(value: unknown, where: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !value) fail(`${where} must be a non-empty string`);
  return value;
}

function sourceSpec(value: unknown, where: string): SourceSpec {
  if (typeof value === "string") value = { repo: value };
  if (typeof value !== "object" || value === null || Array.isArray(value))
    fail(`${where} must be a repository (a string) or an object with "repo"`);
  const v = value as Record<string, unknown>;
  const repo = optionalString(v.repo, `${where}.repo`) ?? fail(`${where}.repo is required`);
  if (isGitUrl(repo)) {
    let url: URL;
    try {
      url = new URL(repo);
    } catch {
      fail(`${where}.repo is not a valid URL`);
    }
    // A password alone (`https://:token@host/`) is a credential too.
    if (url.username || url.password)
      fail(`${where}.repo must not carry credentials: name the token's variable in "tokenEnv"`);
  }
  const path = optionalString(v.path, `${where}.path`);
  if (path?.split("/").includes(".."))
    fail(`${where}.path must stay inside the repository: ${path}`);
  const ref = optionalString(v.ref, `${where}.ref`);
  if (ref !== undefined && !isGitUrl(repo)) fail(`${where}.ref applies to a git URL only`);
  return { repo, ref, path, tokenEnv: optionalString(v.tokenEnv, `${where}.tokenEnv`) };
}

/** Parses `sites.json`, throwing on the first thing that is not as documented above. */
export function parseSiteRegistry(text: string): SiteRegistry {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    fail(`not JSON: ${(error as Error).message}`);
  }
  if (
    typeof json !== "object" ||
    json === null ||
    !Array.isArray((json as { sites?: unknown }).sites)
  )
    fail(`"sites" must be an array`);
  const raw = json as { defaults?: Record<string, unknown>; sites: unknown[] };
  const defaults: SiteRegistry["defaults"] = {};
  const statistics = raw.defaults?.statistics as { src?: unknown } | undefined;
  if (statistics !== undefined) {
    const src = optionalString(statistics?.src, "defaults.statistics.src");
    if (!src || !isGitUrl(src)) fail("defaults.statistics.src must be an http(s) URL");
    defaults.statistics = { src };
  }
  if (raw.defaults?.privacy !== undefined) {
    const privacy = optionalString(raw.defaults.privacy, "defaults.privacy");
    if (!privacy || !isGitUrl(privacy)) fail("defaults.privacy must be an http(s) URL");
    defaults.privacy = privacy;
  }
  const names = new Set<string>();
  const sites = raw.sites.map((value, i): SiteEntry => {
    const where = `sites[${i}]`;
    const v = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
    const name = optionalString(v.name, `${where}.name`) ?? fail(`${where}.name is required`);
    if (!NAME.test(name)) fail(`${where}.name must be lowercase letters, digits, ".", "_" or "-"`);
    if (names.has(name)) fail(`two sites are named ${name}`);
    names.add(name);
    const sources: Record<string, SourceSpec> = {};
    if (v.sources !== undefined) {
      if (typeof v.sources !== "object" || v.sources === null || Array.isArray(v.sources))
        fail(`${where}.sources must map names to repositories`);
      for (const [source, spec] of Object.entries(v.sources)) {
        if (!NAME.test(source)) fail(`${where}.sources: bad name ${source}`);
        sources[source] = sourceSpec(spec, `${where}.sources.${source}`);
      }
    }
    const demos = v.demos;
    if (demos !== undefined && !(Array.isArray(demos) && demos.every((d) => typeof d === "string")))
      fail(`${where}.demos must be a list of domains`);
    return {
      ...sourceSpec(v, `sites.${name}`),
      name,
      domain: optionalString(v.domain, `${where}.domain`),
      demos: demos as string[] | undefined,
      sources,
      statistics: optionalString(v.statistics, `${where}.statistics`),
    };
  });
  return { defaults, sites };
}
