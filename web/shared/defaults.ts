import type { EditorBehaviour, GitBehaviour } from './model';

/** Defaults taken from the settings file written by the reference client (see MECHANICS.md). */
export const GIT_DEFAULTS: GitBehaviour = {
  fetchAllRemotes: false,
  fetchPrune: false,
  fetchAllTags: false,
  pullRebase: false,
  pushAllTags: false,
  stashIncludeUntracked: false,
  applyStashDelete: false,
  createBranchCheckout: false,
  discardWithoutAsking: false,
  confirmEmptyCommits: true,
};

export const EDITOR_DEFAULTS: EditorBehaviour = {
  subjectLimit: 50,
  bodyLineLimit: 72,
  showSubjectCounter: false,
  showGuide: true,
};

export interface MessageCheck {
  subjectLength: number;
  subjectTooLong: boolean;
  longBodyLines: number[];
}

/** Line numbers are 1-based and count the subject as line 1. */
export function checkMessage(message: string, editor: EditorBehaviour): MessageCheck {
  const [subject = '', ...rest] = message.split(/\r?\n/);
  const longBodyLines = rest.flatMap((line, i) => (line.length > editor.bodyLineLimit ? [i + 2] : []));
  return { subjectLength: subject.length, subjectTooLong: subject.length > editor.subjectLimit, longBodyLines };
}
