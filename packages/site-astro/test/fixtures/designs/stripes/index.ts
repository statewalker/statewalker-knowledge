// A fixture design: its own tokens, nothing else.
import type { StarlightPlugin } from "@astrojs/starlight/types";

export default function stripes(): StarlightPlugin {
  return {
    name: "fixture-design-stripes",
    hooks: {
      "config:setup"({ config, updateConfig }) {
        updateConfig({
          customCss: [
            ...(config.customCss ?? []),
            new URL("./stripes.css", import.meta.url).pathname,
          ],
        });
      },
    },
  };
}
