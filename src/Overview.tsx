import { useEffect, useState } from 'react';
import { ArrowRight, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, Clock3, ListChecks } from 'lucide-react';
import './overview.css';

type DaySummary = { date: string; count: number };
type ServiceSummary = { id: number; order: string; team: string; status: string };
type OverviewData = {
  today: string;
  days: DaySummary[];
  scheduled: number;
  executed: number;
  overdue: number;
  day_count: number;
  status: Record<string, number>;
  services: ServiceSummary[];
  price_cents_by_team?: Record<string,Record<string,number>>;
  excluded_values?: number;
  ups_by_team: Record<string, Record<string, number>>;
};

const number = new Intl.NumberFormat('pt-BR');
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const upsNumber = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 4 });
const shortDay = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' });
const fullDay = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' });
const longDay = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
const weekday = new Intl.DateTimeFormat('pt-BR', { weekday: 'short' });
const statusTone: Record<string, string> = {
  'Executado': 'success',
  'Não executado': 'danger',
  'Reprogramar': 'blue',
  'Sem retorno': 'neutral',
  'Outro': 'neutral',
};

function dateOf(value: string) {
  return new Date(value + 'T12:00:00');
}

function dateKey(value: Date) {
  return [value.getFullYear(), String(value.getMonth() + 1).padStart(2, '0'), String(value.getDate()).padStart(2, '0')].join('-');
}

const transitionDate = '2027-01-04';
const transitionTime = Date.parse(transitionDate);
const transitionClock = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
});
const transitionDateLabel = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long', timeZone: 'UTC' }).format(transitionTime);

function daysToTransition(now: Date = new Date()) {
  const parts = Object.fromEntries(transitionClock.formatToParts(now).map(({ type, value }) => [type, value]));
  const localDay = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day));
  return (transitionTime - localDay) / 86_400_000;
}

function TransitionCountdown() {
  const [days, setDays] = useState(daysToTransition);
  useEffect(() => {
    const update = () => setDays(daysToTransition());
    const timer = window.setInterval(update, 30_000);
    window.addEventListener('focus', update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', update);
    };
  }, []);

  if (days < 0) return null;
  return <section className="overview-card overview-countdown" aria-labelledby="transition-title">
    <span className="overview-icon" data-tone="blue"><CalendarDays size={20} aria-hidden="true"/></span>
    <div>
      <h2 id="transition-title">Virada para o sistema</h2>
      <time dateTime={transitionDate}>{transitionDateLabel}</time>
    </div>
    <strong aria-live="polite">{days===0?'É hoje':days===1?'Falta 1 dia':'Faltam '+number.format(days)+' dias'}</strong>
  </section>;
}

export default function Overview({ onOpenCalendar }: { onOpenCalendar: (date: string) => void }) {
  const [selectedDay, setSelectedDay] = useState(() => dateKey(new Date()));
  const [result, setResult] = useState<{ date: string; data: OverviewData } | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const data = result?.date === selectedDay ? result.data : null;

  useEffect(() => {
    const request = new AbortController();
    let timer: number | undefined;
    async function load() {
      setError('');
      try {
        const response = await fetch('/api/overview?' + new URLSearchParams({ date: selectedDay }), { signal: request.signal });
        if (!response.ok) throw Error('Não foi possível carregar a Visão Geral.');
        const data: OverviewData = await response.json();
        if (!request.signal.aborted) setResult({ date: selectedDay, data });
      } catch (error) {
        if (!request.signal.aborted) setError(error instanceof Error ? error.message : 'Falha ao consultar o sistema.');
      } finally {
        if (!request.signal.aborted) timer = window.setTimeout(load, 30000);
      }
    }
    void load();
    return () => { request.abort(); window.clearTimeout(timer); };
  }, [selectedDay, retry]);

  function shiftWeek(amount: number) {
    const current = dateOf(selectedDay);
    current.setDate(current.getDate() + amount * 7);
    setSelectedDay(dateKey(current));
  }

  if (!data) {
    return <div className="overview">
      <TransitionCountdown/>
      <div className="overview-message panel" role="status">
        {error || 'Carregando Visão Geral…'}
        {error && <button type="button" onClick={() => setRetry(value => value + 1)}>Tentar novamente</button>}
      </div>
    </div>;
  }

  const metrics = [
    { label: 'Programações da semana', value: data.scheduled, icon: ListChecks, tone: 'blue' },
    { label: 'Serviços no dia', value: data.day_count, icon: CalendarDays, tone: 'neutral' },
    { label: 'Atrasadas sem retorno', value: data.overdue, detail: 'Agendadas antes de hoje', icon: Clock3, tone: 'warning' },
    { label: 'Executadas na semana', value: data.executed, icon: CheckCircle2, tone: 'success' },
  ];
  const maximum = Math.max(1, ...Object.values(data.status));
  const first = data.days[0].date;
  const last = data.days[data.days.length - 1].date;

  return <div className="overview">
    <TransitionCountdown/>
    {error && <div className="notice" role="status">{error}<button type="button" onClick={() => setRetry(value => value + 1)}>Tentar novamente</button></div>}
    <section className="overview-metrics" aria-label="Indicadores da programação">
      {metrics.map(({ label, value, detail, icon: Icon, tone }) => <div className="overview-card overview-metric" key={label}>
        <span className="overview-icon" data-tone={tone}><Icon size={20} aria-hidden="true"/></span>
        <div><h2>{label}</h2><strong>{number.format(value)}</strong>{detail && <small>{detail}</small>}</div>
      </div>)}
    </section>
    <div className="overview-work">
      <section className="overview-card overview-week">
        <div className="overview-section-head">
          <h2><CalendarDays size={18} aria-hidden="true"/> Programação da semana</h2>
          <div className="overview-week-controls">
            <button type="button" aria-label="Semana anterior" onClick={() => shiftWeek(-1)}><ChevronLeft size={17}/></button>
            <button type="button" onClick={() => setSelectedDay(data.today)}>Hoje</button>
            <button type="button" aria-label="Próxima semana" onClick={() => shiftWeek(1)}><ChevronRight size={17}/></button>
          </div>
        </div>
        <p className="overview-period">{fullDay.format(dateOf(first))} a {fullDay.format(dateOf(last))}</p>
        <div className="overview-days" aria-label="Escolher dia da semana">
          {data.days.map(day => <button key={day.date} type="button" aria-pressed={day.date === selectedDay}
            aria-label={longDay.format(dateOf(day.date)) + ', ' + number.format(day.count) + ' serviços'}
            onClick={() => setSelectedDay(day.date)}>
            <span>{weekday.format(dateOf(day.date))}</span>
            <strong>{shortDay.format(dateOf(day.date))}</strong>
            <small>{number.format(day.count)} <span>serv.</span></small>
          </button>)}
        </div>
        <button type="button" className="overview-link" onClick={() => onOpenCalendar(selectedDay)}>Abrir Calendário <ArrowRight size={15}/></button>
      </section>
      <section className="overview-card overview-services">
        <div className="overview-section-head"><h2><ListChecks size={18} aria-hidden="true"/> Serviços do dia</h2></div>
        <p className="overview-period">{longDay.format(dateOf(selectedDay))}</p>
        {data.services.length > 0 ? <ul>
          {data.services.map(service => <li key={service.id}>
            <div><strong>{service.order}</strong><small>{service.team}</small></div>
            <span className="overview-status" data-tone={statusTone[service.status]}>{service.status}</span>
          </li>)}
        </ul> : <p className="overview-period">Nenhum serviço programado para este dia.</p>}
        {data.day_count > data.services.length && <p className="overview-period">
          {number.format(data.services.length)} de {number.format(data.day_count)} serviços
        </p>}
      </section>
      <section className="overview-card overview-breakdown">
      <div className="overview-section-head"><h2><CheckCircle2 size={18} aria-hidden="true"/> Retornos da semana</h2></div>
      <ul>
        {Object.entries(data.status).filter(([label, value]) => label !== 'Outro' || value > 0).map(([label, value]) => <li key={label}>
          <span>{label}</span>
          <div className="overview-track" aria-hidden="true"><i data-tone={statusTone[label]} style={{ width: (value / maximum * 100) + '%' }}/></div>
          <strong>{number.format(value)}</strong>
        </li>)}
      </ul>
      </section>
    </div>
    {data.ups_by_team && <section className="overview-card overview-ups">
      <div className="overview-section-head"><h2><CalendarDays size={18} aria-hidden="true"/> UPS e valor por equipe</h2></div>
      <p className="overview-period">{fullDay.format(dateOf(first))} a {fullDay.format(dateOf(last))}</p>
      <p className="overview-period">Valor de referência por programação. Preços por metro e serviços sem correspondência ficam fora da soma{data.excluded_values!==undefined?` (${number.format(data.excluded_values)} na semana)`:''}.</p>
      <div className="tablewrap">
        <table>
          <thead><tr><th scope="col">Equipe</th>{data.days.map(day => <th key={day.date} scope="col" data-selected={day.date === selectedDay}>{shortDay.format(dateOf(day.date))}</th>)}</tr></thead>
          <tbody>{Object.entries(data.ups_by_team).map(([team, totals]) => <tr key={team}>
            <th scope="row">{team}</th>
            {data.days.map(day => <td key={day.date} data-selected={day.date === selectedDay}><div>{upsNumber.format(totals[day.date] ?? 0)} UPS</div>
              <small>{brl.format((data.price_cents_by_team?.[team]?.[day.date] ?? 0)/100)}</small></td>)}
          </tr>)}</tbody>
          <tfoot><tr><th scope="row">Total do dia</th>{data.days.map(day => <td key={day.date} data-selected={day.date === selectedDay}>
            <div>{upsNumber.format(Object.values(data.ups_by_team).reduce((total, team) => total + (team[day.date] ?? 0), 0))} UPS</div>
            <small>{brl.format(Object.values(data.price_cents_by_team ?? {}).reduce((total,team)=>total+(team[day.date]??0),0)/100)}</small>
          </td>)}</tr></tfoot>
        </table>
      </div>
    </section>}
  </div>;
}
