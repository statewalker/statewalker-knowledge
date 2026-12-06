// The one Astro project every site is built with. `sw-site` names the site in SITE_DIR.
import { siteAstroConfig } from "../dist/index.mjs";

export default await siteAstroConfig();
