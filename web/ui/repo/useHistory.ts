import { useCallback, useEffect, useRef, useState } from 'react';
import type { HistoryPage } from '../../shared/model';
import { useApp } from '../context';

const PAGE_SIZE = 500;

/** Loads history a page at a time. A new `version` reloads as much as was already on screen, so the scroll position survives. */
export const useHistory = (projectId: string, ref: string | undefined, version: number) => {
  const { api, notify } = useApp();
  const [page, setPage] = useState<HistoryPage | null>(null);
  const loaded = useRef(0);
  loaded.current = page?.commits.length ?? 0;
  const source = `${projectId}\n${ref ?? ''}`;
  const shownSource = useRef(source);
  const generation = useRef(0);
  const loadingMore = useRef(false);

  useEffect(() => {
    const sameSource = shownSource.current === source;
    shownSource.current = source;
    if (!sameSource) setPage(null);
    const current = ++generation.current;
    const limit = sameSource ? Math.max(PAGE_SIZE, loaded.current) : PAGE_SIZE;
    api.history(projectId, { ref, skip: 0, limit }).then(
      (next) => current === generation.current && setPage(next),
      (e: unknown) => notify('error', String(e)),
    );
    return () => {
      generation.current++;
    };
  }, [api, notify, projectId, ref, source, version]);

  const loadMore = useCallback(() => {
    if (!page?.hasMore || loadingMore.current) return;
    loadingMore.current = true;
    const current = generation.current;
    api
      .history(projectId, { ref, skip: page.commits.length, limit: PAGE_SIZE })
      .then(
        (next) => {
          if (current !== generation.current) return;
          // Commits made outside the app since the first page shift the rest down, and would repeat.
          const known = new Set(page.commits.map((c) => c.hash));
          setPage({ commits: [...page.commits, ...next.commits.filter((c) => !known.has(c.hash))], hasMore: next.hasMore });
        },
        (e: unknown) => notify('error', String(e)),
      )
      .finally(() => {
        loadingMore.current = false;
      });
  }, [api, notify, page, projectId, ref]);

  return { page, loadMore };
};
