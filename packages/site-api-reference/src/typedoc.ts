// Node only: runs TypeDoc (with its own TypeScript 6.0.3, never the projects' TypeScript 7) over
// one package folder and returns the JSON model `apiPages()` reads.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { Application, type JSONOutput, LogLevel, normalizePath } from "typedoc";

export interface RunTypedocOptions {
  /** The tsconfig, relative to the package folder. Default: `tsconfig.build.json` if present, else `tsconfig.json`. */
  tsconfig?: string;
  /** Problems TypeDoc reports (warnings and errors). */
  log?: (level: "warn" | "error", message: string) => void;
}

/**
 * TypeDoc's JSON for one package: entry points from its `exports` map (the `source` condition
 * first), its README included.
 */
export async function runTypedoc(
  packageDir: string,
  options: RunTypedocOptions = {},
): Promise<JSONOutput.ProjectReflection> {
  const tsconfig =
    options.tsconfig ??
    (existsSync(join(packageDir, "tsconfig.build.json")) ? "tsconfig.build.json" : "tsconfig.json");
  const app = await Application.bootstrapWithPlugins({
    entryPoints: [packageDir],
    entryPointStrategy: "packages",
    packageOptions: {
      tsconfig: join(packageDir, tsconfig),
      compilerOptions: { customConditions: ["source"] },
      readme: join(packageDir, "README.md"),
    },
    plugin: [],
    logLevel: LogLevel.Warn,
    skipErrorChecking: true,
  });
  const failures: string[] = [];
  app.logger.log = (message, level) => {
    if (level === LogLevel.Error) failures.push(message);
    if (level >= LogLevel.Warn) options.log?.(level === LogLevel.Error ? "error" : "warn", message);
  };
  const project = await app.convert();
  if (!project) throw new Error(`TypeDoc failed on ${packageDir}: ${failures.join("; ")}`);
  return app.serializer.projectToObject(project, normalizePath(packageDir));
}
