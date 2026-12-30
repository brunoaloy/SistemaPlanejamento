import type { Program, Unavailability, ExtraDemand } from './models';
import type { Shutdown } from '../Shutdowns';
import { brlRound, calendarServiceTotal } from './calendarSummary';

type DayData = {
  team: string;
  day: string;
  today: string;
  programs: Program[];
  extras: ExtraDemand[];
  unavailable: Unavailability[];
  shutdowns: Shutdown[];
  limit?: number;
  target?: number;
  /** Porcentagem mínima da meta que o valor programado deve alcançar. */
  goalFloor?: number;
};

// Cada programação é contada na sua equipe. Uma demanda extra ou um apoio
// isolado aparece no calendário, mas não gera serviço nem receita adicional.
export function calendarDay(data: DayData) {
  const { programs, extras, unavailable, shutdowns, limit, day, today, target, goalFloor } = data;
  const total = calendarServiceTotal(programs);
  const conflict =
    (programs.length > 0 || extras.length > 0 || shutdowns.length > 0) &&
    unavailable.some(
      item => item.description === 'Turno Inteiro' || item.type.toLocaleLowerCase('pt-BR') === 'folga'
    );
  const overdue = day < today && programs.some(p => !p.status?.trim() && !p.program_return_history?.length);
  const overCapacity = limit !== undefined && programs.length > limit;
  // Só de hoje em diante e com todos os preços conhecidos. Dia de desligamento
  // costuma ter poucas ordens de propósito, por isso não entra.
  const belowGoal =
    goalFloor !== undefined &&
    !!target &&
    day >= today &&
    programs.length > 0 &&
    !shutdowns.length &&
    !total.excluded &&
    total.cents * 100 < target * goalFloor;
  const goalNote = belowGoal ? Math.floor((total.cents * 100) / target!) + '% da meta' : '';
  const operationalAlerts = [
    conflict && 'Conflito de disponibilidade',
    programs.some(p => p.completed_elsewhere) && 'Executada em outra programação',
    overdue && 'Falta retorno',
    overCapacity && 'Acima de ' + limit + ' serviços',
  ].filter(Boolean) as string[];
  const alerts = belowGoal ? [...operationalAlerts, 'Programado: ' + goalNote] : operationalAlerts;
  return {
    ...data,
    total,
    conflict,
    overdue,
    overCapacity,
    belowGoal,
    goalNote,
    operationalAlerts,
    alerts,
    filled: !!(programs.length || extras.length || unavailable.length || shutdowns.length),
    off: [...new Set(unavailable.map(item => item.type))].join(', '),
    shutdownTeams: new Set(shutdowns.flatMap(item => item.teams)).size,
  };
}

export type CalendarDay = ReturnType<typeof calendarDay>;
export const loadMetrics = {
  services: 'Serviços',
  ups: 'UPS',
  executed: 'Executados',
  planned: 'Programado',
  produced: 'Produzido',
  ratio: 'Programado / meta',
};
export type LoadMetric = keyof typeof loadMetrics;
export function allowedLoadMetric(metric: LoadMetric, canViewValues: boolean): LoadMetric {
  return canViewValues || metric === 'executed' || metric === 'ups' ? metric : 'services';
}

// null é desconhecido ou não aplicável, diferente de uma produção conhecida de R$ 0.
export function loadValue(cell: CalendarDay, metric: LoadMetric): number | null {
  const { total, target, day, today } = cell;
  if (!total.programmed) return null;
  switch (metric) {
    case 'services':
      return total.programmed;
    case 'ups':
      return total.noUps < total.programmed ? total.ups : null;
    case 'executed':
      return day <= today || total.executed ? total.executed : null;
    case 'planned':
      return total.excluded < total.programmed ? total.cents : null;
    case 'produced':
      return total.executedPriced && (day <= today || total.executed > 0) ? total.executedCents : null;
    case 'ratio':
      return target && target > 0 && total.excluded < total.programmed ? total.cents / target : null;
  }
}

export function loadLabel(cell: CalendarDay, metric: LoadMetric) {
  const value = loadValue(cell, metric);
  if (value === null) return '—';
  if (metric === 'services' || metric === 'executed') return String(value);
  if (metric === 'ups') return cell.total.upsLabel;
  const partial = metric === 'produced' ? cell.total.executedExcluded : cell.total.excluded;
  const label =
    metric === 'ratio' ? Math.floor((cell.total.cents * 100) / cell.target!) + '%' : brlRound.format(value / 100);
  return label + (partial ? '*' : '');
}
