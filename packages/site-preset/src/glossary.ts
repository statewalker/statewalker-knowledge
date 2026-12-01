// Glossary entries as the statewalker glossaries write them: `**Term**: definition`, at the start
// of a line or after a sentence (`**Package**: … **Library**: …`).

export interface GlossaryTerm {
  term: string;
  /** 1-based line of the definition. */
  line: number;
}

const DEFINITION = /(?:^|[.;)]\s+|^\s*[-*]\s+)\*\*([^*\n]+?)\*\*:/gm;

/** The terms a glossary defines, in order. Fenced code is skipped. */
export function glossaryTerms(markdown: string): GlossaryTerm[] {
  const out: GlossaryTerm[] = [];
  let fence: string | undefined;
  markdown.split(/\r?\n/).forEach((text, i) => {
    const mark = text.match(/^ {0,3}(`{3,}|~{3,})/)?.[1];
    if (mark && (!fence || mark.startsWith(fence))) {
      fence = fence ? undefined : mark;
      return;
    }
    if (fence) return;
    for (const m of text.matchAll(DEFINITION)) {
      const term = (m[1] ?? "").trim();
      if (term) out.push({ term, line: i + 1 });
    }
  });
  return out;
}

/** The form terms are compared in: case and spacing do not make another term. */
export const termKey = (term: string) => term.toLowerCase().replace(/\s+/g, " ").trim();
