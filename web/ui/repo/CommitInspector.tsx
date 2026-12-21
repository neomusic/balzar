import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { Commit } from '../../shared/model';
import { Avatar, Badge, CopyButton, type BadgeTone } from '../components';
import { useApp } from '../context';
import { cx } from '../cx';
import { Icon } from '../icons';
import type { GraphRow } from './graph/layout';

function splitRefs(refs: readonly string[]): { tags: string[]; branches: string[]; headNames: Set<string> } {
  const tags: string[] = [];
  const branches: string[] = [];
  const headNames = new Set<string>();
  for (const ref of refs) {
    if (ref.startsWith('tag: ')) {
      tags.push(ref.slice(5));
      continue;
    }
    const name = ref.replace(/^HEAD -> /, '');
    branches.push(name);
    if (ref.startsWith('HEAD')) headNames.add(name);
  }
  return { tags, branches, headNames };
}

function refTone(name: string, headNames: Set<string>): BadgeTone {
  return headNames.has(name) ? 'head' : 'accent';
}

const NEUTRAL_PARENT_COLOR = 'var(--color-muted)';

interface ParentLine {
  hash: string;
  shortHash: string;
  subject: string | null;
  color: string;
}

/**
 * The commit-detail "inspector": a dense property grid rather than big
 * uppercase sections. Parent hashes jump straight to that commit when it's in
 * the loaded window; "also contained in" is a live, on-demand git query kept
 * visually distinct from "refs at this commit" — one is an exact pointer, the
 * other is inferred ancestry, and conflating them would misrepresent both.
 */
export function CommitInspector({
  projectId,
  commit,
  graphRow,
  commitsByHash,
  onJump,
}: {
  projectId: string;
  commit: Commit;
  graphRow?: GraphRow;
  commitsByHash: Map<string, Commit>;
  onJump(hash: string): void;
}) {
  const { api } = useApp();
  const [contained, setContained] = useState<string[] | null>(null);

  useEffect(() => {
    let live = true;
    setContained(null);
    api.branchesContaining(projectId, commit.hash).then(
      (branches) => live && setContained(branches),
      () => live && setContained([]),
    );
    return () => {
      live = false;
    };
  }, [api, projectId, commit.hash]);

  const parents: ParentLine[] = commit.parents.map((hash, idx) => {
    const known = commitsByHash.get(hash);
    const color = graphRow
      ? idx === 0
        ? graphRow.color
        : (graphRow.divergeTo[idx - 1]?.color ?? graphRow.color)
      : NEUTRAL_PARENT_COLOR;
    return { hash, shortHash: known?.shortHash ?? hash.slice(0, 7), subject: known?.subject ?? null, color };
  });

  const { tags, branches, headNames } = splitRefs(commit.refs);
  const exactNames = new Set([...tags, ...branches]);
  const alsoOn = (contained ?? []).filter((name) => !exactNames.has(name));

  return (
    <div className="select-text">
      <div className="border-b border-line px-4 py-3.5">
        <div className="flex items-center gap-2">
          <Avatar name={commit.authorName} />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold">{commit.subject}</div>
            <div className="text-muted">
              {commit.authorName} &lt;{commit.authorEmail}&gt; · {new Date(commit.date).toLocaleString()}
            </div>
          </div>
          <span className="font-mono text-xs text-muted">{commit.shortHash}</span>
          <CopyButton value={commit.hash} />
        </div>
        {commit.body && <pre className="mt-2.5 mb-0 font-mono text-xs whitespace-pre-wrap text-muted">{commit.body}</pre>}
      </div>

      <div className="px-4 py-1">
        <InspectorRow label="Commit">
          <HashValue hash={commit.hash} />
        </InspectorRow>
        <InspectorRow label={commit.parents.length > 1 ? 'Parents' : 'Parent'}>
          {parents.length === 0 ? (
            <span className="text-faint">— none (root commit)</span>
          ) : (
            <div className="flex flex-col gap-1.5">
              {parents.map((p) => {
                const clickable = commitsByHash.has(p.hash);
                return (
                  <div
                    key={p.hash}
                    onClick={clickable ? () => onJump(p.hash) : undefined}
                    className={cx('flex min-w-0 items-center gap-2', clickable && 'cursor-pointer group')}
                  >
                    <span className="size-[7px] shrink-0 rounded-full" style={{ background: p.color }} />
                    <span className={cx('shrink-0 font-mono text-[11.5px]', clickable && 'group-hover:underline')}>{p.shortHash}</span>
                    {p.subject && <span className="truncate text-xs text-faint">{p.subject}</span>}
                  </div>
                );
              })}
            </div>
          )}
        </InspectorRow>
        <InspectorRow label="Tree">
          <HashValue hash={commit.treeHash} muted />
        </InspectorRow>
      </div>

      <div className="mx-4 border-t border-line" />

      <div className="flex flex-col gap-2 px-4 py-3">
        {branches.length > 0 && (
          <BranchLine icon="branch">
            {branches.map((name) => (
              <Badge key={name} tone={refTone(name, headNames)}>
                {name}
              </Badge>
            ))}
          </BranchLine>
        )}
        {tags.length > 0 && (
          <BranchLine icon="tag">
            {tags.map((name) => (
              <Badge key={name} tone="warning">
                {name}
              </Badge>
            ))}
          </BranchLine>
        )}
        <BranchLine icon="layers">
          {contained === null ? (
            <span className="text-faint">Checking other branches…</span>
          ) : alsoOn.length > 0 ? (
            <span className="text-muted">also on {alsoOn.join(', ')}</span>
          ) : (
            <span className="text-faint">not on any other branch</span>
          )}
        </BranchLine>
      </div>
    </div>
  );
}

function InspectorRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[70px_1fr] gap-2.5 border-b border-line/50 py-[7px] last:border-b-0">
      <div className="pt-0.5 text-faint">{label}</div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function HashValue({ hash, muted }: { hash: string; muted?: boolean }) {
  return (
    <div className="flex items-center gap-1.5">
      <span className={cx('font-mono text-[11.5px] break-all', muted ? 'text-faint' : 'text-fg')}>{hash}</span>
      <CopyButton value={hash} />
    </div>
  );
}

function BranchLine({ icon, children }: { icon: 'branch' | 'tag' | 'layers'; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="shrink-0 text-faint">
        <Icon name={icon} size={14} />
      </span>
      <div className="flex flex-wrap items-center gap-1.5">{children}</div>
    </div>
  );
}
