import {useEffect,useState} from 'react';
import {ClipboardList,Clock3,Undo2} from 'lucide-react';
import {br} from './calendarDates';

type Item={order:string;description:string;area:string;type:string;team:string;date:string;status:string;reason:string;observation:string;pole:boolean;next:{team:string;date:string;status:string}|null;note?:string;resolved_by?:string;resolved_at?:string};
type Page={group:string;names:{VP:string;OT:string};waiting:Item[];returned:Item[]};
const FILTERS=[['','Todos os motivos'],['SEM ACESSO','Sem acesso'],['POSTE','Poste podre'],['FIO 6','Fio 6'],['SEM ALMA','Cabo 4 sem alma']] as const;
const plain=(text:string)=>text.normalize('NFD').replace(/\p{Diacritic}/gu,'').toUpperCase();

// Observação longa ocupa duas linhas; o clique mostra o restante.
function LongText({text}:{text:string}){
 const [open,setOpen]=useState(false);
 if(text.length<=70)return <small>{text}</small>;
 return <button type="button" className="handoff-note" aria-expanded={open} title={open?'Mostrar menos':text} onClick={()=>setOpen(!open)}><span>{text}</span><b>{open?'ver menos':'ver mais'}</b></button>;
}

// Ordens que mudam de programador: as que voltaram por um motivo da outra equipe e as já devolvidas.
export default function Handoffs({admin,canPlan,editorOpen,onProgram,onHistory,onNotice}:{admin:boolean;canPlan:boolean;editorOpen:boolean;onProgram:(orders:string[])=>void;onHistory:(order:string)=>void;onNotice:(text:string)=>void}){
 const [page,setPage]=useState<Page|null>(null),[error,setError]=useState(''),[revision,setRevision]=useState(0),[tab,setTab]=useState<'waiting'|'returned'|''>(''),[reason,setReason]=useState(''),[query,setQuery]=useState('');
 const [chosen,setChosen]=useState<string[]>([]),[giving,setGiving]=useState(''),[note,setNote]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{
  if(editorOpen)return;
  const controller=new AbortController();setError('');
  fetch('/api/planner-handoffs',{signal:controller.signal}).then(async response=>{const data=await response.json();if(!response.ok)throw Error(data.error||'Falha ao carregar as ordens.');setPage(data)})
   .catch(failure=>{if(!controller.signal.aborted)setError(failure instanceof Error?failure.message:'Falha ao carregar as ordens.')});
  return ()=>controller.abort();
 },[revision,editorOpen]);
 const view=tab||(page?.group==='VP'?'returned':'waiting');
 const rows=(page?.[view]||[]).filter(item=>(!reason||plain(item.reason).includes(reason))&&(!query.trim()||(item.order+' '+plain(item.description)).includes(plain(query.trim()))));
 const picked=chosen.filter(order=>rows.some(item=>item.order===order));
 function open(next:'waiting'|'returned'){setTab(next);setChosen([]);setGiving('')}
 async function giveBack(order:string){
  setBusy(true);
  try{
   const response=await fetch('/api/planner-handoffs/return',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({execution_order:order,note})});
   const data=await response.json();if(!response.ok)throw Error(data.error||'Não foi possível devolver a ordem.');
   onNotice(`Ordem ${order} devolvida para ${page!.names.VP}. Ela já pode ser programada de novo.`);setGiving('');setNote('');setRevision(value=>value+1);
  }catch(failure){setError(failure instanceof Error?failure.message:'Não foi possível devolver a ordem.')}
  finally{setBusy(false)}
 }
 return <section className="panel svc-panel handoffs">
  <div className="handoff-top"><nav className="svc-tabs" aria-label="Situação do repasse">
   <button type="button" aria-pressed={view==='waiting'} onClick={()=>open('waiting')}>Com {page?.names.OT||'o outro programador'}{page&&` (${page.waiting.length})`}</button>
   <button type="button" aria-pressed={view==='returned'} onClick={()=>open('returned')}>Devolvidas para {page?.names.VP||'o programador'}{page&&` (${page.returned.length})`}</button></nav>
   <label className="search"><input value={query} onChange={event=>setQuery(event.target.value)} placeholder="Buscar ordem ou serviço" aria-label="Buscar ordem ou serviço"/></label>
   <select value={reason} aria-label="Motivo" onChange={event=>setReason(event.target.value)}>{FILTERS.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></div>
  <p className="muted">{view==='waiting'?'Serviços de LV, PV e PO que voltaram das equipes V e P por sem acesso, poste podre, fio 6 ou cabo 4 sem alma.':'Ordens com o poste resolvido, prontas para programar de novo.'}</p>
  {error&&<p role="alert" className="warning">{error}</p>}
  {page&&!rows.length&&<p>Nenhuma ordem {reason||query.trim()?'com esses filtros':'por aqui'}.</p>}
  {rows.length>0&&<div className="tablewrap svc-table"><table><thead><tr>{canPlan&&<th className="svc-check"><input type="checkbox" aria-label="Selecionar todas" checked={picked.length===rows.length} onChange={event=>setChosen(event.target.checked?rows.map(item=>item.order):[])}/></th>}{['Ordem','Serviço','Tipo','Voltou de','Motivo',view==='waiting'?'Situação':'Devolvida'].map(name=><th key={name}>{name}</th>)}<th><span className="sr-only">Ações</span></th></tr></thead>
   <tbody>{rows.map(item=><tr key={item.order} data-selected={picked.includes(item.order)||undefined}>
    {canPlan&&<td className="svc-check"><input type="checkbox" aria-label={`Selecionar ordem ${item.order}`} checked={picked.includes(item.order)} onChange={event=>setChosen(list=>event.target.checked?[...list,item.order]:list.filter(order=>order!==item.order))}/></td>}
    <td><button type="button" className="order-detail-link" title="Histórico da ordem" onClick={()=>onHistory(item.order)}><b>{item.order}</b></button></td>
    <td className="svc-name">{item.description||'Sem descrição'}<small>{item.area}</small></td><td>{item.type}</td><td className="svc-nowrap">{item.team}<small>{br(item.date)}</small></td>
    <td className="handoff-reason">{item.reason}{item.observation&&<LongText text={item.observation}/>}</td>
    <td className="handoff-state">{view==='returned'?<>{item.resolved_by}<small>{new Date(item.resolved_at!).toLocaleDateString('pt-BR')}</small>{item.note&&<LongText text={item.note}/>}</>:item.next?.date&&!item.next.status?<>Programada<small>{item.next.team} · {br(item.next.date)}</small></>:'A programar'}</td>
    <td className="handoff-act">{view==='waiting'&&canPlan&&(admin||page!.group==='OT'&&item.pole)&&(giving===item.order?<form onSubmit={event=>{event.preventDefault();void giveBack(item.order)}}><input autoFocus value={note} maxLength={500} placeholder="O que foi feito?" aria-label="O que foi feito" onChange={event=>setNote(event.target.value)}/><button className="primary" disabled={busy}>Devolver</button><button type="button" onClick={()=>setGiving('')}>Cancelar</button></form>
     :<button type="button" title={`Devolver para ${page!.names.VP}`} aria-label={`Devolver para ${page!.names.VP}`} onClick={()=>{setGiving(item.order);setNote('')}}><Undo2 size={15}/> Devolver</button>)}
     <button type="button" className="svc-row-menu" title="Histórico" aria-label={`Histórico da ordem ${item.order}`} onClick={()=>onHistory(item.order)}><Clock3 size={16}/></button></td></tr>)}</tbody></table></div>}
  {picked.length>0&&<div className="svc-selection" role="toolbar" aria-label="Ações das ordens selecionadas"><b>{picked.length} {picked.length===1?'selecionada':'selecionadas'}</b><button type="button" className="primary" onClick={()=>onProgram(picked)}><ClipboardList size={15}/> Programar</button><button type="button" onClick={()=>setChosen([])}>Limpar</button></div>}
 </section>;
}
