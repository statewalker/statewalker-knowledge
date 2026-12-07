// The accessibility half of `sw-site check` (statewalker/statewalker-root#600): axe-core's WCAG 2.2
// A and AA rules over each page, in its light and dark color schemes, and the page's width on a
// phone. Runs on the page as the check left it, cells run.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Page } from "playwright";
import type { Problem } from "./links.ts";

/** The axe-core rule sets a page is held to. */
export const A11Y_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
/** The narrowest phone screen a page must fit, in CSS pixels. */
export const PHONE_WIDTH = 360;

/**
 * Findings in markup the kit does not own and cannot fix without rewriting it, each with its
 * reason: axe skips these elements for these rules only.
 */
export const KNOWN_FINDINGS: { rule: string; selector: string; reason: string }[] = [
  {
    // Starlight's search button is named "Search" and shows "Search Ctrl K" (⌘ K on a Mac,
    // switched by its script): the keys are a hint, announced through aria-keyshortcuts, and the
    // name starts with the visible label, which speech input needs.
    rule: "label-content-name-mismatch",
    selector: "site-search button[data-open-modal]",
    reason: "Starlight's search shortcut hint",
  },
];

let axeSource: string | undefined;
const axe = () => {
  axeSource ??= readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
  return axeSource;
};

interface Violation {
  id: string;
  impact: string | null;
  help: string;
  targets: string[];
  /** axe's explanation for the first element (a contrast's colors and ratio). */
  detail?: string;
}

/**
 * Puts the page in a color scheme: the media query and Starlight's own `data-theme`. Colors that
 * transition to the new scheme are finished at once, or axe would measure them halfway.
 */
async function setScheme(page: Page, scheme: "light" | "dark") {
  await page.emulateMedia({ colorScheme: scheme });
  await page.evaluate(async (s) => {
    const root = document.documentElement;
    if (root.hasAttribute("data-theme")) root.dataset.theme = s;
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    for (const a of document.getAnimations())
      if (a.effect?.getTiming().iterations !== Infinity) a.finish();
  }, scheme);
}

/**
 * Runs axe in both color schemes and reports each failing rule once per page, naming the schemes
 * it fails in and its first elements; then checks the page fits a phone's width. Through
 * `page.evaluate`, which the page's Content Security Policy does not govern.
 */
export async function checkAccessibility(page: Page, path: string): Promise<Problem[]> {
  const found = new Map<string, Violation & { schemes: string[] }>();
  // A page action may leave the pointer over a button: its hover colors are not the page's.
  await page.mouse.move(0, 0);
  await page.evaluate(axe());
  for (const scheme of ["light", "dark"] as const) {
    await setScheme(page, scheme);
    const violations = await page.evaluate(
      async ({ tags, known }) => {
        const w = window as unknown as {
          axe: {
            run(
              context: Document,
              options: object,
            ): Promise<{
              violations: {
                id: string;
                impact: string | null;
                help: string;
                nodes: {
                  target: unknown[];
                  any: { message: string }[];
                  all: { message: string }[];
                  none: { message: string }[];
                }[];
              }[];
            }>;
          };
        };
        const r = await w.axe.run(document, { runOnly: { type: "tag", values: tags } });
        const skipped = (id: string, target: unknown[]) =>
          known.some((k) => {
            if (k.rule !== id) return false;
            const at = document.querySelector(String(target[target.length - 1]));
            return at?.matches(k.selector) ?? false;
          });
        for (const v of r.violations) v.nodes = v.nodes.filter((n) => !skipped(v.id, n.target));
        return r.violations
          .filter((v) => v.nodes.length > 0)
          .map((v) => ({
            id: v.id,
            impact: v.impact,
            help: v.help,
            targets: v.nodes.map((n) => n.target.map(String).join(" ")),
            detail: [...v.nodes[0].any, ...v.nodes[0].all, ...v.nodes[0].none][0]?.message,
          }));
      },
      { tags: A11Y_TAGS, known: KNOWN_FINDINGS },
    );
    for (const v of violations) {
      const seen = found.get(v.id);
      if (seen) {
        seen.schemes.push(scheme);
        for (const t of v.targets) if (!seen.targets.includes(t)) seen.targets.push(t);
      } else found.set(v.id, { ...v, schemes: [scheme] });
    }
  }
  const problems: Problem[] = [...found.values()].map((v) => {
    const shown = v.targets.slice(0, 3).join(", ");
    const more = v.targets.length > 3 ? ` and ${v.targets.length - 3} more` : "";
    const schemes = v.schemes.length === 2 ? "" : `, ${v.schemes[0]} only`;
    return {
      page: path,
      kind: "a11y",
      message: `${v.id} (${v.impact ?? "unrated"}${schemes}): ${v.help}: ${shown}${more}${v.detail ? ` (${v.detail})` : ""}`,
    };
  });

  await page.setViewportSize({ width: PHONE_WIDTH, height: 800 });
  const wide = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth <= width + 1) return undefined;
    // The outermost elements past the screen's edge, outside any box that scrolls or clips them.
    const past = (e: Element) => e.getBoundingClientRect().right > width + 1;
    const contained = (e: Element) => {
      for (let a = e.parentElement; a && a !== document.body; a = a.parentElement)
        if (getComputedStyle(a).overflowX !== "visible") return true;
      return false;
    };
    const out: string[] = [];
    for (const e of document.body.querySelectorAll("*")) {
      if (out.length >= 3) break;
      if (!past(e) || (e.parentElement && past(e.parentElement)) || contained(e)) continue;
      const id = e.id ? `#${e.id}` : "";
      const cls = [...e.classList]
        .slice(0, 2)
        .map((k) => `.${k}`)
        .join("");
      out.push(`${e.tagName.toLowerCase()}${id}${cls}`);
    }
    return { scrollWidth: document.documentElement.scrollWidth, at: out };
  });
  if (wide)
    problems.push({
      page: path,
      kind: "phone-width",
      message: `${wide.scrollWidth}px wide on a ${PHONE_WIDTH}px screen${wide.at.length ? `: ${wide.at.join(", ")}` : ""}`,
    });
  return problems;
}
