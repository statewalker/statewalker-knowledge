---
title: Getting started
description: Install the packages and open a repository.
---

1. Install the porcelain:

   ```sh
   pnpm add @statewalker/vcs-commands @statewalker/vcs-utils-node
   ```

2. Open a repository:

   ```ts title="open.ts"
   import { createNodeFilesApi } from "@statewalker/vcs-utils-node/files";
   const files = createNodeFilesApi({ rootDir: process.cwd() });
   ```

:::tip
See the [vcs-commands package](/packages/vcs-commands/).
:::
