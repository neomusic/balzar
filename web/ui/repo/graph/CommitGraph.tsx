import type { GraphRow } from './layout';

const LANE_W = 18;
const NODE_R = 5;

export function laneX(col: number): number {
  return 11 + col * LANE_W;
}

export function graphGutterWidth(laneCount: number): number {
  return 22 + laneCount * LANE_W;
}

/**
 * One continuous svg for the whole commit list, not one per row — a per-row
 * fragment leaves a seam at every row boundary (the row's own border cuts
 * across the colored lines), which reads as a broken line instead of a
 * continuous branch. `rowHeight` must match the height of each row rendered
 * alongside it so the two stay pixel-aligned while scrolling together.
 */
export function CommitGraph({ rows, rowHeight, laneCount }: { rows: readonly GraphRow[]; rowHeight: number; laneCount: number }) {
  const width = graphGutterWidth(laneCount);
  const height = rows.length * rowHeight;

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="block shrink-0">
      {rows.map((row, i) => {
        const top = i * rowHeight;
        const mid = top + rowHeight / 2;
        const bottom = top + rowHeight;
        const cx = laneX(row.col);
        return (
          <g key={i}>
            {row.passThrough.map((edge) => (
              <line
                key={edge.col}
                x1={laneX(edge.col)}
                y1={top}
                x2={laneX(edge.col)}
                y2={bottom}
                stroke={edge.color}
                strokeWidth={2.5}
                strokeLinecap="round"
              />
            ))}
            <line x1={cx} y1={top} x2={cx} y2={mid} stroke={row.color} strokeWidth={2.5} strokeLinecap="round" />
            {!row.isRoot && <line x1={cx} y1={mid} x2={cx} y2={bottom} stroke={row.color} strokeWidth={2.5} strokeLinecap="round" />}
            {row.convergeFrom.map((edge) => {
              const x = laneX(edge.col);
              return (
                <path
                  key={edge.col}
                  d={`M ${x} ${top} C ${x} ${top + rowHeight * 0.3}, ${cx} ${top + rowHeight * 0.3}, ${cx} ${mid}`}
                  stroke={edge.color}
                  strokeWidth={2.5}
                  fill="none"
                  strokeLinecap="round"
                />
              );
            })}
            {row.divergeTo.map((edge) => {
              const x = laneX(edge.col);
              return (
                <path
                  key={edge.col}
                  d={`M ${cx} ${mid} C ${cx} ${bottom - rowHeight * 0.3}, ${x} ${bottom - rowHeight * 0.3}, ${x} ${bottom}`}
                  stroke={edge.color}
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
      {rows.map((row, i) => (
        <circle
          key={i}
          cx={laneX(row.col)}
          cy={i * rowHeight + rowHeight / 2}
          r={row.isMerge ? NODE_R + 1.5 : NODE_R}
          fill="var(--color-canvas)"
          stroke={row.color}
          strokeWidth={2.5}
        />
      ))}
    </svg>
  );
}
