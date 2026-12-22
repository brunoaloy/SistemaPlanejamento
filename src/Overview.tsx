import { Fragment, useEffect, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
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
  executed_by_team?: Record<string,Record<string,{count:number;scheduled:number;cents:number;excluded:number;ups?:number}>>;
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

export default function Overview({ onOpenCalendar, onOpenPending, onOpenReports }: { onOpenCalendar: (date: string) => void; onOpenPending: () => void; onOpenReports: (date:string) => void }) {
  const [selectedDay, setSelectedDay] = useState(() => dateKey(new Date()));
  const [result, setResult] = useState<{ date: string; data: OverviewData } | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [teamPeriod,setTeamPeriod] = useState<'week'|'day'>('week');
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

  const dailyProgress = data.days.map(day => ({
    ...day,
    executed: Object.values(data.executed_by_team || {}).reduce((sum, team) => sum + (team[day.date]?.count ?? 0), 0),
  }));
  const teamProgress = Object.entries(data.executed_by_team || {}).map(([team, days]) => {
    const selected = teamPeriod === 'day' ? [days[selectedDay]].filter(Boolean) : Object.values(days);
    const goal = data.daily_goals?.[team];
    const goalDays = teamPeriod === 'day' ? 1 : selected.filter(day => day.scheduled > 0).length;
    return {
      team, goal: goal === undefined || !goalDays ? undefined : goal * goalDays,
      scheduled: selected.reduce((sum, day) => sum + day.scheduled, 0),
      executed: selected.reduce((sum, day) => sum + day.count, 0),
      cents: selected.reduce((sum, day) => sum + day.cents, 0),
      ups: selected.every(day => day.ups !== undefined) ? selected.reduce((sum, day) => sum + (day.ups ?? 0), 0) : undefined,
      excluded: selected.reduce((sum, day) => sum + day.excluded, 0),
    };
  });
  const produced = Object.values(data.executed_by_team || {}).reduce((sum, team) => sum + Object.values(team).reduce((total, day) => total + day.cents, 0), 0);
  const completion = data.scheduled ? data.executed / data.scheduled * 100 : 0;
  const percentFormat = (value:number) => value.toLocaleString('pt-BR',{maximumFractionDigits:1}) + '%';
  const metrics = [
    { label: 'Serviços programados', value: number.format(data.scheduled), detail: 'Ver programação', tone: 'neutral', action: () => onOpenCalendar(selectedDay) },
    { label: 'Serviços executados', value: number.format(data.executed), detail: `${percentFormat(completion)} do programado`, tone: 'success', action: () => onOpenReports(selectedDay) },
    { label: 'Aguardando retorno', value: number.format(data.status['Sem retorno'] ?? 0), detail: data.overdue === 0 ? 'Nenhum em atraso' : `${number.format(data.overdue)} em atraso`, tone: data.overdue > 0 ? 'warning' : 'neutral', action: onOpenPending },
    { label: 'Valor produzido', value: brl.format(produced / 100), detail: 'Ver relatório da semana', tone: 'neutral', action: () => onOpenReports(selectedDay) },
  ];
  const maxCount = Math.max(1, ...dailyProgress.map(day => Math.max(day.count, day.executed)));
  const tickStep = Math.max(1, Math.ceil(maxCount / 4));
  const dailyMaximum = tickStep * 4;
  const ticks = Array.from({length:5},(_,index)=>tickStep*(4-index));
  const first = data.days[0].date;
  const last = data.days[data.days.length - 1].date;
  const pending = [
    { label: 'Atrasados, sem retorno', count: data.overdue, tone: 'danger' },
    { label: 'Não executados', count: data.status['Não executado'] ?? 0, tone: 'warning' },
    { label: 'Precisam ser reprogramados', count: data.status['Reprogramar'] ?? 0, tone: 'warning' },
    { label: 'Aguardando retorno no prazo', count: Math.max(0, (data.status['Sem retorno'] ?? 0) - data.overdue), tone: 'neutral' },
    ...(data.status['Outro'] ? [{label:'Outros retornos',count:data.status['Outro'],tone:'neutral'}] : []),
  ];
  const attention = teamProgress.filter(team => team.scheduled > 0 && team.goal && team.cents < team.goal)
    .sort((a,b) => a.cents / a.goal! - b.cents / b.goal!);

  return <div className="overview">
    {error && <div className="notice" role="status">{error}<button type="button" onClick={() => setRetry(value => value + 1)}>Tentar novamente</button></div>}
    <div className="overview-period-bar"><span>Semana de <b>{shortDay.format(dateOf(first))} a {fullDay.format(dateOf(last))}</b></span><div className="overview-week-controls"><button type="button" aria-label="Semana anterior" onClick={() => shiftWeek(-1)}><ChevronLeft size={17}/></button><button type="button" onClick={() => setSelectedDay(data.today)}>Hoje</button><button type="button" aria-label="Próxima semana" onClick={() => shiftWeek(1)}><ChevronRight size={17}/></button></div></div>
    <section className="overview-metrics overview-summary" aria-label="Resumo da semana">
      {metrics.map(({label,value,detail,tone,action}) => <button type="button" className="overview-card overview-metric overview-kpi" data-tone={tone} key={label} onClick={action}>
        <div><h2>{label}</h2><strong>{value}</strong><small>{detail}</small></div><ArrowRight className="overview-kpi-arrow" size={15} aria-hidden="true"/>
      </button>)}
    </section>
    <div className="overview-dashboard">
      <section className="overview-card overview-production">
        <div className="overview-section-head"><h2>Programação e execução</h2><div className="overview-chart-legend"><span><i/>Programadas</span><span><i/>Executadas</span></div></div>
        <div className="overview-chart"><div className="overview-chart-axis" aria-hidden="true">{ticks.map(tick=><span key={tick}>{number.format(tick)}</span>)}</div><div className="overview-comparison" aria-label="Serviços programados e executados por dia">
          {dailyProgress.map(day => <button type="button" key={day.date} aria-pressed={day.date===selectedDay} onClick={()=>setSelectedDay(day.date)} title={`${longDay.format(dateOf(day.date))}: ${day.count} programadas, ${day.executed} executadas`}>
            <div className="overview-bar-pair"><div className="overview-bar-slot"><i style={{height:`${day.count/dailyMaximum*100}%`}}/><b style={{bottom:`calc(${day.count/dailyMaximum*100}% + 3px)`}}>{day.count>0?number.format(day.count):''}</b></div><div className="overview-bar-slot executed"><i style={{height:`${day.executed/dailyMaximum*100}%`}}/><b style={{bottom:`calc(${day.executed/dailyMaximum*100}% + 3px)`}}>{day.executed>0?number.format(day.executed):''}</b></div></div><small>{weekday.format(dateOf(day.date))}<br/>{shortDay.format(dateOf(day.date))}</small>
          </button>)}
        </div></div>
        <div className="overview-chart-footer"><span>{longDay.format(dateOf(selectedDay))} · <b>{number.format(data.day_count)}</b> {data.day_count===1?'serviço':'serviços'}</span><button type="button" className="overview-link" onClick={()=>onOpenCalendar(selectedDay)}>Abrir calendário <ArrowRight size={15}/></button></div>
      </section>
      <section className="overview-card overview-performance"><div className="overview-section-head"><h2>Desempenho por equipe</h2><div className="calendar-view-switch" aria-label="Período do desempenho"><button type="button" aria-pressed={teamPeriod==='week'} onClick={()=>setTeamPeriod('week')}>Semana</button><button type="button" aria-pressed={teamPeriod==='day'} onClick={()=>setTeamPeriod('day')}>Dia</button></div></div>
        <p className="overview-period">{teamPeriod==='day'?longDay.format(dateOf(selectedDay)):'Meta calculada nos dias em que a equipe tem serviços programados.'}</p>
        <div className="tablewrap overview-performance-table" tabIndex={0}><table><thead><tr><th>Equipe</th><th>Programadas</th><th>Executadas</th><th>UPS exec.</th><th>Valor produzido</th><th>Meta</th></tr></thead><tbody>{teamProgress.map(team=>{const percent=team.goal?team.cents/team.goal*100:undefined;return <tr key={team.team}><th scope="row">{team.team}</th><td>{number.format(team.scheduled)}</td><td>{number.format(team.executed)}</td><td>{team.ups===undefined?'—':upsNumber.format(team.ups)}</td><td>{brl.format(team.cents/100)}{team.excluded>0?'*':''}</td><td>{percent===undefined?'—':<div className="overview-meta" title={`Meta ${brl.format(team.goal!/100)}`}><strong data-achieved={percent>=100}>{percentFormat(percent)}</strong><span className="team-performance-track"><i data-achieved={percent>=100} style={{width:Math.min(percent,100)+'%'}}/></span></div>}</td></tr>})}</tbody><tfoot><tr><th>Total</th><td>{number.format(teamProgress.reduce((sum,t)=>sum+t.scheduled,0))}</td><td>{number.format(teamProgress.reduce((sum,t)=>sum+t.executed,0))}</td><td>{teamProgress.every(t=>t.ups!==undefined)?upsNumber.format(teamProgress.reduce((sum,t)=>sum+(t.ups??0),0)):'—'}</td><td>{brl.format(teamProgress.reduce((sum,t)=>sum+t.cents,0)/100)}</td><td>—</td></tr></tfoot></table></div>
        {teamProgress.some(t=>t.excluded>0)&&<small className="overview-period">* Serviços executados sem valor ou metragem ficam fora da soma.</small>}
      </section>
      <aside className="overview-rail" aria-label="Acompanhamento da operação">
      <section className="overview-card overview-pending"><div className="overview-section-head"><h2>Pendências</h2><button type="button" className="overview-link" onClick={onOpenPending}>Ver todas <ArrowRight size={14}/></button></div>
        <ul>{pending.map(item=><li key={item.label}><span className="overview-pending-dot" data-tone={item.tone}/><span>{item.label}</span><strong>{number.format(item.count)}</strong></li>)}</ul>
        <div className="overview-pending-foot"><span>Execução da semana</span><strong>{percentFormat(completion)}</strong></div>
      </section>
      <section className="overview-card overview-attention"><div className="overview-section-head"><h2>Equipes abaixo da meta</h2></div>{attention.length?<ul>{attention.slice(0,5).map(team=><li key={team.team}><span>{team.team}</span><strong>{percentFormat(team.cents/team.goal!*100)}</strong></li>)}</ul>:<p className="overview-period">{teamProgress.some(team=>team.scheduled>0&&team.goal)?'Nenhuma equipe abaixo da meta.':'Sem equipes com meta e programação no período.'}</p>}<button type="button" className="overview-link" onClick={()=>onOpenReports(selectedDay)}>Ver relatórios <ArrowRight size={15}/></button></section>
      <section className="overview-card overview-services"><div className="overview-section-head"><h2>Serviços do dia</h2></div><p className="overview-period">{longDay.format(dateOf(selectedDay))}</p>{data.services.length?<ul>{data.services.map(service=><li key={service.id}><div><strong>{service.order}</strong><small>{service.team}</small></div><span className="overview-status" data-tone={statusTone[service.status]}>{service.status}</span></li>)}</ul>:<p className="overview-period">Nenhum serviço programado para este dia.</p>}{data.day_count>data.services.length&&<p className="overview-period">{number.format(data.services.length)} de {number.format(data.day_count)} serviços</p>}</section>
      </aside>
    </div>
    {data.ups_by_team && <section className="overview-card overview-ups">
      <div className="overview-section-head"><h2>UPS e valores por dia</h2></div>
      <p className="overview-period">{fullDay.format(dateOf(first))} a {fullDay.format(dateOf(last))}</p>
      <p className="overview-period">Valor de referência por programação. Preços por metro e serviços sem correspondência ficam fora da soma{data.excluded_values!==undefined?` (${number.format(data.excluded_values)} na semana)`:''}.</p>
      <TeamValuesTable data={data} selectedDay={selectedDay}/>
    </section>}
  </div>;
}
