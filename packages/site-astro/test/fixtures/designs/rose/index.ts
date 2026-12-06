// A site design that starts from the kit's base design and only swaps its theme: a
// ui.shadcn.com theme pasted into theme.css.
import { baseDesign } from "@statewalker/site-astro";

export default baseDesign({ tokens: new URL("./theme.css", import.meta.url).pathname });
