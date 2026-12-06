// The base design's links as shadcn/ui buttons, rendered to static HTML (no `client:*`).
import { Button } from "../../ui/button.tsx";

const Arrow = ({ flip }: { flip?: boolean }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    style={flip ? { transform: "scaleX(-1)" } : undefined}
  >
    <path d="M5 12h14" />
    <path d="m12 5 7 7-7 7" />
  </svg>
);

interface PageLink {
  href: string;
  label: string;
}

/** Previous and next page, as outline buttons. */
export function PaginationLinks(props: {
  prev?: PageLink;
  next?: PageLink;
  prevText: string;
  nextText: string;
  rtl: boolean;
}) {
  const link = (rel: "prev" | "next", page: PageLink, text: string) => (
    <Button
      asChild
      variant="outline"
      className={`text-foreground h-auto w-full justify-start gap-3 px-4 py-3 whitespace-normal no-underline ${rel === "next" ? "flex-row-reverse text-end" : ""}`}
    >
      <a href={page.href} rel={rel}>
        <Arrow flip={(rel === "prev") !== props.rtl} />
        <span className="flex flex-col gap-1">
          <span className="text-muted-foreground text-xs font-normal">{text}</span>
          <span className="text-foreground text-base font-semibold">{page.label}</span>
        </span>
      </a>
    </Button>
  );
  return (
    <nav className="sw-pagination grid gap-4 sm:grid-cols-2 print:hidden" aria-label="Pagination">
      <div>{props.prev && link("prev", props.prev, props.prevText)}</div>
      <div>{props.next && link("next", props.next, props.nextText)}</div>
    </nav>
  );
}

export interface HeroAction {
  text: string;
  link: string;
  variant?: "primary" | "secondary" | "minimal";
  icon?: boolean;
}

/** The landing page's actions: primary, outline (secondary) and ghost (minimal) buttons. */
export function HeroActions({ actions }: { actions: HeroAction[] }) {
  const variant = { primary: "default", secondary: "outline", minimal: "ghost" } as const;
  return (
    <div className="flex flex-wrap justify-center gap-3">
      {actions.map((a) => (
        <Button
          key={a.link}
          asChild
          size="lg"
          variant={variant[a.variant ?? "primary"]}
          className="no-underline"
        >
          <a href={a.link}>
            {a.text}
            {a.icon && <Arrow />}
          </a>
        </Button>
      ))}
    </div>
  );
}
