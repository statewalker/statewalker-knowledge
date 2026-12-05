import { useEffect, useState } from "react";

export function Counter({ start, label }: { start: number; label: string }) {
  const [count, setCount] = useState(0);
  useEffect(() => setCount(0), [start]);
  return (
    <button
      type="button"
      onClick={() => setCount((c) => c + 1)}
      style={{ padding: "0.4rem 0.8rem" }}
    >
      {label}: {count}
    </button>
  );
}
