---
"@statewalker/site-astro": patch
---

Cells' `Inputs.table` is now drawn by the kit, as shadcn/ui's Table in the design's colors, with Observable Inputs' API and values (lazy rows, sorting, single or multiple selection, shift-click ranges). Its selection boxes are named ("Select all rows", "Select row <n>"), and its column headers are buttons that sort by keyboard too and tell their order through `aria-sort`.
