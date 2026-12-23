import {useEffect,useMemo,useState} from 'react';
import {Download,Plus,RotateCcw,Search} from 'lucide-react';
import {br,todayISO} from './calendarDates';
import FinanceOverview,{type Entry} from './FinanceOverview';
import FinanceServices,{addedTotal,type AddedService} from './FinanceServices';
import './finance.css';

type Reason='repeated'|'quantity'|'meter'|'price'|'extra';
type OpenItem={key:string;kind:'program'|'extra';id:number;order:string;team:string;date:string;service:string;unit:string;unit_cents:number|null;by_meter:boolean;quantity:string;cents:number|null;reasons:string[];codes:Reason[];added:AddedService[]};
type ClosedItem={id:number;kind:string;order:string;team:string;date:string;service:string;quantity:string;unit_cents:number|null;cents:number;charged:boolean;note:string;closed_by:string;closed_at:string;changed:boolean;added:AddedService[]};
type Closing={open:OpenItem[];closed:ClosedItem[];daily_goals:Record<string,number>};
type Sort='date'|'value'|'team';
type Draft={quantity?:string;value?:string;note?:string};
type Tab='ready'|'review'|'closed';
type Period='today'|'yesterday'|'week'|'month'|'last'|'custom';

const PAGE=50;
const reasonNames:[Reason,string][]=[['repeated','Executada mais de uma vez'],['quantity','Confirmar quantidade'],['meter','Informar metragem'],['price','Sem preço'],['extra','Demanda extra']];
const currency=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const money=(cents:number)=>currency.format(cents/100);
const number=new Intl.NumberFormat('pt-BR');
const orders=(total:number)=>`${number.format(total)} ${total===1?'ordem':'ordens'}`;
const iso=(day:Date)=>[day.getFullYear(),String(day.getMonth()+1).padStart(2,'0'),String(day.getDate()).padStart(2,'0')].join('-');
const periods:[Period,string][]=[['today','Hoje'],['yesterday','Ontem'],['week','Esta semana'],['month','Este mês'],['last','Mês passado'],['custom','Escolher datas']];

function periodDates(period:Period){
 const today=new Date();today.setHours(12,0,0,0);
 const start=new Date(today),end=new Date(today);
 if(period==='yesterday'){start.setDate(start.getDate()-1);end.setDate(end.getDate()-1)}
 if(period==='week'){start.setDate(start.getDate()-(start.getDay()+6)%7);end.setTime(start.getTime());end.setDate(end.getDate()+6)}
 if(period==='month'){start.setDate(1);end.setMonth(end.getMonth()+1,0)}
 if(period==='last'){start.setMonth(start.getMonth()-1,1);end.setDate(0)}
 return {start:iso(start),end:iso(end)};
}
export function parseQuantity(text:string,byMeter:boolean){
 const clean=text.trim();
 if(!(byMeter?/^\d{1,6}([.,]\d{1,3})?$/:/^\d{1,6}$/).test(clean))return null;
 const value=Number(clean.replace(',','.'));
 return value>0?value:null;
}
export function parseMoney(text:string){
 const clean=text.replace('R$','').trim();
 if(!/^(\d{1,3}(\.\d{3})+|\d{1,8})(,\d{1,2})?$/.test(clean))return null;
 const cents=Math.round(Number(clean.replaceAll('.','').replace(',','.'))*100);
 return cents>0?cents:null;
}
function draftCents(item:OpenItem,draft:Draft){
 if(draft.value?.trim())return parseMoney(draft.value);
 if(item.unit_cents===null)return null;
 const quantity=parseQuantity(draft.quantity??item.quantity,item.by_meter);
 return quantity===null?null:Math.round(item.unit_cents*quantity);
}
// Valor provável do que está em conferência. A mesma ordem conta uma vez só.
export function reviewEstimates(open:OpenItem[],closed:{order:string}[]){
 const counted=new Set([...closed.map(item=>item.order),...open.filter(item=>!item.reasons.length).map(item=>item.order)]);
 return new Map(open.filter(item=>item.reasons.length).map(item=>{
  if(item.codes.includes('repeated')){if(counted.has(item.order))return [item.key,0];counted.add(item.order)}
  return [item.key,(draftCents(item,{})||0)+addedTotal(item.added)];
 }));
}
async function post(url:string,body:object){
 const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const data=await response.json();
 if(!response.ok)throw Error(data.error||'Não foi possível salvar.');
 return data;
}

// Fechamento: confere o valor das ordens executadas e guarda o que foi fechado.
export default function FinanceClosing({admin,allowExport,onNotice}:{admin:boolean;allowExport:boolean;onNotice:(text:string)=>void}){
 const [period,setPeriod]=useState<Period>('month');
 const [dates,setDates]=useState(()=>periodDates('month'));
 const [team,setTeam]=useState('');
 const [query,setQuery]=useState('');
 const [tab,setTab]=useState<Tab>('ready');
 const [page,setPage]=useState(0);
 const [day,setDay]=useState('');
 const [reason,setReason]=useState<Reason|''>('');
 const [sort,setSort]=useState<Sort>('date');
 const [data,setData]=useState<Closing|null>(null);
 const [error,setError]=useState('');
 const [revision,setRevision]=useState(0);
 const [selected,setSelected]=useState<Set<string>>(new Set());
 const [drafts,setDrafts]=useState<Record<string,Draft>>({});
 const [busy,setBusy]=useState(false);
 const [adding,setAdding]=useState('');
 const [reopening,setReopening]=useState<{id:number;reason:string}|null>(null);

 useEffect(()=>{
  const controller=new AbortController();
  setError('');
  (async()=>{
   try{
    const response=await fetch('/api/finance/closing?'+new URLSearchParams(dates),{signal:controller.signal});
    const result=await response.json();
    if(!response.ok)throw Error(result.error||'Não foi possível carregar o fechamento.');
    setData(result);
   }catch(failure){if(!controller.signal.aborted){setData(null);setError(failure instanceof Error?failure.message:'Não foi possível carregar o fechamento.')}}
  })();
  return ()=>controller.abort();
 },[dates,revision]);
 useEffect(()=>{setSelected(new Set());setPage(0)},[dates,team,query,tab,day,reason]);
 useEffect(()=>{setDay('')},[dates]);

 const teams=useMemo(()=>[...new Set([...(data?.open||[]),...(data?.closed||[])].map(item=>item.team).filter(Boolean))].sort(),[data]);
 const view=useMemo(()=>{
  const term=query.trim().toLowerCase();
  const visible=(item:{team:string;date:string;order:string;service:string})=>(!team||item.team===team)&&(!day||item.date===day)&&(!term||`${item.order} ${item.service}`.toLowerCase().includes(term));
  const open=(data?.open||[]).filter(visible);
  return {ready:open.filter(item=>!item.reasons.length),review:open.filter(item=>item.reasons.length>0),closed:(data?.closed||[]).filter(visible)};
 },[data,team,query,day]);
 const estimates=useMemo(()=>reviewEstimates(data?.open||[],data?.closed||[]),[data]);
 const entries=useMemo<Entry[]>(()=>[...(data?.open||[]).map(item=>({date:item.date,team:item.team,stage:item.reasons.length?'review' as const:'ready' as const,cents:item.reasons.length?estimates.get(item.key)||0:item.cents||0})),...(data?.closed||[]).map(item=>({date:item.date,team:item.team,stage:'closed' as const,cents:item.cents}))],[data,estimates]);
 const sum=(items:{cents:number|null}[])=>items.reduce((total,item)=>total+(item.cents||0),0);
 const review=reason?view.review.filter(item=>item.codes.includes(reason)):view.review;
 const valueOf=(item:OpenItem|ClosedItem)=>'reasons' in item&&item.reasons.length?estimates.get(item.key)||0:item.cents||0;
 const sorted=<T extends OpenItem|ClosedItem>(items:T[])=>sort==='date'?items:[...items].sort((a,b)=>sort==='value'?valueOf(b)-valueOf(a):a.team.localeCompare(b.team)||a.date.localeCompare(b.date));
 const list=tab==='review'?review:view[tab],pages=Math.max(1,Math.ceil(list.length/PAGE)),current=Math.min(page,pages-1);
 const slice=<T extends OpenItem|ClosedItem>(items:T[])=>sorted(items).slice(current*PAGE,(current+1)*PAGE);
 const servicesOf=data?.open.find(item=>item.key===adding);
 const mainOf=(item:OpenItem)=>item.reasons.length?draftCents(item,drafts[item.key]||{}):item.unit_cents;
 const reviewed=(item:OpenItem)=>{const main=draftCents(item,drafts[item.key]||{});return main===null?null:main+addedTotal(item.added)};
 // "Selecionar todas" não pega ordem executada mais de uma vez: cada uma precisa de decisão própria.
 const bulk=review.filter(item=>reviewed(item)!==null&&!item.codes.includes('repeated'));
 const chosen=tab==='review'?review.filter(item=>selected.has(item.key)&&reviewed(item)!==null):view.ready.filter(item=>selected.has(item.key));
 const chosenCents=chosen.reduce((total,item)=>total+((tab==='review'?reviewed(item):item.cents)||0),0);
 const reviewBody=(item:OpenItem)=>{const draft=drafts[item.key]||{};return {kind:item.kind,id:item.id,cents:reviewed(item)||0,note:(draft.note||'').trim(),...(draft.value?.trim()?{manual:true}:{quantity:(draft.quantity??item.quantity).trim().replace(',','.')})}};

 async function run(action:()=>Promise<string>){
  setBusy(true);setError('');
  try{onNotice(await action());setSelected(new Set())}
  catch(failure){setError(failure instanceof Error?failure.message:'Não foi possível salvar.')}
  finally{setBusy(false);setRevision(value=>value+1)}
 }
 function closeSelected(){
  if(!chosen.length||!window.confirm(`Fechar ${orders(chosen.length)} no total de ${money(chosenCents)}?`))return;
  void run(async()=>{
   await post('/api/finance/close',{items:chosen.map(item=>tab==='review'?reviewBody(item):{kind:item.kind,id:item.id,cents:item.cents})});
   return `${orders(chosen.length)} no fechamento: ${money(chosenCents)}.`;
  });
 }
 function closeReviewed(item:OpenItem,charge:boolean){
  const draft=drafts[item.key]||{},note=(draft.note||'').trim();
  if(!charge&&!note){setError(`Escreva na observação por que a ordem ${item.order} não será cobrada.`);return}
  const main=charge?draftCents(item,draft):0;
  if(main===null)return;
  const cents=charge?main+addedTotal(item.added):0;
  if(!charge&&!window.confirm(`Encerrar a ordem ${item.order} sem cobrar?`))return;
  void run(async()=>{
   await post('/api/finance/close',{items:[charge?reviewBody(item):{kind:item.kind,id:item.id,cents,note,skip:true}]});
   setDrafts(({[item.key]:_,...rest})=>rest);
   return charge?`Ordem ${item.order} fechada em ${money(cents)}.`:`Ordem ${item.order} encerrada sem cobrança.`;
  });
 }
 function reopen(){
  if(!reopening?.reason.trim())return;
  void run(async()=>{await post('/api/finance/reopen',{id:reopening.id,reason:reopening.reason.trim()});setReopening(null);return 'Ordem reaberta para fechamento.'});
 }
 async function exportClosed(){
  try{
   const {utils,writeFile}=await import('xlsx');
   const book=utils.book_new();
   utils.book_append_sheet(book,utils.aoa_to_sheet([
    ['Data','Equipe','Ordem','Origem','Serviço','Quantidade','Valor unitário','Serviços adicionados','Total','Situação','Observação','Fechada por','Fechada em'],
    ...view.closed.map(item=>[br(item.date),item.team,item.order,item.kind==='extra'?'Demanda extra':'Programação',item.service,item.quantity.replace('.',','),item.unit_cents===null?'':item.unit_cents/100,addedTotal(item.added)/100,item.cents/100,item.charged?'Fechada':'Não cobrada',item.note,item.closed_by,new Date(item.closed_at).toLocaleString('pt-BR')]),
    [],['Total','','','','','','','',sum(view.closed)/100],
   ]),'Fechamento');
   const added=view.closed.flatMap(item=>item.added.map(service=>[br(item.date),item.team,item.order,service.service,Number(service.quantity),service.unit_cents/100,service.cents/100]));
   if(added.length)utils.book_append_sheet(book,utils.aoa_to_sheet([['Data','Equipe','Ordem','Serviço adicionado','Quantidade','Valor unitário','Total'],...added]),'Serviços adicionados');
   const totals=new Map<string,number>();view.closed.forEach(item=>totals.set(item.team||'Sem equipe',(totals.get(item.team||'Sem equipe')||0)+item.cents));
   utils.book_append_sheet(book,utils.aoa_to_sheet([['Equipe','Valor fechado'],...[...totals].sort(([a],[b])=>a.localeCompare(b)).map(([name,cents])=>[name,cents/100])]),'Por equipe');
   writeFile(book,`Fechamento-${dates.start}-a-${dates.end}${team?'-'+team:''}.xlsx`);
  }catch(failure){setError(failure instanceof Error?failure.message:'Falha ao exportar o fechamento.')}
 }
 const toggle=(key:string)=>setSelected(previous=>{const next=new Set(previous);if(!next.delete(key))next.add(key);return next});
 const change=(key:string,update:Draft)=>setDrafts(previous=>({...previous,[key]:{...previous[key],...update}}));
 const what=(item:{service:string;kind:string;added:AddedService[]})=><>{item.service||'Sem descrição'}{item.kind==='extra'&&<small>Demanda extra</small>}{item.added.map(service=><small key={service.id} className="finance-added">+ {service.service} · {service.quantity.replace('.',',')} × {money(service.unit_cents)} = {money(service.cents)}</small>)}</>;
 const addButton=(item:OpenItem)=><button type="button" onClick={()=>setAdding(item.key)} aria-label={'Adicionar serviço na ordem '+item.order}><Plus size={15}/> Adicionar serviço</button>;

 return <div className="finance">
  <div className="toolbar finance-filters">
   <div className="calendar-view-switch" aria-label="Período">{periods.map(([id,label])=><button key={id} type="button" aria-pressed={period===id} onClick={()=>{setPeriod(id);if(id!=='custom')setDates(periodDates(id))}}>{label}</button>)}</div>
   {period==='custom'&&<><label>De<input type="date" value={dates.start} max={dates.end} onChange={event=>{if(event.target.value)setDates(value=>({...value,start:event.target.value}))}}/></label><label>Até<input type="date" value={dates.end} min={dates.start} onChange={event=>{if(event.target.value)setDates(value=>({...value,end:event.target.value}))}}/></label></>}
   <label>Equipe<select value={team} onChange={event=>setTeam(event.target.value)}><option value="">Todas</option>{teams.map(name=><option key={name}>{name}</option>)}</select></label>
   <label className="search"><Search size={16}/><input value={query} onChange={event=>setQuery(event.target.value)} placeholder="Buscar ordem ou serviço" aria-label="Buscar ordem ou serviço"/></label>
  </div>
  {error&&<div className="notice" role="alert">{error}</div>}
  {servicesOf&&<FinanceServices key={servicesOf.key} item={servicesOf} mainCents={mainOf(servicesOf)} onChanged={()=>setRevision(value=>value+1)} onClose={()=>setAdding('')}/>}
  {!data&&!error&&<div className="workspace-skeleton" role="status" aria-label="Carregando" style={{height:260}}/>}
  {data&&<>
   <section className="my-day-numbers" aria-label="Resumo do período">
    <button type="button" aria-pressed={tab==='ready'} onClick={()=>setTab('ready')}><span>Prontas para fechar</span><strong>{money(sum(view.ready))}</strong><small>{orders(view.ready.length)}</small></button>
    <button type="button" aria-pressed={tab==='review'} data-tone={view.review.length?'warning':undefined} onClick={()=>setTab('review')}><span>Conferir</span><strong>{number.format(view.review.length)}</strong><small>{view.review.length?`Até ${money(view.review.reduce((total,item)=>total+(estimates.get(item.key)||0),0))}, por estimativa`:'Nada esperando decisão'}</small></button>
    <button type="button" aria-pressed={tab==='closed'} data-tone={view.closed.length?'success':undefined} onClick={()=>setTab('closed')}><span>Fechadas</span><strong>{money(sum(view.closed))}</strong><small>{orders(view.closed.length)}</small></button>
   </section>
   <FinanceOverview entries={entries} dates={dates} goals={data.daily_goals} today={todayISO()} team={team} day={day} onTeam={setTeam} onDay={setDay}/>
   <section className="panel finance-list">
    <div className="my-day-head"><h3>{tab==='ready'?'Prontas para fechar':tab==='review'?'Conferir':'Fechadas'}</h3>
     {day&&<button type="button" onClick={()=>setDay('')} aria-label="Tirar o filtro do dia">Só {br(day)} ×</button>}
     <label className="finance-sort">Ordenar por<select value={sort} onChange={event=>{setSort(event.target.value as Sort);setPage(0)}}><option value="date">{tab==='closed'?'Fechamento':'Data'}</option><option value="value">Maior valor</option><option value="team">Equipe</option></select></label>
     {tab!=='closed'&&<button type="button" className="primary" disabled={!chosen.length||busy} onClick={closeSelected}>{chosen.length?`Fechar ${orders(chosen.length)} · ${money(chosenCents)}`:'Selecione para fechar'}</button>}
     {tab==='closed'&&allowExport&&<button type="button" disabled={!view.closed.length} onClick={()=>void exportClosed()}><Download size={16}/> Exportar para Excel</button>}
    </div>
    {tab==='review'&&view.review.length>0&&<div className="finance-reasons" role="group" aria-label="Motivo">
     <button type="button" aria-pressed={!reason} onClick={()=>setReason('')}>Todos <b>{view.review.length}</b></button>
     {reasonNames.map(([id,label])=>{const total=view.review.filter(item=>item.codes.includes(id)).length;return (total>0||reason===id)&&<button key={id} type="button" aria-pressed={reason===id} onClick={()=>setReason(reason===id?'':id)}>{label} <b>{total}</b></button>})}
    </div>}
    {!list.length?<p className="my-day-empty">{tab==='review'?'Nada para conferir neste período.':tab==='closed'?'Nenhuma ordem fechada neste período.':'Nenhuma ordem pronta neste período.'}</p>:<div className="tablewrap"><table>
     {tab==='ready'&&<><thead><tr><th><input type="checkbox" aria-label="Selecionar todas" checked={chosen.length===view.ready.length} onChange={event=>setSelected(new Set(event.target.checked?view.ready.map(item=>item.key):[]))}/></th><th>Ordem</th><th>Serviço</th><th>Equipe</th><th>Data</th><th className="finance-money">Valor</th><th>Ação</th></tr></thead>
      <tbody>{slice(view.ready).map(item=><tr key={item.key}><td><input type="checkbox" aria-label={'Selecionar ordem '+item.order} checked={selected.has(item.key)} onChange={()=>toggle(item.key)}/></td><td><b>{item.order}</b></td><td>{what(item)}</td><td>{item.team}</td><td>{br(item.date)}</td><td className="finance-money">{money(item.cents||0)}</td><td className="finance-add">{addButton(item)}</td></tr>)}</tbody></>}
     {tab==='review'&&<><thead><tr><th><input type="checkbox" aria-label="Selecionar todas com valor, menos as executadas mais de uma vez" title="Seleciona as que já têm valor, menos as executadas mais de uma vez" disabled={!bulk.length} checked={bulk.length>0&&bulk.every(item=>selected.has(item.key))} onChange={event=>setSelected(new Set(event.target.checked?bulk.map(item=>item.key):[]))}/></th><th>Ordem</th><th>Serviço e motivo</th><th>Preço</th><th>Quantidade</th><th>Valor</th><th>Observação</th><th>Ação</th></tr></thead>
      <tbody>{slice(review).map(item=>{const draft=drafts[item.key]||{},main=draftCents(item,draft),cents=main===null?null:main+addedTotal(item.added);return <tr key={item.key}>
       <td><input type="checkbox" aria-label={'Selecionar ordem '+item.order} disabled={cents===null} checked={cents!==null&&selected.has(item.key)} onChange={()=>toggle(item.key)}/></td>
       <td><b>{item.order}</b><small>{item.team}</small><small>{br(item.date)}</small></td>
       <td className="finance-add">{what(item)}{item.reasons.map(reason=><small key={reason} className="finance-reason">{reason}</small>)}{addButton(item)}</td>
       <td>{item.unit_cents===null?'—':<>{money(item.unit_cents)}<small>por {item.by_meter?'metro':'serviço'}</small></>}</td>
       <td><input className="finance-short" inputMode="decimal" aria-label={(item.by_meter?'Metragem':'Quantidade')+' da ordem '+item.order} placeholder={item.by_meter?'Metros':''} disabled={item.unit_cents===null} value={draft.quantity??item.quantity} onChange={event=>change(item.key,{quantity:event.target.value})}/></td>
       <td><input className="finance-short" inputMode="decimal" aria-label={'Valor da ordem '+item.order} placeholder={main===null?'R$':money(main)} value={draft.value||''} onChange={event=>change(item.key,{value:event.target.value})}/></td>
       <td><input aria-label={'Observação da ordem '+item.order} maxLength={300} value={draft.note||''} onChange={event=>change(item.key,{note:event.target.value})}/></td>
       <td className="finance-actions"><button type="button" className="primary" disabled={busy||cents===null} onClick={()=>closeReviewed(item,true)}>{cents===null?'Fechar':'Fechar '+money(cents)}</button><button type="button" disabled={busy} onClick={()=>closeReviewed(item,false)}>Não cobrar</button></td>
      </tr>})}</tbody></>}
     {tab==='closed'&&<><thead><tr><th>Ordem</th><th>Serviço</th><th>Equipe</th><th>Data</th><th className="finance-money">Valor</th><th>Fechada por</th>{admin&&<th>Ação</th>}</tr></thead>
      <tbody>{slice(view.closed).map(item=><tr key={item.id}><td><b>{item.order}</b></td><td>{what(item)}{item.note&&<small>{item.note}</small>}{item.changed&&<small className="finance-reason">A ordem mudou depois do fechamento e não está mais como Executado.</small>}</td><td>{item.team}</td><td>{br(item.date)}</td><td className="finance-money">{item.charged?money(item.cents):'Não cobrada'}{item.quantity&&item.quantity!=='1'&&<small>Quantidade {item.quantity.replace('.',',')}</small>}</td><td>{item.closed_by}<small>{new Date(item.closed_at).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'})}</small></td>
       {admin&&<td className="finance-actions">{reopening?.id===item.id?<><input autoFocus aria-label="Motivo da reabertura" placeholder="Motivo" maxLength={300} value={reopening.reason} onChange={event=>setReopening({id:item.id,reason:event.target.value})}/><button type="button" className="primary" disabled={busy||!reopening.reason.trim()} onClick={reopen}>Reabrir</button><button type="button" onClick={()=>setReopening(null)}>Cancelar</button></>:<button type="button" onClick={()=>setReopening({id:item.id,reason:''})}><RotateCcw size={14}/> Reabrir</button>}</td>}
      </tr>)}</tbody></>}
    </table></div>}
    {pages>1&&<div className="pending-pagination"><span>{number.format(list.length)} registros</span><button type="button" disabled={!current} onClick={()=>setPage(current-1)}>Anterior</button><b>{current+1} de {pages}</b><button type="button" disabled={current>=pages-1} onClick={()=>setPage(current+1)}>Próxima</button></div>}
   </section>
  </>}
 </div>;
}
