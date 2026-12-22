// The kit's own Inputs (statewalker/statewalker-root#601): Observable Inputs' API, built from
// native controls and styled with the site's tokens (inputs.css). The cells' `Inputs` is
// notebook-kit's with these in place of its widgets of the same name, so the widgets not ported
// yet still work.
import "./inputs.css";

export { button } from "./button.ts";
export { checkbox, radio, toggle } from "./checkbox.ts";
export { color, date, datetime, file } from "./fields.ts";
export { number, range } from "./range.ts";
export { select } from "./select.ts";
export { table } from "./table.ts";
export { email, password, search, searchFilter, tel, text, textarea, url } from "./text.ts";
