import type { GitVersion } from '../shared/model';

/** Accepts "git version 2.43.0", "git version 2.39.3 (Apple Git-145)", "git version 2.45.1.windows.1". */
export const parseGitVersion = (output: string): GitVersion | null => {
  const match = /git version (\d+)\.(\d+)(?:\.(\d+))?/.exec(output);
  return match ? { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3] ?? 0) } : null;
};

export const atLeast = (version: GitVersion | null, major: number, minor: number): boolean =>
  version !== null && (version.major > major || (version.major === major && version.minor >= minor));
