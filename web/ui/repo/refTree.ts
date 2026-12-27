export type RefNode<T> = { kind: 'ref'; label: string; item: T } | { kind: 'folder'; path: string; label: string; children: RefNode<T>[] };

/**
 * Groups names by their slashes. A folder needs at least two members, so a lone `fix/typo` stays as
 * it is; one that only holds another folder is merged with it. Order is kept, each folder standing
 * where its first member was.
 */
export const refTree = <T extends { name: string }>(items: readonly T[], prefix = ''): RefNode<T>[] => {
  const folderOf = ({ name }: T) => {
    const slash = name.indexOf('/', prefix.length);
    return slash < 0 ? null : name.slice(0, slash + 1);
  };
  const placed = new Set<string>();
  return items.flatMap((item): RefNode<T>[] => {
    const path = folderOf(item);
    const inside = path === null ? [] : items.filter(({ name }) => name.startsWith(path));
    if (path === null || inside.length < 2) return [{ kind: 'ref', label: item.name.slice(prefix.length), item }];
    if (placed.has(path)) return [];
    placed.add(path);
    const children = refTree(inside, path);
    const label = path.slice(prefix.length, -1);
    const only = children[0]!;
    if (children.length === 1 && only.kind === 'folder') return [{ ...only, label: `${label}/${only.label}` }];
    return [{ kind: 'folder', path, label, children }];
  });
};
