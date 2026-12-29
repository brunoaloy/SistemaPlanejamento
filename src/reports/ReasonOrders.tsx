import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { br } from '../calendarDates';
import './reasonOrders.css';

export type ReasonPick = {
  title: string;
  start: string;
  end: string;
  /** Motivos escolhidos, com o nome que aparece no relatório. */
  reasons: string[];
  /** Relatório do mês: conta também as reprogramadas e cada motivo em separado. */
  monthly?: boolean;
  packs?: string[];
};
type Item = {
  id: number;
  order: string;
  team: string;
  date: string;
  status: string;
  defect: string;
  place: string;
  priority: string;
  pack: string;
  times: number;
  dates: string[];
  next: string;
  done: string;
};
const plural = (n: number, one: string, many: string) => n + ' ' + (n === 1 ? one : many);

export default function ReasonOrders({
  pick,
  onClose,
  onOpenOrder,
}: {
  pick: ReasonPick;
  onClose: () => void;
  onOpenOrder?: (id: number) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ start: pick.start, end: pick.end });
    if (pick.monthly) query.set('monthly', '1');
    for (const pack of pick.packs ?? []) query.append('pack', pack);
    for (const reason of pick.reasons) query.append('reason', reason);
    fetch('/api/reports/reason-orders?' + query, { signal: controller.signal })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw Error(data.error || 'Falha ao consultar as ordens.');
        setItems(data.items);
      })
      .catch(failure => {
        if (!controller.signal.aborted)
          setError(failure instanceof Error ? failure.message : 'Falha ao consultar as ordens.');
      });
    return () => controller.abort();
  }, [pick]);
  // A mesma ordem pode ter falhado mais de uma vez no período: a lista mostra cada programação.
  const orders = new Set(items?.map(item => item.order)).size;
  const repeated = new Set(items?.filter(item => item.times > 1).map(item => item.order)).size;
  return (
    <dialog
      ref={dialog}
      className="workspace-dialog reason-orders"
      aria-labelledby="reason-orders-title"
      onCancel={event => {
        event.preventDefault();
        onClose();
      }}
      onClick={event => {
        if (event.target === dialog.current) onClose();
      }}
    >
      <div className="workspace-dialog-heading">
        <div>
          <h2 id="reason-orders-title">{pick.title}</h2>
          <p>
            {pick.start === pick.end ? br(pick.start) : br(pick.start) + ' a ' + br(pick.end)}
            {items &&
              ' · ' +
                (orders < items.length ? items.length + ' programações de ' : '') +
                plural(orders, 'ordem', 'ordens') +
                (repeated
                  ? ' · ' + plural(repeated, 'já programada', 'já programadas') + ' mais de uma vez'
                  : '')}
          </p>
        </div>
        <button type="button" aria-label="Fechar janela" onClick={onClose}>
          <X size={18} />
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {!items && !error && <p role="status">Consultando as ordens…</p>}
      {items?.length === 0 && <p>Nenhuma ordem com este motivo no período.</p>}
      {!!items?.length && (
        <table>
          <thead>
            <tr>
              <th scope="col">Ordem</th>
              <th scope="col">Defeito</th>
              <th scope="col">Prioridade</th>
              <th scope="col">Pacote</th>
              <th scope="col">Equipe e data</th>
              <th scope="col">Programada</th>
            </tr>
          </thead>
          <tbody>
            {items.map(item => (
              <tr key={item.id}>
                <td data-label="Ordem">
                  {onOpenOrder ? (
                    <button type="button" className="reason-link" onClick={() => onOpenOrder(item.id)}>
                      {item.order}
                    </button>
                  ) : (
                    <b>{item.order}</b>
                  )}
                </td>
                <td data-label="Defeito">
                  {item.defect || 'Não encontrado na base'}
                  {item.place && <small>{item.place}</small>}
                </td>
                <td data-label="Prioridade">{item.priority || '—'}</td>
                <td data-label="Pacote">{item.pack || '—'}</td>
                <td data-label="Equipe e data">
                  {item.team.replace('RS-OSO-', '') || 'Sem equipe'}
                  <small>
                    {br(item.date)}
                    {pick.monthly && ' · ' + item.status}
                  </small>
                </td>
                <td data-label="Programada" title={item.dates.map(br).join(', ')}>
                  <b data-repeated={item.times > 1 || undefined}>{plural(item.times, 'vez', 'vezes')}</b>
                  {(item.done || item.next) && (
                    <small>{item.done ? 'Executada em ' + br(item.done) : 'Próxima: ' + br(item.next)}</small>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </dialog>
  );
}
