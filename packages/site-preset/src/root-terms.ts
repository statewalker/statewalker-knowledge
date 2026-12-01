// Root-term links: a page's first mention of each root glossary term links to that term's entry on
// the root glossary page (on the hub), and the root glossary's own page gets one anchor per term.
//
// The rule, per page:
// - a mention is the term as a whole word (letters, digits, `_` and `-` around it end no word),
//   in any case, with any run of spaces between its words; the longest term wins (`project site`
//   is a mention of "Project site", not of "Project"); plurals and other forms are not mentions;
// - only the first mention outside code (`code`, `pre`), headings, links and scripts gets a link;
//   a mention inside an existing link does not count as the first;
// - the root glossary's own page links nothing, and each definition `<strong>Term</strong>:` gets
//   `id="term-<slug>"`, the anchor the links point at (`termAnchor`).
import { glossaryTerms, termKey } from "./glossary.ts";

/** The anchor of a root term on the root glossary page: `Project site` -> `term-project-site`. */
export const termAnchor = (term: string) =>
  `term-${termKey(term)
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")}`;

/** Elements whose text is never linked. */
const SKIP = new Set([
  "a",
  "code",
  "pre",
  "kbd",
  "samp",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "script",
  "style",
  "textarea",
  "button",
  "svg",
  "math",
  "title",
]);

// A comment; a raw-text element (`script`, `style`, `textarea`) whole, its content copied verbatim
// up to its close tag (or the end); a tag read whole, `>` inside quoted attribute values included;
// text; a lone `<`.
const TAG_BODY = `(?:[^>"']|"[^"]*"|'[^']*')*`;
const TOKEN = new RegExp(
  `<!--[\\s\\S]*?-->|<(script|style|textarea)(?=[\\s/>])${TAG_BODY}>[\\s\\S]*?(?:</\\1\\s*>|$)|<${TAG_BODY}>|[^<]+|<`,
  "gi",
);
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const escapeAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");

export interface RootTermLinker {
  /** Links the first mention of each root term on a page's HTML. */
  link(html: string): string;
  /** Gives each root term definition on the root glossary's page its anchor. */
  anchor(html: string): string;
}

/** A linker for the terms `rootGlossary` (Markdown) defines, pointing at `glossaryUrl`. */
export function rootTermLinker(rootGlossary: string, glossaryUrl: string): RootTermLinker {
  const terms = new Map<string, string>(); // key -> term as the glossary writes it
  for (const { term } of glossaryTerms(rootGlossary)) {
    const key = termKey(term);
    if (key && !terms.has(key)) terms.set(key, term);
  }
  const words = [...terms.keys()]
    .sort((a, b) => b.length - a.length)
    .map((key) => key.split(" ").map(escapeRegex).join("\\s+"));
  const mention = words.length
    ? new RegExp(`(?<![\\p{L}\\p{N}_-])(?:${words.join("|")})(?![\\p{L}\\p{N}_-])`, "giu")
    : undefined;
  const href = (key: string) => escapeAttr(`${glossaryUrl}#${termAnchor(key)}`);

  return {
    link(html) {
      if (!mention) return html;
      const linked = new Set<string>();
      let skip = 0;
      return html.replace(TOKEN, (token, raw?: string) => {
        if (token.startsWith("<!--") || raw) return token;
        if (token.startsWith("<")) {
          const tag = token.match(/^<(\/?)([a-zA-Z][\w-]*)/);
          const name = tag?.[2]?.toLowerCase();
          if (name && SKIP.has(name) && !token.endsWith("/>"))
            skip = tag?.[1] ? Math.max(0, skip - 1) : skip + 1;
          return token;
        }
        if (skip) return token;
        return token.replace(mention, (text) => {
          const key = termKey(text);
          if (linked.has(key) || !terms.has(key)) return text;
          linked.add(key);
          return `<a class="root-term" href="${href(key)}">${text}</a>`;
        });
      });
    },
    anchor(html) {
      const seen = new Set<string>();
      return html.replace(/<strong>([^<]+)<\/strong>:/g, (whole, text: string) => {
        const key = termKey(text);
        if (!terms.has(key) || seen.has(key)) return whole;
        seen.add(key);
        return `<strong id="${escapeAttr(termAnchor(key))}">${text}</strong>:`;
      });
    },
  };
}
