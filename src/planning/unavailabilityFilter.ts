import type { Unavailability } from './models';

export type UnavailabilityFilter = {
  search: string;
  team: string;
  type: string;
  when: '' | 'today' | 'next' | 'past';
  start: string;
  end: string;
};
export const noUnavailabilityFilter: UnavailabilityFilter = {
  search: '',
  team: '',
  type: '',
  when: '',
  start: '',
  end: '',
};
const plain = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** Um lançamento pode ter várias equipes: ele aparece inteiro quando qualquer uma delas atende. */
export function matchesUnavailability(group: Unavailability[], filter: UnavailabilityFilter, today: string) {
  const item = group[0];
  if (filter.team && !group.some(row => row.team_code === filter.team)) return false;
  if (filter.type && item.type !== filter.type) return false;
  if (filter.when === 'today' && !(item.start_date <= today && item.end_date >= today)) return false;
  if (filter.when === 'next' && item.start_date <= today) return false;
  if (filter.when === 'past' && item.end_date >= today) return false;
  // Vale qualquer dia em comum com o período, não só o começo.
  if (filter.start && item.end_date < filter.start) return false;
  if (filter.end && item.start_date > filter.end) return false;
  const text = plain(
    [
      ...group.map(row => row.team_code),
      item.type,
      item.description,
      item.observation,
      item.created_by,
      item.updated_by || '',
    ].join(' '),
  );
  return plain(filter.search)
    .split(/\s+/)
    .every(word => text.includes(word));
}
