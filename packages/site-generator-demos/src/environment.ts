// The environment a demo's install, build and test run with: built from nothing, never from the
// runner's own environment, so no token, no publishing key and no CI secret reaches code from the
// project's repository. Only `PATH` is taken from the host (where the toolchain is).

export interface DemoEnvironmentOptions {
  /** The host's `PATH`. */
  path: string;
  /** A home folder of the runner's own (caches), never the user's (`~/.npmrc`, credentials). */
  home: string;
  tmp: string;
  /** The demo's declared, non-secret variables. */
  declared?: Record<string, string>;
}

export function demoEnvironment(o: DemoEnvironmentOptions): Record<string, string> {
  return {
    ...o.declared,
    PATH: o.path,
    HOME: o.home,
    TMPDIR: o.tmp,
    CI: "true",
    LANG: "C.UTF-8",
  };
}
