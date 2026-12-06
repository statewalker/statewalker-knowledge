// A design with a component of its own that imports Starlight's components, as a design
// outside the kit does (statewalker-root#572): they must resolve to the kit's Starlight.
import type { StarlightPlugin } from "@astrojs/starlight/types";

export default function framed(): StarlightPlugin {
  return {
    name: "framed-design",
    hooks: {
      "config:setup"({ updateConfig }) {
        updateConfig({
          components: { Footer: new URL("./Footer.astro", import.meta.url).pathname },
        });
      },
    },
  };
}
