import { type Program, type ExtraDemand } from './models';

export const splitTeams = (value?: string | null) =>
  (value || '')
    .split(',')
    .map(code => code.trim())
    .filter(Boolean);
function mentionsShutdown(...values: (string | null | undefined)[]) {
  return values.some(value => typeof value === 'string' && /\bdeslig(?:amentos?|ar|ad[oa]s?)\b/i.test(value));
}
export function programNeedsShutdown(program: Program) {
  if (program.shutdown_mode) return program.shutdown_mode === 'with_shutdown';
  const source = program.lookup;
  return mentionsShutdown(
    program.authorization,
    program.observation,
    program.reason,
    source?.observacoes,
    source?.descricao,
    source?.texto_adicional_defeito
  );
}
// Pendente ou reprogramada que ainda não tem equipe ou data para entrar no calendário.
export function needsSchedule(demand: ExtraDemand) {
  return (
    ['Pendente', 'Reprogramada'].includes(demand.status) &&
    (!demand.team_code || (!demand.scheduled_date && !demand.completion_date))
  );
}
export function extraNeedsShutdown(demand: ExtraDemand) {
  return mentionsShutdown(demand.si, demand.anomaly_description, demand.reason_observation);
}
