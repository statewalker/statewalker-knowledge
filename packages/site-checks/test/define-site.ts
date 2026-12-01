// What `@statewalker/site-generator` resolves to when a test imports a site config: vitest's
// module runner skips the Node resolve hook that `loadSiteConfig` installs for the CLI.
export const defineSite = <T>(config: T): T => config;
