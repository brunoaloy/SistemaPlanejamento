import { useKept } from './shared/keep';
import {useEffect,useMemo,useState} from 'react';
import SheetNotice from './SheetNotice';
import {ExternalLink,RefreshCw} from 'lucide-react';
import {br,iso,todayISO} from './calendarDates';
import {niceTop} from './FinanceOverview';
import './finance.css';

type TeamProduction={team:string;entries:number;produced_cents:number;monthly_goal_cents:number|null;period_goal_cents:number|null;last_date:string;waiting:number;waiting_cents:number};
type ProductionResult={start:string;end:string;teams:TeamProduction[];months:{month:string;teams:Record<string,number>}[];wrong_dates:{line:number;team:string;date:string;cents:number}[];last_date:string;read_at:string;saved_at?:string;source_url:string};
type Period='month'|'last'|'week'|'custom';

const periods:[Period,string][]=[['week','Esta semana'],['month','Este mês'],['last','Mês passado'],['custom','Escolher datas']];
const OURS='calendario';
const REFRESH=5*60_000;
const money=(cents:number)=>(cents/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const whole=(cents:number)=>(cents/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL',maximumFractionDigits:0});
const short=(cents:number)=>(cents/100).toLocaleString('pt-BR',{notation:'compact',maximumFractionDigits:2});
const percent=(value:number,total:number)=>`${Math.floor(value*100/total)}%`;
const monthName=(month:string)=>new Date(`${month}-15T12:00:00`).toLocaleDateString('pt-BR',{month:'short',year:'2-digit'}).replace(/ de /,'/').replace('.','');
const daysAgo=(day:string)=>Math.round((Date.parse(todayISO()+'T12:00:00')-Date.parse(day+'T12:00:00'))/86400000);

function periodDates(period:Period){
 const start=new Date(),end=new Date();start.setHours(12,0,0,0);end.setHours(12,0,0,0);
 if(period==='week')start.setDate(start.getDate()-(start.getDay()+6)%7);
 if(period==='month')start.setDate(1);
 if(period==='last'){start.setMonth(start.getMonth()-1,1);end.setDate(0)}
 return {start:iso(start),end:iso(end)};
}

// Produção lançada na planilha de medição, sempre do período atual, ao lado do que consta executado no sistema.
export default function ProductionSheet({calendarTeams}:{calendarTeams:string[]}){
 const [result,setResult]=useState<ProductionResult|null>(null);
 const [period,setPeriod]=useKept<Period>('producao.period','month');
 const [dates,setDates]=useKept('producao.dates',()=>periodDates('month'));
 const [team,setTeam]=useKept('producao.team','');
 const [refresh,setRefresh]=useState(0);
 const [error,setError]=useState('');
 const [loading,setLoading]=useState(true);
 useEffect(()=>{
  const request=new AbortController();
  setError('');setLoading(true);
  (async()=>{
   try{
    const response=await fetch('/api/measurement/production?'+new URLSearchParams(dates),{signal:request.signal});
    const data=await response.json();
    if(!response.ok)throw Error(data.error||'Falha ao carregar a Produção.');
    setResult(data);
   }catch(failure){if(!request.signal.aborted)setError(failure instanceof Error?failure.message:'Falha ao consultar a Produção.')}
   finally{if(!request.signal.aborted)setLoading(false)}
  })();
  return ()=>request.abort();
 },[dates,refresh]);
 useEffect(()=>{const timer=setInterval(()=>{if(!document.hidden)setRefresh(value=>value+1)},REFRESH);return ()=>clearInterval(timer)},[]);

 const shows=(name:string)=>!team||(team===OURS?calendarTeams.includes(name):name===team);
 const rows=useMemo(()=>(result?.teams||[]).filter(row=>shows(row.team)&&(row.produced_cents||row.period_goal_cents||row.waiting)).sort((a,b)=>b.produced_cents-a.produced_cents||a.team.localeCompare(b.team)),[result,team,calendarTeams]);
 const sum=(pick:(row:TeamProduction)=>number|null)=>rows.reduce((total,row)=>total+(pick(row)||0),0);
 const produced=sum(row=>row.produced_cents),goal=sum(row=>row.period_goal_cents),monthly=sum(row=>row.monthly_goal_cents);
 const months=(result?.months||[]).map(item=>({month:item.month,cents:Object.entries(item.teams).reduce((total,[name,cents])=>total+(shows(name)?cents:0),0)}));
 const top=niceTop(Math.max(monthly,...months.map(item=>item.cents))),widest=Math.max(1,...rows.map(row=>Math.max(row.produced_cents,row.period_goal_cents||0)));
 const wrong=(result?.wrong_dates||[]).filter(item=>shows(item.team));

 return <div className="finance production">
  <div className="toolbar finance-filters">
   <div className="calendar-view-switch" aria-label="Período">{periods.map(([id,label])=><button key={id} type="button" aria-pressed={period===id} onClick={()=>{setPeriod(id);if(id!=='custom')setDates(periodDates(id))}}>{label}</button>)}</div>
   {period==='custom'&&<><label>De<input type="date" value={dates.start} max={dates.end} onChange={event=>{if(event.target.value)setDates(value=>({...value,start:event.target.value}))}}/></label><label>Até<input type="date" value={dates.end} min={dates.start} onChange={event=>{if(event.target.value)setDates(value=>({...value,end:event.target.value}))}}/></label></>}
   <label>Equipe<select value={team} onChange={event=>setTeam(event.target.value)}><option value="">Todas da planilha</option><option value={OURS}>Só as do Calendário</option>{(result?.teams||[]).map(row=><option key={row.team}>{row.team}</option>)}</select></label>
   {result&&<div className="production-source"><span role="status">{loading?'Lendo a planilha…':`Planilha lida às ${new Date(result.read_at).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}`}</span><button type="button" disabled={loading} onClick={()=>setRefresh(value=>value+1)}><RefreshCw size={15}/> Atualizar</button><a href={result.source_url} target="_blank" rel="noreferrer">Abrir planilha <ExternalLink size={13} aria-hidden="true"/></a></div>}
  </div>
  {error&&<div className="notice" role="alert">{error} <button type="button" onClick={()=>setRefresh(value=>value+1)}>Tentar novamente</button></div>}
  <SheetNotice savedAt={result?.saved_at}/>
  {!result&&!error&&<div className="workspace-skeleton" role="status" aria-label="Carregando" style={{height:260}}/>}
  {result&&<>
   <div className="finance-columns production-top">
    <section className="panel finance-goal production-goal" aria-label="Produção e meta"><div><h3>Produção de {br(result.start)} a {br(result.end)}</h3><strong>{money(produced)}</strong>
      <p>{result.last_date?`Último lançamento na planilha: ${br(result.last_date)}`:'A planilha não tem lançamentos.'}</p></div>
     {goal>0&&<div className="finance-goal-side"><p><b>{percent(produced,goal)}</b> da meta de {money(goal)}</p>
      <div className="finance-meter" role="img" aria-label={`${percent(produced,goal)} da meta`}><i data-stage="ready" style={{flexBasis:`${Math.min(100,produced*100/goal)}%`}}/></div>
      <p>{produced>=goal?`${money(produced-goal)} acima da meta`:`Faltam ${money(goal-produced)}`} · meta proporcional aos dias corridos</p></div>}
    </section>
    <section className="panel finance-days production-months"><div className="my-day-head"><h3>Por mês</h3>{monthly>0&&<small>Tracejado: meta mensal de {whole(monthly)}</small>}</div>
     <div className="finance-plot">{[1,.5].map(part=><span key={part} className="finance-grid" style={{bottom:`${part*100}%`}}><small>{whole(top*part)}</small></span>)}
      {monthly>0&&<span className="finance-target" style={{bottom:`${monthly*100/top}%`}}/>}
      <div className="finance-bars">{months.map(item=><div key={item.month} title={`${monthName(item.month)}: ${money(item.cents)}`}><span><i data-stage="ready" style={{flexBasis:`${item.cents*100/top}%`}}/><b><span>R$ </span>{short(item.cents)}</b></span><small>{monthName(item.month).slice(0,3)}<span>{monthName(item.month).slice(3)}</span></small></div>)}</div></div>
    </section>
   </div>
   {wrong.length>0&&<details className="panel production-wrong"><summary>{wrong.length===1?'1 lançamento está':`${wrong.length} lançamentos estão`} com a data errada na planilha e não {wrong.length===1?'entra':'entram'} na conta: {money(wrong.reduce((total,item)=>total+item.cents,0))}</summary>
    <p>Corrija a data na aba BASE.PRODUCAO. A tela se acerta sozinha na próxima leitura.</p>
    <ul>{wrong.map(item=><li key={item.line}>Linha {item.line}: {item.team}, {/^\d{4}-/.test(item.date)?item.date.split('-').reverse().join('/'):item.date||'sem data'}, {money(item.cents)}</li>)}</ul></details>}
   <section className="panel finance-teams production-teams"><div className="my-day-head"><h3>Por equipe</h3><small className="finance-key"><em/> Meta do período</small></div>
    {!rows.length?<p className="my-day-empty">Nenhuma produção neste período.</p>:<div className="tablewrap"><table><thead><tr><th>Equipe</th><th aria-label="Gráfico"/><th>Produção</th><th>Meta do período</th><th>Atingido</th><th>Último lançamento</th><th>Executados sem previsto</th></tr></thead>
     <tbody>{rows.map(row=>{const late=row.last_date?daysAgo(row.last_date):0,ours=calendarTeams.includes(row.team);return <tr key={row.team}><td>{row.team.replace('RS-OSO-','')}</td>
      <td><div className="finance-meter">{row.produced_cents>0&&<i data-stage="ready" style={{flexBasis:`${row.produced_cents*100/widest}%`}}/>}{!!row.period_goal_cents&&<em style={{left:`${row.period_goal_cents*100/widest}%`}}/>}</div></td>
      <td><b>{money(row.produced_cents)}</b></td><td>{row.period_goal_cents?money(row.period_goal_cents):'Sem meta'}</td><td>{row.period_goal_cents?percent(row.produced_cents,row.period_goal_cents):'—'}</td>
      <td>{row.last_date?br(row.last_date):'Nenhum'}{late>7&&<small>há {late} dias</small>}</td>
      <td>{ours?row.waiting?<>{row.waiting}{row.waiting_cents>0&&<small>cerca de {money(row.waiting_cents)}</small>}</>:'Nenhum':'Fora do Calendário'}</td></tr>})}</tbody></table></div>}
    <p className="production-note">Produção e meta vêm da planilha de medição. “Executados sem previsto” são serviços com retorno Executado que ainda não foram lançados nela; o valor é uma estimativa pelo catálogo.</p>
   </section>
  </>}
 </div>;
}
