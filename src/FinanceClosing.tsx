import { useChange, useKept } from './shared/keep';
import {useEffect,useMemo,useState} from 'react';
import SheetNotice from './SheetNotice';
import {Download,Plus,RotateCcw,Search} from 'lucide-react';
import {br} from './calendarDates';
import FinanceOverview,{type Entry,type Goals} from './FinanceOverview';
import FinanceServices,{addedTotal,type AddedService} from './FinanceServices';
import './finance.css';

type Reason='missing'|'blank'|'other';
type SheetReason='noorder'|'notfound'|'notdone';
type OpenItem={key:string;kind:'program'|'extra';id:number;order:string;team:string;date:string;service:string;charged:string;lines:number[];catalog_cents:number|null;cents:number|null;code:Reason|'';reasons:string[];added:AddedService[]};
type ClosedItem={id:number;kind:string;order:string;team:string;date:string;service:string;cents:number;charged:boolean;note:string;closed_by:string;closed_at:string;changed:boolean;sheet:boolean;added:AddedService[]};
type SheetItem={line:number;type:string;date:string;order:string;occurrence:string;team:string;service:string;cents:number|null;code:SheetReason;status:string};
type Closing={open:OpenItem[];closed:ClosedItem[];sheet:SheetItem[];entries:Entry[];goals:Goals;last_date:string;read_at:string;saved_at?:string};
type Row=OpenItem|ClosedItem|SheetItem;
type Sort='date'|'value'|'team';
type Draft={value?:string;note?:string};
type Tab='ready'|'review'|'sheet'|'closed';
type Period='today'|'yesterday'|'week'|'month'|'last'|'custom';

const PAGE=50;
const reasonNames:Record<'review'|'sheet',[string,string][]>={
 review:[['missing','Falta lançar na planilha'],['blank','Lançada sem valor'],['other','Previsto em outra data']],
 sheet:[['noorder','Sem número de ordem'],['notfound','Ordem fora da programação'],['notdone','Não consta como executada']],
};
const titles:Record<Tab,string>={ready:'Prontas para fechar',review:'Sem previsto',sheet:'Só na planilha',closed:'Fechadas'};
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
export function parseMoney(text:string){
 const clean=text.replace('R$','').trim();
 if(!/^(\d{1,3}(\.\d{3})+|\d{1,8})(,\d{1,2})?$/.test(clean))return null;
 const cents=Math.round(Number(clean.replaceAll('.','').replace(',','.'))*100);
 return cents>0?cents:null;
}
async function post(url:string,body:object){
 const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const data=await response.json();
 if(!response.ok)throw Error(data.error||'Não foi possível salvar.');
 return data;
}

// Fechamento: confere o valor das ordens executadas e guarda o que foi fechado.
export default function FinanceClosing({admin,allowExport,onNotice}:{admin:boolean;allowExport:boolean;onNotice:(text:string)=>void}){
 const [period,setPeriod]=useKept<Period>('fechamento.period','month');
 const [dates,setDates]=useKept('fechamento.dates',()=>periodDates('month'));
 const [team,setTeam]=useKept('fechamento.team','');
 const [query,setQuery]=useKept('fechamento.query','');
 const [tab,setTab]=useKept<Tab>('fechamento.tab','ready');
 const [page,setPage]=useKept('fechamento.page',0);
 const [day,setDay]=useKept('fechamento.day','');
 const [reason,setReason]=useKept('fechamento.reason','');
 const [sort,setSort]=useKept<Sort>('fechamento.sort','date');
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
 useChange(()=>{setSelected(new Set());setPage(0)},[dates,team,query,tab,day,reason]);
 useChange(()=>{setDay('')},[dates]);
 useChange(()=>{setReason('')},[tab]);

 const teams=useMemo(()=>[...new Set([...(data?.open||[]),...(data?.closed||[]),...(data?.sheet||[])].flatMap(item=>item.team.split(', ')).filter(Boolean))].sort(),[data]);
 const view=useMemo(()=>{
  const term=query.trim().toLowerCase();
  const visible=(item:{team:string;date:string;order:string;service:string})=>(!team||item.team.split(', ').includes(team))&&(!day||item.date===day)&&(!term||`${item.order} ${item.service}`.toLowerCase().includes(term));
  const open=(data?.open||[]).filter(visible);
  return {ready:open.filter(item=>!item.reasons.length),review:open.filter(item=>item.reasons.length>0),closed:(data?.closed||[]).filter(visible),sheet:(data?.sheet||[]).filter(visible)};
 },[data,team,query,day]);
 const sum=(items:{cents:number|null}[])=>items.reduce((total,item)=>total+(item.cents||0),0);
 const byReason=<T extends {code:string}>(items:T[])=>reason?items.filter(item=>item.code===reason):items;
 const review=byReason(view.review),sheet=byReason(view.sheet);
 const valueOf=(item:Row)=>item.cents??('catalog_cents' in item?item.catalog_cents:0)??0;
 const sorted=<T extends Row>(items:T[])=>sort==='date'?items:[...items].sort((a,b)=>sort==='value'?valueOf(b)-valueOf(a):a.team.localeCompare(b.team)||a.date.localeCompare(b.date));
 const list:Row[]=tab==='review'?review:tab==='sheet'?sheet:view[tab];
 const pages=Math.max(1,Math.ceil(list.length/PAGE)),current=Math.min(page,pages-1);
 const slice=<T extends Row>(items:T[])=>sorted(items).slice(current*PAGE,(current+1)*PAGE);
 const servicesOf=data?.open.find(item=>item.key===adding);
 const typed=(item:OpenItem)=>{const text=drafts[item.key]?.value?.trim();return text?parseMoney(text):null};
 const chosen=view.ready.filter(item=>selected.has(item.key)),chosenCents=sum(chosen);

 async function run(action:()=>Promise<string>){
  setBusy(true);setError('');
  try{onNotice(await action());setSelected(new Set())}
  catch(failure){setError(failure instanceof Error?failure.message:'Não foi possível salvar.')}
  finally{setBusy(false);setRevision(value=>value+1)}
 }
 function closeSelected(){
  if(!chosen.length||!window.confirm(`Fechar ${orders(chosen.length)} no total de ${money(chosenCents)}?`))return;
  void run(async()=>{
   await post('/api/finance/close',{items:chosen.map(item=>({kind:item.kind,id:item.id,cents:item.cents}))});
   return `${orders(chosen.length)} no fechamento: ${money(chosenCents)}.`;
  });
 }
 function closeReviewed(item:OpenItem,charge:boolean){
  const note=(drafts[item.key]?.note||'').trim(),main=charge?typed(item):0;
  if(!charge&&!note){setError(`Escreva na observação por que a ordem ${item.order} não será cobrada.`);return}
  if(main===null)return;
  const cents=charge?main+addedTotal(item.added):0;
  if(!window.confirm(charge?`Fechar a ordem ${item.order} em ${money(cents)}, sem previsto na planilha?`:`Encerrar a ordem ${item.order} sem cobrar?`))return;
  void run(async()=>{
   await post('/api/finance/close',{items:[{kind:item.kind,id:item.id,cents,note,...(charge?{manual:true}:{skip:true})}]});
   setDrafts(({[item.key]:_,...rest})=>rest);
   return charge?`Ordem ${item.order} fechada em ${money(cents)}.`:`Ordem ${item.order} encerrada sem cobrança.`;
  });
 }
 function reopen(){
  if(!reopening?.reason.trim())return;
  void run(async()=>{await post('/api/finance/reopen',{id:reopening.id,reason:reopening.reason.trim()});setReopening(null);return 'Ordem reaberta para fechamento.'});
 }
 async function exportList(){
  try{
   const {utils,writeFile}=await import('xlsx');
   const value=(cents:number|null)=>cents===null?'':cents/100;
   const table:unknown[][]=tab==='ready'?[['Data','Equipe','Ordem','Serviço programado','Serviço cobrado','Previsto','Linha na planilha'],...sorted(view.ready).map(item=>[br(item.date),item.team,item.order,item.service,item.charged,value(item.cents),item.lines.join(', ')])]
    :tab==='review'?[['Data','Equipe','Ordem','Serviço','Valor do catálogo','Motivo'],...sorted(review).map(item=>[br(item.date),item.team,item.order,item.service,value(item.catalog_cents),item.reasons.join(' ')])]
    :tab==='sheet'?[['Linha na planilha','Data','Equipe','Ordem','SI ou ocorrência','Tipo','Serviço','Previsto','Situação'],...sorted(sheet).map(item=>[item.line,br(item.date),item.team,item.order,item.occurrence,item.type,item.service,value(item.cents),item.status])]
    :[['Data','Equipe','Ordem','Serviço','Valor fechado','Situação','Observação','Fechada por','Fechada em'],...sorted(view.closed).map(item=>[br(item.date),item.team,item.order,item.service,item.cents/100,item.charged?'Fechada':'Não cobrada',item.note,item.closed_by,item.closed_at?new Date(item.closed_at).toLocaleString('pt-BR'):''])];
   const book=utils.book_new();
   utils.book_append_sheet(book,utils.aoa_to_sheet(table),titles[tab]);
   writeFile(book,`${titles[tab].replaceAll(' ','-')}-${dates.start}-a-${dates.end}${team?'-'+team:''}.xlsx`);
  }catch(failure){setError(failure instanceof Error?failure.message:'Falha ao exportar.')}
 }
 const toggle=(key:string)=>setSelected(previous=>{const next=new Set(previous);if(!next.delete(key))next.add(key);return next});
 const change=(key:string,update:Draft)=>setDrafts(previous=>({...previous,[key]:{...previous[key],...update}}));
 const what=(item:OpenItem|ClosedItem)=><>{item.service||'Sem descrição'}{item.kind==='extra'&&<small>Demanda extra</small>}{'charged' in item&&typeof item.charged==='string'&&item.charged&&item.charged!==item.service&&<small>{item.charged}</small>}{item.added.map(service=><small key={service.id} className="finance-added">+ {service.service} · {service.quantity.replace('.',',')} × {money(service.unit_cents)} = {money(service.cents)}</small>)}</>;
 const all=tab==='review'?view.review:view.sheet;
 const waiting=(data?.entries||[]).filter(item=>item.stage==='review'&&(!team||item.team===team)&&(!day||item.date===day)).reduce((total,item)=>total+item.cents,0);

 return <div className="finance">
  <div className="toolbar finance-filters">
   <div className="calendar-view-switch" aria-label="Período">{periods.map(([id,label])=><button key={id} type="button" aria-pressed={period===id} onClick={()=>{setPeriod(id);if(id!=='custom')setDates(periodDates(id))}}>{label}</button>)}</div>
   {period==='custom'&&<><label>De<input type="date" value={dates.start} max={dates.end} onChange={event=>{if(event.target.value)setDates(value=>({...value,start:event.target.value}))}}/></label><label>Até<input type="date" value={dates.end} min={dates.start} onChange={event=>{if(event.target.value)setDates(value=>({...value,end:event.target.value}))}}/></label></>}
   <label>Equipe<select value={team} onChange={event=>setTeam(event.target.value)}><option value="">Todas</option>{teams.map(name=><option key={name}>{name}</option>)}</select></label>
   <label className="search"><Search size={16}/><input value={query} onChange={event=>setQuery(event.target.value)} placeholder="Buscar ordem ou serviço" aria-label="Buscar ordem ou serviço"/></label>
  </div>
  {error&&<div className="notice" role="alert">{error}{!data&&<> <button type="button" onClick={()=>setRevision(value=>value+1)}>Tentar novamente</button></>}</div>}
  {servicesOf&&<FinanceServices key={servicesOf.key} item={servicesOf} mainCents={typed(servicesOf)} onChanged={()=>setRevision(value=>value+1)} onClose={()=>setAdding('')}/>}
  {!data&&!error&&<div className="workspace-skeleton" role="status" aria-label="Carregando" style={{height:260}}/>}
  <SheetNotice savedAt={data?.saved_at} extra="Para fechar ordens, espere a planilha voltar."/>
  {data&&<>
   <section className="my-day-numbers finance-tiles" aria-label="Resumo do período">
    <button type="button" aria-pressed={tab==='ready'} onClick={()=>setTab('ready')}><span>Prontas para fechar</span><strong>{money(sum(view.ready))}</strong><small>{orders(view.ready.length)} com previsto</small></button>
    <button type="button" aria-pressed={tab==='review'} data-tone={view.review.length?'warning':undefined} onClick={()=>setTab('review')}><span>Executadas sem previsto</span><strong>{number.format(view.review.length)}</strong><small>{waiting?`Cerca de ${money(waiting)} pelo catálogo`:'Nada esperando lançamento'}</small></button>
    <button type="button" aria-pressed={tab==='sheet'} onClick={()=>setTab('sheet')}><span>Só na planilha</span><strong>{money(sum(view.sheet))}</strong><small>{number.format(view.sheet.length)} {view.sheet.length===1?'lançamento':'lançamentos'}</small></button>
    <button type="button" aria-pressed={tab==='closed'} data-tone={view.closed.length?'success':undefined} onClick={()=>setTab('closed')}><span>Fechadas</span><strong>{money(sum(view.closed))}</strong><small>{number.format(view.closed.length)} {view.closed.length===1?'fechamento':'fechamentos'}</small></button>
   </section>
   <FinanceOverview entries={data.entries} dates={dates} goals={data.goals} source={`Planilha lida às ${new Date(data.read_at).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}, com lançamentos até ${br(data.last_date)}.`} team={team} day={day} onTeam={setTeam} onDay={setDay}/>
   <section className="panel finance-list">
    <div className="my-day-head"><h3>{titles[tab]}</h3>
     {day&&<button type="button" onClick={()=>setDay('')} aria-label="Tirar o filtro do dia">Só {br(day)} ×</button>}
     <label className="finance-sort">Ordenar por<select value={sort} onChange={event=>{setSort(event.target.value as Sort);setPage(0)}}><option value="date">{tab==='closed'?'Fechamento':'Data'}</option><option value="value">Maior valor</option><option value="team">Equipe</option></select></label>
     {allowExport&&<button type="button" disabled={!list.length} onClick={()=>void exportList()}><Download size={16}/> Exportar para Excel</button>}
     {tab==='ready'&&<button type="button" className="primary" disabled={!chosen.length||busy||!!data.saved_at} onClick={closeSelected}>{chosen.length?`Fechar ${orders(chosen.length)} · ${money(chosenCents)}`:'Selecione para fechar'}</button>}
    </div>
    {(tab==='review'||tab==='sheet')&&all.length>0&&<div className="finance-reasons" role="group" aria-label="Motivo">
     <button type="button" aria-pressed={!reason} onClick={()=>setReason('')}>Todos <b>{number.format(all.length)}</b></button>
     {reasonNames[tab].map(([id,label])=>{const total=all.filter(item=>item.code===id).length;return (total>0||reason===id)&&<button key={id} type="button" aria-pressed={reason===id} onClick={()=>setReason(reason===id?'':id)}>{label} <b>{number.format(total)}</b></button>})}
    </div>}
    {!list.length?<p className="my-day-empty">{{ready:'Nenhuma ordem pronta neste período.',review:'Todas as ordens executadas já têm previsto.',sheet:'Todos os lançamentos têm ordem executada no sistema.',closed:'Nenhuma ordem fechada neste período.'}[tab]}</p>:<div className="tablewrap"><table>
     {tab==='ready'&&<><thead><tr><th><input type="checkbox" aria-label="Selecionar todas" checked={chosen.length===view.ready.length} onChange={event=>setSelected(new Set(event.target.checked?view.ready.map(item=>item.key):[]))}/></th><th>Ordem</th><th>Serviço</th><th>Equipe</th><th>Data</th><th className="finance-money">Previsto</th></tr></thead>
      <tbody>{slice(view.ready).map(item=><tr key={item.key}><td><input type="checkbox" aria-label={'Selecionar ordem '+item.order} checked={selected.has(item.key)} onChange={()=>toggle(item.key)}/></td><td><b>{item.order}</b></td><td className="finance-text">{what(item)}</td><td>{item.team}</td><td>{br(item.date)}</td><td className="finance-money">{money(item.cents||0)}</td></tr>)}</tbody></>}
     {tab==='review'&&<><thead><tr><th>Ordem</th><th>Serviço e motivo</th><th className="finance-money">Catálogo</th><th>Valor</th><th>Observação</th><th>Ação</th></tr></thead>
      <tbody>{slice(review).map(item=>{const draft=drafts[item.key]||{},main=typed(item),cents=main===null?null:main+addedTotal(item.added);return <tr key={item.key}>
       <td><b>{item.order}</b><small>{item.team}</small><small>{br(item.date)}</small></td>
       <td className="finance-add">{what(item)}{item.reasons.map(text=><small key={text} className="finance-reason">{text}</small>)}<button type="button" onClick={()=>setAdding(item.key)} aria-label={'Adicionar serviço na ordem '+item.order}><Plus size={15}/> Adicionar serviço</button></td>
       <td className="finance-money">{item.catalog_cents===null?'—':money(item.catalog_cents)}</td>
       <td><input className="finance-short" inputMode="decimal" aria-label={'Valor da ordem '+item.order} placeholder="R$" value={draft.value||''} onChange={event=>change(item.key,{value:event.target.value})}/></td>
       <td><input aria-label={'Observação da ordem '+item.order} maxLength={300} value={draft.note||''} onChange={event=>change(item.key,{note:event.target.value})}/></td>
       <td className="finance-actions"><button type="button" className="primary" disabled={busy||cents===null||!!data.saved_at} onClick={()=>closeReviewed(item,true)}>{cents===null?'Fechar':'Fechar '+money(cents)}</button><button type="button" disabled={busy||!!data.saved_at} onClick={()=>closeReviewed(item,false)}>Não cobrar</button></td>
      </tr>})}</tbody></>}
     {tab==='sheet'&&<><thead><tr><th>Linha</th><th>Ordem</th><th>Serviço e situação</th><th>Equipe</th><th>Data</th><th className="finance-money">Previsto</th></tr></thead>
      <tbody>{slice(sheet).map(item=><tr key={item.line}><td>{item.line}</td><td><b>{item.order||'Sem ordem'}</b>{item.occurrence&&<small>SI/ocorrência {item.occurrence}</small>}</td><td className="finance-text">{item.service||'Sem descrição'}<small className={item.code==='notdone'?'finance-reason':undefined}>{item.status}</small></td><td className="finance-team">{item.team}<small>{item.type}</small></td><td>{br(item.date)}</td><td className="finance-money">{item.cents===null?'Sem valor':money(item.cents)}</td></tr>)}</tbody></>}
     {tab==='closed'&&<><thead><tr><th>Ordem</th><th>Serviço</th><th>Equipe</th><th>Data</th><th className="finance-money">Valor fechado</th><th>Fechada por</th>{admin&&<th>Ação</th>}</tr></thead>
      <tbody>{slice(view.closed).map(item=><tr key={item.id}><td><b>{item.order}</b></td><td className="finance-text">{what(item)}{item.note&&<small>{item.note}</small>}{item.changed&&<small className="finance-reason">A ordem mudou depois do fechamento e não está mais como Executado.</small>}</td><td className="finance-team">{item.team}</td><td>{br(item.date)}</td><td className="finance-money">{item.charged?money(item.cents):'Não cobrada'}</td><td>{item.closed_by}{item.closed_at&&<small>{new Date(item.closed_at).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'})}</small>}</td>
       {admin&&<td className="finance-actions">{item.sheet?<small>Só na planilha</small>:reopening?.id===item.id?<><input autoFocus aria-label="Motivo da reabertura" placeholder="Motivo" maxLength={300} value={reopening.reason} onChange={event=>setReopening({id:item.id,reason:event.target.value})}/><button type="button" className="primary" disabled={busy||!reopening.reason.trim()} onClick={reopen}>Reabrir</button><button type="button" onClick={()=>setReopening(null)}>Cancelar</button></>:<button type="button" onClick={()=>setReopening({id:item.id,reason:''})}><RotateCcw size={14}/> Reabrir</button>}</td>}
      </tr>)}</tbody></>}
    </table></div>}
    {pages>1&&<div className="pending-pagination"><span>{number.format(list.length)} registros</span><button type="button" disabled={!current} onClick={()=>setPage(current-1)}>Anterior</button><b>{current+1} de {pages}</b><button type="button" disabled={current>=pages-1} onClick={()=>setPage(current+1)}>Próxima</button></div>}
   </section>
  </>}
 </div>;
}
