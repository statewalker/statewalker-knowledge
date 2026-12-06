// A module worker started by a cell: answers each number with its square.
self.onmessage = (e: MessageEvent<number>) => self.postMessage(e.data * e.data);
