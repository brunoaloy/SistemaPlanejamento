import { Fragment, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  CirclePlus,
  LayoutGrid,
  Pin,
  Route,
  Rows3,
  Waves,
  Zap,
} from 'lucide-react';
import { DAYS, br } from '../calendarDates';
import { teamKind } from '../teamKinds';
import { useAppearancePreference } from '../shared/appearance';
import { brlPrice } from '../shared/ServicePriceCell';
import { brlRound, upsNumber } from './calendarSummary';
import {
  allowedLoadMetric,
  loadLabel,
  loadMetrics,
  loadValue,
  type CalendarDay,
  type LoadMetric,
} from './calendarDay';
import CoastalWeek, { CoastLabel, coastBand } from './CoastalWeek';

export type WeekView = 'coast' | 'lines' | 'heat' | 'classic';

export function WeekSwitch({
  view,
  change,
  mobile,
}: {
  view: WeekView;
  change: (view: WeekView) => void;
  mobile: boolean;
}) {
  return (
    <div className="week-switch" role="group" aria-label="Visualização semanal">
      <button
        type="button"
        aria-pressed={view === 'coast'}
        onClick={() => change('coast')}
        title="Faixas do Litoral"
      >
        <Waves size={15} />
        {mobile ? 'Faixas' : 'Faixas do Litoral'}
      </button>
      <button type="button" aria-pressed={view === 'lines'} onClick={() => change('lines')}>
        <Route size={15} />
        {mobile ? 'Linhas' : 'Linhas da semana'}
      </button>
      <button type="button" aria-pressed={view === 'heat'} onClick={() => change('heat')}>
        <LayoutGrid size={15} />
        {mobile ? 'Carga' : 'Mapa de carga'}
      </button>
      <button type="button" aria-pressed={view === 'classic'} onClick={() => change('classic')}>
        <Rows3 size={15} />
        {mobile ? 'Lista' : 'Cartões'}
      </button>
    </div>
  );
}

type BoardProps = {
  view: Exclude<WeekView, 'classic'>;
  dates: string[];
  today: string;
  teams: string[];
  pinned: string[];
  togglePin: (team: string) => void;
  readDay: (team: string, day: string) => CalendarDay;
  selected: { team: string; date: string } | null;
  onOpen: (team: string, day: string) => void;
  onDropOrder?: (team: string, day: string) => void;
  matches: Set<number>;
  search: string;
  canViewValues: boolean;
  compact: boolean;
  accountId?: number | null;
  goalWorkdays?: number;
  mobile?: boolean;
  scope?: ReactNode;
  onMove: (direction: number) => void;
};

const short = (team: string) => team.replace(/^RS-OSO-/, '') || 'Sem equipe';
const dayKey = (team: string, day: string) => team + '|' + day;
const count = (n: number, what: string) => n + ' ' + what + (n === 1 ? '' : 's');
const sum = (cells: CalendarDay[]) => cells.reduce((n, c) => n + c.total.programmed, 0);
const metrics = Object.keys(loadMetrics) as LoadMetric[];

function statuses(cell: CalendarDay) {
  const { shutdowns, shutdownTeams, off, extras } = cell;
  return [
    shutdowns.length && 'Desligamento' + (shutdownTeams > 1 ? ' · ' + count(shutdownTeams, 'equipe') : ''),
    off,
    extras.length && count(extras.length, 'extra'),
  ]
    .filter(Boolean)
    .join(' · ');
}

function marker(cell: CalendarDay) {
  if (cell.total.programmed) return cell.total.programmed;
  if (cell.off) return cell.off === 'Folga' ? 'F' : cell.off.slice(0, 1);
  if (cell.extras.length) return '+' + cell.extras.length;
  if (cell.shutdowns.length) return <Zap size={15} />;
  return null;
}

function Preview({
  cell,
  matches,
  finance,
  coast,
}: {
  coast?: boolean;
  cell: CalendarDay;
  matches: Set<number>;
  finance: boolean;
}) {
  const { team, day, programs, total, today } = cell;
  const first = programs
    .filter(p => matches.has(p.id))
    .sort((a, b) => (a.sequence_no || 999999) - (b.sequence_no || 999999) || a.id - b.id)[0];
  const details = statuses(cell);
  const showExecution = day <= today || total.executed > 0;
  return (
    <div className="wb-preview">
      <div className="wb-context">
        <b>
          {coast ? short(team) : team || 'Sem equipe'} · {br(day)}
        </b>
        {cell.alerts.length > 0 && <span className="wb-alert">{cell.alerts.join(' · ')}</span>}
        {details && (
          <span className="wb-status">
            {coast && cell.shutdowns.length > 0 && <Zap size={12} aria-hidden="true" />}
            {details}
          </span>
        )}
        {first && (
          <span className="wb-description">
            <strong>OS {first.execution_order}</strong> · {first.lookup?.descricao || 'Serviço cadastrado'}
          </span>
        )}
        {!cell.filled && <span>Sem programação</span>}
      </div>
      {finance && (
        <div>
          <small>Programado</small>
          <b>{loadLabel(cell, 'planned')}</b>
        </div>
      )}
      <div className="wb-execution">
        <small>{showExecution ? 'Executados' : 'Serviços'}</small>
        <b>
          {showExecution ? total.executed + ' de ' : ''}
          {total.programmed}
        </b>
      </div>
      {total.programmed > 0 && (
        <div title={total.noUps ? total.noUps + ' sem UPS na Base de Dados, fora da soma' : undefined}>
          <small>{showExecution ? 'UPS executadas' : 'UPS'}</small>
          <b>
            {showExecution && total.noUps < total.programmed ? upsNumber.format(total.executedUps) + ' de ' : ''}
            {total.upsLabel}
          </b>
        </div>
      )}
      {finance && (
        <div>
          <small>{showExecution ? 'Produzido' : 'Meta diária'}</small>
          <b>
            {showExecution
              ? loadLabel(cell, 'produced')
              : cell.target
                ? brlRound.format(cell.target / 100)
                : '—'}
          </b>
        </div>
      )}
      {coast && finance && showExecution && cell.target !== undefined && (
        <div>
          <small>Meta diária</small>
          <b>{brlRound.format(cell.target / 100)}</b>
        </div>
      )}
    </div>
  );
}

export default function WeekBoard(props: BoardProps) {
  const { view, dates, teams, readDay, selected, canViewValues, today, search, matches, compact, mobile } =
    props;
  const heat = view === 'heat';
  const coast = view === 'coast';
  const [coastMode, setCoastMode] = useAppearancePreference(
    'planejamento.week-coast-content',
    'values',
    ['services', 'values', 'ups'] as const,
    props.accountId
  );
  const content = coastMode === 'values' && !canViewValues ? 'services' : coastMode;
  const finance = canViewValues && (!coast || coastMode === 'values');
  const [storedMetric, setMetric] = useAppearancePreference<LoadMetric>(
    'planejamento.week-load',
    'services',
    metrics,
    props.accountId
  );
  const metric = allowedLoadMetric(storedMetric, finance);
  const [hover, setHover] = useState('');
  const rows = useMemo(
    () =>
      teams.map(team =>
        dates.map(day => {
          const cell = readDay(team, day);
          return !finance && cell.belowGoal ? { ...cell, alerts: cell.operationalAlerts } : cell;
        })
      ),
    [teams, dates, readDay, finance]
  );
  const all = rows.flat();
  const maximum = heat ? all.reduce((max, cell) => Math.max(max, loadValue(cell, metric) ?? 0), 0) : 0;
  const hasMatch = (c: CalendarDay) =>
    !search.trim() ||
    c.programs.some(p => matches.has(p.id)) ||
    c.team.toLowerCase().includes(search.trim().toLowerCase());
  const preview =
    all.find(c => dayKey(c.team, c.day) === hover && hasMatch(c)) ??
    all.find(c => c.filled && c.day === today && hasMatch(c)) ??
    all.find(c => c.filled && hasMatch(c)) ??
    all.find(c => c.filled) ??
    all[0];
  const active = selected
    ? dayKey(selected.team, selected.date)
    : preview && dayKey(preview.team, preview.day);

  function pin(team: string, cells: CalendarDay[]) {
    const fixed = props.pinned.includes(team),
      goal = cells[0]?.target;
    const title = (fixed ? 'Desafixar ' : 'Fixar ') + (team || 'Sem equipe');
    return (
      <button
        type="button"
        className="wb-team"
        key={team}
        onClick={() => props.togglePin(team)}
        aria-label={title}
        aria-pressed={fixed}
        title={title}
      >
        <span>
          <b>{heat || mobile ? short(team) : team || 'Sem equipe'}</b>
          <Pin size={12} />
        </span>
        {!heat && (
          <>
            <small>{[mobile ? '' : teamKind(team), sum(cells) + ' serv.', upsNumber.format(cells.reduce((n, c) => n + c.total.ups, 0)) + ' UPS'].filter(Boolean).join(' · ')}</small>
            {finance && goal !== undefined && (
              <small
                title={
                  props.goalWorkdays
                    ? 'Referência mensal em ' +
                      props.goalWorkdays +
                      ' dias: ' +
                      brlPrice.format((goal * props.goalWorkdays) / 100)
                    : undefined
                }
              >
                Meta {brlRound.format(goal / 100)}
              </small>
            )}
          </>
        )}
      </button>
    );
  }

  function tile(cell: CalendarDay, index: number, row: CalendarDay[]) {
    const { team, day, off, alerts, shutdowns, extras, total, filled } = cell;
    const key = dayKey(team, day),
      cut = shutdowns.length > 0;
    const measured = loadValue(cell, metric);
    const level = measured === null ? undefined : 12 + (maximum > 0 ? (measured / maximum) * 76 : 0) + '%';
    const value = heat ? loadLabel(cell, metric) : coast && content === 'ups' ? total.upsLabel : finance ? loadLabel(cell, 'planned') : '';
    const actual = day <= today || total.executed > 0;
    const done = total.programmed > 0 && total.executed === total.programmed;
    const title = [
      team || 'Sem equipe',
      br(day),
      filled ? count(total.programmed, 'serviço') : 'Livre',
      total.programmed && actual && count(total.executed, 'executado'),
      total.programmed && value && !(coast && content === 'ups') && (heat ? loadMetrics[metric] : 'Programado') + ' ' + value,
      total.programmed && total.upsLabel + ' UPS',
      ...alerts,
      statuses(cell),
    ]
      .filter(Boolean)
      .join(' · ');
    const state = !filled
      ? 'free'
      : cell.overdue || cell.conflict
        ? 'alert'
        : cut
          ? 'cut'
          : !total.programmed && off
            ? 'off'
            : done
              ? 'done'
              : 'planned';
    return (
      <button
        type="button"
        key={key}
        className="wb-cell"
        {...(coast ? coastBand(row, index) : {})}
        data-state={state}
        data-cut={cut || undefined}
        data-first={day === dates[0] || undefined}
        data-last={day === dates[dates.length - 1] || undefined}
        data-match={hasMatch(cell)}
        data-drop={!!props.onDropOrder}
        aria-pressed={key === active}
        title={title}
        aria-label={title}
        style={heat && level ? ({ '--wb-weight': level } as CSSProperties) : undefined}
        onMouseEnter={() => setHover(key)}
        onFocus={() => setHover(key)}
        onClick={() => {
          setHover(key);
          props.onOpen(team, day);
        }}
        onDragOver={event => {
          if (props.onDropOrder) {
            event.preventDefault();
            event.dataTransfer.dropEffect = 'move';
          }
        }}
        onDrop={event => {
          event.preventDefault();
          props.onDropOrder?.(team, day);
        }}
      >
        {coast ? (
          <CoastLabel cell={cell} value={value} unit={content === 'ups' ? ' UPS' : ''} />
        ) : heat ? (
          <span className="wb-number">
            {total.programmed
              ? value
              : off || (!filled ? '·' : extras.length ? '+' + extras.length : 'Apoio')}
          </span>
        ) : (
          <>
            <span className="wb-node">{marker(cell)}</span>
            <span className="wb-sub">
              {total.programmed
                ? finance
                  ? value
                  : actual
                    ? total.executed + '/' + total.programmed + ' exec.'
                    : 'serviços'
                : off || (extras.length ? 'Extra' : cut ? 'Apoio' : '')}
            </span>
          </>
        )}
        <span className="wb-flags" aria-hidden="true">
          {cut && <Zap size={14} />}
          {!!alerts.length && <AlertTriangle size={14} />}
          {!!extras.length && <CirclePlus size={14} />}
          {done && <Check size={14} />}
        </span>
      </button>
    );
  }

  function dateLabel(day: string, index: number) {
    return (
      <div key={day} className="wb-day" aria-current={day === today ? 'date' : undefined}>
        <span>{DAYS[index].slice(0, 3)}</span>
        <b>{day.slice(8)}</b>
      </div>
    );
  }

  return (
    <section
      className="week-board"
      data-view={view}
      data-compact={compact}
      aria-label={coast ? 'Faixas do Litoral' : heat ? 'Mapa de carga' : 'Linhas da semana'}
    >
      {mobile && (
        <div className="wb-phone">
          <button type="button" aria-label="Semana anterior" onClick={() => props.onMove(-1)}>
            <ChevronLeft size={18} />
          </button>
          <button type="button" title="Voltar para hoje" onClick={() => props.onMove(0)}>
            {br(dates[0])} – {br(dates[6])}
          </button>
          <button type="button" aria-label="Próxima semana" onClick={() => props.onMove(1)}>
            <ChevronRight size={18} />
          </button>
          {props.scope}
        </div>
      )}
      {heat && (
        <div className="wb-metrics">
          <div className="week-switch" role="group" aria-label="Medida do mapa de carga">
            {metrics
              .filter(m => allowedLoadMetric(m, finance) === m)
              .map(m => (
                <button type="button" key={m} aria-pressed={metric === m} onClick={() => setMetric(m)}>
                  {loadMetrics[m]}
                </button>
              ))}
          </div>
          <span className="wb-scale">
            Menos <i /> Mais
          </span>
        </div>
      )}
      {!teams.length ? (
        <p>Nenhuma equipe disponível para esta seleção.</p>
      ) : coast ? (
        <CoastalWeek
          rows={rows}
          active={selected ?? { team: preview.team, date: preview.day }}
          onInspect={({ team, day }) => {
            setHover(dayKey(team, day));
            if (selected) props.onOpen(team, day);
          }}
          renderCell={tile}
          pinned={props.pinned}
          togglePin={props.togglePin}
          canViewValues={canViewValues}
          showValues={finance}
          content={content}
          setContent={setCoastMode}
        >
          {!selected && <Preview cell={preview} matches={matches} finance={finance} coast />}
        </CoastalWeek>
      ) : (
        <>
          <div className="wb-scroll" role="region" aria-label="Programação da semana" tabIndex={0}>
            <div className="wb-grid" style={{ '--wb-count': teams.length } as CSSProperties}>
              {heat ? (
                <>
                  <div className="wb-corner">Dia</div>
                  {teams.map((team, i) => pin(team, rows[i]))}
                  <div className="wb-end wb-head" title="Total de serviços das equipes exibidas">
                    Serv./dia
                  </div>
                  {dates.map((day, j) => {
                    const column = rows.map(row => row[j]);
                    return (
                      <Fragment key={day}>
                        {dateLabel(day, j)}
                        {column.map(tile)}
                        <b className="wb-end">{sum(column)}</b>
                      </Fragment>
                    );
                  })}
                </>
              ) : (
                <>
                  <div className="wb-corner">Equipe</div>
                  {dates.map(dateLabel)}
                  {teams.map((team, i) => (
                    <Fragment key={team}>
                      {pin(team, rows[i])}
                      {rows[i].map(tile)}
                    </Fragment>
                  ))}
                </>
              )}
            </div>
          </div>
          <div className="wb-key">
            {!heat && (
              <span>
                <i /> Serviços
              </span>
            )}
            <span>
              <Check size={15} /> Concluído
            </span>
            <span>
              <Zap size={14} /> Desligamento
            </span>
            <span>
              <AlertTriangle size={14} /> Atenção
            </span>
            <span>
              <CirclePlus size={14} /> Extra
            </span>
            <span>{heat ? '· Livre' : 'F · Folga'}</span>
            {finance && <small>R$ arredondados · * Soma parcial · — Sem cálculo</small>}
          </div>
          {!selected && preview && <Preview cell={preview} matches={matches} finance={finance} />}
        </>
      )}
    </section>
  );
}
