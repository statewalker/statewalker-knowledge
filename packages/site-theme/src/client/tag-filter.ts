// The tag index's filter: hides the tags (`[data-tag]`) that don't contain the typed text.
// Loaded as a module from the site's own origin, so the CSP needs no exception for it.
for (const input of document.querySelectorAll<HTMLInputElement>("input[data-tag-filter]")) {
  input.addEventListener("input", () => {
    const query = input.value.trim().toLowerCase();
    for (const item of document.querySelectorAll<HTMLElement>("[data-tag]")) {
      item.hidden = !!query && !(item.dataset.tag ?? "").toLowerCase().includes(query);
    }
  });
}
