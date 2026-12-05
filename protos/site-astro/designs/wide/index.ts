import type { StarlightPlugin } from "@astrojs/starlight/types";
/** A layout design: no right-hand table of contents, a wide content column, the outline inline. */
export default function wide(): StarlightPlugin {
  return {
    name: "@statewalker/design-wide",
    hooks: {
      "config:setup"({ config, updateConfig }) {
        updateConfig({
          customCss: [...(config.customCss ?? []), "@statewalker/design-wide/theme.css"],
          components: {
            PageSidebar: "@statewalker/design-wide/components/InlineToc.astro",
            TwoColumnContent: "@statewalker/design-wide/components/OneColumn.astro",
            ...config.components,
          },
        });
      },
    },
  };
}
