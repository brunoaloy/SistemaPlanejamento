import { type Program } from './models';
import { splitTeams } from './intervention';

export function shareText(p: Program) {
  return [
    `Equipe: ${p.team_code || ''}`,
    `Ordem de serviço: ${p.execution_order || ''}`,
    `Descrição do serviço: ${p.lookup?.descricao ?? ''}`,
    `AL: ${p.lookup?.al ?? ''}`,
    `N° de comp: ${p.lookup?.comp ?? ''}`,
    `GEO NOVO: ${p.lookup?.geo_novo ?? ''}`,
    `GEO ANTIGO: ${p.lookup?.geo_antigo ?? ''}`,
    `SI: ${p.authorization ?? ''}`,
    `Origem: ${p.origin ?? ''}`,
    ...(p.shutdown_mode === 'with_shutdown'
      ? [`Desligamento: ${[p.team_code, ...splitTeams(p.support_teams)].filter(Boolean).join(', ')}`]
      : []),
  ].join('\n');
}
