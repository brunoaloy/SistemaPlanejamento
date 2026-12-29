import { Search } from 'lucide-react';
import Fold from '../mobile/Fold';
import { noUnavailabilityFilter, type UnavailabilityFilter } from './unavailabilityFilter';
import './unavailabilityFilters.css';

export default function UnavailabilityFilters({
  value,
  teams,
  types,
  onChange,
}: {
  value: UnavailabilityFilter;
  teams: string[];
  types: string[];
  onChange: (value: UnavailabilityFilter) => void;
}) {
  const set = (change: Partial<UnavailabilityFilter>) => onChange({ ...value, ...change });
  const active = Object.values(value).filter(Boolean).length;
  const wrong = !!value.start && !!value.end && value.end < value.start;
  return (
    <Fold title={'Filtros' + (active ? ` (${active})` : '')}>
      <div className="unavail-filters" role="search" aria-label="Filtrar indisponibilidades">
        <label className="unavail-search">
          <span>Pesquisar</span>
          <span className="unavail-search-box">
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              value={value.search}
              onChange={event => set({ search: event.target.value })}
              placeholder="Equipe, observação, responsável..."
            />
          </span>
        </label>
        <label>
          <span>Equipe</span>
          <select value={value.team} onChange={event => set({ team: event.target.value })}>
            <option value="">Todas</option>
            {teams.map(team => (
              <option key={team}>{team}</option>
            ))}
          </select>
        </label>
        <label>
          <span>Tipo</span>
          <select value={value.type} onChange={event => set({ type: event.target.value })}>
            <option value="">Todos</option>
            {types.map(type => (
              <option key={type}>{type}</option>
            ))}
          </select>
        </label>
        <label>
          <span>Situação</span>
          <select
            value={value.when}
            onChange={event => set({ when: event.target.value as UnavailabilityFilter['when'] })}
          >
            <option value="">Todas</option>
            <option value="today">Valendo hoje</option>
            <option value="next">Próximas</option>
            <option value="past">Já passaram</option>
          </select>
        </label>
        <label>
          <span>De</span>
          <input type="date" value={value.start} onChange={event => set({ start: event.target.value })} />
        </label>
        <label>
          <span>Até</span>
          <input
            type="date"
            value={value.end}
            aria-invalid={wrong || undefined}
            onChange={event => set({ end: event.target.value })}
          />
        </label>
        <button type="button" disabled={!active} onClick={() => onChange(noUnavailabilityFilter)}>
          Limpar filtros
        </button>
      </div>
      {wrong && (
        <p role="alert" className="warning">
          A data "Até" é anterior à data "De".
        </p>
      )}
    </Fold>
  );
}
