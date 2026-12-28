import { type ServicePrice } from '../planning/models';

export const brlPrice = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export function ServicePriceCell({ price }: { price?: ServicePrice | null }) {
  if (!price) return <>—</>;
  return (
    <span className="service-price" title={`Confiança: ${price.confidence} · Código: ${price.codes}`}>
      <strong>{brlPrice.format(Number(price.amount))}</strong>
      <small>
        {[price.unit, price.status === 'PRECIFICADO' ? 'Precificado' : ''].filter(Boolean).join(' · ')}
      </small>
    </span>
  );
}
