// Tags: chips under a page, the tag index (every tag, with a filter) and one page per tag.
// Tag URLs are `/tags/<tag>/`; the generator writes those pages.
import type { ReactNode } from "react";

export const tagHref = (tag: string) => `/tags/${encodeURIComponent(tag)}/`;

const chipClass =
  "rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground";

export function TagChips({ tags }: { tags: string[] }): ReactNode {
  if (!tags.length) return null;
  return (
    <ul className="mt-10 flex flex-wrap gap-2" aria-label="Tags">
      {tags.map((t) => (
        <li key={t}>
          <a href={tagHref(t)} className={chipClass} rel="tag">
            {t}
          </a>
        </li>
      ))}
    </ul>
  );
}

export interface TaggedPage {
  title: string;
  href: string;
  description?: string;
}

/** Every tag with its page count; `client/tag-filter` narrows the list as the visitor types. */
export function TagIndex({ tags }: { tags: { tag: string; pages: TaggedPage[] }[] }): ReactNode {
  return (
    <section>
      <h1 className="mb-4 text-2xl font-semibold">Tags</h1>
      <label className="mb-6 block text-sm">
        <span className="sr-only">Filter tags</span>
        <input
          type="search"
          data-tag-filter=""
          placeholder="Filter tags"
          className="w-full max-w-sm rounded border border-border bg-background px-3 py-1.5"
        />
      </label>
      <ul className="flex flex-wrap gap-2">
        {tags.map(({ tag, pages }) => (
          <li key={tag} data-tag={tag}>
            <a href={tagHref(tag)} className={chipClass} rel="tag">
              {tag} <span className="text-muted-foreground">({pages.length})</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The pages carrying one tag. */
export function TagPage({ tag, pages }: { tag: string; pages: TaggedPage[] }): ReactNode {
  return (
    <section>
      <h1 className="mb-6 text-2xl font-semibold">Tag: {tag}</h1>
      <ul className="space-y-3">
        {pages.map((p) => (
          <li key={p.href}>
            <a href={p.href} className="font-medium text-primary hover:underline">
              {p.title}
            </a>
            {p.description && <p className="text-sm text-muted-foreground">{p.description}</p>}
          </li>
        ))}
      </ul>
      <p className="mt-8 text-sm">
        <a href="/tags/" className="text-primary hover:underline">
          All tags
        </a>
      </p>
    </section>
  );
}
