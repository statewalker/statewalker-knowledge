import type { StarlightPlugin } from "@astrojs/starlight/types";
/**
 * cellb.dev's look (apps/website): shadcn/ui tokens in violet (≈292°) with a magenta accent,
 * Inter and JetBrains Mono, the CellB mark, a top bar with the main links, dark code blocks,
 * a grid hero with a gradient headline, a footer in columns. Reads only the site manifest.
 */
export default function cellb(): StarlightPlugin {
  return {
    name: "@statewalker/design-cellb",
    hooks: {
      "config:setup"({ config, updateConfig }) {
        updateConfig({
          customCss: [
            ...(config.customCss ?? []),
            "@fontsource-variable/inter",
            "@fontsource-variable/jetbrains-mono",
            "@statewalker/design-cellb/theme.css",
          ],
          components: {
            SiteTitle: "@statewalker/design-cellb/components/SiteTitle.astro",
            Hero: "@statewalker/design-cellb/components/Hero.astro",
            Footer: "@statewalker/design-cellb/components/Footer.astro",
            ...config.components,
          },
          expressiveCode: {
            themes: ["github-dark-dimmed"],
            styleOverrides: {
              borderRadius: "0.625rem",
              borderColor: "var(--cb-border)",
              codeBackground: "var(--cb-code)",
              codeFontFamily: "'JetBrains Mono Variable', ui-monospace, monospace",
              codeFontSize: "0.8125rem",
              frames: {
                editorBackground: "var(--cb-code)",
                terminalBackground: "var(--cb-code)",
                editorTabBarBackground: "var(--cb-code)",
                terminalTitlebarBackground: "var(--cb-code)",
                frameBoxShadowCssValue: "none",
              },
            },
          },
        });
      },
    },
  };
}
