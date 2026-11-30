import { fibonacci } from "@demo/greeter";
import { Button } from "@statewalker/site-theme/ui/button";
import { useState } from "react";

/** A site-specific component: built on the theme's Button and the project's own package. */
export function Counter({ start = 0 }: { start?: number }) {
  const [count, setCount] = useState(start);
  return (
    <div className="flex items-center gap-3" data-testid="counter">
      <Button onClick={() => setCount((c) => c + 1)}>Clicked {count} times</Button>
      <Button variant="outline" onClick={() => setCount(start)}>
        Reset
      </Button>
      <span className="text-sm text-muted-foreground" data-testid="fib">
        fib: {fibonacci(count + 1).at(-1)}
      </span>
    </div>
  );
}
