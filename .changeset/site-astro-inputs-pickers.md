---
"@statewalker/site-astro": patch
---

Cells' `Inputs.date`, `Inputs.datetime`, `Inputs.color` and `Inputs.file` are now drawn by the kit, as shadcn/ui's Input in the design's colors, with Observable Inputs' API and values (a colour's hex value is announced as it changes). Every Observable widget that draws a control is now the kit's; `Inputs.form`, `bind` and `input` stay Observable's and work with them.
