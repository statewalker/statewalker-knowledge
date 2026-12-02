// A registry of small fixture packages, served through a `fetch` stub: package metadata and
// gzipped tarballs built in memory (ustar + CompressionStream), so no fixture package is fetched
// from registry.npmjs.org. Every other request goes to the real `fetch`. Imports nothing from
// Node, so the Seam 1 suite can run in a tab.

const REGISTRY = "https://registry.npmjs.org";

/** `name -> version -> files` (paths relative to the package root, `package.json` included). */
export type FakePackages = Record<string, Record<string, Record<string, string>>>;

const enc = new TextEncoder();

function header(path: string, size: number): Uint8Array {
  const h = new Uint8Array(512);
  const put = (text: string, at: number) => h.set(enc.encode(text), at);
  put(path, 0);
  put("0000644\0", 100);
  put("0000000\0", 108);
  put("0000000\0", 116);
  put(`${size.toString(8).padStart(11, "0")}\0`, 124);
  put("00000000000\0", 136);
  put("        ", 148);
  put("0", 156);
  put("ustar\0", 257);
  put("00", 263);
  let sum = 0;
  for (const b of h) sum += b;
  put(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
  return h;
}

async function tgz(files: Record<string, string>): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  for (const [path, text] of Object.entries(files)) {
    const body = enc.encode(text);
    parts.push(header(`package/${path}`, body.length), body);
    parts.push(new Uint8Array((512 - (body.length % 512)) % 512));
  }
  parts.push(new Uint8Array(1024));
  const stream = new Blob(parts as BlobPart[]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** A `fetch` answering the registry's requests for `packages`, and passing the rest on. */
export function fakeRegistryFetch(
  packages: FakePackages,
  next: typeof fetch = fetch,
): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    for (const [name, versions] of Object.entries(packages)) {
      const base = `${REGISTRY}/${name.replace("/", "%2F")}`;
      if (url === base) {
        const latest = Object.keys(versions).at(-1);
        const meta = {
          name,
          "dist-tags": { latest },
          versions: Object.fromEntries(
            Object.entries(versions).map(([v, files]) => [
              v,
              {
                ...JSON.parse(files["package.json"] ?? "{}"),
                dist: { tarball: `${base}/-/${v}.tgz` },
              },
            ]),
          ),
        };
        return Response.json(meta);
      }
      for (const [v, files] of Object.entries(versions)) {
        if (url === `${base}/-/${v}.tgz`) return new Response((await tgz(files)) as BodyInit);
      }
      if (url.startsWith(`${base}`)) return new Response("not found", { status: 404 });
    }
    if (url.startsWith(`${REGISTRY}/@site-generator-fixture`))
      return new Response("not found", { status: 404 });
    return next(input, init);
  }) as typeof fetch;
}

/** One version of a fixture package: an ES module whose default and named exports name it. */
export function fixturePackage(name: string, version: string): Record<string, string> {
  return {
    "package.json": JSON.stringify({ name, version, type: "module", main: "index.js" }),
    "index.js": [
      `export default "default of ${name}@${version}";`,
      `export const named = "named of ${name}@${version}";`,
      ``,
    ].join("\n"),
  };
}
