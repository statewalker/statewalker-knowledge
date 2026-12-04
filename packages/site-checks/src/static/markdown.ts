// The Markdown checks of one page: front matter, fences and snippets.
import { parse as parseYaml } from "yaml";

export interface Fence {
  /** 1-based line of the opening fence. */
  line: number;
  info: string;
  body: string;
  closed: boolean;
}

export function splitFrontMatter(text: string): {
  yaml?: string;
  content: string;
  /** Lines the front matter takes, so fence lines count from the file's first line. */
  offset: number;
} {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);
  if (!m) return { content: text, offset: 0 };
  return {
    yaml: m[1] ?? "",
    content: text.slice(m[0].length),
    offset: m[0].split("\n").length - (m[0].endsWith("\n") ? 1 : 0),
  };
}

export function parseFrontMatter(yaml: string): { data?: Record<string, unknown>; error?: string } {
  try {
    const data = parseYaml(yaml) as unknown;
    if (data === null || data === undefined) return { data: {} };
    if (typeof data !== "object" || Array.isArray(data))
      return { error: "front matter is not a mapping" };
    return { data: data as Record<string, unknown> };
  } catch (e) {
    return { error: `front matter does not parse: ${(e as Error).message.split("\n")[0]}` };
  }
}

/** CommonMark fenced code blocks (``` or ~~~), with whether each is closed. */
export function fences(content: string, offset = 0): Fence[] {
  const lines = content.split(/\r?\n/);
  const out: Fence[] = [];
  let open: { line: number; info: string; char: string; len: number; indent: number } | undefined;
  let body: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i] ?? "";
    if (!open) {
      const m = l.match(/^( {0,3})(`{3,}|~{3,})(.*)$/);
      if (!m) continue;
      const [, indent = "", mark = "", info = ""] = m;
      if (mark[0] === "`" && info.includes("`")) continue;
      open = {
        line: i + 1 + offset,
        info: info.trim(),
        char: mark[0] ?? "`",
        len: mark.length,
        indent: indent.length,
      };
      body = [];
      continue;
    }
    const close = l.match(/^ {0,3}(`{3,}|~{3,})[ \t]*$/);
    if (close && close[1]?.[0] === open.char && (close[1]?.length ?? 0) >= open.len) {
      out.push({ line: open.line, info: open.info, body: body.join("\n"), closed: true });
      open = undefined;
    } else body.push(l);
  }
  if (open) out.push({ line: open.line, info: open.info, body: body.join("\n"), closed: false });
  return out;
}

/** The `src="file#region"` of a snippet fence, if it is one. */
export function snippetSource(info: string): string | undefined {
  return info.match(/^\w+[ \t]+src="([^"]+)"/)?.[1];
}

/** The text between `#region <name>` and its `#endregion`, or `undefined`. */
export function cutRegion(code: string, region: string): string | undefined {
  const escaped = region.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return code.match(
    new RegExp(`#region ${escaped}\\b[^\\n]*\\n([\\s\\S]*?)\\n[^\\n]*#endregion`),
  )?.[1];
}

/** The page's Markdown with snippet fences emptied: their bodies come from files, never run. */
export function withoutSnippets(content: string): string {
  return content.replace(/^(```\w+[ \t]+src="[^"]+"[^\n]*\n)[\s\S]*?(^```[ \t]*$)/gm, "$1$2");
}

/**
 * The page's Markdown with the fences marked `run=false` (Observable Framework's notation) given a
 * language no cell mode has: their code is shown, never run, so it is not checked as a cell.
 */
export function withoutDisplayFences(content: string): string {
  return content.replace(
    /^( {0,3}(?:`{3,}|~{3,}))(\w+)([^\n]*\brun=false\b[^\n]*)$/gm,
    "$1$2--display$3",
  );
}
