import { Fragment, useEffect, useState } from 'react';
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
  daily_goals?: Record<string,number>;
  executed_by_team?: Record<string,Record<string,{count:number;scheduled:number;cents:number;excluded:number}>>;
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
const transitionTime = Date.parse(transitionDate + 'T00:00:00-03:00');
const transitionDayEnd = Date.parse('2027-01-05T00:00:00-03:00');

function transitionRemaining(now: number) {
  if (now >= transitionDayEnd) return null;
  const seconds = Math.max(0, Math.ceil((transitionTime - now) / 1000));
  return {
    days: Math.floor(seconds / 86_400),
    hours: Math.floor(seconds / 3_600) % 24,
    minutes: Math.floor(seconds / 60) % 60,
    seconds: seconds % 60,
    today: now >= transitionTime,
  };
}

export function TransitionCountdown() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (Date.now() >= transitionDayEnd) return;
    const update = () => {
      const current = Date.now();
      setNow(current);
      if (current >= transitionDayEnd) window.clearInterval(timer);
    };
    const timer = window.setInterval(update, 1_000);
    window.addEventListener('focus', update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', update);
    };
  }, []);

  const remaining = transitionRemaining(now);
  if (!remaining) return null;
  const { days, hours, minutes, seconds, today } = remaining;
  const pad = (value: number) => String(value).padStart(2, '0');
  const timeLabel = days + ' dias, ' + hours + ' horas, ' + minutes + ' minutos e ' + seconds + ' segundos';
  return <p className="overview-countdown" title="Virada em 4 de janeiro de 2027, à meia-noite no horário de Brasília">
    <span>Virada <time dateTime={transitionDate}>04/01</time></span>
    <span aria-hidden="true">·</span>
    <span role="timer" aria-label={today ? 'A virada é hoje' : timeLabel}>
      <span aria-hidden="true">{today ? 'É hoje' : days + 'd ' + pad(hours) + 'h ' + pad(minutes) + 'm ' + pad(seconds) + 's'}</span>
    </span>
  </p>;
}

function TeamDayCells({ ups, cents, selected }: { ups:number; cents:number; selected:boolean }) {
  return <>
    <td className="overview-day-start" data-selected={selected}>{upsNumber.format(ups)}</td>
    <td className="overview-value-cell" data-selected={selected}>{brl.format(cents / 100)}</td>
  </>;
}

function TeamValuesTable({ data, selectedDay }: { data:OverviewData; selectedDay:string }) {
  const teamRows = Object.entries(data.ups_by_team);
  const teamValues = data.price_cents_by_team ?? {};
  return <div className="tablewrap" role="region" aria-label="Tabela semanal por equipe" tabIndex={0}>
    <table aria-label="UPS e valor por equipe e dia">
      <colgroup span={1}/>
      {data.days.map(day => <colgroup key={day.date} span={2}/>)}
      <thead>
        <tr>
          <th className="overview-team-column" scope="col" rowSpan={2}>Equipe</th>
          {data.days.map(day => <th key={day.date} className="overview-date-heading overview-day-start"
            scope="colgroup" colSpan={2} data-selected={day.date === selectedDay}>{shortDay.format(dateOf(day.date))}</th>)}
        </tr>
        <tr>{data.days.map(day => <Fragment key={day.date}>
          <th className="overview-day-start" scope="col" data-selected={day.date === selectedDay}>UPS</th>
          <th scope="col" data-selected={day.date === selectedDay}>Valor</th>
        </Fragment>)}</tr>
      </thead>
      <tbody>{teamRows.map(([team, totals]) => <tr key={team}>
        <th className="overview-team-column" scope="row">{team}</th>
        {data.days.map(day => <TeamDayCells key={day.date} selected={day.date === selectedDay}
          ups={totals[day.date] ?? 0} cents={teamValues[team]?.[day.date] ?? 0}/>)}
      </tr>)}</tbody>
      <tfoot><tr>
        <th className="overview-team-column" scope="row">Total do dia</th>
        {data.days.map(day => <TeamDayCells key={day.date} selected={day.date === selectedDay}
          ups={teamRows.reduce((total, [, values]) => total + (values[day.date] ?? 0), 0)}
          cents={Object.values(teamValues).reduce((total, values) => total + (values[day.date] ?? 0), 0)}/>)}
      </tr></tfoot>
    </table>
  </div>;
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
    if(error)return <div className="overview overview-message panel" role="alert">{error}<button type="button" onClick={()=>setRetry(value=>value+1)}>Tentar novamente</button></div>;
    return <div className="overview" role="status" aria-label="Carregando Visão Geral">
      <div className="overview-metrics">{[0,1,2,3].map(item=><div className="overview-card workspace-skeleton" style={{height:100}} key={item}/>)}</div>
      <div className="overview-card workspace-skeleton" style={{height:230}}/>
    </div>;
  }

  const metrics = [
    { label: 'Programações da semana', value: data.scheduled, icon: ListChecks, tone: 'blue' },
    { label: 'Serviços no dia', value: data.day_count, icon: CalendarDays, tone: 'neutral' },
    { label: 'Atrasadas sem retorno', value: data.overdue, detail: 'Agendadas antes de hoje', icon: Clock3, tone: 'warning' },
    { label: 'Executadas na semana', value: data.executed, icon: CheckCircle2, tone: 'success' },
  ];
  const maximum = Math.max(1, ...Object.values(data.status));
  const dailyMaximum=Math.max(1,...data.days.map(day=>day.count));
  const teamProgress=Object.entries(data.executed_by_team||{}).map(([team,days])=>({team,...days[selectedDay]})).filter(item=>item.scheduled!==undefined);

  const first = data.days[0].date;
  const last = data.days[data.days.length - 1].date;

  return <div className="overview">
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
    <div className="overview-analytics">
      <section className="overview-card"><div className="overview-section-head"><h2>Volume diário da programação</h2></div>
       <div className="overview-volume-chart" aria-label="Serviços programados por dia">
        {data.days.map(day=><button type="button" key={day.date} aria-pressed={day.date===selectedDay} onClick={()=>setSelectedDay(day.date)} title={longDay.format(dateOf(day.date))+' · '+number.format(day.count)+' serviços'}>
         <strong>{number.format(day.count)}</strong><span className="overview-volume-track"><i style={{height:(day.count/dailyMaximum*100)+'%'}}/></span><small>{shortDay.format(dateOf(day.date))}</small>
        </button>)}
       </div>
      </section>
      {teamProgress.length>0&&<section className="overview-card"><div className="overview-section-head"><h2>Desempenho diário por equipe</h2></div><p className="overview-period">{longDay.format(dateOf(selectedDay))}</p>
       <div className="team-performance-list">{teamProgress.map(team=>{
        const target=data.daily_goals?.[team.team];
        const percent=target?team.cents/target*100:0;
        return <div className="team-performance-row" key={team.team}><div><b>{team.team}</b><small>{team.count} de {team.scheduled} executados</small></div>
         <div className="team-performance-value"><strong>{brl.format(team.cents/100)}{team.excluded>0?'*':''}</strong>{target?<><small>{percent.toLocaleString('pt-BR',{maximumFractionDigits:1})}% da meta · {brl.format(target/100)}</small><span className="team-performance-track"><i data-achieved={percent>=100} style={{width:Math.min(percent,100)+'%'}}/></span></>:<small>Sem meta cadastrada</small>}</div>
        </div>
       })}</div><p className="overview-period">* Há serviços executados sem valor ou metragem para somar.</p>
      </section>}
    </div>
    {data.ups_by_team && <section className="overview-card overview-ups">
      <div className="overview-section-head"><h2><CalendarDays size={18} aria-hidden="true"/> UPS e valor por equipe</h2></div>
      <p className="overview-period">{fullDay.format(dateOf(first))} a {fullDay.format(dateOf(last))}</p>
      <p className="overview-period">Valor de referência por programação. Preços por metro e serviços sem correspondência ficam fora da soma{data.excluded_values!==undefined?` (${number.format(data.excluded_values)} na semana)`:''}.</p>
      <TeamValuesTable data={data} selectedDay={selectedDay}/>
    </section>}
  </div>;
}
