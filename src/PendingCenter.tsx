import { useKept } from './shared/keep';
import {useEffect,useState} from 'react';
import {Search,RefreshCw,ArrowUpRight,ClipboardList,Filter} from 'lucide-react';
import {br} from './calendarDates';
import HeaderSlot from './HeaderSlot';

const categories=[
 {id:'overdue',label:'Sem retorno'},
 {id:'unassigned',label:'A programar'},
 {id:'missing_order',label:'Sem ordem na base'},
 {id:'duplicates',label:'Possíveis duplicidades'},
 {id:'unknown_team',label:'Equipe desconhecida'},
 {id:'unpriced',label:'Sem valor total'},
] as const;
type Category=typeof categories[number]['id'];
type Item={id:number;execution_order:string;team_code:string;scheduled_date:string;status:string;description:string};
type Result={total:number;items:Item[]};
type Filters={category:Category;team:string;q:string;limit:number};
const defaults:Filters={category:'overdue',team:'',q:'',limit:25};

export default function PendingCenter({userId,canViewValues,teams,onOpenOrder,onReturn,editorOpen}:{onReturn?:(id:number)=>void;editorOpen:boolean;userId:number;canViewValues:boolean;teams:string[];onOpenOrder:(id:number)=>void}){
 const storageKey='planejamento.pending.'+userId;
 const [draft,setDraft]=useKept<Filters>('pendencias.draft',()=>{
  try{
   const value=JSON.parse(localStorage.getItem(storageKey)||'null');
   if(value&&categories.some(item=>item.id===value.category)&&[10,25,50,100].includes(value.limit)&&typeof value.team==='string'&&typeof value.q==='string')return {...value,category:value.category==='unpriced'&&!canViewValues?'overdue':value.category};
  }catch{}
  return defaults;
 });
 const [filters,setFilters]=useKept('pendencias.filters',draft);
 const [page,setPage]=useKept('pendencias.page',0);
 const [revision,setRevision]=useState(0);
 const [result,setResult]=useState<Result|null>(null);
 const [counts,setCounts]=useState<Partial<Record<Category,number>>>({});
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState('');
 const [saved,setSaved]=useState(false);
 const visibleCategories=categories.filter(item=>canViewValues||item.id!=='unpriced');
 useEffect(()=>{
  const controller=new AbortController();setLoading(true);setError('');
  const query=new URLSearchParams({category:filters.category,team:filters.team,q:filters.q,limit:String(filters.limit),offset:String(page*filters.limit)});
  fetch('/api/operations/pending?'+query,{signal:controller.signal}).then(async response=>{
   const data=await response.json();if(!response.ok)throw Error(data.error||'Falha ao consultar pendências.');
   if(!controller.signal.aborted)setResult(data);
  }).catch(reason=>{if(!controller.signal.aborted)setError(reason instanceof Error?reason.message:'Falha ao consultar.')}).finally(()=>{if(!controller.signal.aborted)setLoading(false)});
  return ()=>controller.abort();
 },[filters,page,revision,editorOpen]);
 // As quantidades seguem a equipe e a busca aplicadas; se falharem, as abas continuam sem número.
 useEffect(()=>{
  const controller=new AbortController();setCounts({});
  fetch('/api/operations/pending?'+new URLSearchParams({category:'counts',team:filters.team,q:filters.q}),{signal:controller.signal})
   .then(response=>response.ok?response.json():null).then(data=>{if(data&&!controller.signal.aborted)setCounts(data.counts)}).catch(()=>{});
  return ()=>controller.abort();
 },[filters.team,filters.q,revision,editorOpen]);
 function update(next:Filters){setDraft(next);setFilters(next);setPage(0);setResult(null);setSaved(false)}
 function apply(event:React.FormEvent){event.preventDefault();update(draft)}
 function save(){try{localStorage.setItem(storageKey,JSON.stringify(filters));setSaved(true)}catch{setError('Não foi possível guardar o filtro neste navegador.')}}
 const count=result?.total||0,pages=Math.max(1,Math.ceil(count/filters.limit));
 return <section className="panel pending-center">
  <HeaderSlot><div className="panelhead"><div><p>Consulte e abra as ordens que precisam de revisão.</p></div><button type="button" disabled={loading} onClick={()=>setRevision(x=>x+1)}><RefreshCw size={15}/> Atualizar</button></div></HeaderSlot>
  <div className="pending-tabs" role="tablist" aria-label="Categoria da pendência">{visibleCategories.map(item=><button type="button" role="tab" aria-selected={filters.category===item.id} key={item.id} onClick={()=>update({...draft,category:item.id})}>{item.label}<span className="pending-count">{counts[item.id]?.toLocaleString('pt-BR')}</span></button>)}</div>
  <form className="pending-filters" onSubmit={apply}>
   <label className="search"><Search size={16}/><input value={draft.q} placeholder="Pesquisar ordem ou equipe" onChange={event=>setDraft(previous=>({...previous,q:event.target.value}))}/></label>
   <label>Equipe<select value={draft.team} onChange={event=>setDraft(previous=>({...previous,team:event.target.value}))}><option value="">Todas</option>{teams.map(team=><option key={team}>{team}</option>)}</select></label>
   <button type="submit" className="primary">Filtrar</button><button type="button" onClick={()=>update(defaults)}>Limpar</button>
   <button type="button" onClick={save} disabled={loading}><Filter size={14}/> {saved?'Filtro salvo':'Salvar filtro'}</button>
  </form>
  {filters.category==='unpriced'&&<p className="muted">Ordens sem preço total na fila ou programadas a partir dos últimos 30 dias.</p>}
  {error&&<p role="alert" className="warning">{error}</p>}
  {loading&&<p role="status" className="muted">Consultando pendências…</p>}
  <div className="tablewrap pending-table" aria-busy={loading}><table><thead><tr><th>Ordem de serviço</th><th>Descrição</th><th>Equipe</th><th>Data programada</th><th>Retorno</th><th>Ação</th></tr></thead><tbody>
   {result?.items.map(item=><tr key={item.id}><td><b>{item.execution_order}</b></td><td>{item.description||'—'}</td><td>{item.team_code||'Sem equipe'}</td><td>{item.scheduled_date?br(item.scheduled_date):'Sem data'}</td><td>{item.status||'Sem retorno'}</td><td>{filters.category==='overdue'&&onReturn?<button onClick={()=>onReturn(item.id)}>Lançar retorno</button>:<button onClick={()=>onOpenOrder(item.id)}>Abrir <ArrowUpRight size={14}/></button>}</td></tr>)}
   {!loading&&!result?.items.length&&<tr><td colSpan={6}>Nenhuma pendência encontrada.</td></tr>}
  </tbody></table></div>
  <div className="pending-pagination"><span>{count.toLocaleString('pt-BR')} registros</span><label>Itens por página<select value={filters.limit} onChange={event=>update({...filters,limit:Number(event.target.value)})}>{[10,25,50,100].map(size=><option key={size}>{size}</option>)}</select></label><button disabled={page<=0||loading} onClick={()=>setPage(x=>x-1)}>Anterior</button><b>{page+1} de {pages}</b><button disabled={page>=pages-1||loading} onClick={()=>setPage(x=>x+1)}>Próxima</button></div>
 </section>;
}
