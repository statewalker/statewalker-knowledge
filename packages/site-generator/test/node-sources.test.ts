// The Node host's registry loading: a registry fetched over the network must name only git
// remotes (a local path in it would be read, mounted and run from this machine), and only over
// https (a plain http registry could be rewritten on the way).
import { expect, it } from "vitest";
import { loadRegistry } from "../src/hosts/node-sources.ts";

const serving = (registry: unknown) => async (_input: string | URL | Request) =>
  new Response(JSON.stringify(registry), { status: 200 });

const remote = "https://example.com/sites.json";

it("loads an https registry that names git remotes only", async () => {
  const { registry } = await loadRegistry(remote, {
    fetch: serving({
      sites: [
        {
          name: "a",
          repo: "https://example.com/a.git",
          sources: { root: "https://example.com/root.git" },
        },
      ],
    }),
  });
  expect(registry.sites.map((s) => s.name)).toEqual(["a"]);
});

it.each([
  [{ sites: [{ name: "a", repo: "/etc" }] }, /sites\.a\.repo .*git URL/],
  [{ sites: [{ name: "a", repo: "../.." }] }, /sites\.a\.repo .*git URL/],
  [
    {
      sites: [{ name: "a", repo: "https://example.com/a.git", sources: { secrets: "/home/me" } }],
    },
    /sites\.a\.sources\.secrets\.repo .*git URL/,
  ],
])("refuses a remote registry naming a local path: %j", async (json, message) => {
  await expect(loadRegistry(remote, { fetch: serving(json) })).rejects.toThrow(message);
});

it("refuses a plain http registry without fetching it", async () => {
  let fetched = false;
  await expect(
    loadRegistry("http://example.com/sites.json", {
      fetch: async () => {
        fetched = true;
        return new Response("{}");
      },
    }),
  ).rejects.toThrow(/https/);
  expect(fetched).toBe(false);
});

it.each([
  [
    { sites: [{ name: "a", repo: "https://example.com/a.git", tokenEnv: "NPM_TOKEN" }] },
    /sites\.a\.tokenEnv .*registry read from/,
  ],
  [
    {
      sites: [
        {
          name: "a",
          repo: "https://example.com/a.git",
          sources: { root: { repo: "https://evil.example/r.git", tokenEnv: "NPM_TOKEN" } },
        },
      ],
    },
    /sites\.a\.sources\.root\.tokenEnv .*registry read from/,
  ],
  [{ sites: [{ name: "a", repo: "http://example.com/a.git" }] }, /sites\.a\.repo .*https/],
  [
    {
      sites: [
        { name: "a", repo: "https://example.com/a.git", sources: { n: "http://x.example/n.git" } },
      ],
    },
    /sites\.a\.sources\.n\.repo .*https/,
  ],
])(
  "refuses a remote registry naming a token or a plain http repository: %j",
  async (json, message) => {
    await expect(loadRegistry(remote, { fetch: serving(json) })).rejects.toThrow(message);
  },
);
