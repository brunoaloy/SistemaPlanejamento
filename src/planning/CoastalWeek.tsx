import type { ReactNode } from 'react';
import { AlertTriangle, Check, CirclePlus, Pin, Waves, Zap } from 'lucide-react';
import { DAYS, br, isoWeekInfo } from '../calendarDates';
import { teamKind } from '../teamKinds';
import { PRIMARY, atNoon, upsNumber } from './calendarSummary';
import type { CalendarDay } from './calendarDay';

export type CoastContent = 'services' | 'values' | 'ups';
type CoastProps = {
  rows: CalendarDay[][];
  active: { team: string; date: string };
  onInspect: (cell: CalendarDay) => void;
  renderCell: (cell: CalendarDay, index: number, row: CalendarDay[]) => ReactNode;
  pinned: string[];
  togglePin: (team: string) => void;
  canViewValues: boolean;
  showValues: boolean;
  content: CoastContent;
  setContent: (content: CoastContent) => void;
  children: ReactNode;
};

// O código mantém a cor mesmo ao fixar a equipe ou filtrar a semana.
function teamColor(team: string) {
  const index = PRIMARY.indexOf(team);
  const key = index >= 0 ? index : [...team].reduce((n, c) => n + c.charCodeAt(0), 0);
  return key % 6;
}

function band(cell?: CalendarDay) {
  if (!cell?.filled) return 'empty';
  if (cell.total.programmed) return 'work';
  if (cell.off) return 'off';
  return 'event';
}

export function coastBand(row: CalendarDay[], i: number) {
  const kind = band(row[i]);
  return {
    'data-band': kind,
    'data-left': kind !== 'empty' && band(row[i - 1]) === kind,
    'data-right': kind !== 'empty' && band(row[i + 1]) === kind,
  };
}

export function CoastLabel({ cell, value, unit = '' }: { cell: CalendarDay; value: string; unit?: string }) {
  const { total, off, extras, shutdowns } = cell;
  if (total.programmed)
    return (
      <>
        <b>{total.programmed}</b>
        {value && (
          <small>
            {value}
            {unit && <span>{unit}</span>}
          </small>
        )}
      </>
    );
  const label = off || (extras.length ? '+' + extras.length : shutdowns.length ? 'Apoio' + (cell.shutdownTeams > 1 ? ' · ' + cell.shutdownTeams + ' equipes' : '') : '');
  return (
    <span className="coast-event">
      <span>{label}</span>
      <span>{off ? off[0] : label.startsWith('Apoio') ? 'A' : label}</span>
    </span>
  );
}

function heading(teams: string[]) {
  const kind = teamKind(teams[0]);
  if (!kind || !teams.every(team => teamKind(team) === kind)) return 'Equipes de campo';
  return kind === 'TAT' ? 'Equipes TAT' : 'Equipes de ' + kind.toLowerCase();
}

const month = (day: string) => atNoon(day).toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
const dateLabel = (day: string) => day.slice(8) + ' ' + month(day) + ' ' + day.slice(0, 4);
const sum = (cells: CalendarDay[]) => cells.reduce((n, c) => n + c.total.programmed, 0);

const sumUps = (cells: CalendarDay[]) => cells.reduce((n, c) => n + c.total.ups, 0);

export default function CoastalWeek({
  rows,
  active,
  onInspect,
  renderCell,
  pinned,
  togglePin,
  canViewValues,
  showValues,
  content,
  setContent,
  children,
}: CoastProps) {
  const dates = rows[0].map(c => c.day);
  const start = dates[0],
    end = dates[dates.length - 1];
  const week = isoWeekInfo(atNoon(start)).week;
  const cells = rows.flat();
  const total = sum(cells);
  return (
    <div className="coast" data-content={content}>
      <div className="coast-header">
        <div className="coast-brand">
          <span>
            <Waves size={20} /> Litoral Norte
          </span>
          <strong>{heading(rows.map(row => row[0].team))}</strong>
        </div>
        <div className="coast-title">
          <div>
            <strong>Programação semanal</strong>
            <span>
              {dateLabel(start)} – {dateLabel(end)}
              <span className="coast-week"> · Semana {week}</span>
            </span>
          </div>
          <div className="coast-toggle" role="group" aria-label="Conteúdo das faixas">
            <button type="button" aria-pressed={content === 'services'} onClick={() => setContent('services')}>
              Serviços
            </button>
            {canViewValues && (
              <button type="button" aria-pressed={content === 'values'} onClick={() => setContent('values')}>
                + Valores
              </button>
            )}
            <button type="button" aria-pressed={content === 'ups'} onClick={() => setContent('ups')}>
              + UPS
            </button>
          </div>
        </div>
      </div>
      <div className="coast-scroll" role="region" aria-label="Programação da semana" tabIndex={0}>
        <div className="coast-row coast-days">
          <div className="coast-corner">
            {rows.length} {rows.length === 1 ? 'equipe' : 'equipes'}
            <span>{content === 'ups' ? 'UPS' : 'Serviços'}</span>
          </div>
          {dates.map((day, i) => {
            const column = rows.map(row => row[i]);
            const target = column.find(c => c.team === active.team) ?? column[0];
            return (
              <button
                type="button"
                key={day}
                aria-current={day === target.today ? 'date' : undefined}
                aria-label={DAYS[i] + ', ' + br(day)}
                aria-pressed={day === active.date}
                onClick={() => onInspect(target)}
              >
                {DAYS[i].slice(0, 3)}
                <b>{day.slice(8)}</b>
              </button>
            );
          })}
        </div>
        {rows.map(row => {
          const { team } = row[0];
          const fixed = pinned.includes(team);
          const target = row.find(c => c.day === active.date) ?? row[0];
          const label = team || 'Sem equipe';
          const weekly = sum(row),
            weeklyUps = upsNumber.format(sumUps(row));
          const pinLabel = (fixed ? 'Desafixar ' : 'Fixar ') + label;
          return (
            <div className="coast-row coast-team" key={team} data-color={teamColor(team)}>
              <div className="coast-label" data-active={active.team === team}>
                <button
                  type="button"
                  className="coast-pin"
                  aria-pressed={fixed}
                  aria-label={pinLabel}
                  title={pinLabel}
                  onClick={() => togglePin(team)}
                >
                  {fixed ? <Pin size={13} /> : <i />}
                </button>
                <button
                  type="button"
                  className="coast-name"
                  title={label + ' · ' + weekly + ' serviços na semana · ' + weeklyUps + ' UPS'}
                  aria-label={'Ver resumo de ' + label + ', ' + weekly + ' serviços na semana, ' + weeklyUps + ' UPS'}
                  aria-pressed={active.team === team}
                  onClick={() => onInspect(target)}
                >
                  <span>
                    {team.startsWith('RS-OSO-') ? (
                      <>
                        <span className="coast-prefix">RS-OSO-</span>
                        {team.slice(7)}
                      </>
                    ) : (
                      label
                    )}
                  </span>
                  <b>{content === 'ups' ? weeklyUps : weekly}</b>
                </button>
              </div>
              {row.map(renderCell)}
            </div>
          );
        })}
      </div>
      <div className="coast-footer">
        <div className="wb-key">
          {cells.some(c => c.shutdowns.length > 0) && (
            <span>
              <Zap size={13} /> Desligamento
            </span>
          )}
          {cells.some(c => c.off) && (
            <span>
              <i /> {cells.every(c => !c.off || c.off === 'Folga') ? 'Folga' : 'Indisponível'}
            </span>
          )}
          {cells.some(c => c.alerts.length > 0) && (
            <span>
              <AlertTriangle size={14} /> Atenção
            </span>
          )}
          {cells.some(c => c.extras.length > 0) && (
            <span>
              <CirclePlus size={14} /> Extra
            </span>
          )}
          {cells.some(c => c.total.programmed && c.total.programmed === c.total.executed) && (
            <span>
              <Check size={15} /> Concluído
            </span>
          )}
          {!showValues && content === 'ups' && cells.some(c => c.total.noUps > 0) && (
            <span>* Há ordem sem UPS na Base</span>
          )}
          {showValues && cells.some(c => c.total.excluded > 0) && <span>* Parcial · — Sem cálculo</span>}
          <small>
            {total} {total === 1 ? 'serviço' : 'serviços'} na semana · {upsNumber.format(sumUps(cells))} UPS
          </small>
        </div>
        {children}
      </div>
    </div>
  );
}
