import {useState} from 'react';
import {br,iso} from './calendarDates';

export type Stage='closed'|'ready'|'review';
export type Entry={date:string;team:string;stage:Stage;cents:number};
type Amounts=Record<Stage,number>;
const stages:[Stage,string][]=[['closed','Fechado'],['ready','Pronto para fechar'],['review','Em conferência (estimado)']];
const money=(cents:number)=>(cents/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const whole=(cents:number)=>(cents/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL',maximumFractionDigits:0});
const percent=(value:number,total:number)=>`${Math.floor(value*100/total)}%`;
const empty=():Amounts=>({closed:0,ready:0,review:0});
const sure=(row:Amounts)=>row.closed+row.ready;
const full=(row:Amounts)=>sure(row)+row.review;
const at=(day:string)=>new Date(`${day}T12:00:00`);

export function periodDays(start:string,end:string){
 const days:string[]=[];
 for(const day=at(start);iso(day)<=end;day.setDate(day.getDate()+1))days.push(iso(day));
 return days;
}
export const isWorkday=(day:string)=>at(day).getDay()%6!==0;
// Dias de segunda a sexta do período que já chegaram: a meta não cobra os dias que ainda vêm.
export const elapsedWorkdays=(start:string,end:string,today:string)=>periodDays(start,end<today?end:today).filter(isWorkday).length;
export function niceTop(value:number){
 if(value<=0)return 100;
 const unit=10**Math.floor(Math.log10(value));
 return [1,1.5,2,3,4,5,6,8,10].map(step=>step*unit).find(step=>step>=value)!;
}
const Segments=({row,top}:{row:Amounts;top:number})=><>{stages.map(([stage])=>row[stage]>0&&<i key={stage} data-stage={stage} style={{flexBasis:`${row[stage]*100/top}%`}}/>)}</>;

// Quanto foi executado no período, contra a meta, por dia e por equipe.
export default function FinanceOverview({entries,dates,goals,today,team,day,onTeam,onDay}:{
 entries:Entry[];dates:{start:string;end:string};goals:Record<string,number>;today:string;
 team:string;day:string;onTeam:(team:string)=>void;onDay:(day:string)=>void;
}){
 const [hover,setHover]=useState('');
 const total=empty(),byDay=new Map<string,Amounts>(),byTeam=new Map<string,Amounts>();
 const add=(map:Map<string,Amounts>,key:string,entry:Entry)=>{if(!map.has(key))map.set(key,empty());map.get(key)![entry.stage]+=entry.cents};
 for(const entry of entries){
  add(byTeam,entry.team,entry);
  if(team&&entry.team!==team)continue;
  total[entry.stage]+=entry.cents;add(byDay,entry.date,entry);
 }
 const workdays=elapsedWorkdays(dates.start,dates.end,today);
 const daily=team?goals[team]||0:Object.values(goals).reduce((sum,value)=>sum+value,0);
 const goal=daily*workdays,done=sure(total);
 const days=periodDays(dates.start,dates.end),top=niceTop(Math.max(daily,...[...byDay.values()].map(full)));
 const every=Math.ceil(days.length/16),shown=byDay.get(hover)||empty();
 const teams=[...new Set([...Object.keys(goals),...byTeam.keys()])].map(name=>({name,row:byTeam.get(name)||empty(),goal:(goals[name]||0)*workdays}))
  .filter(item=>item.goal||full(item.row)).sort((a,b)=>full(b.row)-full(a.row)||a.name.localeCompare(b.name));
 const widest=Math.max(1,...teams.map(item=>Math.max(item.goal,full(item.row))));
 return <>
  <section className="panel finance-goal" aria-label="Executado e meta">
   <div><h3>Executado no período{team&&` · ${team}`}</h3><strong>{money(done)}</strong>
    {total.review>0&&<p>Mais até {money(total.review)} em conferência, por estimativa.</p>}</div>
   {goal>0&&<div className="finance-goal-side"><p><b>{percent(done,goal)}</b> da meta de {money(goal)}</p>
    <div className="finance-meter" role="img" aria-label={`${percent(done,goal)} da meta`}><Segments row={total} top={Math.max(goal,full(total))}/></div>
    <p>{done>=goal?`${money(done-goal)} acima da meta`:`Faltam ${money(goal-done)}`} · {workdays} {workdays===1?'dia':'dias'} de segunda a sexta, sem descontar feriados</p></div>}
   <ul className="finance-legend">{stages.map(([stage,label])=><li key={stage}><i data-stage={stage}/>{label}</li>)}</ul>
  </section>
  <div className="finance-columns" data-single={days.length<2||undefined}>
   {days.length>1&&<section className="panel finance-days"><div className="my-day-head"><h3>Por dia</h3>{day?<button type="button" onClick={()=>onDay('')}>Ver todos os dias</button>:<small>Clique em um dia para filtrar a lista</small>}</div>
    <div className="finance-plot" onMouseLeave={()=>setHover('')}>
     {[1,.5].map(part=><span key={part} className="finance-grid" style={{bottom:`${part*100}%`}}><small>{whole(top*part)}</small></span>)}
     {daily>0&&<span className="finance-target" style={{bottom:`${daily*100/top}%`}}><small>Meta do dia {whole(daily)}</small></span>}
     <div className="finance-bars">{days.map((date,index)=>{const row=byDay.get(date)||empty();return <button key={date} type="button" disabled={!full(row)} aria-pressed={day===date} aria-label={`${br(date)}: ${money(sure(row))}${row.review?`, mais ${money(row.review)} em conferência`:''}`}
      onMouseEnter={()=>setHover(date)} onFocus={()=>setHover(date)} onBlur={()=>setHover('')} onClick={()=>{setHover('');onDay(day===date?'':date)}}>
      <span><Segments row={row} top={top}/></span><small data-hidden={index%every>0||undefined} data-minor={index%(every*3)>0||undefined}>{date.slice(8)}</small></button>})}</div>
     {hover&&full(shown)>0&&<div className="finance-tip" data-side={days.indexOf(hover)>days.length/2?'left':'right'} style={{left:`${(days.indexOf(hover)+.5)*100/days.length}%`}}>
      <b>{br(hover)}</b>{stages.map(([stage,label])=>shown[stage]>0&&<span key={stage}><i data-stage={stage}/>{label}<b>{money(shown[stage])}</b></span>)}</div>}
    </div>
   </section>}
   <section className="panel finance-teams"><div className="my-day-head"><h3>Por equipe</h3>{team?<button type="button" onClick={()=>onTeam('')}>Ver todas</button>:<small>Clique em uma equipe para filtrar</small>}</div>
    {!teams.length?<p className="my-day-empty">Nenhuma ordem executada neste período.</p>:<table><thead><tr><th>Equipe</th><th aria-label="Gráfico"/><th>Executado</th><th>Meta</th></tr></thead>
     <tbody>{teams.map(({name,row,goal:target})=><tr key={name} data-selected={team===name||undefined}><td>{name?<button type="button" aria-pressed={team===name} onClick={()=>onTeam(team===name?'':name)}>{name.replace('RS-OSO-','')}</button>:'Sem equipe'}</td>
      <td><div className="finance-meter" title={stages.map(([stage,label])=>`${label}: ${money(row[stage])}`).join('\n')}><Segments row={row} top={widest}/>{target>0&&<em style={{left:`${target*100/widest}%`}}/>}</div></td>
      <td>{whole(sure(row))}</td><td>{target>0?percent(sure(row),target):'—'}</td></tr>)}</tbody></table>}
    {teams.some(item=>item.goal>0)&&<p className="finance-key"><em/> Meta da equipe até hoje</p>}
   </section>
  </div>
 </>;
}
