import { type Program, type Team } from './models';
import { useState } from 'react';
import { PRIMARY } from './calendarSummary';
import { submitProgramming } from './submitProgramming';
import { API } from '../shared/api';
import { br } from '../calendarDates';
import { ServicePriceCell } from '../shared/ServicePriceCell';
import { RecordsPagination } from '../shared/Pagination';

export function PendingSchedule({
  rows,
  teams,
  canSchedule,
  onOpen,
  onScheduled,
  onRefresh,
}: {
  rows: Program[];
  teams: Team[];
  canSchedule: boolean;
  onOpen: (row: Program) => void;
  onScheduled: (count: number) => Promise<void>;
  onRefresh: () => Promise<void>;
}) {
  const [query, setQuery] = useState(''),
    [filterTeam, setFilterTeam] = useState('');
  const [targetTeam, setTargetTeam] = useState(''),
    [date, setDate] = useState('');
  const [page, setPage] = useState(0),
    [pageSize, setPageSize] = useState(25);
  const [selected, setSelected] = useState(new Map<number, number>());
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const filterTeams = Array.from(new Set(rows.map(row => row.team_code.trim()).filter(Boolean))).sort();
  const availableTeams = teams.filter(team => PRIMARY.includes(team.code));
  const term = query.trim().toLocaleLowerCase('pt-BR');
  const filtered = rows
    .filter(
      row =>
        (!filterTeam ||
          (filterTeam === '__no_team__' ? !row.team_code.trim() : row.team_code.trim() === filterTeam)) &&
        [row.execution_order, row.lookup?.descricao, row.authorization].some(value =>
          String(value || '')
            .toLocaleLowerCase('pt-BR')
            .includes(term)
        )
    )
    .sort((a, b) => Number(Boolean(a.team_code.trim())) - Number(Boolean(b.team_code.trim())));
  const currentPage = Math.min(page, Math.max(0, Math.ceil(filtered.length / pageSize) - 1));
  const visibleRows = filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  const selectedRows = filtered.filter(row => !row.completed_elsewhere && selected.has(row.id));
  const available = visibleRows.filter(row=>!row.completed_elsewhere);
  const selectedAll = available.length > 0 && available.every(row => selected.has(row.id));

  function changeSelection(items: Program[], checked: boolean) {
    setSelected(previous => {
      const next = new Map(previous);
      for (const row of items) {
        if (checked) {
          if (!next.has(row.id)) next.set(row.id, row.revision);
        } else next.delete(row.id);
      }
      return next;
    });
  }

  async function schedule() {
    if (busy || !selectedRows.length || !targetTeam || !date) return;
    setBusy(true);
    setError('');
    try {
      const data = await submitProgramming(`${API}/api/program-services/schedule-pending`, 'POST', {
        team_code: targetTeam,
        scheduled_date: date,
        items: selectedRows.map(row => ({ id: row.id, revision: selected.get(row.id) })),
      });
      if (!data) return;
      if (data.code === 'program_version_conflict') {
        setSelected(new Map());
        await onRefresh();
        setError(data.error);
        return;
      }
      setSelected(new Map());
      await onScheduled(data.scheduled);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Falha ao programar o lote.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel cadastro-panel pending-schedule">
      {rows.some(row=>row.completed_elsewhere) && <p>Ordens já executadas estão disponíveis para consulta e ficam fora da seleção em massa.</p>}
      <div className="pending-filters">
        <label>
          Buscar ordem, descrição ou SI
          <input
            value={query}
            disabled={busy}
            onChange={event => {
              setQuery(event.target.value);
              setPage(0);
              setSelected(new Map());
            }}
          />
        </label>
        <label>
          Equipe atual
          <select
            value={filterTeam}
            disabled={busy}
            onChange={event => {
              setFilterTeam(event.target.value);
              setPage(0);
              setSelected(new Map());
            }}
          >
            <option value="">Todas</option>
            <option value="__no_team__">Sem equipe</option>
            {filterTeams.map(team => (
              <option key={team}>{team}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="pending-batch">
        <label>
          Programar para a equipe
          <select value={targetTeam} disabled={busy} onChange={event => setTargetTeam(event.target.value)}>
            <option value="">Selecione</option>
            {availableTeams.map(team => (
              <option key={team.code} value={team.code}>
                {team.code}
              </option>
            ))}
          </select>
        </label>
        <label>
          Data de programação
          <input type="date" value={date} disabled={busy} onChange={event => setDate(event.target.value)} />
        </label>
        <button
          type="button"
          className="primary"
          disabled={!canSchedule || busy || !selectedRows.length || !targetTeam || !date}
          onClick={schedule}
        >
          {busy ? 'Programando…' : `Programar selecionadas (${selectedRows.length})`}
        </button>
      </div>
      {error && (
        <div className="notice" role="alert">
          {error}
        </div>
      )}
      <div className="tablewrap cadastro-table">
        <table>
          <thead>
            <tr>
              <th scope="col" className="select-col">
                <input
                  type="checkbox"
                  aria-label="Selecionar todas as ordens desta página"
                  checked={selectedAll}
                  disabled={busy || !available.length}
                  onChange={event => changeSelection(available, event.target.checked)}
                />
              </th>
              <th scope="col">Ordem</th>
              <th scope="col">Equipe atual</th>
              <th scope="col">Data atual</th>
              <th scope="col">Descrição</th>
              <th scope="col">Valor de referência</th>
              <th scope="col">SI</th>
            </tr>
          </thead>
          <tbody>
            {visibleRows.map(row => (
              <tr key={row.id} data-selected={selected.has(row.id) || undefined}>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`Selecionar ordem ${row.execution_order}`}
                    checked={!row.completed_elsewhere && selected.has(row.id)}
                    disabled={busy || row.completed_elsewhere}
                    onChange={event => changeSelection([row], event.target.checked)}
                  />
                </td>
                <td>
                  <button
                    type="button"
                    className="order-detail-link"
                    onClick={() => onOpen(row)}
                    disabled={busy}
                  >
                    {row.execution_order}
                  </button>
                  {row.completed_elsewhere && <small> · Já executada</small>}
                </td>
                <td>{row.team_code.trim() || 'Sem equipe'}</td>
                <td>{row.scheduled_date.trim() ? br(row.scheduled_date) : 'Sem data'}</td>
                <td>{row.lookup?.descricao || '—'}</td>
                <td>
                  <ServicePriceCell price={row.service_price} />
                </td>
                <td>{row.authorization || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <RecordsPagination
        label="Paginação da fila A programar"
        page={currentPage}
        pageSize={pageSize}
        total={filtered.length}
        visibleCount={visibleRows.length}
        loading={busy}
        onPage={setPage}
        onPageSize={size => {
          setPageSize(size);
          setPage(0);
        }}
      />
      {!filtered.length && <p>Nenhuma ordem a programar com esses filtros.</p>}
    </section>
  );
}
