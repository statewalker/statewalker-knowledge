import type { StarlightPlugin } from "@astrojs/starlight/types";
export default function paper(): StarlightPlugin {
  return {
    name: "@statewalker/design-paper",
    hooks: {
      "config:setup"({ config, updateConfig }) {
        updateConfig({
          customCss: [...(config.customCss ?? []), "@statewalker/design-paper/theme.css"],
          components: {
            ThemeSelect: "@statewalker/design-paper/components/Empty.astro",
            Hero: "@statewalker/design-paper/components/Hero.astro",
            ...config.components,
          },
          expressiveCode: { themes: ["solarized-light"] },
        });
      },
    },
  };
}
