export type ServicePrice = {
  amount: string;
  unit: string;
  status: string;
  confidence: string;
  codes: string;
  program_cents: number | null;
};
export type ShutdownMode = '' | 'with_shutdown' | 'without_shutdown';
export const shutdownLabels: Record<ShutdownMode, string> = {
  '': 'Não informado',
  with_shutdown: 'Com desligamento',
  without_shutdown: 'Sem desligamento',
};
export type BulkLaunchItem = {
  execution_order: string;
  found: boolean;
  eligible: boolean;
  already_registered: boolean;
  data?: {
    descricao?: string;
    geo_antigo?: string | number;
    geo_novo?: string | number;
    coordinates?: [number, number] | null;
  } | null;
  service_price?: ServicePrice | null;
  issue?: string;
  authorization?: string;
  shutdownModeOverride?: ShutdownMode;
  open_past?: OpenPast | null;
  previousStatus?: string;
  previousReason?: string;
};
// Programação de um dia que já passou, ainda sem retorno: trava a ordem até alguém dizer o que houve.
type OpenPast = { id: number; team_code: string; scheduled_date: string; can_return: boolean };
export const bulkReady = (item: BulkLaunchItem) =>
  item.found && (item.eligible || (!!item.open_past?.can_return && !!item.previousReason));

export type ExtraDemand = {
  id: number;
  service_price?: ServicePrice | null;
  locality: string;
  occurrence: string;
  nds: string;
  team_code: string;
  scheduled_date: string;
  completion_date: string;
  execution_order: string;
  al: string;
  component_no: string;
  busbar: string;
  anomaly_description: string;
  defect_qty: string;
  si: string;
  reason_observation: string;
  status: string;
  month: string;
  created_by: string;
  created_at: string;
  updated_at: string;
};
export type Team = { code: string; category: string };
export type Unavailability = {
  id: number;
  group_id: string;
  start_date: string;
  end_date: string;
  team_code: string;
  type: string;
  description: string;
  observation: string;
  created_by: string;
  created_at: string;
  updated_by?: string;
  updated_at?: string;
};
export type Program = {
  completed_elsewhere?: boolean;
  id: number;
  service_price?: ServicePrice | null;
  revision: number;
  summary?: boolean;
  has_program_return?: boolean;
  shutdown_mode?: ShutdownMode;
  support_teams?: string;
  sequence_no?: number;
  execution_order: string;
  origin: string;
  team_code: string;
  scheduled_date: string;
  authorization: string;
  status: string;
  reason: string;
  observation: string;
  /** Retorno do agendamento anterior, quando este ainda não tem o seu. */
  last_return?: {
    status: string;
    reason: string;
    observation: string;
    team_code: string;
    scheduled_date: string;
  };
  lookup: any;
  return_history?: any[];
  program_return_history?: any[];
};

export type UpsDay = {
  date: string;
  team: string;
  services: number;
  ups: number;
  executed_ups: number;
  missing: number;
};
export type CadastroPageData = {
  planners?: { VP: string; OT: string };
  services: Program[];
  matched_ids: number[];
  ups_days?: UpsDay[] | null;
  total: number;
  offset: number;
  options: { team_code: string[]; scheduled_date: string[]; origin: string[] };
};
export type BulkProgramTarget = Pick<
  Program,
  | 'id'
  | 'revision'
  | 'scheduled_date'
  | 'execution_order'
  | 'team_code'
  | 'authorization'
  | 'shutdown_mode'
  | 'support_teams'
  | 'status'
  | 'reason'
  | 'observation'
>;
