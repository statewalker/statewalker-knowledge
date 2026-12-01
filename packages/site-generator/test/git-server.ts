// Test-only: a smart-HTTP git server for the sources tests. Native `git http-backend` serves the
// bare repositories under a folder behind a loopback HTTP server; every request is logged (method,
// path, body as latin1, Authorization) so a test can see what a fetch asked for, and repositories named in
// `tokens` answer 401 unless the request carries that token (HTTP Basic password).
import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { gunzipSync } from "node:zlib";

/** A clean environment for native git: no user config, a fixed identity. */
export function gitEnv(home: string): Record<string, string> {
  return {
    PATH: process.env.PATH ?? "/usr/bin:/bin",
    HOME: home,
    LANG: "C",
    LC_ALL: "C",
    GIT_AUTHOR_NAME: "A U Thor",
    GIT_AUTHOR_EMAIL: "author@example.com",
    GIT_COMMITTER_NAME: "C O Mitter",
    GIT_COMMITTER_EMAIL: "committer@example.com",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_TERMINAL_PROMPT: "0",
    GIT_CONFIG_COUNT: "2",
    GIT_CONFIG_KEY_0: "maintenance.auto",
    GIT_CONFIG_VALUE_0: "false",
    GIT_CONFIG_KEY_1: "gc.auto",
    GIT_CONFIG_VALUE_1: "0",
    ...(process.env.GIT_EXEC_PATH ? { GIT_EXEC_PATH: process.env.GIT_EXEC_PATH } : {}),
  };
}

export const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", args, { cwd, env: gitEnv(cwd), stdio: ["ignore", "pipe", "pipe"] })
    .toString()
    .trim();

export interface LoggedRequest {
  method: string;
  path: string;
  body: string;
  /** The request's Authorization header, if any. */
  authorization?: string;
}

export interface GitServer {
  baseUrl: string;
  requests: LoggedRequest[];
  close(): Promise<void>;
}

export async function serveGit(
  root: string,
  opts: { tokens?: Record<string, string> } = {},
): Promise<GitServer> {
  const requests: LoggedRequest[] = [];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = Buffer.concat(chunks);
    const plain = req.headers["content-encoding"] === "gzip" ? gunzipSync(body) : body;
    requests.push({
      method: req.method ?? "GET",
      path: url.pathname,
      body: plain.toString("latin1"),
      authorization: req.headers.authorization,
    });
    const repo = url.pathname.split("/")[1] ?? "";
    const token = opts.tokens?.[repo];
    if (token !== undefined) {
      const auth = req.headers.authorization ?? "";
      const password = auth.startsWith("Basic ")
        ? Buffer.from(auth.slice(6), "base64").toString().split(":").slice(1).join(":")
        : undefined;
      if (password !== token) {
        res.writeHead(401, { "WWW-Authenticate": 'Basic realm="git"' });
        res.end();
        return;
      }
    }
    const env: Record<string, string> = {
      ...gitEnv(root),
      GIT_PROJECT_ROOT: root,
      GIT_HTTP_EXPORT_ALL: "1",
      REQUEST_METHOD: req.method ?? "GET",
      PATH_INFO: decodeURIComponent(url.pathname),
      QUERY_STRING: url.search.replace(/^\?/, ""),
      CONTENT_TYPE: req.headers["content-type"] ?? "",
      CONTENT_LENGTH: String(body.length),
      REMOTE_ADDR: "127.0.0.1",
    };
    const protocol = req.headers["git-protocol"];
    if (typeof protocol === "string") env.GIT_PROTOCOL = protocol;
    const encoding = req.headers["content-encoding"];
    if (typeof encoding === "string") env.HTTP_CONTENT_ENCODING = encoding;
    const child = spawn("git", ["http-backend"], { env });
    child.stderr.resume();
    child.stdin.on("error", () => {});
    child.stdin.end(body);
    const out: Buffer[] = [];
    for await (const c of child.stdout) out.push(c as Buffer);
    const all = Buffer.concat(out);
    const end = all.indexOf("\r\n\r\n");
    let status = 200;
    const headers: Record<string, string> = {};
    for (const line of all.subarray(0, end).toString("latin1").split("\r\n")) {
      const colon = line.indexOf(":");
      if (colon <= 0) continue;
      const name = line.slice(0, colon).trim();
      const value = line.slice(colon + 1).trim();
      if (name.toLowerCase() === "status") status = Number.parseInt(value, 10);
      else headers[name] = value;
    }
    res.writeHead(status, headers);
    res.end(all.subarray(end + 4));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    requests,
    close: () =>
      new Promise<void>((done) => {
        server.closeAllConnections();
        server.close(() => done());
      }),
  };
}
