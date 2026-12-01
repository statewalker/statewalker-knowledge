// The static server the runtime checks drive: what it answers for a request, and the headers its
// `_headers` gives a path (the httpeers host's rules).
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { serveSite } from "../src/runtime/serve.ts";

function site(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "site-checks-serve-"));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
}

describe("serveSite()", () => {
  it("answers 400 to a path with a malformed escape and keeps serving", async () => {
    const served = await serveSite(site({ "index.html": "<p>hi</p>" }));
    try {
      expect((await fetch(`${served.origin}/a%E0.png`)).status).toBe(400);
      expect((await fetch(`${served.origin}/`)).status).toBe(200);
    } finally {
      await served.close();
    }
  });

  it("answers 500 when a `_headers` value cannot be sent, and keeps serving", async () => {
    const served = await serveSite(
      site({
        "index.html": "<p>hi</p>",
        "bad.html": "<p>bad</p>",
        _headers: "/bad.html\n  X-Bad: ☃\n",
      }),
    );
    try {
      expect((await fetch(`${served.origin}/bad.html`)).status).toBe(500);
      expect((await fetch(`${served.origin}/`)).status).toBe(200);
    } finally {
      await served.close();
    }
  });
});
