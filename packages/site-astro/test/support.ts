import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const fixtures = new URL("./fixtures/", import.meta.url).pathname;

/** A writable copy of a fixture site (the kit writes its caches into the site folder). */
export function copyFixture(name: string): { dir: string; done: () => void } {
  const root = mkdtempSync(join(tmpdir(), "site-astro-"));
  const dir = join(root, name);
  cpSync(join(fixtures, name), dir, { recursive: true });
  return { dir, done: () => rmSync(root, { recursive: true, force: true }) };
}

export const read = (file: string) => readFileSync(file, "utf8");

/** The text of a page's `<main>`, tags dropped. */
export function mainText(html: string): string {
  const main = /<main[\s\S]*?<\/main>/.exec(html)?.[0] ?? "";
  return main
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Every CSS file a build wrote, concatenated. */
export function builtCss(outDir: string): string {
  const files = readdirSync(outDir, { recursive: true }) as string[];
  return files
    .filter((f) => f.endsWith(".css"))
    .map((f) => read(join(outDir, f)))
    .join("\n");
}
