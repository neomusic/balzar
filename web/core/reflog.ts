import type { ReflogEntry } from '../shared/model';
import { git, LOG_FIELDS, parseLog, type GitContext } from './git';

const REFLOG_LIMIT = 500;

/** Where `ref` has pointed, newest first. With `--date`, `%gd` gives the time of each move instead of its number. */
export const readReflog = async (ctx: GitContext, ref: string): Promise<ReflogEntry[]> => {
  const format = [...LOG_FIELDS, '%gd', '%gs'].join('%x1f') + '%x1e';
  const raw = await git(ctx, ['log', '--walk-reflogs', '--date=iso-strict', `--format=${format}`, `-n${REFLOG_LIMIT}`, ref, '--']);
  const commits = parseLog(raw);
  return raw
    .split('\x1e')
    .filter((record) => record.trim())
    .map((record, i) => {
      const [selector = '', action = ''] = record.split('\x1f').slice(LOG_FIELDS.length);
      return { commit: commits[i]!, action, at: /@\{(.+)\}$/.exec(selector)?.[1] ?? commits[i]!.date };
    });
};
