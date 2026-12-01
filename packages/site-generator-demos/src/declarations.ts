// A site's demos as `site.config.ts` declares them (`defineSite({ demos: [...] })`), checked here:
// the config is the project's own code, so every field is validated before anything runs.

/**
 * One demo: an app built from the project and published on an origin of its own.
 * Paths are relative to the project root (the folder that holds `site/`), except where noted.
 */
export interface DemoDeclaration {
  /** Unique within the site (lowercase letters, digits, `.`, `_`, `-`). */
  name: string;
  /** Shown on the site's demos index. Default: the name. */
  title?: string;
  description?: string;
  /** The origin it is published at; the site's `sites.json` entry must list it under `demos`. */
  domain: string;
  /** The folder its commands run in. Default: the project root. */
  dir?: string;
  /** What its build depends on: a change below one of them rebuilds it. Default: `[dir]`. */
  paths?: string[];
  /** Shell command run first (`pnpm install --frozen-lockfile`). Default: none. */
  install?: string;
  /** Shell command that builds it. */
  build: string;
  /** The folder the build writes, relative to `dir`: what is published. */
  outputs: string;
  /** Shell command that tests the build: only a demo whose test passes is published. */
  test: string;
  /** Response headers for every path of the demo (written as its `_headers`). */
  headers?: Record<string, string>;
  /** Non-secret variables the commands get, on top of the clean environment. */
  env?: Record<string, string>;
}

const NAME = /^[a-z0-9][a-z0-9._-]*$/;
const DOMAIN = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const VARIABLE = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** Names that look like a credential: refused, since a declared variable is public config. */
const SECRET_NAME = /(TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|API_?KEY|PRIVATE_?KEY|AUTH)/i;
/** Variables the runner sets itself. */
const RESERVED = new Set(["PATH", "HOME", "TMPDIR", "CI", "LANG"]);

function fail(message: string): never {
  throw new Error(`demos: ${message}`);
}

function str(value: unknown, where: string, required: true): string;
function str(value: unknown, where: string, required?: false): string | undefined;
function str(value: unknown, where: string, required = false): string | undefined {
  if (value === undefined && !required) return undefined;
  if (typeof value !== "string" || !value) fail(`${where} must be a non-empty string`);
  return value;
}

/** A relative path that stays inside the project. */
function relPath(value: unknown, where: string): string | undefined {
  const path = str(value, where);
  if (path === undefined) return undefined;
  const clean = path.replace(/^\.\/+/, "").replace(/\/+$/, "") || ".";
  if (clean.startsWith("/") || clean.split("/").includes(".."))
    fail(`${where} must stay inside the project: ${path}`);
  return clean;
}

function stringMap(value: unknown, where: string): Record<string, string> | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "object" || value === null || Array.isArray(value))
    fail(`${where} must map names to strings`);
  for (const [k, v] of Object.entries(value))
    if (typeof v !== "string") fail(`${where}.${k} must be a string`);
  return value as Record<string, string>;
}

/** Checks a config's `demos` value (undefined: none), throwing on the first bad field. */
export function parseDemos(value: unknown): DemoDeclaration[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) fail("must be a list");
  const names = new Set<string>();
  const domains = new Set<string>();
  return value.map((raw, i): DemoDeclaration => {
    if (typeof raw !== "object" || raw === null) fail(`[${i}] must be an object`);
    const v = raw as Record<string, unknown>;
    const name = str(v.name, `[${i}].name`, true);
    if (!NAME.test(name)) fail(`[${i}].name must be lowercase letters, digits, ".", "_" or "-"`);
    if (names.has(name)) fail(`two demos are named ${name}`);
    names.add(name);
    const where = name;
    const domain = str(v.domain, `${where}.domain`, true);
    if (!DOMAIN.test(domain)) fail(`${where}.domain must be a lowercase host name: ${domain}`);
    if (domains.has(domain)) fail(`two demos are published at ${domain}`);
    domains.add(domain);
    const dir = relPath(v.dir, `${where}.dir`);
    let paths: string[] | undefined;
    if (v.paths !== undefined) {
      if (!Array.isArray(v.paths) || !v.paths.length) fail(`${where}.paths must be a list`);
      paths = v.paths.map((p, j) => relPath(p, `${where}.paths[${j}]`) as string);
    }
    const env = stringMap(v.env, `${where}.env`);
    for (const key of Object.keys(env ?? {})) {
      if (!VARIABLE.test(key)) fail(`${where}.env: bad variable name ${key}`);
      if (RESERVED.has(key)) fail(`${where}.env: ${key} is set by the runner`);
      if (SECRET_NAME.test(key))
        fail(`${where}.env: ${key} looks like a secret; demos get no secrets`);
    }
    const headers = stringMap(v.headers, `${where}.headers`);
    for (const [key, value] of Object.entries(headers ?? {})) {
      if (!/^[A-Za-z0-9-]+$/.test(key) || /[\r\n]/.test(value))
        fail(`${where}.headers: bad header ${key}`);
    }
    return {
      name,
      title: str(v.title, `${where}.title`),
      description: str(v.description, `${where}.description`),
      domain,
      dir,
      paths,
      install: str(v.install, `${where}.install`),
      build: str(v.build, `${where}.build`, true),
      outputs: relPath(v.outputs, `${where}.outputs`) ?? fail(`${where}.outputs is required`),
      test: str(v.test, `${where}.test`, true),
      headers,
      env,
    };
  });
}
