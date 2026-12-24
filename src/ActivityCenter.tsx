import {useEffect,useRef,useState} from 'react';
import {Activity,CalendarDays,ChevronLeft,ChevronRight,Clock3,RefreshCw,X} from 'lucide-react';
import {br,todayISO} from './calendarDates';

type ActivityItem={event_id:string;category:string;occurred_at:string;execution_order:string;team_code:string;scheduled_date:string;actor:string;title:string;detail:string;program_id:number|null};
type ActivityResult={items:ActivityItem[];has_more:boolean;offset:number;limit:number};
const categoryLabels:Record<string,string>={planning:'Programação',return:'Retorno',extra:'Demanda extra',unavailability:'Indisponibilidade',base:'Base de dados'};
function timestamp(value:string){const date=new Date(value);return Number.isNaN(date.getTime())?value:date.toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'});}

function ActivityList({order,teams=[],onOpenOrder,onOpenTimeline}:{order?:string;teams?:string[];onOpenOrder?:(id:number)=>void;onOpenTimeline?:(order:string)=>void}){
 const [category,setCategory]=useState('');const [team,setTeam]=useState('');
 const [start,setStart]=useState(()=>{if(order)return '';const date=new Date();date.setDate(date.getDate()-7);return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`});
 const [end,setEnd]=useState(order?'':todayISO());const [offset,setOffset]=useState(0);const [revision,setRevision]=useState(0);
 const [result,setResult]=useState<ActivityResult|null>(null);const [error,setError]=useState('');const [loading,setLoading]=useState(false);
 useEffect(()=>{
  const controller=new AbortController();let timer:number|undefined;
  async function load(silent=false){
   if(!silent)setLoading(true);
   try{
    const query=new URLSearchParams({category,team,start,end,offset:String(offset),limit:'25'});
    if(order)query.set('os',order);
    const response=await fetch((order?'/api/services/timeline':'/api/activities')+'?'+query,{signal:controller.signal});
    const data=await response.json();if(!response.ok)throw Error(data.error||'Não foi possível consultar as atividades.');
    if(!controller.signal.aborted){setResult(data);setError('')}
   }catch(error){if(!controller.signal.aborted)setError(error instanceof Error?error.message:'Falha na consulta.')}
   finally{if(!controller.signal.aborted){setLoading(false);if(!order)timer=window.setTimeout(()=>void load(true),30000)}}
  }
  if(!start||!end||start<=end)void load();else setError('A data inicial deve vir antes da final.');
  return ()=>{controller.abort();window.clearTimeout(timer)};
 },[order,category,team,start,end,offset,revision]);
 function filter(change:()=>void){change();setOffset(0)}
 return <div className="activity-list">
  {!order&&<div className="activity-filters"><label>De<input type="date" value={start} onChange={e=>filter(()=>setStart(e.target.value))}/></label><label>Até<input type="date" value={end} onChange={e=>filter(()=>setEnd(e.target.value))}/></label><label>Equipe<select value={team} onChange={e=>filter(()=>setTeam(e.target.value))}><option value="">Todas</option>{teams.map(code=><option key={code}>{code}</option>)}</select></label><label>Atividade<select value={category} onChange={e=>filter(()=>setCategory(e.target.value))}><option value="">Todas</option>{Object.entries(categoryLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><button type="button" onClick={()=>setRevision(value=>value+1)} disabled={loading}><RefreshCw size={15}/> Atualizar</button></div>}
  {loading&&<p role="status" className="muted">Consultando histórico…</p>}{error&&<p role="alert" className="warning">{error}</p>}
  {!loading&&!error&&result?.items.length===0&&<p className="muted">Nenhuma atividade encontrada.</p>}
  <ol className="activity-timeline">{result?.items.map(item=><li key={item.event_id}><span className="activity-dot" data-category={item.category}/><div className="activity-event"><div className="activity-event-heading"><strong>{item.title}</strong><time dateTime={item.occurred_at}>{timestamp(item.occurred_at)}</time></div><p>{item.execution_order&&<b>OS {item.execution_order}</b>}{item.team_code&&<span>{item.team_code}</span>}{item.scheduled_date&&<span><CalendarDays size={13}/> {br(item.scheduled_date)}</span>}{item.detail&&<span>{item.detail}</span>}</p><small>{categoryLabels[item.category]||item.category} · {item.actor||'Registro anterior'}</small>{!order&&item.execution_order&&<div className="activity-event-links"><button onClick={()=>onOpenTimeline?.(item.execution_order)}>Histórico da ordem</button>{item.program_id&&<button onClick={()=>onOpenOrder?.(item.program_id!)}>Abrir cadastro</button>}</div>}</div></li>)}</ol>
  <div className="activity-pagination"><span>{result?.items.length||0} atividades nesta página</span><button type="button" aria-label="Página anterior" disabled={!offset||loading} onClick={()=>setOffset(value=>Math.max(0,value-25))}><ChevronLeft size={16}/> Anterior</button><button type="button" aria-label="Próxima página" disabled={!result?.has_more||loading} onClick={()=>setOffset(value=>value+25)}>Próxima <ChevronRight size={16}/></button></div>
 </div>;
}

export function ActivityCenter({teams,onOpenOrder,onOpenTimeline}:{teams:string[];onOpenOrder:(id:number)=>void;onOpenTimeline:(order:string)=>void}){
 return <section className="panel activity-center"><div className="panelhead"><div><p>Acompanhe programações, retornos e ocorrências da operação.</p></div></div><ActivityList teams={teams} onOpenOrder={onOpenOrder} onOpenTimeline={onOpenTimeline}/></section>;
}
export function OrderTimeline({order,onClose}:{order:string;onClose:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 // Diz o que é a ordem mesmo quando ela ainda não tem nenhuma movimentação.
 const [about,setAbout]=useState('');
 useEffect(()=>{let active=true;void fetch('/api/program-services/lookup?os='+encodeURIComponent(order)).then(async response=>{
  if(!response.ok)return;
  const result=await response.json();
  if(active)setAbout(result.found?[result.data?.descricao,result.data?.conjunto,result.state].filter(Boolean).join(' · '):'Ordem não encontrada na Base de Dados.');
 }).catch(()=>undefined);return ()=>{active=false}},[order]);
 useEffect(()=>{const element=dialog.current;element?.showModal();return ()=>element?.close()},[]);
 return <dialog ref={dialog} className="workspace-dialog order-timeline" aria-labelledby="order-timeline-title" onCancel={e=>{e.preventDefault();onClose()}}><div className="workspace-dialog-heading"><div><h2 id="order-timeline-title"><Clock3 size={18}/> Histórico da ordem {order}</h2><p>Programações, movimentações e retornos registrados.</p>{about&&<p className="order-about"><b>{about}</b></p>}</div><button type="button" aria-label="Fechar histórico" onClick={onClose}><X size={18}/></button></div><ActivityList order={order}/></dialog>;
}
