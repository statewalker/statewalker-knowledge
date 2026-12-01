// The root-term linker over author HTML: tags are read whole (quoted attributes may hold `>`), and
// the raw text of `script`, `style` and `textarea` is never read as tags.
import { describe, expect, it } from "vitest";
import { rootTermLinker } from "../src/index.ts";

const linker = rootTermLinker("**Project site**: a project's documentation site.\n", "/glossary/");
const anchor = '<a class="root-term" href="/glossary/#term-project-site">Project site</a>';

describe("rootTermLinker.link", () => {
  it("leaves an attribute holding `>` and a term alone, and links the text after it", () => {
    expect(linker.link('<p><img alt="a > b, Project site" src="x.png"> Project site</p>')).toBe(
      `<p><img alt="a > b, Project site" src="x.png"> ${anchor}</p>`,
    );
    expect(linker.link("<p><img alt='a > Project site'> more</p>")).toBe(
      "<p><img alt='a > Project site'> more</p>",
    );
  });

  it("reads a script's `<` as text and links a later mention", () => {
    expect(
      linker.link("<script>if (a<b) f(); // Project site</script><p>The Project site.</p>"),
    ).toBe(`<script>if (a<b) f(); // Project site</script><p>The ${anchor}.</p>`);
  });

  it("copies style and textarea content verbatim up to their close tag", () => {
    expect(
      linker.link("<style>a<b{}</style><textarea>x<i>Project site</textarea><p>Project site</p>"),
    ).toBe(`<style>a<b{}</style><textarea>x<i>Project site</textarea><p>${anchor}</p>`);
  });
});
