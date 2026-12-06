// API reference pages for the repository's packages, from their TypeScript exports.
import { apiReference } from "@statewalker/site-astro/api";

export default apiReference({ packages: ["packages/shapes"], base: "api", label: "API" });
