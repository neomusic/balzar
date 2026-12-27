import { useEffect, useState } from 'react';

const DELAY_MS = 150;

/** Loads what a dialog previews, debounced while its input changes; a null `load` means there is nothing to look up yet. */
export const usePreview = <T>(load: (() => Promise<T>) | null, key: string): { preview: T | null; error: string | null } => {
  const [state, setState] = useState<{ preview: T | null; error: string | null }>({ preview: null, error: null });

  useEffect(() => {
    setState({ preview: null, error: null });
    if (!load) return;
    let live = true;
    const timer = setTimeout(() => {
      load().then(
        (preview) => live && setState({ preview, error: null }),
        (e: unknown) => live && setState({ preview: null, error: e instanceof Error ? e.message : String(e) }),
      );
    }, DELAY_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // `load` is a fresh closure on every render; `key` names everything it depends on.
  }, [key]);

  return state;
};
