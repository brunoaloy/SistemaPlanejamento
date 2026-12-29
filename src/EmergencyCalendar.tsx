
import { useKept } from './shared/keep';
import { useEffect, useMemo, useRef, useState } from 'react';
import SheetNotice from './SheetNotice';
import { ChevronLeft, ChevronRight, RefreshCw, Search, X } from 'lucide-react';
import { DAYS, br, iso, isoWeekInfo, monday, todayISO } from './calendarDates';

type Emergency = {
  line:number; team:string; date:string; occurrence:string; note:string; city:string; circuit:string;
  status:string; description:string; started:string; expected_end:string; finished:string; notes:string;
};
type WeekData = { items:Emergency[]; source_title:string; source_url:string; last_date:string; saved_at?:string };
type Cell = { team:string; date:string; items:Emergency[] };

const searchKey=(value:string)=>value.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLocaleLowerCase('pt-BR');
const statusLabels:Record<string,string>={
  concluido:'Concluído', pendente:'Pendente', previsto:'Previsto',
  deslocamento:'Deslocamento', trabalhando:'Trabalhando',
};
const statusLabel=(status:string)=>statusLabels[searchKey(status)]||status||'Sem status';
const statusTone=(status:string)=>{
  const key=searchKey(status);
  if(key==='concluido')return 'positive';
  if(key==='pendente')return 'warning';
  return 'info';
};
const plusDays=(date:Date,days:number)=>new Date(date.getFullYear(),date.getMonth(),date.getDate()+days,12);
const teamLabel=(code:string)=>code||'Sem equipe';

function EmergencyDetails({cell,onClose}:{cell:Cell;onClose:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const element=dialog.current;
    element?.showModal();
    return ()=>element?.close();
  },[]);
  return <dialog className="modal calendar-modal" ref={dialog} aria-labelledby="emergency-day-title"
    onCancel={event=>{event.preventDefault();onClose();}} onClick={event=>{if(event.target===event.currentTarget)onClose();}}>
    <div className="modalhead">
      <div><h2 id="emergency-day-title">{teamLabel(cell.team)}</h2><small>{br(cell.date)} · {cell.items.length} acionamento(s)</small></div>
      <button type="button" onClick={onClose} aria-label="Fechar detalhes" autoFocus><X/></button>
    </div>
    <div className="calendar-modal-body">
      {cell.items.map(item=><article className="day-extra-item emergency-item" key={item.line}>
        <div className="day-extra-heading">
          <strong>{item.occurrence?'Ocorrência '+item.occurrence:item.note?'Nota '+item.note:'Acionamento'}</strong>
          <span className="emergency-status" data-tone={statusTone(item.status)}>{statusLabel(item.status)}</span>
        </div>
        {item.description&&<p>{item.description}</p>}
        <dl>
          {[
            ['Cidade',item.city],['Circuito',item.circuit],['Nota',item.occurrence?item.note:''],
            ['Início',item.started],['Previsão de término',item.expected_end],['Conclusão em campo',item.finished],['Observação',item.notes],
          ].filter(([,value])=>value).map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
      </article>)}
    </div>
  </dialog>;
}

export default function EmergencyCalendar(){
  const [week,setWeek]=useState(()=>monday(new Date()));
  const [query,setQuery]=useKept('emergencia.query','');
  const [status,setStatus]=useKept('emergencia.status','');
  const [reload,setReload]=useState(0);
  const [result,setResult]=useState<{start:string;data:WeekData}|null>(null);
  const [error,setError]=useState('');
  const [cell,setCell]=useState<Cell|null>(null);
  const dates=Array.from({length:7},(_,index)=>iso(plusDays(week,index)));
  const start=dates[0],end=dates[6];
  const today=todayISO();
  const weekInfo=isoWeekInfo(week);
  const data=result?.start===start?result.data:null;

  useEffect(()=>{
    const request=new AbortController();
    setError('');
    async function load(){
      try{
        const params=new URLSearchParams({start,end});
        const response=await fetch('/api/emergency-calendar?'+params,{signal:request.signal});
        const payload=await response.json();
        if(!response.ok)throw Error(payload.error||'Falha ao consultar os acionamentos.');
        if(!request.signal.aborted)setResult({start,data:payload});
      }catch(reason){
        if(!request.signal.aborted)setError(reason instanceof Error?reason.message:'Falha ao consultar os acionamentos.');
      }
    }
    void load();
    return ()=>request.abort();
  },[start,end,reload]);

  const statuses=useMemo(()=>Array.from(new Set(data?.items.map(item=>item.status)||[])).sort(),[data]);
  const days=useMemo(()=>{
    const grouped=new Map<string,Map<string,Emergency[]>>();
    const term=searchKey(query.trim());
    for(const item of data?.items||[]){
      if(status&&searchKey(item.status)!==status)continue;
      if(term&&![item.occurrence,item.note,item.team,item.city,item.circuit,item.description].some(value=>searchKey(value).includes(term)))continue;
      const team=grouped.get(item.team)||new Map<string,Emergency[]>();
      const entries=team.get(item.date)||[];
      entries.push(item);
      team.set(item.date,entries);
      grouped.set(item.team,team);
    }
    return grouped;
  },[data,query,status]);
  const teams=Array.from(days.keys()).sort((a,b)=>Number(!a)-Number(!b)||a.localeCompare(b,'pt-BR'));
  function chooseWeek(date:Date){
    setCell(null);
    setStatus('');
    setWeek(monday(date));
  }

  return <section className="emergency-calendar">
    <div className="toolbar">
      <div className="week">
        <button type="button" aria-label="Semana anterior" onClick={()=>chooseWeek(plusDays(week,-7))}><ChevronLeft/></button>
        <button type="button" onClick={()=>chooseWeek(new Date())}>Hoje</button>
        <button type="button" aria-label="Próxima semana" onClick={()=>chooseWeek(plusDays(week,7))}><ChevronRight/></button>
        <b>Semana {weekInfo.week} / {weekInfo.year} · {br(start)} — {br(end)}</b>
        <input type="date" aria-label="Escolher um dia da semana" value={start} onChange={event=>{if(event.target.value)chooseWeek(new Date(event.target.value+'T12:00:00'));}}/>
      </div>
      <label className="search"><Search size={16}/><input aria-label="Buscar acionamentos" placeholder="Buscar ocorrência, equipe ou cidade" value={query} onChange={event=>setQuery(event.target.value)}/></label>
      <select aria-label="Filtrar por status" value={status} onChange={event=>setStatus(event.target.value)}>
        <option value="">Todos os status</option>
        {statuses.filter(Boolean).map(value=><option value={searchKey(value)} key={value}>{statusLabel(value)}</option>)}
      </select>
      <button type="button" onClick={()=>setReload(value=>value+1)}><RefreshCw size={15}/> Atualizar</button>
    </div>
    {error&&<p className="notice" role="alert">{error}</p>}
    <SheetNotice savedAt={data?.saved_at}/>
    {!data&&!error&&<p role="status">Consultando a planilha de acionamentos…</p>}
    {data&&teams.length===0&&<div className="panel empty">
      <b>{data.items.length?'Nenhum acionamento encontrado com esses filtros.':'Nenhum acionamento nesta semana.'}</b>
      {(query||status)&&<button type="button" onClick={()=>{setQuery('');setStatus('');}}>Limpar filtros</button>}
      {!data.items.length&&data.last_date&&<button type="button" onClick={()=>chooseWeek(new Date(data.last_date+'T12:00:00'))}>Ir para o último registro</button>}
    </div>}
    {data&&teams.length>0&&<div className="gridwrap calendar-scroll" tabIndex={0} role="region" aria-label="Agenda semanal de acionamentos por equipe">
      <div className="calendar">
        <div className="corner">EQUIPE</div>
        {dates.map((date,index)=><div className="dayhead" key={date} aria-current={date===today?'date':undefined}>
          <b>{DAYS[index]}</b><small>{br(date)}{date===today&&<span className="calendar-today">Hoje</span>}</small>
        </div>)}
        {teams.map(team=><div className="teamrow" key={team}><div className="teamname">{teamLabel(team)}</div>
          {dates.map(date=>{
            const items=days.get(team)?.get(date);
            const first=items?.[0];
            return <div className={first?'cell cell-extra':'cell'} key={date} data-today={date===today||undefined}>
              {first&&items&&<button type="button" className="calendar-preview calendar-day-preview emergency-cell"
                aria-label={teamLabel(team)+' em '+br(date)+', '+items.length+' acionamento(s)'}
                onClick={()=>setCell({team,date,items})}>
                <b>{items.length} {items.length===1?'acionamento':'acionamentos'}</b>
                <span className="calendar-preview-description">{first.city||first.description||statusLabel(first.status)}</span>
                {items.length===1&&<span className="emergency-status" data-tone={statusTone(first.status)}>{statusLabel(first.status)}</span>}
              </button>}
            </div>;
          })}
        </div>)}
      </div>
    </div>}
    {data&&<div className="foot"><span>Abra uma célula para ver os acionamentos do dia.</span><a href={data.source_url} target="_blank" rel="noreferrer">Abrir planilha de origem</a></div>}
    {cell&&<EmergencyDetails cell={cell} onClose={()=>setCell(null)}/>}
  </section>;
}
