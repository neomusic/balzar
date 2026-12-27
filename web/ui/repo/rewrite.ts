import type { Commit, RewriteEntry } from '../../shared/model';

export type StepAction = 'pick' | 'reword' | 'edit' | 'squash' | 'fixup' | 'drop';

export interface Step {
  commit: Commit;
  action: StepAction;
}

export const messageOf = (commit: Commit): string => (commit.body ? `${commit.subject}\n\n${commit.body}` : commit.subject);

const folds = (action: StepAction): boolean => action === 'squash' || action === 'fixup';

/** A commit that stays, with the ones folded into it. A dropped commit does not break a group up. */
export interface Group {
  /** Undefined when the first commit left has none before it to go into. */
  head: Step | undefined;
  folded: Step[];
  /** What Git would suggest, or null when the head simply keeps its own message. */
  suggested: string | null;
}

export const groupsOf = (steps: readonly Step[]): Group[] => {
  const groups: { head: Step | undefined; folded: Step[] }[] = [];
  for (const step of steps) {
    if (step.action === 'drop') continue;
    if (!folds(step.action)) groups.push({ head: step, folded: [] });
    else if (groups.length) groups.at(-1)!.folded.push(step);
    else groups.push({ head: undefined, folded: [step] });
  }
  return groups.map(({ head, folded }) => {
    const squashed = folded.filter((s) => s.action === 'squash');
    // Someone who stops at a commit to change it writes the message there.
    const asks = head && head.action !== 'edit' && (head.action === 'reword' || squashed.length > 0);
    return { head, folded, suggested: asks ? [head, ...squashed].map((s) => messageOf(s.commit)).join('\n\n') : null };
  });
};

/** `messages` holds what the user wrote, by the hash of the commit at the head of each group. */
export const entriesOf = (steps: readonly Step[], messages: Readonly<Record<string, string>>): RewriteEntry[] => {
  const suggested = new Map(groupsOf(steps).map((group) => [group.head?.commit.hash, group.suggested]));
  return steps.map(({ commit, action }) => {
    const message = suggested.get(commit.hash) == null ? undefined : (messages[commit.hash] ?? suggested.get(commit.hash)!);
    return {
      hash: commit.hash,
      action: action === 'reword' ? 'pick' : action === 'squash' ? 'fixup' : action,
      ...(message !== undefined && message !== messageOf(commit) ? { message } : {}),
    };
  });
};

/** Why these steps cannot run; null when they can. */
export const problemWith = (steps: readonly Step[], messages: Readonly<Record<string, string>>): string | null => {
  const groups = groupsOf(steps);
  if (!groups.length) return 'At least one commit has to stay.';
  if (!groups[0]!.head) return 'The first commit has none before it to go into.';
  const blank = groups.some(({ head, suggested }) => suggested !== null && !(messages[head!.commit.hash] ?? suggested).trim());
  return blank ? 'Every commit needs a message.' : null;
};

export const isUnchanged = (steps: readonly Step[], original: readonly Commit[]): boolean =>
  steps.every(({ commit, action }, i) => action === 'pick' && commit.hash === original[i]?.hash);

export const moveStep = (steps: readonly Step[], from: number, to: number): Step[] => {
  const next = [...steps];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
};
