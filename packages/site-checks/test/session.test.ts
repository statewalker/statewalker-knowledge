// What openSiteSession() tells a user whose Chromium does not start: the install command that
// gets the build this package's Playwright drives, not the latest Playwright's.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import pkg from "../package.json" with { type: "json" };

vi.mock("playwright", () => ({
  chromium: {
    launch: () => Promise.reject(new Error("Executable doesn't exist at /x/chrome\nmore")),
  },
}));

const { openSiteSession } = await import("../src/runtime/session.ts");

describe("openSiteSession() when Chromium does not start", () => {
  it("names the pinned install command", async () => {
    const dir = mkdtempSync(join(tmpdir(), "site-checks-session-"));
    const error = await openSiteSession({ dir }).then(
      () => undefined,
      (e: Error) => e,
    );
    expect(error?.message).toBe(
      "Chromium did not start (Executable doesn't exist at /x/chrome). Install it with " +
        "`site-checks install-browser`, or " +
        `\`pnpm dlx @statewalker/site-checks@${pkg.version} install-browser\`.`,
    );
  });
});
