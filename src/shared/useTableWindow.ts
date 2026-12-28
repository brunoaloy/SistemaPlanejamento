import { useState, useEffect } from 'react';

export function useTableWindow<T>(rows: T[], resetKey: string) {
  const [page, setPage] = useState(0),
    [pageSize, setPageSize] = useState(25);
  useEffect(() => setPage(0), [resetKey]);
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
