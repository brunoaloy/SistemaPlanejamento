import { useEffect, useRef } from 'react';
import { useKept } from './keep';

export function useTableWindow<T>(rows: T[], resetKey: string, keep = '') {
  const [page, setPage] = useKept(keep && keep + '.page', 0),
    [pageSize, setPageSize] = useKept(keep && keep + '.size', 25);
  const lastKey = useRef(resetKey);
  useEffect(() => {
    if (lastKey.current === resetKey) return;
    lastKey.current = resetKey;
    setPage(0);
  }, [resetKey]);
  const current = Math.min(page, Math.max(0, Math.ceil(rows.length / pageSize) - 1));
  const visible = rows.slice(current * pageSize, (current + 1) * pageSize);
  return {
    visible,
    pagination: {
      page: current,
      pageSize,
      total: rows.length,
      visibleCount: visible.length,
      onPage: setPage,
      onPageSize: (size: number) => {
        setPageSize(size);
        setPage(0);
      },
    },
  };
}
