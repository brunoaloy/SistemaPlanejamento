import { type WeeklyReport, executionRate, reportDate, reportMoney, reportNumber } from './report';

export const sections = {
  cover: 'Capa',
  plan: 'Plano de manutenção',
  overview: 'Indicadores',
  teams: 'Equipes',
  ups: 'UPS',
  finance: 'Valores',
  extras: 'Demandas extras',
  reasons: 'Não execução',
} as const;
export type Section = keyof typeof sections;
export const allSections = Object.keys(sections) as Section[];
export type Slide = {
  group: Section;
  title: string;
  note: string;
  facts?: [string, string][];
  bars?: { name: string; value: string; ratio: number; reasons?: string[] }[];
  columns?: string[];
  rows?: string[][];
};
export const num = (n: number) => reportNumber.format(n);
export const money = (n: number) => reportMoney.format(n / 100);
export const rate = (n: number, total: number) =>
  total
    ? (n / total).toLocaleString('pt-BR', {
        style: 'percent',
        maximumFractionDigits: 1,
      })
    : '—';
export const teamName = (name: string) => name.replace(/^RS-OSO-/, '') || 'Sem equipe';
export const packLabel = (packs?: string[]) =>
  !packs?.length ? '' : packs.length > 2 ? packs.length + ' pacotes' : packs.join(' + ').replace(/_/g, ' ');
const dates = (d: WeeklyReport) =>
  d.start === d.end
    ? reportDate(d.start)
    : 'Semana ' + d.week + ' · ' + reportDate(d.start) + ' a ' + reportDate(d.end);
export const period = (d: WeeklyReport) =>
  dates(d) +
  (d.packs?.length ? ' · ' + (d.packs.length > 1 ? d.packs.length + ' pacotes' : packLabel(d.packs)) : '');
export const reportTitle = (d: WeeklyReport) =>
  d.start === d.end ? 'Fechamento diário' : 'Check-out semanal';
export const rescheduledCount = (d: WeeklyReport) =>
  d.extra_items.filter(x => x.status === 'Reprogramada').length;

// O navegador e o PowerPoint do roteiro leem as mesmas páginas, inclusive as quebras de equipe.
export function meetingSlides(d: WeeklyReport, selected: Section[]): Slide[] {
  const p = d.plan,
    t = d.totals,
    showMoney = selected.includes('finance');
  const deck: Slide[] = [];
  function put(page: Slide) {
    // Extra não tem pacote: com o filtro, a seção sai do roteiro.
    if (selected.includes(page.group) && !(d.packs?.length && page.group === 'extras')) deck.push(page);
  }
  function pages(slide: Slide, rows: string[][]) {
    const size = 7,
      count = Math.ceil(rows.length / size);
    if (!rows.length) {
      put({ ...slide, rows: [] });
      return;
    }
    for (let i = 0; i < rows.length; i += size)
      put({
        ...slide,
        title: slide.title + (count > 1 ? ' · ' + (i / size + 1) + '/' + count : ''),
        rows: rows.slice(i, i + size),
      });
  }
  put({ group: 'cover', title: reportTitle(d), note: dates(d) + (d.packs?.length ? '\n' + packLabel(d.packs) : '') });
  put({
    group: 'plan',
    title: 'Execução do plano de manutenção',
    bars: [
      {
        name: d.packs?.length ? 'Pacote na base atual' : 'Plano atual',
        value: num(p.executed) + ' de ' + num(p.total) + ' · ' + rate(p.executed, p.total),
        ratio: p.executed / (p.total || 1),
      },
      {
        name: 'No período',
        value:
          num(p.period_executed) +
          ' de ' +
          num(p.period_total) +
          ' · ' +
          rate(p.period_executed, p.period_total),
        ratio: p.period_executed / (p.period_total || 1),
      },
    ],
    note:
      'OS únicas da base em ' +
      reportDate(p.as_of) +
      '. No período, ' +
      num(p.period_no_return) +
      ' sem retorno, ' +
      num(p.period_reschedule) +
      ' para reprogramar e ' +
      num(p.period_not_executed) +
      ' não executadas.',
  });
  put({
    group: 'overview',
    title: 'Resumo da operação',
    facts: [
      ['Programadas', num(t.scheduled)],
      ['Executadas', num(t.executed)],
      ['UPS executadas', num(t.executed_ups)],
      showMoney ? ['Valor produzido', money(t.executed_price_cents)] : ['Execução', executionRate(t)],
    ],
    note:
      'Todas as programações · ' +
      num(t.no_return) +
      ' sem retorno · ' +
      num(t.reschedule) +
      ' para reprogramar' +
      (showMoney && t.executed_without_total
        ? ' · ' + num(t.executed_without_total) + ' executadas sem valor'
        : ''),
  });
  const active = d.teams.filter(x => x.scheduled > 0);
  pages(
    {
      group: 'teams',
      title: 'Serviços por equipe',
      columns: ['Equipe', 'Prog.', 'Exec.', 'Sem retorno', 'Execução'],
      note: 'Programações com retorno Executado · ' + executionRate(t) + ' do período.',
    },
    active.map(x => [teamName(x.team), num(x.scheduled), num(x.executed), num(x.no_return), executionRate(x)])
  );
  pages(
    {
      group: 'ups',
      title: 'UPS por equipe',
      columns: ['Equipe', 'Programadas', 'Executadas', 'Execução'],
      note: num(t.executed_ups) + ' de ' + num(t.ups) + ' UPS executadas.',
    },
    active.map(x => [teamName(x.team), num(x.ups), num(x.executed_ups), rate(x.executed_ups, x.ups)])
  );
  pages(
    {
      group: 'finance',
      title: 'Valores por equipe',
      columns: ['Equipe', 'Programado', 'Produzido'],
      note:
        money(t.executed_price_cents) +
        ' produzidos · ' +
        num(t.executed_without_total) +
        ' executadas sem preço ou metragem.',
    },
    active.map(x => [teamName(x.team), money(x.price_cents), money(x.executed_price_cents)])
  );
  const rescheduled = new Map<string, number>();
  for (const x of d.extra_items)
    if (x.status === 'Reprogramada') rescheduled.set(x.team, (rescheduled.get(x.team) ?? 0) + 1);
  const waiting = d.undated?.open ?? 0;
  const dated = d.teams.filter(x => x.extra > 0);
  // Com fila e nenhuma extra na semana, a página da fila explica o vazio.
  if (dated.length || !waiting)
    pages(
      {
        group: 'extras',
        title: 'Demandas extras',
        columns: ['Equipe', 'Total', 'Atendidas', 'Pendentes', 'Reprogram.'],
        note:
          num(t.extra_executed) +
          ' atendidas por conclusão · ' +
          num(t.extra_pending) +
          ' pendentes · ' +
          num(rescheduledCount(d)) +
          ' reprogramadas. Contagem separada do plano.',
      },
      dated.map(x => [
        teamName(x.team),
        num(x.extra),
        num(x.extra_executed),
        num(x.extra_pending),
        num(rescheduled.get(x.team) ?? 0),
      ])
    );
  const attended = new Map<string, number>();
  for (const item of d.extra_items) {
    if (item.status !== 'Executado') continue;
    const name = item.occurrence.trim() || item.description.trim() || 'Sem ocorrência informada';
    attended.set(name, (attended.get(name) ?? 0) + 1);
  }
  if (attended.size) {
    const kinds = Array.from(attended.entries()).sort((a, b) => b[1] - a[1]);
    const main = kinds.slice(0, 4);
    if (kinds.length > 4) main.push(['Demais ocorrências', kinds.slice(4).reduce((a, b) => a + b[1], 0)]);
    put({
      group: 'extras',
      title: 'Extras atendidas por ocorrência',
      bars: main.map(([name, count]) => ({
        name,
        value: num(count),
        ratio: count / t.extra_executed,
      })),
      note: num(t.extra_executed) + ' atendimentos concluídos no período.',
    });
  }
  if (waiting) {
    const months = Object.entries(d.undated.months ?? {}).sort((a, b) => b[0].localeCompare(a[0]));
    const shown = months.slice(0, 4);
    const older = waiting - shown.reduce((n, x) => n + x[1], 0);
    const bar = (name: string, count: number) => ({
      name,
      value: num(count),
      ratio: count / waiting,
    });
    const bars = shown.map(([month, count]) =>
      bar(month ? 'Ocorrências de ' + month.slice(5) + '/' + month.slice(0, 4) : 'Mês não informado', count)
    );
    if (older > 0) bars.push(bar(shown.length ? 'Demais meses' : 'Em aberto', older));
    put({
      group: 'extras',
      title: 'Extras em aberto, sem data',
      bars,
      note:
        (dated.length ? '' : 'Nenhuma extra com data neste período. ') +
        num(waiting) +
        ' em aberto sem data na base. Posição de hoje, fora da contagem do período.',
    });
  }
  const top = d.reasons.slice(0, 4).map(x => ({ ...x, reasons: [x.label] }));
  const rest = d.reasons.slice(4);
  const other = rest.reduce((n, x) => n + x.count, 0);
  if (other) top.push({ label: 'Demais motivos', count: other, reasons: rest.map(x => x.label) });
  put({
    group: 'reasons',
    title: 'Motivos de não execução',
    bars: top.map(x => ({
      name: x.label,
      value: num(x.count),
      ratio: x.count / (t.not_executed || 1),
      reasons: x.reasons,
    })),
    note:
      num(t.not_executed) + ' não executadas. Reprogramações e ordens sem retorno ficam fora deste gráfico.',
  });
  return deck;
}
