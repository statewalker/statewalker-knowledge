import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Installs the packages a site's cells import (`<site>/package.json`) when they are not yet:
 * the kit runs from `pnpm dlx`, outside any workspace, so nobody else does. React is deduplicated
 * by Vite (`resolve.dedupe`), so the site's React and the kit's are one copy. Returns whether it
 * installed.
 */
export function installSiteDependencies(siteDir: string): boolean {
  const manifest = join(siteDir, "package.json");
  if (!existsSync(manifest) || existsSync(join(siteDir, "node_modules"))) return false;
  const { dependencies = {} } = JSON.parse(readFileSync(manifest, "utf8")) as {
    dependencies?: Record<string, string>;
  };
  if (!Object.keys(dependencies).length) return false;
  const r = spawnSync("npm", ["install", "--no-audit", "--no-fund", "--omit=dev"], {
    cwd: siteDir,
    stdio: "inherit",
  });
  if (r.status !== 0) throw new Error(`npm install failed in ${siteDir} (exit ${r.status})`);
  return true;
}
