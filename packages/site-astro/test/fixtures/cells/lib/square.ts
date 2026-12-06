/** Squares a number in a module Worker. */
export function squareInWorker(n: number): Promise<number> {
  const worker = new Worker(new URL("./square.worker.ts", import.meta.url), { type: "module" });
  return new Promise((resolve) => {
    worker.onmessage = (e) => {
      resolve(e.data);
      worker.terminate();
    };
    worker.postMessage(n);
  });
}
