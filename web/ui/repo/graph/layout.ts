/** A node in the history DAG; nothing git-specific beyond an id and its parent ids. */
export interface GraphCommitInput {
  id: string;
  parentIds: readonly string[];
}

export interface GraphEdge {
  col: number;
  color: string;
}

export interface GraphRow {
  col: number;
  color: string;
  /** Other lanes whose last commit was this one — two children converging on a shared ancestor. */
  convergeFrom: GraphEdge[];
  /** Extra parents of a merge commit, each continuing in its own lane below this row. */
  divergeTo: GraphEdge[];
  /** Lanes that are simply alive through this row, untouched by this commit. */
  passThrough: GraphEdge[];
  isMerge: boolean;
  isRoot: boolean;
}

export interface GraphLayout {
  rows: GraphRow[];
  laneCount: number;
}

/**
 * Assigns each commit to a column, the way `git log --graph` lays out a DAG: a
 * lane continues in its column via a commit's first parent, a merge's extra
 * parents open new columns (reusing a freed one where possible), and two
 * children that share a parent converge back into a single column at that
 * parent's row. Framework- and git-agnostic by design — a caller (or a test)
 * only needs an id and a parent-id list per commit, in the order the history
 * is displayed (newest first).
 *
 * Every row also reports its `passThrough` lanes: columns alive at that point
 * in history but untouched by the row's own commit. Skipping that bookkeeping
 * is what makes a graph read as disconnected dashes instead of continuous
 * branch lines when it's rendered as a single, row-indexed drawing surface.
 */
export function layoutGraph(commits: readonly GraphCommitInput[], palette: readonly string[]): GraphLayout {
  if (palette.length === 0) throw new Error('layoutGraph requires a non-empty palette');

  const lanes: (string | null)[] = [];
  const colors: (string | null)[] = [];
  let colorIdx = 0;
  const nextColor = () => palette[colorIdx++ % palette.length]!;

  const rows: GraphRow[] = commits.map((commit) => {
    const lanesBefore = lanes.slice();
    const colorsBefore = colors.slice();

    let col = lanes.indexOf(commit.id);
    if (col === -1) {
      col = lanes.indexOf(null);
      if (col === -1) {
        col = lanes.length;
        lanes.push(null);
        colors.push(null);
      }
    }
    if (colors[col] == null) colors[col] = nextColor();
    const color = colors[col]!;

    const convergeFrom: GraphEdge[] = [];
    lanes.forEach((laneHead, i) => {
      if (i !== col && laneHead === commit.id) convergeFrom.push({ col: i, color: colors[i]! });
    });
    for (const edge of convergeFrom) {
      lanes[edge.col] = null;
      colors[edge.col] = null;
    }

    // This commit's own column is claimed for its first parent *before* the
    // diverge loop below looks for a free column — otherwise a commit that is
    // both a brand-new lane (nothing above it in the window points to it, e.g.
    // HEAD itself is a merge) and a merge would see its own still-`null` slot
    // as "free" and hand it to its second parent instead of opening a new one.
    const firstParent = commit.parentIds[0];
    lanes[col] = firstParent ?? null;
    if (!firstParent) colors[col] = null;

    const divergeTo: GraphEdge[] = [];
    for (let k = 1; k < commit.parentIds.length; k++) {
      const parentId = commit.parentIds[k]!;
      let pcol = lanes.indexOf(parentId);
      if (pcol === -1) {
        pcol = lanes.indexOf(null);
        if (pcol === -1) {
          pcol = lanes.length;
          lanes.push(null);
          colors.push(null);
        }
      }
      lanes[pcol] = parentId;
      if (colors[pcol] == null) colors[pcol] = nextColor();
      divergeTo.push({ col: pcol, color: colors[pcol]! });
    }

    const convergeCols = new Set(convergeFrom.map((e) => e.col));
    const passThrough: GraphEdge[] = [];
    lanesBefore.forEach((laneHead, i) => {
      if (i !== col && laneHead != null && !convergeCols.has(i)) passThrough.push({ col: i, color: colorsBefore[i]! });
    });

    return {
      col,
      color,
      convergeFrom,
      divergeTo,
      passThrough,
      isMerge: commit.parentIds.length > 1,
      isRoot: commit.parentIds.length === 0,
    };
  });

  return { rows, laneCount: Math.max(1, lanes.length) };
}
