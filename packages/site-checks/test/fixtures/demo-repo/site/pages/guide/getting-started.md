---
title: Getting started
description: Install @demo/greeter and greet someone.
tags: [guide]
---

# Getting started

Install the package:

```sh
pnpm add @demo/greeter
```

The function you call is short. This snippet is cut from the package's source file, so it can't drift from the code that runs:

```ts src="packages/greeter/src/index.ts#greet"
```

And here it runs, imported from the project's own workspace source (not from npm):

```ts
import { greet } from "@demo/greeter";
```

```ts
const message: string = greet("site generator");
display(message);
```

Find it [on npm](https://www.npmjs.com/package/@demo/greeter) and [on GitHub](https://github.com/statewalker/demo-greeter), read [the background](https://example.com/greetings), or <a href="https://demo.statewalker.com/greeter/" data-demo="greeter">launch the demo</a>.

<button type="button" data-umami-event="greet-button" data-umami-event-who="world">Greet</button>
