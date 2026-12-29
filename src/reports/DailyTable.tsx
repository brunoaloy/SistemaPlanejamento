import { useState, useRef, useEffect } from 'react';
import {
  type DailyOrder,
  type DailyResult,
  type WeeklyMetrics,
  reportNumber,
  reportMoney,
  reportSector,
  productionHeadings,
} from './report';
type DailyFilter =
  | 'scheduled'
  | 'executed'
  | 'no_return'
  | 'without_total'
  | 'executed_without_total'
  | 'extra_executed';

const dailyColumns: { key: DailyFilter; label: string }[] = [
  { key: 'scheduled', label: 'Programadas' },
  { key: 'executed', label: 'Executadas' },
  { key: 'no_return', label: 'Sem retorno' },
  { key: 'without_total', label: 'Prog. sem total' },
  { key: 'executed_without_total', label: 'Executadas sem valor' },
  { key: 'extra_executed', label: 'Extras concluídas' },
];
const matchesDailyFilter = (order: DailyOrder, filter: DailyFilter) => {
  if (filter === 'scheduled') return true;
  if (filter === 'no_return') return !order.status;
  if (filter === 'without_total') return order.cents === null;
  return order.status === 'Executado' && (filter === 'executed' || order.cents === null);
};

export default function DailyTable({
  report,
  onOpenOrder,
}: {
  report: DailyResult;
  onOpenOrder: (id: number) => void;
}) {
  const [selection, setSelection] = useState<{ team: string | null; filter: DailyFilter } | null>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selection) detailRef.current?.focus();
  }, [selection]);

  function countCell(team: string | null, metrics: WeeklyMetrics, filter: DailyFilter, label: string) {
    const count = metrics[filter];
    if (!count) return '0';
    return (
      <button
        type="button"
        className="daily-count"
        aria-label={
          label +
          ' em ' +
          (team === null ? 'todas as equipes' : team || 'Sem equipe') +
          ' (' +
          reportNumber.format(count) +
          ')'
        }
        aria-pressed={selection?.team === team && selection.filter === filter}
        onClick={() => setSelection({ team, filter })}
      >
        {reportNumber.format(count)}
      </button>
    );
  }

  const selectedOrders =
    selection && selection.filter !== 'extra_executed' && report
      ? report.orders.filter(
          row =>
            (selection.team === null || row.team === selection.team) &&
            matchesDailyFilter(row, selection.filter)
        )
      : [];
  const selectedExtras =
    selection?.filter === 'extra_executed' && report
      ? report.executed_extras.filter(row => selection.team === null || row.team === selection.team)
      : [];

  function teamRow(team: string, metrics: WeeklyMetrics, total = false) {
    const target = total || report?.packs?.length ? undefined : report?.goals.find(goal => goal.team === team)?.target_cents;
    const key = total ? null : team;
    return (
      <tr key={team}>
        <th scope="row">{team || 'Sem equipe'}</th>
        <td>{total ? '—' : reportSector(team)}</td>
        {dailyColumns.slice(0, 2).map(({ key: filter, label }) => (
          <td key={filter}>{countCell(key, metrics, filter, label)}</td>
        ))}
        <td>{reportNumber.format(metrics.ups)}</td>
        <td>{reportNumber.format(metrics.executed_ups)}</td>
        <td>{reportMoney.format(metrics.price_cents / 100)}</td>
        <td>{reportMoney.format(metrics.executed_price_cents / 100)}</td>
        <td>{target === undefined ? '—' : reportMoney.format(target / 100)}</td>
        <td>
          {target === undefined
            ? '—'
            : metrics.executed_price_cents >= target
              ? 'Atingida'
              : reportMoney.format((target - metrics.executed_price_cents) / 100)}
        </td>
        {dailyColumns.slice(2).map(({ key: filter, label }) => (
          <td key={filter}>{countCell(key, metrics, filter, label)}</td>
        ))}
      </tr>
    );
  }

  return (
    <section className="panel weekly-report daily-report">
      <div className="panelhead">
        <h2>Fechamento diário por equipe</h2>
      </div>
      <div className="tablewrap">
        <table aria-label="Fechamento diário por equipe">
          <thead>
            <tr>
              {[
                ...productionHeadings.slice(0, -1),
                'Meta diária',
                'Falta para a meta',
                ...dailyColumns.slice(2).map(column => column.label),
              ].map(heading => (
                <th key={heading} scope="col">
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>{report.teams.map(team => teamRow(team.team, team))}</tbody>
          <tfoot>{teamRow('Total do dia', report.totals, true)}</tfoot>
        </table>
      </div>
      <p>
        A meta é comparada ao valor produzido pelos serviços executados. As demandas extras concluídas são
        contadas pela data de conclusão.
      </p>
      {selection && (
        <div className="daily-detail" ref={detailRef} tabIndex={-1} aria-labelledby="daily-detail-heading">
          <div className="panelhead">
            <h3 id="daily-detail-heading">
              {dailyColumns.find(column => column.key === selection.filter)?.label} ·{' '}
              {selection.team === null ? 'Todas as equipes' : selection.team || 'Sem equipe'}
            </h3>
            <button type="button" onClick={() => setSelection(null)}>
              Fechar lista
            </button>
          </div>
          {selectedOrders.length > 0 && (
            <div className="tablewrap">
              <table aria-label="Ordens selecionadas">
                <thead>
                  <tr>
                    <th scope="col">Ordem</th>
                    <th scope="col">Equipe</th>
                    <th scope="col">Descrição</th>
                    <th scope="col">Retorno</th>
                    <th scope="col">Valor</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedOrders.map(row => (
                    <tr key={row.id}>
                      <td>
                        <button
                          className="order-detail-link"
                          type="button"
                          onClick={() => onOpenOrder(row.id)}
                        >
                          {row.order}
                        </button>
                      </td>
                      <td>{row.team || 'Sem equipe'}</td>
                      <td>{row.description || '—'}</td>
                      <td>{row.status || 'Sem retorno'}</td>
                      <td>{row.cents === null ? 'Sem valor' : reportMoney.format(row.cents / 100)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {selectedExtras.length > 0 && (
            <div className="tablewrap">
              <table aria-label="Demandas extras concluídas">
                <thead>
                  <tr>
                    <th scope="col">Ordem</th>
                    <th scope="col">Equipe</th>
                    <th scope="col">Ocorrência</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedExtras.map(row => (
                    <tr key={row.id}>
                      <td>{row.order || '—'}</td>
                      <td>{row.team || 'Sem equipe'}</td>
                      <td>{row.occurrence || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {!selectedOrders.length && !selectedExtras.length && <p>Nenhum registro para esta seleção.</p>}
        </div>
      )}
    </section>
  );
}
