import { EditorBehaviour, GitBehaviour } from "../shared/model";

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
