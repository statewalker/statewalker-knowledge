// The theme's script on every page: snippet copy buttons, then the statistics events. Loaded as a
// module from the site's own origin, so the CSP needs no exception for it.
import { installSnippetCopy } from "./snippet-copy.ts";
import { installStatistics } from "./statistics.ts";

installSnippetCopy();
installStatistics();
