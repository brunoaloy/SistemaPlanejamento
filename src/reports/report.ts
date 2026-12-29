import type { GoalProgress } from '../teamGoals';
export type WeeklyMetrics = {
  scheduled: number;
  executed: number;
  not_executed: number;
  reschedule: number;
  no_return: number;
  other: number;
  overdue: number;
  ups: number;
  price_cents: number;
  executed_ups: number;
  executed_price_cents: number;
  executed_without_total: number;
  without_total: number;
  extra: number;
  extra_executed: number;
  extra_pending: number;
  extra_other: number;
  unavailable_days: number;
};

export type WeeklyReport = {
  start: string;
  end: string;
  week: number;
  year: number;
  totals: WeeklyMetrics;
  plan: {
    as_of: string;
    total: number;
    executed: number;
    period_total: number;
    period_executed: number;
    period_no_return: number;
    period_reschedule: number;
    period_not_executed: number;
  };
  extra_items: {
    id: number;
    team: string;
    date: string;
    order: string;
    status: string;
    locality: string;
    description: string;
    occurrence: string;
  }[];
  /** Pacotes da base (Pacote/Mês) e os escolhidos no filtro; vazio = todos. */
  packages?: string[];
  packs?: string[];
  undated: { open: number; executed: number; months?: Record<string, number> };
  days: (WeeklyMetrics & { date: string })[];
  reasons: { label: string; count: number }[];
  goal_workdays: number;
  goals: { team: string; target_cents: number; days: Record<string, GoalProgress> }[];
  teams: (WeeklyMetrics & { team: string; reasons: string[]; components: string[]; occurrences: string[] })[];
};

export const reportNumber = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 4 });
export const reportMoney = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const reportDate = (value: string) => value.split('-').reverse().join('/');
export const executionRate = (metrics: WeeklyMetrics) =>
  metrics.scheduled
    ? new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 }).format(
        metrics.executed / metrics.scheduled
      )
    : '—';

export const productionHeadings = [
  'Equipe',
  'Setor',
  'Programadas',
  'Executadas',
  'UPS prog.',
  'UPS exec.',
  'Valor programado',
  'Valor produzido',
  'Prog. sem total',
];

export function reportSector(team: string) {
  const code = /^RS-OSO-([PVTO])\d+M$/.exec(team)?.[1];
  return (
    ({ P: 'PODA', V: 'LV', T: 'TAT', O: 'LM' } as Record<string, string>)[code || ''] ||
    (team ? 'Outros' : 'Sem equipe')
  );
}

export function productionRow(team: string, metrics: WeeklyMetrics, total = false) {
  return [
    team || 'Sem equipe',
    total ? '—' : reportSector(team),
    reportNumber.format(metrics.scheduled),
    reportNumber.format(metrics.executed),
    reportNumber.format(metrics.ups),
    reportNumber.format(metrics.executed_ups),
    reportMoney.format(metrics.price_cents / 100),
    reportMoney.format(metrics.executed_price_cents / 100),
    reportNumber.format(metrics.without_total),
  ];
}

export type DailyOrder = {
  id: number;
  team: string;
  order: string;
  description: string;
  status: string;
  cents: number | null;
};
type DailyExtra = { id: number; team: string; order: string; occurrence: string };
export type DailyResult = WeeklyReport & { orders: DailyOrder[]; executed_extras: DailyExtra[] };
