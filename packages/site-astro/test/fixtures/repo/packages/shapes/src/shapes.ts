/** A circle, centred at the origin. */
export interface Circle {
  kind: "circle";
  /** Distance from the centre to the edge. */
  radius: number;
}

export interface Rect {
  kind: "rect";
  width: number;
  height: number;
}

/** Any shape {@link area} measures. */
export type Shape = Circle | Rect;

/** Collects shapes. */
export class Canvas {
  readonly shapes: Shape[] = [];
  /** Adds a shape and returns the canvas. */
  add(shape: Shape): this {
    this.shapes.push(shape);
    return this;
  }
}
