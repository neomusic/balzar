import type { RewriteRange } from '../../shared/model';
import { useRepo } from './RepoProvider';

const SIGNING_PROMPTS_WORTH_A_WARNING = 3;

/** Rewriting needs a clean working copy, so whatever is in it is put aside meanwhile. */
export const useAutostash = (): boolean => {
  const { overview } = useRepo();
  return overview?.status.changes.some((c) => c.worktree !== 'untracked') ?? false;
};

/** What rewriting a range has in store, for the user to know beforehand. */
export const RewriteWarnings = ({ range, movesStacked = false }: { range: RewriteRange; movesStacked?: boolean }) => {
  const { identity } = useRepo();
  const autostash = useAutostash();
  const { published, commits, stackedBranches } = range;
  const signed = identity !== undefined && identity.signing !== 'none' && commits.length > SIGNING_PROMPTS_WORTH_A_WARNING;
  return (
    <div className="flex flex-col gap-1.5 text-[11.5px] text-muted empty:hidden">
      {published > 0 && (
        <span className="text-warning">
          {`${published} of the rewritten commits ${published === 1 ? 'is' : 'are'} already on a remote. You will need to force-push afterwards.`}
        </span>
      )}
      {movesStacked && stackedBranches.length > 0 && (
        <span>{`${stackedBranches.join(', ')}, stacked on this branch, will move along.`}</span>
      )}
      {autostash && <span>Your uncommitted changes are put aside and brought back at the end.</span>}
      {signed && <span>{`Every rewritten commit is signed again, so you may be asked to approve ${commits.length} signatures.`}</span>}
    </div>
  );
};
