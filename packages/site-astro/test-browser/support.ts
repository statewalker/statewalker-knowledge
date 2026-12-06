import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { type Browser, chromium, type Page } from "playwright";

const cli = new URL("../dist/cli.mjs", import.meta.url).pathname;
// Astro's dev server skips its middleware under VITEST: the CLI runs in a plain child process.
const env = () => ({ ...process.env, VITEST: undefined, VITEST_WORKER_ID: undefined });

export const freePort = () =>
  new Promise<number>((done) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      server.close(() => done(port));
    });
  });

export function buildCli(siteDir: string) {
  const r = spawnSync(process.execPath, [cli, "build", siteDir], { env: env(), encoding: "utf8" });
  if (r.status !== 0) throw new Error(`sw-site build failed:\n${r.stdout}\n${r.stderr}`);
}

/** `sw-site <dev|preview> <site>` on a free port, ready to answer. */
export async function serve(command: "dev" | "preview", siteDir: string) {
  const port = await freePort();
  const child: ChildProcess = spawn(
    process.execPath,
    [cli, command, siteDir, "--port", String(port), "--host", "127.0.0.1"],
    { env: env(), stdio: "ignore" },
  );
  const origin = `http://127.0.0.1:${port}`;
  for (const end = Date.now() + 60_000; Date.now() < end; ) {
    if (
      await fetch(origin).then(
        () => true,
        () => false,
      )
    )
      break;
    await new Promise((r) => setTimeout(r, 200));
  }
  return { origin, stop: () => child.kill() };
}

export interface Visit {
  page: Page;
  errors: string[];
  outside: string[];
}

/** Opens a page, recording console errors, page errors and requests that leave the site. */
export async function visit(browser: Browser, origin: string, path: string): Promise<Visit> {
  const page = await browser.newPage();
  const errors: string[] = [];
  const outside: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.stack ?? e.message));
  page.on("request", (r) => {
    const url = r.url();
    if (!url.startsWith(origin) && !/^(data|blob):/.test(url)) outside.push(url);
  });
  await page.goto(origin + path);
  return { page, errors, outside };
}

export const launch = () => chromium.launch();
