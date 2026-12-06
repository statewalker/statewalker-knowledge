// A local TSX component a cell imports through the @site/ alias.
import { useState } from "react";

export function Counter({ start }: { start: number }) {
  const [n, setN] = useState(start);
  return (
    <button type="button" className="counter" onClick={() => setN(n + 1)}>
      count {n}
    </button>
  );
}
