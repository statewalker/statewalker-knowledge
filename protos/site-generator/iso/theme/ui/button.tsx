import type { ButtonHTMLAttributes, ReactNode } from "react";

/** The theme's shared button (shadcn style). Sites import it; they never copy it. */
export function Button({
  variant = "default",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "default" | "outline" }) {
  const base =
    "inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors disabled:opacity-50 cursor-pointer";
  const styles =
    variant === "outline"
      ? "border border-border bg-background hover:bg-muted"
      : "bg-primary text-primary-foreground hover:opacity-90";
  return <button type="button" className={`${base} ${styles} ${className}`} {...props} />;
}

export function Card({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-lg border border-border bg-background p-4 shadow-sm">
      <div className="mb-2 text-sm font-semibold">{title}</div>
      <div className="text-sm text-muted-foreground">{children}</div>
    </div>
  );
}
