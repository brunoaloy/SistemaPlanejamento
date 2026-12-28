export const isServiceDescription = (name: string) => name.toUpperCase() === 'DESCRIÇÃO DA AÇÃO P/ DEF';

export function databaseColumnClass(header: string) {
  const name = header.toUpperCase();
  if (name === 'ORDEM DE EXECUÇÃO') return 'db-order-column';
  if (name === 'DESCRIÇÃO DA AÇÃO P/ DEF') return 'db-description-column';
  return undefined;
}
const HIDDEN_BASE_COLUMNS = ['Executado', 'STATUS EXECUÇÃO', 'TIPO ACESSO', 'LOCALIZAÇÃO'];
const HIDDEN_BASE_FILTERS = [
  'NOTA DA ORDEM',
  'PRIO DEF',
  'CLASSE DO ALVO',
  'qtd_def',
  'ROTA',
  'CONJUNTO',
  'DATA INSPEÇÃO',
  'ORDEM DE INSPEÇÃO',
  'STATUS EXECUÇÃO',
  'TIPO ACESSO',
  'OBSERVAÇÕES',
  'LATITUDE DEFEITO',
  'LONGITUDE DEFEITO',
  'Executado',
];
export function filterTitle(h: string) {
  return h === '_status' ? 'Status' : h === 'Pacote_Mês' ? 'PACOTE/MÊS' : h === 'qtd_def' ? 'QTD_DEF' : h;
}
export function baseVisibleHeaders(headers: string[]) {
  const visible = headers.filter(h => !HIDDEN_BASE_COLUMNS.includes(h));
  return ['ORIGEM', ...visible.filter(h => (h.toUpperCase() === 'ORIGEM' ? false : true))].filter(
    (h, i, a) => a.indexOf(h) === i && visible.includes(h)
  );
}
