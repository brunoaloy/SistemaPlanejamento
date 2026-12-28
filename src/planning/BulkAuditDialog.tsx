import { useState, useEffect } from 'react';
import { br } from '../calendarDates';
import { shutdownLabels, type ShutdownMode } from './models';
import { X } from 'lucide-react';

type BulkAuditResponse = {
  page: number;
  total: number;
  page_size: number;
  batches: {
    batch_id: string;
    operation: string;
    actor: string;
    changed_at: string;
    count: number;
    changes: {
      id: number;
      order: string;
      occurrence: string;
      team: string;
      before: Record<string, string>;
      after: Record<string, string>;
    }[];
  }[];
};
const bulkFieldNames: Record<string, string> = {
  scheduled_date: 'Data de programação',
  completion_date: 'Data de conclusão',
  team_code: 'Equipe',
  si: 'SI',
  authorization: 'SI',
  shutdown_mode: 'Desligamento',
  support_teams: 'Equipes do desligamento',
  status: 'Status',
  month: 'Mês',
};

export function BulkAuditDialog({ onClose }: { onClose: () => void }) {
  const [filters, setFilters] = useState({ order: '', team: '', start: '', end: '' });
  const [query, setQuery] = useState({ ...filters, page: 0 });
  const [result, setResult] = useState<BulkAuditResponse | null>(null);
  const [loading, setLoading] = useState(true),
    [error, setError] = useState('');
  useEffect(() => {
    const request = new AbortController();
    async function load() {
      setLoading(true);
      setError('');
      try {
        const response = await fetch(
          `/api/bulk-change-audit?${new URLSearchParams({ ...query, page: String(query.page) })}`,
          { signal: request.signal }
        );
        const data = await response.json();
        if (!response.ok) throw Error(data.error || 'Falha ao consultar o histórico.');
        if (!request.signal.aborted) setResult(data);
      } catch (e) {
        if (!request.signal.aborted) {
          setResult(null);
          setError(e instanceof Error ? e.message : 'Falha ao consultar o histórico.');
        }
      } finally {
        if (!request.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => request.abort();
  }, [query]);

  function display(field: string, value: string) {
    return value
      ? field.endsWith('_date')
        ? br(value)
        : field === 'shutdown_mode'
          ? shutdownLabels[value as ShutdownMode] || value
          : value
      : '—';
  }
  return (
    <div className="overlay" onClick={onClose}>
      <section
        className="modal bulk-audit-modal"
        aria-labelledby="bulk-audit-title"
        role="dialog"
        aria-modal="true"
        onClick={event => event.stopPropagation()}
        onKeyDown={event => {
          if (event.key === 'Escape') onClose();
        }}
      >
        <div className="modalhead">
          <h2 id="bulk-audit-title">Histórico de alterações em massa</h2>
          <button type="button" aria-label="Fechar histórico" onClick={onClose}>
            <X />
          </button>
        </div>
        <form
          className="bulk-audit-filters"
          onSubmit={event => {
            event.preventDefault();
            setQuery({ ...filters, page: 0 });
          }}
        >
          <label>
            Ordem ou ocorrência
            <input
              autoFocus
              value={filters.order}
              onChange={event => setFilters({ ...filters, order: event.target.value })}
            />
          </label>
          <label>
            Equipe
            <input
              value={filters.team}
              onChange={event => setFilters({ ...filters, team: event.target.value })}
            />
          </label>
          <label>
            De
            <input
              type="date"
              value={filters.start}
              onChange={event => setFilters({ ...filters, start: event.target.value })}
            />
          </label>
          <label>
            Até
            <input
              type="date"
              value={filters.end}
              onChange={event => setFilters({ ...filters, end: event.target.value })}
            />
          </label>
          <button className="primary" type="submit">
            Filtrar
          </button>
        </form>
        {loading ? (
          <p role="status">Consultando histórico…</p>
        ) : error ? (
          <p className="warning" role="alert">
            {error}
          </p>
        ) : (
          result && (
            <>
              <div className="bulk-audit-results">
                {result.batches.length === 0 && <p>Nenhum lote encontrado para os filtros informados.</p>}
                {result.batches.map(batch => (
                  <details key={batch.batch_id}>
                    <summary>
                      <b>{batch.operation}</b> · {new Date(batch.changed_at).toLocaleString('pt-BR')} ·{' '}
                      {batch.actor} · {batch.changes.length} de {batch.count} registros
                    </summary>
                    <div className="tablewrap">
                      <table>
                        <thead>
                          <tr>
                            <th>Ordem / ocorrência</th>
                            <th>Equipe</th>
                            <th>Campo</th>
                            <th>Antes</th>
                            <th>Depois</th>
                          </tr>
                        </thead>
                        <tbody>
                          {batch.changes.flatMap(change =>
                            Object.entries(change.after).map(([field, value]) => (
                              <tr key={`${change.id}-${field}`}>
                                <td>{change.order || change.occurrence || '—'}</td>
                                <td>{change.team || '—'}</td>
                                <td>{bulkFieldNames[field] || field}</td>
                                <td>{display(field, change.before[field])}</td>
                                <td>{display(field, value)}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </details>
                ))}
              </div>
              <div className="confirmrow">
                <button
                  type="button"
                  disabled={result.page === 0}
                  onClick={() => setQuery({ ...query, page: result.page - 1 })}
                >
                  Anterior
                </button>
                <span>{result.total} lote(s) encontrado(s)</span>
                <button
                  type="button"
                  disabled={(result.page + 1) * result.page_size >= result.total}
                  onClick={() => setQuery({ ...query, page: result.page + 1 })}
                >
                  Próxima
                </button>
              </div>
            </>
          )
        )}
      </section>
    </div>
  );
}
