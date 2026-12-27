import type { GraphRow } from './layout';

const LANE_W = 18;
const NODE_R = 5;
const MIN_LANES = 2;
const MAX_PANE_SHARE = 0.4;
const RAIL_COLOR = 'var(--color-line-strong)';

export const laneX = (col: number): number => 11 + col * LANE_W;

export const graphGutterWidth = (laneCount: number): number => 22 + laneCount * LANE_W;

/** Column a lane renders at once `maxVisibleLanes` folds the tail into a shared rail. */
export const foldedCol = (col: number, laneCount: number, maxVisibleLanes: number): number =>
  laneCount > maxVisibleLanes ? Math.min(col, maxVisibleLanes - 1) : col;

export const isFolded = (col: number, laneCount: number, maxVisibleLanes: number): boolean =>
  laneCount > maxVisibleLanes && col >= maxVisibleLanes - 1;

/** How many original lanes are represented by the shared rail, 0 when nothing is folded. */
export const hiddenLaneCount = (laneCount: number, maxVisibleLanes: number): number =>
  laneCount > maxVisibleLanes ? laneCount - maxVisibleLanes + 1 : 0;

/** The configured cap, lowered when that many lanes would crowd the commit text out of a pane this wide. */
export const lanesThatFit = (paneWidth: number, maxVisibleLanes: number): number =>
  Math.max(MIN_LANES, Math.min(maxVisibleLanes, Math.floor((paneWidth * MAX_PANE_SHARE - graphGutterWidth(0)) / LANE_W)));

/**
 * Lanes to clear before this row's text can start. Sizing every row by the
 * busiest one would leave a wide blank gutter wherever history is linear. The
 * floor keeps text aligned in histories that never go past two lanes.
 */
export const rowLaneCount = (row: GraphRow, laneCount: number, maxVisibleLanes: number): number => {
  const cols = [row, ...row.passThrough, ...row.convergeFrom, ...row.divergeTo].map((edge) => edge.col);
  const used = foldedCol(Math.max(...cols), laneCount, maxVisibleLanes) + 1;
  return Math.max(used, Math.min(MIN_LANES, laneCount));
};

/**
 * One continuous svg for all the rows on screen, not one per row — a per-row
 * fragment leaves a seam at every row boundary (the row's own border cuts
 * across the colored lines), which reads as a broken line instead of a
 * continuous branch. `rowHeight` must match the height of each row rendered
 * alongside it so the two stay pixel-aligned while scrolling together.
 *
 * Beyond `maxVisibleLanes` concurrent lanes, the tail folds onto one shared
 * rail instead of growing the gutter without bound — real branch identity
 * can't survive that fold, so the rail is deliberately never recolored to
 * look like a traced lane. Every lane that stays within the cap renders
 * exactly as it always has.
 */
export const CommitGraph = ({
  rows,
  firstRow = 0,
  rowHeight,
  laneCount,
  maxVisibleLanes,
}: {
  rows: readonly GraphRow[];
  /** Where `rows` starts in the whole list, when only part of it is drawn. */
  firstRow?: number;
  rowHeight: number;
  laneCount: number;
  maxVisibleLanes: number;
}) => {
  const width = graphGutterWidth(Math.min(laneCount, maxVisibleLanes));
  const height = rows.length * rowHeight;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="pointer-events-none absolute left-0"
      style={{ top: firstRow * rowHeight }}
    >
      {rows.map((row, i) => {
        const top = i * rowHeight;
        const mid = top + rowHeight / 2;
        const bottom = top + rowHeight;
        const ownFolded = isFolded(row.col, laneCount, maxVisibleLanes);
        const cx = laneX(foldedCol(row.col, laneCount, maxVisibleLanes));
        const ownColor = ownFolded ? RAIL_COLOR : row.color;

        const seenPass = new Set<number | 'rail'>();
        const seenConverge = new Set<number | 'rail'>();
        const seenDiverge = new Set<number | 'rail'>();

        return (
          <g key={i}>
            {row.passThrough.map((edge) => {
              const folded = isFolded(edge.col, laneCount, maxVisibleLanes);
              const key = folded ? 'rail' : edge.col;
              if (seenPass.has(key)) return null;
              seenPass.add(key);
              const x = laneX(foldedCol(edge.col, laneCount, maxVisibleLanes));
              return folded ? (
                <line
                  key={key}
                  x1={x}
                  y1={top}
                  x2={x}
                  y2={bottom}
                  stroke={RAIL_COLOR}
                  strokeWidth={1.5}
                  strokeOpacity={0.6}
                  strokeDasharray="1 4"
                  strokeLinecap="butt"
                />
              ) : (
                <line key={key} x1={x} y1={top} x2={x} y2={bottom} stroke={edge.color} strokeWidth={2.5} strokeLinecap="round" />
              );
            })}
            <line x1={cx} y1={top} x2={cx} y2={mid} stroke={ownColor} strokeWidth={2.5} strokeLinecap="round" />
            {!row.isRoot && <line x1={cx} y1={mid} x2={cx} y2={bottom} stroke={ownColor} strokeWidth={2.5} strokeLinecap="round" />}
            {row.convergeFrom.map((edge) => {
              const folded = isFolded(edge.col, laneCount, maxVisibleLanes);
              const key = folded ? 'rail' : edge.col;
              if (seenConverge.has(key)) return null;
              seenConverge.add(key);
              const x = laneX(foldedCol(edge.col, laneCount, maxVisibleLanes));
              const color = folded ? RAIL_COLOR : edge.color;
              return (
                <path
                  key={key}
                  d={`M ${x} ${top} C ${x} ${top + rowHeight * 0.3}, ${cx} ${top + rowHeight * 0.3}, ${cx} ${mid}`}
                  stroke={color}
                  strokeWidth={2.5}
                  fill="none"
                  strokeLinecap="round"
                />
              );
            })}
            {row.divergeTo.map((edge) => {
              const folded = isFolded(edge.col, laneCount, maxVisibleLanes);
              const key = folded ? 'rail' : edge.col;
              if (seenDiverge.has(key)) return null;
              seenDiverge.add(key);
              const x = laneX(foldedCol(edge.col, laneCount, maxVisibleLanes));
              const color = folded ? RAIL_COLOR : edge.color;
              return (
                <path
                  key={key}
                  d={`M ${cx} ${mid} C ${cx} ${bottom - rowHeight * 0.3}, ${x} ${bottom - rowHeight * 0.3}, ${x} ${bottom}`}
                  stroke={color}
                  strokeWidth={2.5}
                  fill="none"
                  strokeLinecap="round"
                />
              );
            })}
          </g>
        );
      })}
      {/* nodes in a second pass so a later row's converge curve never paints over an earlier row's dot */}
      {rows.map((row, i) => {
        const folded = isFolded(row.col, laneCount, maxVisibleLanes);
        return (
          <circle
            key={i}
            cx={laneX(foldedCol(row.col, laneCount, maxVisibleLanes))}
            cy={i * rowHeight + rowHeight / 2}
            r={row.isMerge ? NODE_R + 1.5 : NODE_R}
            fill="var(--color-canvas)"
            stroke={folded ? RAIL_COLOR : row.color}
            strokeWidth={2.5}
          />
        );
      })}
    </svg>
  );
};
