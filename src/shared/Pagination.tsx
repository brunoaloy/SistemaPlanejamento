type PaginationProps = {
  label: string;
  page: number;
  pageSize: number;
  total: number;
  visibleCount: number;
  loading?: boolean;
  onPage: (page: number) => void;
  onPageSize: (size: number) => void;
};
export function RecordsPagination({
  label,
  page,
  pageSize,
  total,
  visibleCount,
  loading = false,
  onPage,
  onPageSize,
}: PaginationProps) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const first = page * pageSize + 1;
  return (
    <nav className="db-pagination" aria-label={label}>
      <span role="status">
        {loading
          ? 'Carregando registros…'
          : total
            ? `${first.toLocaleString('pt-BR')}–${(first + visibleCount - 1).toLocaleString('pt-BR')} de ${total.toLocaleString('pt-BR')}`
            : '0 registros'}
      </span>
      <label>
        Itens por página
        <select value={pageSize} disabled={loading} onChange={e => onPageSize(Number(e.target.value))}>
          {[10, 25, 50, 100].map(size => (
            <option key={size} value={size}>
              {size}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        aria-label="Primeira página"
        disabled={loading || page === 0}
        onClick={() => onPage(0)}
      >
        «
      </button>
      <button type="button" disabled={loading || page === 0} onClick={() => onPage(page - 1)}>
        Anterior
      </button>
      <strong>
        Página {page + 1} de {pageCount.toLocaleString('pt-BR')}
      </strong>
      <button type="button" disabled={loading || page + 1 >= pageCount} onClick={() => onPage(page + 1)}>
        Próxima
      </button>
      <button
        type="button"
        aria-label="Última página"
        disabled={loading || page + 1 >= pageCount}
        onClick={() => onPage(pageCount - 1)}
      >
        »
      </button>
    </nav>
  );
}
