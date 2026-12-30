import { useEffect, useState } from 'react';
import { br, todayISO } from './calendarDates';
import { RecordsPagination } from './shared/Pagination';
import './launchReview.css';

type Recovery = {
  id: string;
  action: string;
  actor: string;
  stamp: string;
  total: number;
  team: string;
  first_order?: string;
  restored_at: string;
  restored_by: string;
};
type Review = {
  coverage: { day: string; total: number; free: string[]; conflicts: string[] }[];
  rows: { id: number; order: string; team: string; date: string; executed: string; pending: boolean }[];
  sheet: null | { at: string; missing: number };
  extras: number;
  recovery: Recovery[];
};
const when = (s: string) => new Date(s).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const codes = (items: string[]) => items.map(t => t.replace('RS-OSO-', '')).join(', ') || '—';

export default function LaunchReview({
  onOpenOrder,
  onChange,
}: {
  onOpenOrder: (id: number) => void;
  onChange: () => Promise<void>;
}) {
  const [start, setStart] = useState(() => (todayISO() < '2027-01-04' ? '2027-01-04' : todayISO()));
  const [review, setReview] = useState<Review>();
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(0),
    [size, setSize] = useState(10);
  const [section, setSection] = useState<'agenda' | 'queue' | 'restore'>('agenda');
  useEffect(() => {
    const ctrl = new AbortController();
    setReview(undefined);
    setPage(0);
    setError('');
    fetch('/api/admin/launch-review?start=' + start, { signal: ctrl.signal })
      .then(async res => {
        const data = await res.json();
        if (!res.ok) throw Error(data.error || 'Falha ao conferir.');
        if (!ctrl.signal.aborted) setReview(data);
      })
      .catch(e => {
        if (!ctrl.signal.aborted) setError(e.message);
      });
    return () => ctrl.abort();
  }, [start, refresh]);
  async function restore(item: Recovery) {
    if (
      busy ||
      !window.confirm(
        'Recuperar ' +
          item.total +
          ' registro(s) de “' +
          item.action +
          '” de ' +
          when(item.stamp) +
          '? A operação será registrada no histórico.'
      )
    )
      return;
    setBusy(true);
    setError('');
    setNote('');
    try {
      const res = await fetch('/api/admin/recover-operation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item.id }),
      });
      const body = await res.json();
      if (!res.ok) throw Error(body.error || 'Não foi possível recuperar os dados.');
      setNote('Recuperação concluída. ' + item.total + ' registro(s).');
      setRefresh(v => v + 1);
      await onChange();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Confira a conexão antes de tentar novamente.');
    } finally {
      setBusy(false);
    }
  }
  const rows = review?.rows.filter(x => x.pending === (section === 'queue')) || [];
  const visible = rows.slice(page * size, (page + 1) * size);
  return (
    <section className="panel launch-review">
      <div className="panelhead">
        <div>
          <h2>Conferência de programação</h2>
          <p>Sete dias a partir da data escolhida. A fila e a lixeira incluem todas as datas.</p>
        </div>
        <label>
          Início
          <input
            type="date"
            min="2000-01-01"
            max="2100-12-31"
            value={start}
            onChange={e => {
              if (e.target.value) setStart(e.target.value);
            }}
          />
        </label>
        <button disabled={busy} onClick={() => setRefresh(v => v + 1)}>
          Atualizar conferência
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {note && <p role="status">{note}</p>}
      {!review && !error && <p role="status">Conferindo programação…</p>}
      {review && (
        <>
          <div className="launch-stats">
            {review.coverage.map(x => (
              <details key={x.day}>
                <summary>
                  <span>{br(x.day).slice(0, 5)}</span>
                  <b>{x.total} serviços</b>
                  <span>{x.free.length} sem agenda</span>
                  {!!x.conflicts.length && <strong>{x.conflicts.length} em conflito</strong>}
                </summary>
                Sem agenda · {codes(x.free)}
                {!!x.conflicts.length && <p>Conflito com indisponibilidade · {codes(x.conflicts)}</p>}
              </details>
            ))}
          </div>
          <p>{review.extras} demandas extras sem equipe ou data. Confira em Demandas extras.</p>
          {review.sheet && (
            <p>
              Comparação salva em {when(review.sheet.at)} · {review.sheet.missing} programações desse período
              ainda sem correspondência. Use Meu dia para conferir a planilha novamente.
            </p>
          )}
          <div className="svc-tabs">
            {(
              [
                ['agenda', 'Execução anterior'],
                ['queue', 'Já executadas na fila'],
                ['restore', 'Lixeira e desfazer lotes'],
              ] as const
            ).map(([k, l]) => (
              <button
                key={k}
                aria-pressed={section === k}
                className={section === k ? 'active' : ''}
                onClick={() => {
                  setPage(0);
                  setSection(k);
                  setError('');
                  setNote('');
                }}
              >
                {l} (
                {k === 'restore'
                  ? review.recovery.length
                  : review.rows.filter(r => r.pending === (k === 'queue')).length}
                )
              </button>
            ))}
          </div>
          {section === 'restore' ? (
            <>
              <p>
                Últimas 60 operações registradas a partir desta versão. A recuperação preserva os retornos e
                bloqueia lotes alterados depois. Desfazer um lançamento em massa devolve as ordens à fila sem apagar os cadastros.
              </p>
              <div className="tablewrap">
                <table>
                  <thead>
                    <tr>
                      <th>Quando</th>
                      <th>Ação</th>
                      <th>Responsável</th>
                      <th>Primeiro item</th>
                      <th>Itens</th>
                      <th>Recuperação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {review.recovery.map(x => (
                      <tr key={x.id}>
                        <td>{when(x.stamp)}</td>
                        <td>{x.action}</td>
                        <td>{x.actor}</td>
                        <td>{x.first_order || x.team || '—'}</td>
                        <td>{x.total}</td>
                        <td>
                          {x.restored_at ? (
                            'Recuperado por ' + x.restored_by + ' em ' + when(x.restored_at)
                          ) : (
                            <button disabled={busy} onClick={() => restore(x)}>
                              Recuperar
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!review.recovery.length && <p>Nenhuma operação registrada.</p>}
            </>
          ) : (
            <>
              <p>
                Verifique o histórico de cada ordem antes de decidir se a repetição é necessária. As
                programações foram mantidas.
              </p>
              {!!rows.length ? (
                <>
                  <div className="tablewrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Ordem</th>
                          <th>Equipe</th>
                          <th>Programação</th>
                          <th>Execução registrada</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visible.map(x => (
                          <tr key={x.id}>
                            <td>
                              <button
                                type="button"
                                className="order-detail-link"
                                onClick={() => onOpenOrder(x.id)}
                              >
                                {x.order}
                              </button>
                            </td>
                            <td>{x.team || 'Sem equipe'}</td>
                            <td>{br(x.date)}</td>
                            <td>{br(x.executed)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <RecordsPagination
                    label="Conferência"
                    total={rows.length}
                    page={page}
                    pageSize={size}
                    onPage={setPage}
                    onPageSize={n => {
                      setSize(n);
                      setPage(0);
                    }}
                    visibleCount={visible.length}
                  />
                </>
              ) : (
                <p>Nenhuma ordem para revisar.</p>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
