import { defineSite } from "@statewalker/site-generator";

export default defineSite({
  title: "Demo project",
  description: "A demo site built by the generic site generator",
  url: "https://demo.statewalker.com",
  theme: "@statewalker/site-theme",
  tags: ["demo", "site-generator", "guide", "cells", "react", "data"],
  themeOverride: "theme/overrides.css",
  nav: [
    { page: "", title: "Home" },
    {
      title: "Guide",
      children: [
        { page: "guide/getting-started" },
        { page: "guide/live-cells" },
        { page: "guide/data" },
      ],
    },
    {
      title: "Reference",
      children: [{ page: "readme", title: "README" }, { page: "glossary" }, { page: "changelog" }],
    },
  ],
  packages: { "@demo/greeter": "packages/greeter/src/index.ts" },
  repoFiles: { "README.md": "readme", "GLOSSARY.md": "glossary", "CHANGELOG.md": "changelog" },
  redirects: { "/docs/*": "/guide/getting-started/", "/old-home": "/" },
  headers: { "Cross-Origin-Opener-Policy": "same-origin" },
  analytics: {
    provider: "umami",
    src: "https://stats.httpeers.net/script.js",
    websiteId: "00000000-0000-0000-0000-000000000000",
  },
  privacy: "https://statewalker.com/privacy/",
});
