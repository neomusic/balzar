import type { Commit, Project } from '../../shared/model';
import { appMenuModel, REPO_TARGET, repoActionsById, type AppMenuEntry, type CommandContext } from '../actions/appMenu';
import { availabilityOf } from '../actions/build';
import { commitActions } from '../actions/commit';
import type { Action, ActionContext, Target, TargetOf } from '../actions/types';
import { fuzzyScore } from './fuzzy';

export interface PaletteItem {
  id: string;
  label: string;
  /** What it is, or what it acts on. */
  detail: string;
  accelerator?: string;
  /** Why it cannot be chosen now. */
  unavailable?: string;
  run: () => void;
}

const fromActions = <K extends Target['kind']>(
  actions: readonly Action<K>[],
  target: TargetOf<K>,
  ctx: ActionContext,
  detail: string,
  parent = '',
): PaletteItem[] =>
  actions.flatMap((action) => {
    if (action.visible && !action.visible(target, ctx.facts)) return [];
    const label = parent + action.label(target, ctx.facts);
    if (action.children) return fromActions(action.children, target, ctx, detail, `${label}: `);
    const available = availabilityOf(action, target, ctx.facts);
    return [
      {
        id: action.id,
        label: action.opensDialog ? `${label}…` : label,
        detail,
        accelerator: action.accelerator,
        ...(available === true ? {} : { unavailable: available }),
        run: () => void action.run?.(target, ctx),
      },
    ];
  });

/** Everything in the menu bar, and with commits selected everything their context menu offers. */
export const commandItems = (
  commandCtx: CommandContext,
  ctx: ActionContext | null,
  os: 'windows' | 'macos' | 'linux',
  canUpdate = false,
): PaletteItem[] => {
  const selection = ctx?.facts.selection ?? [];
  const items = new Map<string, PaletteItem>();
  const add = (item: PaletteItem) => {
    // Help and View both have the shortcuts.
    if (![...items.values()].some((other) => other.label === item.label && other.detail === item.detail)) items.set(item.id, item);
  };
  const walk = (entries: readonly AppMenuEntry[], menu: string) => {
    for (const entry of entries) {
      if (entry.kind === 'submenu') walk(entry.entries, entry.label);
      else if (entry.kind === 'command' && entry.id !== 'app.palette') {
        const detail = entry.id === 'app.shortcuts.help' ? 'View' : menu;
        add({ id: entry.id, label: entry.label, detail, accelerator: entry.accelerator, run: () => void entry.run(commandCtx) });
      } else if (entry.kind === 'action' && ctx) {
        // The commits' own actions, below, say more than these stand-ins.
        if (selection.length && entry.id.startsWith('repo.commit.')) continue;
        for (const item of fromActions([repoActionsById.get(entry.id)!], REPO_TARGET, ctx, menu)) add(item);
      }
    }
  };
  walk(appMenuModel(os, canUpdate), '');
  if (ctx && selection.length) {
    const detail = selection.length === 1 ? selection[0]!.shortHash : `${selection.length} commits`;
    for (const item of fromActions(commitActions, { kind: 'commits', commits: [...selection] }, ctx, detail)) add(item);
  }
  return [...items.values()];
};

export const branchItems = (ctx: ActionContext): PaletteItem[] => {
  const { operation, overview } = ctx.facts;
  return overview.branches
    .filter((branch) => !branch.current)
    .map((branch) => ({
      id: `branch:${branch.name}`,
      label: branch.name,
      detail: branch.remote ? 'Checkout as local branch' : 'Checkout',
      ...(operation && operation.kind !== 'squash' ? { unavailable: `Finish or abort the ${operation.kind} in progress first` } : {}),
      run: () => void ctx.repo.requestSwitch({ kind: 'branch', name: branch.name }),
    }));
};

export const projectItems = (projects: readonly Project[], openId: string | undefined, open: (project: Project) => void): PaletteItem[] =>
  projects
    .filter((project) => project.id !== openId)
    .map((project) => ({ id: `project:${project.id}`, label: project.name, detail: 'Open repository', run: () => open(project) }));

export const commitItems = (commits: readonly Commit[], ctx: ActionContext): PaletteItem[] =>
  commits.map((commit) => ({
    id: `commit:${commit.hash}`,
    label: commit.subject,
    detail: `${commit.shortHash} · ${commit.authorName}`,
    run: () => ctx.repo.setView({ kind: 'history', commit }),
  }));

/** Best match first. What cannot be chosen goes after everything that can. */
export const rank = (items: readonly PaletteItem[], query: string, limit: number): PaletteItem[] =>
  items
    .flatMap((item) => {
      const score = fuzzyScore(query, item.label);
      return score === null ? [] : [{ item, score: query.trim() ? score : 0 }];
    })
    .sort((a, b) => Number(!!a.item.unavailable) - Number(!!b.item.unavailable) || b.score - a.score)
    .slice(0, limit)
    .map(({ item }) => item);
