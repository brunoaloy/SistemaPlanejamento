import {useEffect,useMemo,useState,type ReactNode} from 'react';
import {ChevronLeft,ChevronRight,CirclePlus,MapPinned,Search,Zap} from 'lucide-react';
import {DAYS,br} from '../calendarDates';
import {teamKind} from '../teamKinds';
import {upsNumber} from '../planning/calendarSummary';

export type AgendaCell={services:number;done:number;ups:string;upsTotal:number;cents:string;shutdown:boolean;extras:number;off:string;alert:string};
type Props={scope?:ReactNode;dates:string[];today:string;teams:string[];pinned:string[];loading:boolean;cell:(team:string,day:string)=>AgendaCell;onMove:(direction:number)=>void;onToday:()=>void;onOpen:(team:string,day:string)=>void;onMap:(day:string)=>void};
const short=(team:string)=>team.replace('RS-OSO-','')||'Sem equipe';

/** Calendário do celular: um dia por vez, com as equipes em lista. */
export default function MobileAgenda({scope,dates,today,teams,pinned,loading,cell,onMove,onToday,onOpen,onMap}:Props){
 const [picked,setPicked]=useState('');
 const [term,setTerm]=useState('');
 const day=dates.includes(picked)?picked:dates.includes(today)?today:dates[0];
 useEffect(()=>{document.querySelector('.agenda-days [aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'center'})},[day]);
 const rows=useMemo(()=>teams.filter(team=>(team+' '+teamKind(team)).toLowerCase().includes(term.trim().toLowerCase()))
  .sort((a,b)=>Number(pinned.includes(b))-Number(pinned.includes(a))).map(team=>({team,...cell(team,day)})),[teams,pinned,term,cell,day]);
 const empty=(row:typeof rows[number])=>!row.services&&!row.extras&&!row.off&&!row.shutdown;
 const busy=rows.filter(row=>!empty(row)),idle=rows.filter(empty),total=busy.reduce((sum,row)=>sum+row.services,0),done=busy.reduce((sum,row)=>sum+row.done,0);
 return <div className="agenda">
  <div className="agenda-week"><button type="button" aria-label="Dias anteriores" onClick={()=>onMove(-1)}><ChevronLeft size={20}/></button>
   <div className="agenda-days" role="group" aria-label="Escolher o dia">{dates.map(date=><button key={date} type="button" aria-pressed={date===day} aria-label={br(date)} data-today={date===today||undefined} onClick={()=>setPicked(date)}>{DAYS[(new Date(date+'T12:00:00').getDay()+6)%7].slice(0,3)}<b>{date.slice(8)}</b></button>)}</div>
   <button type="button" aria-label="Próximos dias" onClick={()=>onMove(1)}><ChevronRight size={20}/></button></div>
  <div className="agenda-sum"><b>{br(day)}</b><span>{total===1?'1 serviço':total+' serviços'}{day<=today&&total>0&&`, ${done} executados`}{total>0&&` · ${upsNumber.format(busy.reduce((sum,row)=>sum+row.upsTotal,0))} UPS`}</span>{!dates.includes(today)&&<button type="button" onClick={()=>{setPicked('');onToday()}}>Hoje</button>}<button type="button" onClick={()=>onMap(day)}><MapPinned size={16}/> Mapa</button></div>
  {scope}
  <label className="agenda-search"><Search size={17}/><input type="search" value={term} onChange={event=>setTerm(event.target.value)} placeholder="Buscar equipe" aria-label="Buscar equipe"/></label>
  {loading&&<p role="status" className="muted">Carregando…</p>}
  <ul>{busy.map(row=><li key={row.team}><button type="button" data-alert={!!row.alert||undefined} onClick={()=>onOpen(row.team,day)}>
   <span><b>{short(row.team)}</b><small>{teamKind(row.team)}</small></span>
   <span className="agenda-count">{row.services>0&&<b>{row.services===1?'1 serviço':row.services+' serviços'}</b>}{row.services>0&&day<=today&&<small>{row.done} de {row.services} executados</small>}{row.services>0&&<small>{row.ups} UPS</small>}{row.cents&&<small>{row.cents}</small>}</span>
   {(row.shutdown||row.extras>0||row.off||row.alert)&&<span className="agenda-tags">{row.shutdown&&<em data-tone="shutdown"><Zap size={13}/> Desligamento</em>}{row.extras>0&&<em><CirclePlus size={13}/> {row.extras===1?'1 extra':row.extras+' extras'}</em>}{row.off&&<em>{row.off}</em>}{row.alert&&<em data-tone="alert">{row.alert}</em>}</span>}
  </button></li>)}</ul>
  {!loading&&!busy.length&&<p className="agenda-empty">Nada programado neste dia.</p>}
  {idle.length>0&&<p className="agenda-idle"><b>Sem programação:</b> {idle.map(row=>short(row.team)).join(', ')}.</p>}
 </div>;
}
