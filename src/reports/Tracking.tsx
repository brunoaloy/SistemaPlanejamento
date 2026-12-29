import { useState } from 'react';
import { RecordsPagination } from '../shared/Pagination';
import { executionRate, reportDate, type WeeklyReport } from './report';
import { money, num, packLabel, rate, rescheduledCount } from './meeting';

function Progress({
  label,
  done,
  total,
  unit = 'OS executadas',
}: {
  unit?: string;
  label: string;
  done: number;
  total: number;
}) {
  return (
    <div className="meeting-progress">
      <div>
        {label}
        <strong>{rate(done, total)}</strong>
      </div>
      <progress aria-label={label} value={done} max={total || 1} />
      <div>
        {num(done)} de {num(total)} {unit}
      </div>
    </div>
  );
}

export default function Tracking({ report }: { report: WeeklyReport }) {
  const { totals: t, plan: p, extra_items, undated, packs } = report;
  const [filter, setFilter] = useState('');
  const [team, setTeam] = useState('');
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(10);
  const filtered = extra_items
    .filter(x => (!filter || x.status === filter) && (!team || (x.team || 'Sem equipe') === team))
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  const rows = filtered.slice(page * size, (page + 1) * size);
  const filters = [
    ['', 'Todas', t.extra],
    ['Executado', 'Atendidas', t.extra_executed],
    ['Pendente', 'Pendentes', t.extra_pending],
    ['Reprogramada', 'Reprogramadas', rescheduledCount(report)],
  ] as const;
  return (
    <>
      <div className="meeting-summary">
        <div>
          Programadas<strong>{num(t.scheduled)}</strong>
          {num(t.no_return)} sem retorno
        </div>
        <div>
          Executadas<strong>{num(t.executed)}</strong>
          {t.scheduled ? executionRate(t) + ' das programações' : 'Sem programação'}
        </div>
        <div>
          UPS executadas<strong>{num(t.executed_ups)}</strong>
          {num(t.ups)} programadas
        </div>
        <div>
          Valor produzido<strong>{money(t.executed_price_cents)}</strong>
          {money(t.price_cents)} programados
        </div>
      </div>
      <div className="meeting-tracking">
        <section>
          <h2>Plano de manutenção{!!packs?.length && ' · ' + packLabel(packs)}</h2>
          <Progress label={'Base atual · ' + reportDate(p.as_of)} done={p.executed} total={p.total} />
          <Progress
            label={report.start === report.end ? 'Programadas no dia' : 'Programadas na semana'}
            done={p.period_executed}
            total={p.period_total}
          />
          <p>
            {num(p.period_no_return)} sem retorno · {num(p.period_reschedule)} para reprogramar ·{' '}
            {num(p.period_not_executed)} não executadas
          </p>
          <div className="meeting-hint">
            Cada OS conta uma vez. A base atual inclui as execuções registradas até hoje e independe do
            período selecionado.
          </div>
        </section>
        {packs?.length ? (
          <section>
            <h2>Demandas extras</h2>
            <p>Demanda extra não tem pacote. Para ver as extras, limpe o filtro de pacote.</p>
          </section>
        ) : (
          <section>
            <h2>Demandas extras</h2>
            <Progress
              unit="demandas atendidas"
              label="Atendidas no período"
              done={t.extra_executed}
              total={t.extra}
            />
            <div className="meeting-stats">
              {filters.slice(1).map(([key, label, count]) => (
                <div key={key}>
                  <strong>{count}</strong>
                  {label}
                </div>
              ))}
            </div>
            <p>
              Atendidas pela conclusão. Pendentes e reprogramadas pela data do calendário. Contagem separada
              do plano.
            </p>
            {!!(undated.open + undated.executed) && (
              <div className="meeting-hint">
                Fora do período por falta de data na base · {num(undated.open)} em aberto e{' '}
                {num(undated.executed)} executadas.
              </div>
            )}
          </section>
        )}
      </div>
      {!packs?.length && (
        <details className="meeting-detail">
          <summary>Ver atendimentos extras por equipe ({num(t.extra)})</summary>
          <div className="meeting-filters">
            <label>
              Equipe
              <select
                value={team}
                onChange={e => {
                  setTeam(e.target.value);
                  setPage(0);
                }}
              >
                <option value="">Todas as equipes</option>
                {report.teams
                  .filter(x => x.extra)
                  .map(x => (
                    <option key={x.team}>{x.team || 'Sem equipe'}</option>
                  ))}
              </select>
            </label>
            <label>
              Situação
              <select
                value={filter}
                onChange={e => {
                  setFilter(e.target.value);
                  setPage(0);
                }}
              >
                {filters.map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {!rows.length ? (
            <p>Nenhuma demanda extra para esta seleção.</p>
          ) : (
            <>
              <div className="tablewrap">
                <table aria-label="Demandas extras do período">
                  <thead>
                    <tr>
                      {['Data', 'Equipe', 'Ordem', 'Ocorrência', 'Serviço', 'Localidade', 'Situação'].map(
                        h => (
                          <th key={h}>{h}</th>
                        )
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(x => (
                      <tr key={x.id}>
                        <td>{reportDate(x.date)}</td>
                        <td>{x.team || 'Sem equipe'}</td>
                        <td>{x.order || '—'}</td>
                        <td>{x.occurrence || '—'}</td>
                        <td>{x.description || '—'}</td>
                        <td>{x.locality || '—'}</td>
                        <td>{x.status === 'Executado' ? 'Atendida' : x.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <RecordsPagination
                label="Atendimentos extras"
                page={page}
                pageSize={size}
                onPage={setPage}
                onPageSize={n => {
                  setSize(n);
                  setPage(0);
                }}
                visibleCount={rows.length}
                total={filtered.length}
              />
            </>
          )}
        </details>
      )}
    </>
  );
}
