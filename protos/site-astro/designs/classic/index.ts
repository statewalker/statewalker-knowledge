import type { StarlightPlugin } from "@astrojs/starlight/types";
/** A design is only looks: CSS tokens and component overrides. It reads no content. */
export default function classic(): StarlightPlugin {
  return {
    name: "@statewalker/design-classic",
    hooks: {
      "config:setup"({ config, updateConfig }) {
        updateConfig({
          customCss: [...(config.customCss ?? []), "@statewalker/design-classic/theme.css"],
          components: {
            Footer: "@statewalker/design-classic/components/Footer.astro",
            ...config.components,
          },
        });
      },
    },
  };
}
