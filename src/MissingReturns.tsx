import {useEffect,useState} from 'react';
import {br} from './calendarDates';

type Item={id:number;execution_order:string;team_code:string;scheduled_date:string;valid_date:boolean;days_late:number|null;siga_status:string;siga_date:string;newer_date:string};
type Filter='all'|'done'|'newer'|'invalid';
const PAGE=50;
const filters:[Filter,string][]=[['all','Faltando'],['done','Concluídos no SIGA'],['newer','Com nova data'],['invalid','Data errada']];
const matches=(item:Item,filter:Filter)=>filter==='invalid'?!item.valid_date:item.valid_date&&(filter==='all'||(filter==='done'?item.siga_status==='concluído':!!item.newer_date));

// Conferência de retornos: serviços vencidos sem retorno e o que consta no SIGA. Só consulta; o retorno é lançado pela janela normal de retorno.
export default function MissingReturns({visible,editorOpen,onOpenOrder,onReturn,onCount}:{onReturn:(id:number)=>void;visible:boolean;editorOpen:boolean;onOpenOrder:(id:number)=>void;onCount:(total:number)=>void}){
 const [items,setItems]=useState<Item[]|null>(null);
 const [synced,setSynced]=useState('');
 const [error,setError]=useState('');
 const [filter,setFilter]=useState<Filter>('all');
 const [team,setTeam]=useState('');
 const [limit,setLimit]=useState(PAGE);
 // Recarrega a cada minuto e quando o cadastro é fechado, para o retorno lançado sair da lista.
 useEffect(()=>{
  if(editorOpen)return;
  const controller=new AbortController();
  async function load(){
   try{
    const response=await fetch('/api/admin/chat/returns',{signal:controller.signal});
    const result=await response.json();
    if(!response.ok)throw Error(result.error||'Falha ao consultar os retornos.');
    setItems(result.items);setSynced(result.siga_synced_at);setError('');
    onCount((result.items as Item[]).filter(item=>matches(item,'all')).length);
   }catch(failure){if(!controller.signal.aborted)setError(failure instanceof Error?failure.message:'Falha ao consultar os retornos.')}
  }
  void load();const timer=window.setInterval(()=>void load(),60000);
  return ()=>{controller.abort();window.clearInterval(timer)};
 },[editorOpen]);
 if(!visible)return null;

 const inTeam=(items||[]).filter(item=>!team||item.team_code===team);
 const shown=inTeam.filter(item=>matches(item,filter));
 const teams=[...new Set((items||[]).map(item=>item.team_code).filter(Boolean))].sort();
 return <>
  <div className="chat-board-head">
   <div className="chat-board-filters">{filters.map(([value,label])=>{
    const total=inTeam.filter(item=>matches(item,value)).length;
    if(value==='invalid'&&!total&&filter!=='invalid')return null;
    return <button key={value} type="button" className={filter===value?'active':''} onClick={()=>{setFilter(value);setLimit(PAGE)}}>{label} <small>{total}</small></button>;
   })}</div>
   <div className="chat-returns-tools"><select aria-label="Filtrar retornos por equipe" value={team} onChange={event=>{setTeam(event.target.value);setLimit(PAGE)}}><option value="">Todas as equipes</option>{teams.map(code=><option key={code}>{code}</option>)}</select></div>
   <p className="chat-returns-note">{synced?`SIGA atualizado em ${new Date(synced).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'})}.`:'O SIGA ainda não enviou dados.'}</p>
  </div>
  <div className="chat-board-list">
   {error&&<p role="alert" className="warning">{error}</p>}
   {!items&&!error&&<p className="admin-chat-empty">Consultando…</p>}
   {items&&!shown.length&&<p className="admin-chat-empty">Nenhum retorno nesta lista.</p>}
   {shown.slice(0,limit).map(item=><div key={item.id} className={'chat-board-item'+(item.siga_status==='concluído'?' siga-done':'')}>
    <div className="chat-board-title"><b>OS {item.execution_order}</b><span className="chat-return-late">{item.valid_date?`${item.days_late} ${item.days_late===1?'dia':'dias'}`:'data errada'}</span></div>
    <div className="chat-board-meta">{item.team_code||'Sem equipe'} · programada para {br(item.scheduled_date)}</div>
    <div className="chat-return-siga">SIGA: {item.siga_status?<><b>{item.siga_status}</b> em {br(item.siga_date)}</>:'sem informação'}</div>
    {item.newer_date&&<div className="chat-board-meta">Já tem programação para {br(item.newer_date)}.</div>}
    <div className="chat-ticket-actions"><button type="button" className="primary" onClick={()=>item.valid_date?onReturn(item.id):onOpenOrder(item.id)}>{item.valid_date?'Lançar retorno':'Abrir cadastro'}</button></div>
   </div>)}
   {shown.length>limit&&<button type="button" className="link" onClick={()=>setLimit(value=>value+PAGE)}>Mostrar mais ({shown.length-limit})</button>}
  </div>
 </>;
}
