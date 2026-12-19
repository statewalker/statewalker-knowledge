---
"@statewalker/site-astro": patch
---

Cells' `Inputs.button`, `Inputs.toggle`, `Inputs.checkbox` and `Inputs.radio` are now drawn by the kit: native controls styled as shadcn/ui draws them, in the design's colors (shadcn's variables, else Starlight's), named for assistive technology (a toggle is a switch, a group is named by its label), with Observable Inputs' API and values. The other widgets are still Observable's.
