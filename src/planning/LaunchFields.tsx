import { type BulkLaunchItem, shutdownLabels, type ShutdownMode } from './models';
import { br } from '../calendarDates';
import { RETURN_REASONS } from '../teamKinds';
import { useState } from 'react';
import { MapPinned } from 'lucide-react';

// Situação da ordem que ficou aberta num dia que já passou, com o retorno preenchido ali mesmo.
export function OpenPastCell({
  item,
  busy,
  onChange,
}: {
  item: BulkLaunchItem;
  busy: boolean;
  onChange: (change: Partial<BulkLaunchItem>) => void;
}) {
  const past = item.open_past!;
  return (
    <div className="open-past">
      <b>
        Aberta em {br(past.scheduled_date)} · {past.team_code}
      </b>
      {past.can_return ? (
        <>
          <select
            aria-label={`O que houve com a ordem ${item.execution_order} na data anterior`}
            value={item.previousStatus || 'Reprogramar'}
            disabled={busy}
            onChange={event => onChange({ previousStatus: event.target.value })}
          >
            <option>Reprogramar</option>
            <option>Não executado</option>
          </select>
          <select
            aria-label={`Motivo da ordem ${item.execution_order} na data anterior`}
            value={item.previousReason || ''}
            disabled={busy}
            onChange={event => onChange({ previousReason: event.target.value })}
          >
            <option value="">Escolha o motivo</option>
            {RETURN_REASONS.map(reason => (
              <option key={reason}>{reason}</option>
            ))}
          </select>
        </>
      ) : (
        <small>Falta o retorno desse dia. Peça ao supervisor para lançar.</small>
      )}
    </div>
  );
}
export function OpenPastAll({
  total,
  busy,
  onApply,
}: {
  total: number;
  busy: boolean;
  onApply: (status: string, reason: string) => void;
}) {
  const [status, setStatus] = useState('Reprogramar'),
    [reason, setReason] = useState('');
  return (
    <div className="open-past-all">
      <span>
        <b>{total} ordens ficaram abertas em data antiga.</b> Mesmo motivo para todas?
      </span>
      <select
        aria-label="O que houve com todas"
        value={status}
        disabled={busy}
        onChange={event => setStatus(event.target.value)}
      >
        <option>Reprogramar</option>
        <option>Não executado</option>
      </select>
      <select
        aria-label="Motivo de todas"
        value={reason}
        disabled={busy}
        onChange={event => setReason(event.target.value)}
      >
        <option value="">Escolha o motivo</option>
        {RETURN_REASONS.map(item => (
          <option key={item}>{item}</option>
        ))}
      </select>
      <button type="button" disabled={busy || !reason} onClick={() => onApply(status, reason)}>
        Aplicar a todas
      </button>
    </div>
  );
}

// GPS é o código do ponto (coluna GPS da planilha, gravada como GEO ANTIGO); a coordenada abre o mapa.
export function GpsCell({ order, data }: { order: string; data: BulkLaunchItem['data'] }) {
  const code = data?.geo_novo || data?.geo_antigo,
    point = data?.coordinates;
  if (!code && !point) return <>—</>;
  return (
    <div className="gps-cell">
      {code && <span>{code}</span>}
      {point && (
        <a
          href={`https://www.google.com/maps?q=${point[0]},${point[1]}`}
          target="_blank"
          rel="noopener noreferrer"
          title="Abrir no Google Maps"
          aria-label={`Abrir a localização da ordem ${order} no Google Maps`}
        >
          <MapPinned size={13} /> {point[0].toFixed(5)}, {point[1].toFixed(5)}
        </a>
      )}
    </div>
  );
}

export function ShutdownOptions() {
  return (
    <>
      <option value="">{shutdownLabels['']}</option>
      <option value="with_shutdown">{shutdownLabels.with_shutdown}</option>
      <option value="without_shutdown">{shutdownLabels.without_shutdown}</option>
    </>
  );
}

export function ShutdownSelect({
  value,
  onChange,
  label = 'Tipo de intervenção',
}: {
  value: ShutdownMode;
  onChange: (value: ShutdownMode) => void;
  label?: string;
}) {
  return (
    <label>
      {label}
      <select value={value} onChange={event => onChange(event.target.value as ShutdownMode)}>
        <ShutdownOptions />
      </select>
    </label>
  );
}
