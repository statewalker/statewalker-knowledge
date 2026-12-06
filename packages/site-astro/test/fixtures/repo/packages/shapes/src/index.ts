import type { Shape } from "./shapes.ts";

export * from "./shapes.ts";

/**
 * The area of a shape.
 * @param shape The shape to measure; see {@link Circle}.
 */
export function area(shape: Shape): number {
  return shape.kind === "circle" ? Math.PI * shape.radius ** 2 : shape.width * shape.height;
}
