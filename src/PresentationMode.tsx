import {useEffect,useState} from 'react';
import {Maximize,Minimize,RefreshCw} from 'lucide-react';
import {br,todayISO} from './calendarDates';

type Entry={count:number;scheduled:number;cents:number;ups?:number;excluded:number};
type Overview={today:string;days:{date:string;count:number}[];scheduled:number;executed:number;overdue:number;day_count:number;executed_by_team?:Record<string,Record<string,Entry>>;daily_goals?:Record<string,number>};
const number=new Intl.NumberFormat('pt-BR',{maximumFractionDigits:2});
const money=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const formatMoney=(cents:number)=>money.format(cents/100);

export default function PresentationMode({capacityLimit,onExit}:{capacityLimit:number;onExit:()=>void}){
 const [data,setData]=useState<Overview|null>(null);const [error,setError]=useState('');const [updated,setUpdated]=useState('');
 const [period,setPeriod]=useState<'day'|'week'>('day');const [rotate,setRotate]=useState(true);const [revision,setRevision]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();let timer:number|undefined;
  async function load(){
   try{const response=await fetch('/api/overview?'+new URLSearchParams({date:todayISO()}),{signal:controller.signal});const result=await response.json();if(!response.ok)throw Error(result.error||'Falha ao atualizar os indicadores.');if(!controller.signal.aborted){setData(result);setUpdated(new Date().toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}));setError('')}}
   catch(error){if(!controller.signal.aborted)setError(error instanceof Error?error.message:'Falha na atualização.')}
   finally{if(!controller.signal.aborted)timer=window.setTimeout(load,30000)}
  }
  void load();return ()=>{controller.abort();window.clearTimeout(timer)};
 },[revision]);
 useEffect(()=>{if(!rotate)return;const timer=window.setInterval(()=>setPeriod(value=>value==='day'?'week':'day'),20000);return ()=>window.clearInterval(timer)},[rotate]);
 const [fullscreen,setFullscreen]=useState(!!document.fullscreenElement);
 useEffect(()=>{const update=()=>setFullscreen(!!document.fullscreenElement);document.addEventListener('fullscreenchange',update);return ()=>document.removeEventListener('fullscreenchange',update)},[]);
 async function toggleFullscreen(){if(document.fullscreenElement)await document.exitFullscreen().catch(()=>{});else await document.documentElement.requestFullscreen?.().catch(()=>{});}
 const teams=Object.entries(data?.executed_by_team||{}).map(([team,days])=>{
  const entries=period==='day'?[days[data?.today||todayISO()]].filter(Boolean):Object.values(days);
  const goal=data?.daily_goals?.[team];const goalDays=period==='day'?1:entries.filter(day=>day.scheduled>0).length;
  return{team,scheduled:entries.reduce((sum,day)=>sum+day.scheduled,0),executed:entries.reduce((sum,day)=>sum+day.count,0),ups:entries.reduce((sum,day)=>sum+(day.ups||0),0),cents:entries.reduce((sum,day)=>sum+day.cents,0),excluded:entries.reduce((sum,day)=>sum+day.excluded,0),target:goal&&goalDays?goal*goalDays:0,over:entries.filter(day=>day.scheduled>capacityLimit).length};
 });
 const totals=teams.reduce((sum,team)=>({scheduled:sum.scheduled+team.scheduled,executed:sum.executed+team.executed,ups:sum.ups+team.ups,cents:sum.cents+team.cents}),{scheduled:0,executed:0,ups:0,cents:0});
 return <section className="presentation-board" aria-label="Modo apresentação">
  <header className="presentation-head"><div><h1>Planejamento de manutenção</h1><p>{period==='day'?'Produção de hoje · '+br(data?.today||todayISO()):data?.days.length?`Semana de ${br(data.days[0].date)} a ${br(data.days[data.days.length-1].date)}`:'Produção semanal'}</p></div><div className="presentation-actions"><div className="calendar-view-switch" aria-label="Período da apresentação"><button aria-pressed={period==='day'} onClick={()=>{setPeriod('day');setRotate(false)}}>Hoje</button><button aria-pressed={period==='week'} onClick={()=>{setPeriod('week');setRotate(false)}}>Semana</button></div><label><input type="checkbox" checked={rotate} onChange={e=>setRotate(e.target.checked)}/> Alternar automaticamente</label><button type="button" onClick={()=>setRevision(value=>value+1)} aria-label="Atualizar indicadores"><RefreshCw size={18}/></button><button type="button" onClick={()=>void toggleFullscreen()} title={fullscreen?'Sair da tela cheia':'Tela cheia'}>{fullscreen?<Minimize size={18}/>:<Maximize size={18}/>}</button><button type="button" onClick={onExit}>Voltar</button></div></header>
  {error&&<p role="alert" className="warning">{error}</p>}{!data&&!error&&<p role="status">Carregando indicadores…</p>}
  {data&&<><div className="presentation-metrics">{[['Programadas',number.format(totals.scheduled)],['Executadas',number.format(totals.executed)],['UPS executadas',number.format(totals.ups)],['Valor produzido',formatMoney(totals.cents)]].map(([label,value])=><div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
   <div className="presentation-table"><table><thead><tr><th>Equipe</th><th>Programadas</th><th>Executadas</th><th>UPS exec.</th><th>Valor produzido</th><th>Meta financeira</th><th>Capacidade</th></tr></thead><tbody>{teams.map(team=>{const percent=team.target?team.cents/team.target*100:null;return <tr key={team.team}><th scope="row">{team.team}</th><td>{number.format(team.scheduled)}</td><td>{number.format(team.executed)}</td><td>{number.format(team.ups)}</td><td>{formatMoney(team.cents)}{team.excluded?'*':''}</td><td>{percent===null?'—':<div className="presentation-target"><b data-achieved={percent>=100}>{number.format(percent)}%</b><span><i data-achieved={percent>=100} style={{width:Math.min(percent,100)+'%'}}/></span></div>}</td><td className={team.over?'presentation-over':''}>{team.over?`${team.over} ${team.over===1?'dia acima':'dias acima'}`:'Dentro do limite'}</td></tr>})}</tbody></table></div>
   <footer className="presentation-footer"><span>Limite diário de referência: {capacityLimit} serviços por equipe.{teams.some(team=>team.excluded>0)?' * Serviços sem preço ou metragem ficam fora do valor produzido.':''}</span><span>Atualizado às {updated} · atualização a cada 30 segundos</span></footer></>}
 </section>;
}
