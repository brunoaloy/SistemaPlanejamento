export const writeModuleLabels = {
  planning: 'Programação de serviços',
  returns: 'Retornos de campo',
  unavailability: 'Indisponibilidades',
  extra_demands: 'Demandas extras',
};
export const profileNames = {
  admin: 'Administrador',
  user: 'Usuário comum',
  planner: 'Planejador',
  supervisor: 'Supervisor de equipe',
  viewer: 'Consulta',
  finance: 'Financeiro',
};
type AccountProfile = 'planner' | 'supervisor' | 'viewer' | 'finance';
export type AuthUser = {
  id: number;
  display_name: string;
  username: string;
  role: 'admin' | 'user';
  profile?: AccountProfile | null;
  can_view_values?: boolean;
  can_export?: boolean;
  team_codes?: string[];
  write_modules?: string[];
  is_primary?: boolean;
  avatar_version?: number;
};
export function sectionLabel(name: string) {
  return name === 'Elisandro'
    ? 'SIPROG'
    : name === 'Demandas Extras'
      ? 'Demandas extras'
      : name === 'Configurações'
        ? 'Meu perfil'
        : name;
}
export function profileSectionAllowed(user: AuthUser | null, section: string) {
  if (section === 'Assistente de IA') return user?.role === 'admin' && !!user.is_primary;
  if (section === 'Atualizar sistema') return user?.role === 'admin';
  if (section === 'Chat dos admins') return user?.role === 'admin';
  if (section === 'Fechamento')
    return user?.role === 'admin' || (user?.profile === 'finance' && !!user.can_view_values);
  if (!user?.profile) return true;
  if (
    [
      'Meu dia',
      'Pendências',
      'Mapa',
      'Calendário',
      'Cadastro de serviços',
      'Indisponibilidades',
      'Agenda de emergências',
      'Demandas Extras',
      'Equipes',
      'Configurações',
      'Meus relatos',
      'Versões',
      'Atividades',
    ].includes(section)
  )
    return true;
  if (['Visão Geral', 'Valores', 'Inteligência operacional', 'Apresentação'].includes(section))
    return !!user.can_view_values;
  if (section === 'Planejamento inteligente')
    return ['planner', 'supervisor'].includes(user.profile) && !!user.write_modules?.includes('planning');
  if (['Orçamento', 'Produção'].includes(section))
    return ['finance', 'supervisor'].includes(user.profile) && !!user.can_view_values;
  if (['Base de dados', 'Serviços Executados', 'Elisandro'].includes(section))
    return user.profile === 'supervisor';
  if (section === 'Relatórios') return !!user.can_view_values;
  return false;
}
/** O que a conta consegue fazer de fato: cargo e módulos juntos, como em _profile_access no servidor. */
export function accountAbilities(user: AuthUser) {
  const free = !user.profile;
  const writes = (module: string, ...profiles: AccountProfile[]) =>
    free || (profiles.includes(user.profile!) && !!user.write_modules?.includes(module));
  return [
    { label: 'Programar serviços', on: writes('planning', 'planner', 'supervisor') },
    { label: 'Registrar retornos de campo', on: writes('returns', 'supervisor') },
    { label: 'Cadastrar indisponibilidades', on: writes('unavailability', 'planner', 'supervisor') },
    { label: 'Lançar demandas extras', on: writes('extra_demands', 'planner', 'supervisor') },
    { label: 'Ver valores em reais', on: free || !!user.can_view_values },
    { label: 'Exportar planilhas', on: free || !!user.can_export },
    { label: 'Fazer o fechamento financeiro', on: profileSectionAllowed(user, 'Fechamento') },
    ...(user.role === 'admin' ? [{ label: 'Administrar contas e sistema', on: true }] : []),
  ];
}
export type AuthMode = 'loading' | 'setup' | 'login' | 'register' | 'pending' | 'app';
