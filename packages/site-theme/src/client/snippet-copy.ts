// A copy button on every snippet (`figure.snippet`): copies its code to the clipboard. The button
// carries `data-snippet-copy` (the snippet's file), which the statistics events count.

export function installSnippetCopy(doc: Document = document): void {
  for (const figure of doc.querySelectorAll<HTMLElement>("figure.snippet")) {
    const code = figure.querySelector("code, pre");
    if (!code || figure.querySelector("[data-snippet-copy]")) continue;
    const button = doc.createElement("button");
    button.type = "button";
    button.textContent = "Copy";
    button.dataset.snippetCopy = figure.querySelector("figcaption")?.textContent?.trim() ?? "";
    button.className =
      "float-right rounded border border-border px-2 py-0.5 text-xs text-muted-foreground hover:bg-muted";
    button.addEventListener("click", () => {
      const done = (label: string) => {
        button.textContent = label;
        setTimeout(() => {
          button.textContent = "Copy";
        }, 1500);
      };
      const clipboard = doc.defaultView?.navigator.clipboard;
      if (!clipboard) return done("Copy failed");
      clipboard.writeText(code.textContent ?? "").then(
        () => done("Copied"),
        () => done("Copy failed"),
      );
    });
    figure.prepend(button);
  }
}
