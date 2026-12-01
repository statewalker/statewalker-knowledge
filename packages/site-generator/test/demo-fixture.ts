// The prototype's demo project (test/fixtures/demo-repo): live cells, a workspace package, a site
// component, data files and a loader, snippets, repository files, navigation and redirects.
import { DEMO_REPO } from "./demo-repo.ts";

/** The demo project as `path -> text`, with `changes` applied (`undefined` removes a file). */
export function demoFiles(
  changes: Record<string, string | undefined> = {},
): Record<string, string> {
  const files = { ...DEMO_REPO };
  for (const [path, text] of Object.entries(changes)) {
    if (text === undefined) delete files[path];
    else files[path] = text;
  }
  return files;
}
