// TypeDoc JSON of one package in, API reference page models out. Isomorphic: imports nothing from
// Node and only TypeDoc's types, so a site generator can run it in a browser tab too. Running
// TypeDoc itself is `./typedoc.ts` (Node).
import MarkdownIt from "markdown-it";
import type { JSONOutput } from "typedoc";

/** TypeDoc's JSON model of one package (`runTypedoc()`, or `typedoc --json`). */
export type TypedocJson = JSONOutput.ProjectReflection;

export type ApiPageKind =
  | "package"
  | "module"
  | "namespace"
  | "class"
  | "interface"
  | "type"
  | "enum"
  | "function"
  | "variable";

/** One page of a package's API reference. The README page comes first. */
export interface ApiPage {
  slug: string;
  title: string;
  kind: ApiPageKind;
  /** The first paragraph of the comment, as plain text. */
  description?: string;
  /** Body HTML: signatures, members and rendered comments. */
  html: string;
}

export interface ApiPagesOptions {
  /** Slug of the package's README page; symbol pages go below it. */
  base: string;
  /**
   * Where a relative link to one of the package's files goes (`[the guide](docs/guide.md)` in the
   * README): `file` relative to the package folder, `page` the slug of the page the link is on.
   * The link's `#anchor` is added after. Default: the link as written.
   */
  fileLink?: (file: string, page: string) => string;
}

// TypeDoc's ReflectionKind values (stable across 0.2x).
const K = {
  Project: 1,
  Module: 2,
  Namespace: 4,
  Enum: 8,
  EnumMember: 16,
  Variable: 32,
  Function: 64,
  Class: 128,
  Interface: 256,
  Constructor: 512,
  Property: 1024,
  Method: 2048,
  Accessor: 262144,
  TypeAlias: 2097152,
  Reference: 4194304,
} as const;

const PAGE_KINDS: Record<number, ApiPageKind> = {
  [K.Namespace]: "namespace",
  [K.Enum]: "enum",
  [K.Variable]: "variable",
  [K.Function]: "function",
  [K.Class]: "class",
  [K.Interface]: "interface",
  [K.TypeAlias]: "type",
};

type Decl = JSONOutput.DeclarationReflection;
type Sig = JSONOutput.SignatureReflection;
type Part = JSONOutput.CommentDisplayPart;
type SomeType = JSONOutput.SomeType;

const md = new MarkdownIt({ html: false, linkify: true });

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const href = (slug: string) => `/${slug}${slug ? "/" : ""}`;

/**
 * The pages of one package's reference: its README first, then one page per exported class,
 * interface, type, enum, function, variable and namespace, in TypeDoc's group order.
 */
export function apiPages(project: JSONOutput.ProjectReflection, opts: ApiPagesOptions): ApiPage[] {
  // 1. Which declaration gets which page, so types and {@link}s can point at it.
  const slugOf = new Map<number, string>();
  const entries: { decl: Decl; slug: string; kind: ApiPageKind }[] = [];
  const modules: { decl: Decl; slug: string }[] = [];
  const place = (container: Decl | JSONOutput.ProjectReflection, base: string) => {
    const taken = new Set<string>();
    for (const decl of ordered(container)) {
      if (decl.kind === K.Module) {
        const name = decl.name.replace(/^\.?\/?/, "");
        const slug = name && name !== "index" ? `${base}/${slugPart(name)}` : base;
        if (slug !== base) {
          slugOf.set(decl.id, slug);
          modules.push({ decl, slug });
        }
        place(decl, slug);
        continue;
      }
      const kind = PAGE_KINDS[decl.kind];
      if (!kind) continue;
      let part = slugPart(decl.name);
      if (taken.has(part)) part = `${part}-${kind}`;
      taken.add(part);
      const slug = `${base}/${part}`;
      slugOf.set(decl.id, slug);
      entries.push({ decl, slug, kind });
      if (decl.kind === K.Namespace) place(decl, slug);
    }
  };
  place(project, opts.base);

  const r = new Renderer(slugOf, project.files?.entries, opts.fileLink);
  const pkgName = project.packageName ?? project.name;
  r.page = opts.base;
  const pages: ApiPage[] = [
    {
      slug: opts.base,
      title: pkgName,
      kind: "package",
      description: firstParagraph(project.readme),
      html: [
        project.readme ? `<div class="api-readme">${r.markdown(project.readme)}</div>` : "",
        r.index(project, entries),
      ].join("\n"),
    },
  ];
  for (const m of modules) {
    r.page = m.slug;
    pages.push({
      slug: m.slug,
      title: `${pkgName}/${m.decl.name}`,
      kind: "module",
      description: firstParagraph(m.decl.comment?.summary),
      html: [r.comment(m.decl.comment), r.index(m.decl, entries)].join("\n"),
    });
  }
  for (const e of entries) {
    r.page = e.slug;
    pages.push({
      slug: e.slug,
      title: e.decl.name,
      kind: e.kind,
      description: firstParagraph(
        e.decl.comment?.summary ?? e.decl.signatures?.[0]?.comment?.summary,
      ),
      html: r.declaration(e.decl, e.kind),
    });
  }
  return pages;
}

/** Children in TypeDoc's group order (Classes, Interfaces, Type Aliases, …), then the rest. */
function ordered(container: Decl | JSONOutput.ProjectReflection): Decl[] {
  const children = container.children ?? [];
  const byId = new Map(children.map((c) => [c.id, c]));
  const out: Decl[] = [];
  const seen = new Set<number>();
  for (const g of container.groups ?? []) {
    for (const id of g.children ?? []) {
      const c = byId.get(id);
      if (c && !seen.has(id)) {
        seen.add(id);
        out.push(c);
      }
    }
  }
  for (const c of children) if (!seen.has(c.id)) out.push(c);
  return out;
}

const slugPart = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9_$-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "_";

function partsToText(parts: Part[] | undefined): string {
  return (parts ?? []).map((p) => p.text).join("");
}

function firstParagraph(parts: Part[] | undefined): string | undefined {
  const text = partsToText(parts)
    .split(/\n\s*\n/)
    .map((s) => s.trim())
    .find((s) => s && !s.startsWith("#"));
  return text ? text.replace(/`/g, "").replace(/\s+/g, " ") : undefined;
}

class Renderer {
  private slugOf: Map<number, string>;
  private files: Record<string, string> | undefined;
  private fileLink: ApiPagesOptions["fileLink"];
  /** The slug of the page being rendered. */
  page = "";
  constructor(
    slugOf: Map<number, string>,
    files: Record<string, string> | undefined,
    fileLink: ApiPagesOptions["fileLink"],
  ) {
    this.slugOf = slugOf;
    this.files = files;
    this.fileLink = fileLink;
  }

  link(name: string, target: unknown): string {
    const slug = typeof target === "number" ? this.slugOf.get(target) : undefined;
    return slug !== undefined ? `<a href="${href(slug)}">${esc(name)}</a>` : esc(name);
  }

  /** Comment parts as Markdown (links resolved to page URLs), rendered to HTML. */
  markdown(parts: Part[] | undefined): string {
    if (!parts?.length) return "";
    const text = parts
      .map((p, i) => {
        if (p.kind === "relative-link") {
          // TypeDoc's file registry names the target relative to the package folder.
          const file = p.target !== undefined ? this.files?.[String(p.target)] : undefined;
          // TypeDoc also marks paths in HTML attributes (`<img src>`), which are no Markdown
          // link destination: only a destination (`](...)`, `]: ...`) is rewritten.
          const before = parts[i - 1];
          const destination = before?.kind === "text" && /(\]\(|\]:\s*)$/.test(before.text);
          if (!this.fileLink || file === undefined || !destination) return p.text;
          const anchor = p.targetAnchor ? `#${p.targetAnchor}` : "";
          return `<${this.fileLink(file, this.page)}${anchor}>`;
        }
        if (p.kind !== "inline-tag") return p.text;
        const slug = typeof p.target === "number" ? this.slugOf.get(p.target) : undefined;
        const label = `\`${p.text.replace(/`/g, "")}\``;
        if (slug !== undefined) return `[${label}](${href(slug)})`;
        if (typeof p.target === "string") return `[${p.text}](${p.target})`;
        return label;
      })
      .join("");
    return md.render(text);
  }

  comment(c: JSONOutput.Comment | undefined): string {
    if (!c) return "";
    const blocks = (c.blockTags ?? [])
      .filter((t) => t.tag !== "@param" && t.tag !== "@typeParam")
      .map(
        (t) =>
          `<div class="api-tag"><h4>${esc(t.tag.slice(1))}</h4>${this.markdown(t.content)}</div>`,
      );
    return [`<div class="api-comment">${this.markdown(c.summary)}</div>`, ...blocks].join("\n");
  }

  index(container: Decl | JSONOutput.ProjectReflection, entries: { decl: Decl }[]): string {
    const ids = new Set(entries.map((e) => e.decl.id));
    const sections: string[] = [];
    for (const g of container.groups ?? []) {
      const items = (g.children ?? [])
        .map((id) => container.children?.find((c) => c.id === id))
        .filter((c): c is Decl => !!c && ids.has(c.id));
      if (!items.length) continue;
      sections.push(
        `<h2>${esc(g.title)}</h2>\n<ul class="api-index">${items
          .map((c) => {
            const d = firstParagraph(c.comment?.summary ?? c.signatures?.[0]?.comment?.summary);
            return `<li>${this.link(c.name, c.id)}${d ? ` — ${esc(d)}` : ""}</li>`;
          })
          .join("")}</ul>`,
      );
    }
    return sections.join("\n");
  }

  declaration(decl: Decl, kind: ApiPageKind): string {
    const out: string[] = [];
    if (kind === "function") {
      for (const s of decl.signatures ?? []) out.push(this.signatureBlock(s, decl.name));
      return out.join("\n");
    }
    out.push(this.comment(decl.comment));
    if (kind === "type") {
      out.push(
        `<pre class="api-signature"><code>type ${esc(decl.name)}${this.typeParams(decl.typeParameters)} = ${this.type(decl.type)}</code></pre>`,
      );
    } else if (kind === "variable") {
      out.push(
        `<pre class="api-signature"><code>${decl.flags.isConst ? "const" : "let"} ${esc(decl.name)}: ${this.type(decl.type)}</code></pre>`,
      );
    } else if (kind === "class" || kind === "interface") {
      const ext = (decl.extendedTypes ?? []).map((t) => this.type(t));
      const impl = (decl.implementedTypes ?? []).map((t) => this.type(t));
      out.push(
        `<pre class="api-signature"><code>${kind} ${esc(decl.name)}${this.typeParams(decl.typeParameters)}${ext.length ? ` extends ${ext.join(", ")}` : ""}${impl.length ? ` implements ${impl.join(", ")}` : ""}</code></pre>`,
      );
    }
    if (kind !== "namespace") out.push(this.members(decl));
    return out.filter(Boolean).join("\n");
  }

  members(decl: Decl): string {
    const out: string[] = [];
    for (const m of ordered(decl)) {
      if (m.flags.isPrivate || m.name.startsWith("#")) continue;
      const head = `<h3 id="${esc(slugPart(m.name))}">${esc(m.name)}</h3>`;
      if (m.signatures?.length) {
        const name = m.kind === K.Constructor ? `new ${decl.name}` : m.name;
        out.push(head, ...m.signatures.map((s) => this.signatureBlock(s, name)));
      } else if (m.kind === K.Accessor) {
        const get = m.getSignature;
        out.push(
          head,
          `<pre class="api-signature"><code>${get ? "get" : "set"} ${esc(m.name)}: ${this.type(get?.type ?? m.setSignature?.parameters?.[0]?.type)}</code></pre>`,
          this.comment(get?.comment ?? m.setSignature?.comment),
        );
      } else {
        const flags = `${m.flags.isStatic ? "static " : ""}${m.flags.isReadonly ? "readonly " : ""}`;
        const value =
          m.kind === K.EnumMember
            ? ` = ${this.type(m.type)}`
            : `${m.flags.isOptional ? "?" : ""}: ${this.type(m.type)}`;
        out.push(
          head,
          `<pre class="api-signature"><code>${flags}${esc(m.name)}${value}</code></pre>`,
          this.comment(m.comment),
        );
      }
    }
    return out.length ? `<h2>Members</h2>\n${out.filter(Boolean).join("\n")}` : "";
  }

  signature(s: Sig, name: string): string {
    const params = (s.parameters ?? []).map(
      (p) =>
        `${p.flags.isRest ? "..." : ""}${esc(p.name)}${p.flags.isOptional || p.defaultValue ? "?" : ""}: ${this.type(p.type)}`,
    );
    return `${esc(name)}${this.typeParams(s.typeParameters)}(${params.join(", ")}): ${this.type(s.type)}`;
  }

  signatureBlock(s: Sig, name: string): string {
    const params = (s.parameters ?? []).filter((p) => p.comment?.summary?.length);
    const ret = s.comment?.blockTags?.find((t) => t.tag === "@returns");
    return [
      `<pre class="api-signature"><code>${this.signature(s, name)}</code></pre>`,
      this.comment(
        s.comment && {
          ...s.comment,
          blockTags: s.comment.blockTags?.filter((t) => t.tag !== "@returns"),
        },
      ),
      params.length
        ? `<h4>Parameters</h4>\n<dl class="api-params">${params
            .map(
              (p) =>
                `<dt><code>${esc(p.name)}</code></dt><dd>${this.markdown(p.comment?.summary)}</dd>`,
            )
            .join("")}</dl>`
        : "",
      ret ? `<h4>Returns</h4>\n${this.markdown(ret.content)}` : "",
    ]
      .filter(Boolean)
      .join("\n");
  }

  typeParams(tps: JSONOutput.TypeParameterReflection[] | undefined): string {
    if (!tps?.length) return "";
    return `&lt;${tps
      .map(
        (t) =>
          `${esc(t.name)}${t.type ? ` extends ${this.type(t.type)}` : ""}${t.default ? ` = ${this.type(t.default)}` : ""}`,
      )
      .join(", ")}&gt;`;
  }

  /** A type as HTML, references linked to their pages. */
  type(t: SomeType | undefined): string {
    if (!t) return "unknown";
    switch (t.type) {
      case "intrinsic":
        return esc(t.name);
      case "reference": {
        const args = t.typeArguments?.length
          ? `&lt;${t.typeArguments.map((a) => this.type(a)).join(", ")}&gt;`
          : "";
        return `${this.link(t.name, t.target)}${args}`;
      }
      case "literal":
        return esc(
          t.value === null
            ? "null"
            : typeof t.value === "object"
              ? `${t.value.negative ? "-" : ""}${t.value.value}n`
              : JSON.stringify(t.value),
        );
      case "union":
        return t.types.map((x) => this.type(x)).join(" | ");
      case "intersection":
        return t.types.map((x) => this.type(x)).join(" &amp; ");
      case "array": {
        const inner = this.type(t.elementType);
        const wrap = ["union", "intersection", "conditional"].includes(t.elementType.type);
        return `${wrap ? `(${inner})` : inner}[]`;
      }
      case "tuple":
        return `[${(t.elements ?? []).map((x) => this.type(x)).join(", ")}]`;
      case "namedTupleMember":
        return `${esc(t.name)}${t.isOptional ? "?" : ""}: ${this.type(t.element)}`;
      case "optional":
        return `${this.type(t.elementType)}?`;
      case "rest":
        return `...${this.type(t.elementType)}`;
      case "typeOperator":
        return `${t.operator} ${this.type(t.target)}`;
      case "indexedAccess":
        return `${this.type(t.objectType)}[${this.type(t.indexType)}]`;
      case "query":
        return `typeof ${this.type(t.queryType)}`;
      case "predicate":
        return `${t.asserts ? "asserts " : ""}${esc(t.name)}${t.targetType ? ` is ${this.type(t.targetType)}` : ""}`;
      case "conditional":
        return `${this.type(t.checkType)} extends ${this.type(t.extendsType)} ? ${this.type(t.trueType)} : ${this.type(t.falseType)}`;
      case "inferred":
        return `infer ${esc(t.name)}`;
      case "templateLiteral":
        return esc(
          `\`${t.head}${t.tail.map(([x, s]) => `\${${stripTags(this.type(x))}}${s}`).join("")}\``,
        );
      case "mapped":
        return `{ [${esc(t.parameter)} in ${this.type(t.parameterType)}]: ${this.type(t.templateType)} }`;
      case "reflection": {
        const d = t.declaration;
        const only =
          d.signatures?.length === 1 && !d.children?.length ? d.signatures[0] : undefined;
        if (only) return this.signature(only, "").replace(/\): /, ") =&gt; ");
        const members = (d.children ?? []).map(
          (c) => `${esc(c.name)}${c.flags.isOptional ? "?" : ""}: ${this.type(c.type)}`,
        );
        return `{ ${members.join("; ")} }`;
      }
      case "unknown":
        return esc(t.name);
      default:
        return "unknown";
    }
  }
}

const stripTags = (html: string) =>
  html
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"');
