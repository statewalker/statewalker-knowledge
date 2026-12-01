// statewalker's default tokens as CSS text, for the generator (it loads them after the theme, before
// the site's themeOverride). `tokens.css` holds the same stylesheet for tools that load files; a test
// keeps the two equal.
export const TOKENS_CSS = `/*
 * statewalker's default tokens: the site theme's token names with statewalker's values, light and
 * dark. A site following the preset loads them after the theme; its own override comes last.
 */
:root {
  --background: oklch(0.99 0.003 250);
  --foreground: oklch(0.2 0.02 255);
  --muted: oklch(0.96 0.006 250);
  --muted-foreground: oklch(0.48 0.02 255);
  --border: oklch(0.9 0.01 250);
  --primary: oklch(0.5 0.17 240);
  --primary-foreground: oklch(0.985 0 0);
  --radius: 0.5rem;
}
.dark {
  --background: oklch(0.17 0.015 255);
  --foreground: oklch(0.95 0.005 250);
  --muted: oklch(0.25 0.015 255);
  --muted-foreground: oklch(0.72 0.015 250);
  --border: oklch(0.32 0.015 255);
  --primary: oklch(0.74 0.13 235);
  --primary-foreground: oklch(0.17 0.015 255);
}
`;
