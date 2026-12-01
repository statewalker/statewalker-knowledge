// The part of vitest the Seam 1 suite uses, for running it inside a Chromium tab: `describe`,
// `it`, `beforeAll` and `afterAll` collect the suite, `expect` is vitest's own (it bundles for the
// browser). The bundle (bundle.ts) maps `vitest` here for the suite's files only.
export { expect } from "vitest";

type Fn = () => unknown | Promise<unknown>;
interface Suite {
  name: string;
  file: string;
  beforeAll: Fn[];
  afterAll: Fn[];
  items: (Suite | Test)[];
}
interface Test {
  name: string;
  fn: Fn;
}
export interface TestResult {
  file: string;
  name: string;
  error?: string;
}

const files: Suite[] = [];
let current: Suite | undefined;

/** Starts collecting the tests of one suite file (bundle.ts imports a mark before each file). */
export function enterFile(file: string) {
  current = { name: "", file, beforeAll: [], afterAll: [], items: [] };
  files.push(current);
}

function scope(): Suite {
  if (!current) throw new Error("a test outside a suite file");
  return current;
}

export function describe(name: string, body: () => void) {
  const parent = scope();
  const suite: Suite = { name, file: parent.file, beforeAll: [], afterAll: [], items: [] };
  parent.items.push(suite);
  current = suite;
  try {
    body();
  } finally {
    current = parent;
  }
}

export function it(name: string, fn: Fn, _timeout?: number) {
  scope().items.push({ name, fn });
}
export const test = it;
export const beforeAll = (fn: Fn, _timeout?: number) => scope().beforeAll.push(fn);
export const afterAll = (fn: Fn, _timeout?: number) => scope().afterAll.push(fn);

const message = (e: unknown) => (e instanceof Error ? `${e.message}\n${e.stack ?? ""}` : String(e));

async function run(suite: Suite, path: string[], results: TestResult[]) {
  const names = suite.name ? [...path, suite.name] : path;
  let setupError: string | undefined;
  for (const fn of suite.beforeAll) {
    try {
      await fn();
    } catch (e) {
      setupError = `beforeAll: ${message(e)}`;
      break;
    }
  }
  for (const item of suite.items) {
    if ("items" in item) {
      if (setupError)
        results.push({
          file: suite.file,
          name: [...names, item.name].join(" > "),
          error: setupError,
        });
      else await run(item, names, results);
      continue;
    }
    const name = [...names, item.name].join(" > ");
    if (setupError) {
      results.push({ file: suite.file, name, error: setupError });
      continue;
    }
    try {
      await item.fn();
      results.push({ file: suite.file, name });
    } catch (e) {
      results.push({ file: suite.file, name, error: message(e) });
    }
  }
  for (const fn of suite.afterAll) await fn();
}

/** The collected tests' names, without running them. */
export function listCollected(): TestResult[] {
  const names: TestResult[] = [];
  const walk = (suite: Suite, path: string[]) => {
    const here = suite.name ? [...path, suite.name] : path;
    for (const item of suite.items) {
      if ("items" in item) walk(item, here);
      else names.push({ file: suite.file, name: [...here, item.name].join(" > ") });
    }
  };
  for (const file of files) walk(file, []);
  return names;
}

/** Runs every collected test, file by file, in order. */
export async function runCollected(): Promise<TestResult[]> {
  const results: TestResult[] = [];
  for (const file of files) await run(file, [], results);
  return results;
}
