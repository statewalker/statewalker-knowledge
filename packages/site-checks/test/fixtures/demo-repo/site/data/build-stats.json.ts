// A data loader: runs at build time, in Node or in a browser tab, with the site's FilesApi and
// fetch only. Its return value becomes data/build-stats.json.
import { fibonacci } from "../../packages/greeter/src/index.ts";

export default function () {
  const runtime = typeof navigator !== "undefined" ? navigator.userAgent : "unknown";
  return { generatedAt: new Date().toISOString(), runtime, fib10: fibonacci(10) };
}
