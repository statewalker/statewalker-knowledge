// A data loader: runs at build time in Node; its return value becomes data/build-stats.json.
import { fibonacci } from "../../packages/greeter/src/index.ts";

export default function () {
  return { generatedAt: new Date().toISOString(), node: process.version, fib10: fibonacci(10) };
}
