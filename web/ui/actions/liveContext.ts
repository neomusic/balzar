import { useEffect } from 'react';
import { useActionContext } from './useContextMenu';
import type { ActionContext } from './types';

let liveContext: ActionContext | null = null;

/** Where native menu click handlers — registered once, outside React — reach the open repository, if any. */
export const getLiveActionContext = (): ActionContext | null => liveContext;

export const usePublishLiveActionContext = (onPublish: () => void): void => {
  const ctx = useActionContext();

  useEffect(() => {
    liveContext = ctx;
    onPublish();
  }, [ctx, onPublish]);

  useEffect(
    () => () => {
      liveContext = null;
      onPublish();
    },
    [onPublish],
  );
};
