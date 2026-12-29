import { type Program } from './models';
import { brlPrice } from '../shared/ServicePriceCell';
import { goalStatus } from '../teamGoals';

export const brlRound = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  maximumFractionDigits: 0,
});
export const upsNumber = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
export const atNoon = (day: string) => new Date(day + 'T12:00:00');
const capitalize = (text: string) => text[0].toUpperCase() + text.slice(1);
export const monthTitle = (day: string) =>
  capitalize(atNoon(day).toLocaleDateString('pt-BR', { month: 'long' })) + ', ' + day.slice(0, 4);
export const dayTitle = (day: string) =>
  capitalize(atNoon(day).toLocaleDateString('pt-BR', { weekday: 'long' }).replace('-feira', '')) +
  ', ' +
  day.slice(8) +
  '/' +
  day.slice(5, 7);
export const rangeTitle = (start: string, end: string) => {
  const month = (day: string) => atNoon(day).toLocaleDateString('pt-BR', { month: 'long' });
  return `${Number(start.slice(8))}${month(start) === month(end) ? '' : ' de ' + month(start)} – ${Number(end.slice(8))} de ${month(end)}`;
};
export function calendarServiceTotal(programs: Program[]) {
  let cents = 0,
    priced = 0,
    executed = 0,
    executedCents = 0,
    executedExcluded = 0,
    ups = 0,
    executedUps = 0,
    noUps = 0;
  for (const program of programs) {
    const units = program.lookup?.qtd_ups;
    if (units == null) noUps++;
    else {
      ups += Number(units);
      if (program.status?.trim() === 'Executado') executedUps += Number(units);
    }
    const value = program.service_price?.program_cents;
    if (program.status?.trim() === 'Executado') {
      executed++;
      if (value == null) executedExcluded++;
      else executedCents += value;
    }
    if (value == null) continue;
    cents += value;
    priced++;
  }
  const executedPriced = executed === 0 || executed > executedExcluded;
  return {
    cents,
    label: priced ? brlPrice.format(cents / 100) : 'Sem valor total',
    excluded: programs.length - priced,
    executed,
    executedCents,
    executedExcluded,
    executedPriced,
    programmed: programs.length,
    ups,
    executedUps,
    noUps,
    // O asterisco avisa que há ordem sem UPS na Base; sem nenhuma, não existe total.
    upsLabel: noUps === programs.length ? '—' : upsNumber.format(ups) + (noUps ? '*' : ''),
    executedLabel: executedPriced ? brlPrice.format(executedCents / 100) : 'Sem valor',
  };
}

export function calendarExecutionGoal(
  target: number | undefined,
  total: ReturnType<typeof calendarServiceTotal>
) {
  return goalStatus(target, {
    cents: total.executedCents,
    programmed: total.programmed,
    excluded: total.executedExcluded,
  });
}
export const EMPTY_PROGRAMS: Program[] = [];
export const PRIMARY = [
  'RS-OSO-P001M',
  'RS-OSO-P002M',
  'RS-OSO-P005M',
  'RS-OSO-P006M',
  'RS-OSO-V002M',
  'RS-OSO-V003M',
  'RS-OSO-T001M',
  'RS-OSO-T002M',
  'RS-OSO-T003M',
  'RS-OSO-O001M',
  'RS-OSO-O002M',
  'RS-OSO-O003M',
  'RS-OSO-O004M',
];
