declare module "virtual:sw-cells" {
  const modules: Record<string, () => Promise<{ default(root: ParentNode): unknown }>>;
  export default modules;
}

declare module "*.css";
