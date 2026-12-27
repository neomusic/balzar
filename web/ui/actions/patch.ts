import type { ActionContext } from './types';

const basename = (path: string): string => path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1);

/** `save` resolves to where the patch went, or null if the user changed their mind. */
export const savePatch = async (ctx: ActionContext, save: () => Promise<string | null>): Promise<void> => {
  const file = await ctx.repo.act(save);
  if (file) ctx.notify('success', `Saved ${basename(file)}`, { label: 'Show', run: () => void ctx.api.revealInFolder(file) });
};
