import { useCallback, useEffect } from 'react';
import { useSearchParams } from 'react-router';

const PARAM = 'page';

export function readPage(value: string | null): number {
  const page = Number(value);
  return Number.isInteger(page) && page > 1 ? page : 1;
}

export function lastPage(total: number, limit: number): number {
  return Math.max(1, Math.ceil(total / limit));
}

export function usePageParam(limit: number, total: number | undefined) {
  const [params, setParams] = useSearchParams();
  const page = readPage(params.get(PARAM));

  const setPage = useCallback(
    (next: number, options?: { replace?: boolean }) =>
      setParams(
        (current) => {
          const updated = new URLSearchParams(current);
          if (next > 1) updated.set(PARAM, String(next));
          else updated.delete(PARAM);
          return updated;
        },
        { replace: options?.replace },
      ),
    [setParams],
  );

  useEffect(() => {
    if (total === undefined) return;
    const last = lastPage(total, limit);
    if (page > last) void setPage(last, { replace: true });
  }, [page, total, limit, setPage]);

  return { page, offset: (page - 1) * limit, setPage };
}
