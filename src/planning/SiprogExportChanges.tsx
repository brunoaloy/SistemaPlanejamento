import { useState, useEffect } from 'react';
import { API } from '../shared/api';
import { br } from '../calendarDates';
import { RefreshCw } from 'lucide-react';

type SiprogSchedule = { order: string; date: string; team: string };
type SiprogChanges = {
  last_export: { at: string; by: string; exported_count: number; week_count: number } | null;
  changes: { id: number; kind: string; before: SiprogSchedule | null; after: SiprogSchedule | null }[];
};

export function SiprogExportChanges({
  start,
  end,
  refreshVersion,
}: {
  start: string;
  end: string;
  refreshVersion: number;
}) {
  const [result, setResult] = useState<{ start: string; data: SiprogChanges } | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const data = result?.start === start ? result.data : null;

  useEffect(() => {
    const request = new AbortController();
    let timer: number | undefined;
    async function load() {
      try {
        const query = new URLSearchParams({ start, end });
        const response = await fetch(`${API}/api/elisandro/changes?${query}`, { signal: request.signal });
        const data = await response.json();
        if (!response.ok) throw Error(data.error || 'Falha ao consultar a última exportação.');
        if (!request.signal.aborted) {
          setResult({ start, data });
          setError('');
        }
      } catch (error) {
        if (!request.signal.aborted)
          setError(error instanceof Error ? error.message : 'Falha ao consultar a última exportação.');
      } finally {
        if (!request.signal.aborted) timer = window.setTimeout(load, 30000);
      }
    }
    setError('');
    void load();
    return () => {
      request.abort();
      window.clearTimeout(timer);
    };
  }, [start, end, refreshVersion, retry]);

  function scheduleText(value: SiprogSchedule | null) {
    if (!value) return '—';
    return `${value.date ? br(value.date) : 'Sem data'} · ${value.team || 'Sem equipe'}`;
  }
  const last = data?.last_export;
  return (
    <section className="siprog-changes" aria-label="Alterações desde a exportação">
      <div className="siprog-changes-head">
        <div>
          <h3>Última exportação da semana</h3>
          {last ? (
            <small>
              {new Date(last.at).toLocaleString('pt-BR')} · {last.by} · {last.exported_count} de{' '}
              {last.week_count} serviços exportados
            </small>
          ) : (
            <small>
              {data ? 'Nenhuma exportação registrada para esta semana.' : 'Consultando exportação…'}
            </small>
          )}
        </div>
        <button type="button" onClick={() => setRetry(value => value + 1)}>
          <RefreshCw size={14} /> Atualizar alterações
        </button>
      </div>
      {error && <p role="status">{error}</p>}
      {last &&
        (data.changes.length ? (
          <details>
            <summary>
              {data.changes.length} {data.changes.length === 1 ? 'mudança detectada' : 'mudanças detectadas'}{' '}
              desde a última exportação
            </summary>
            <div className="tablewrap">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Ordem</th>
                    <th scope="col">Mudança</th>
                    <th scope="col">Antes</th>
                    <th scope="col">Agora</th>
                  </tr>
                </thead>
                <tbody>
                  {data.changes.map(change => (
                    <tr key={change.id}>
                      <td>{(change.after || change.before)?.order}</td>
                      <td>{change.kind}</td>
                      <td>{scheduleText(change.before)}</td>
                      <td>{scheduleText(change.after)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        ) : (
          <p role="status">Nenhuma mudança de data ou equipe desde a última exportação.</p>
        ))}
    </section>
  );
}
