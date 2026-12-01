// #region greet
/** Greets someone by name. */
export function greet(name: string): string {
  return `Hello, ${name}!`;
}
// #endregion

// #region fib
/** The first `n` Fibonacci numbers. */
export function fibonacci(n: number): number[] {
  const out: number[] = [];
  for (let i = 0, a = 0, b = 1; i < n; i++, [a, b] = [b, a + b]) out.push(a);
  return out;
}
// #endregion
