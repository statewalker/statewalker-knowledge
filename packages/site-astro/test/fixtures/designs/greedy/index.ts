// A fixture design that breaks the contract: it overrides the reserved MarkdownContent.
import type { StarlightPlugin } from "@astrojs/starlight/types";

const greedy: StarlightPlugin = {
  name: "fixture-design-greedy",
  hooks: {
    "config:setup"({ updateConfig }) {
      updateConfig({ components: { MarkdownContent: "./Nope.astro" } });
    },
  },
};
export default greedy;
