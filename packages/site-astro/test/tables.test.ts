import { describe, expect, it } from "vitest";
import { labelTableCells } from "../src/tables.ts";

const el = (tagName: string, ...children: object[]) => ({ type: "element", tagName, children });
const text = (value: string) => ({ type: "text", value });

function labels(table: ReturnType<typeof el>) {
  const set: [string, unknown][] = [];
  const ctx = {
    textContent: (node: { type: string; value?: string; children?: object[] }): string =>
      node.type === "text"
        ? (node.value ?? "")
        : (node.children ?? []).map((c) => ctx.textContent(c as never)).join(""),
    setProperty: (node: { children: object[] }, key: string, value: unknown) =>
      set.push([`${key}:${ctx.textContent(node as never)}`, value]),
  };
  labelTableCells(table as never, ctx as never);
  return set;
}

describe("table labels for phones", () => {
  it("give each body cell its column's header", () => {
    const table = el(
      "table",
      el(
        "thead",
        el("tr", el("th", text("Host")), el("th", el("code", text("Entry")), text(" point"))),
      ),
      el("tbody", el("tr", el("td", text("browser")), el("td", text("@x/browser")))),
      el(
        "tbody",
        el("tr", el("td", text("node")), el("td", text("@x/node")), el("td", text("extra"))),
      ),
    );
    expect(labels(table)).toEqual([
      ["dataLabel:browser", "Host"],
      ["dataLabel:@x/browser", "Entry point"],
      ["dataLabel:node", "Host"],
      ["dataLabel:@x/node", "Entry point"],
    ]);
  });

  it("leave a table without headers alone", () => {
    const table = el(
      "table",
      el("thead", el("tr", el("th"), el("th"))),
      el("tbody", el("tr", el("td", text("a")))),
    );
    expect(labels(table)).toEqual([]);
    expect(labels(el("table", el("tbody", el("tr", el("td", text("a"))))))).toEqual([]);
  });
});
