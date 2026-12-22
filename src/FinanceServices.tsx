import {useEffect,useMemo,useRef,useState} from 'react';
import {Plus,Search,Trash2,X} from 'lucide-react';
import {calculateServiceValue,serviceValueOptions} from './ServiceValues';

export type AddedService={id:number;service:string;quantity:string;unit_cents:number;cents:number};
type Catalog=Parameters<typeof serviceValueOptions>[0];
const currency=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const money=(cents:number)=>currency.format(cents/100);
const plain=(value:string)=>value.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase();
export const addedTotal=(items:AddedService[])=>items.reduce((sum,item)=>sum+item.cents,0);

async function send(url:string,body:object){
 const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const result=await response.json();
 if(!response.ok)throw Error(result.error||'Não foi possível salvar.');
}

// Serviços feitos na mesma ordem, além do que veio com o defeito.
export default function FinanceServices({item,mainCents,onChanged,onClose}:{
 item:{kind:string;id:number;order:string;team:string;service:string;added:AddedService[]};
 mainCents:number|null;onChanged:()=>void;onClose:()=>void;
}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [catalog,setCatalog]=useState<Catalog|null>(null);
 const [query,setQuery]=useState('');
 const [serviceId,setServiceId]=useState('');
 const [quantity,setQuantity]=useState('1');
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 useEffect(()=>{if(!dialog.current?.open)dialog.current?.showModal()},[]);
 useEffect(()=>{
  const controller=new AbortController();
  (async()=>{
   try{
    const response=await fetch('/api/service-prices',{signal:controller.signal});
    const result=await response.json();
    if(!response.ok)throw Error(result.error||'Não foi possível carregar o catálogo.');
    setCatalog(serviceValueOptions(result.services));
   }catch(failure){if(!controller.signal.aborted)setError(failure instanceof Error?failure.message:'Não foi possível carregar o catálogo.')}
  })();
  return ()=>controller.abort();
 },[]);
 const matches=useMemo(()=>{const term=plain(query.trim());return (catalog||[]).filter(service=>plain(service.description+' '+service.codes).includes(term))},[catalog,query]);
 const selected=catalog?.find(service=>service.id===serviceId);
 const cents=selected?calculateServiceValue(selected.unit_cents,quantity,selected.by_meter):null;

 async function save(url:string,body:object){
  setBusy(true);setError('');
  try{await send(url,body);return true}
  catch(failure){setError(failure instanceof Error?failure.message:'Não foi possível salvar.');return false}
  finally{setBusy(false);onChanged()}
 }
 async function add(){
  if(!selected||cents===null)return;
  if(await save('/api/finance/services',{kind:item.kind,id:item.id,service_id:selected.id,quantity:quantity.trim().replace(',','.'),cents})){setServiceId('');setQuery('');setQuantity('1')}
 }

 return <dialog ref={dialog} className="workspace-dialog finance-services" aria-labelledby="finance-services-title" onCancel={event=>{event.preventDefault();onClose()}}>
  <div className="workspace-dialog-heading"><div><h2 id="finance-services-title">Serviços da ordem {item.order}</h2><p>{item.team}</p></div><button type="button" aria-label="Fechar janela" onClick={onClose}><X size={18}/></button></div>
  <ul>
   <li><span>{item.service||'Sem descrição'}<small>Serviço do defeito</small></span><b>{mainCents===null?'A conferir':money(mainCents)}</b></li>
   {item.added.map(service=><li key={service.id}><span>{service.service}<small>{service.quantity.replace('.',',')} × {money(service.unit_cents)}</small></span><b>{money(service.cents)}</b><button type="button" disabled={busy} aria-label={'Remover '+service.service} title="Remover" onClick={()=>void save('/api/finance/services/remove',{id:service.id})}><Trash2 size={16}/></button></li>)}
   <li className="finance-services-total"><span>Total da ordem</span><b>{mainCents===null?money(addedTotal(item.added))+' + a conferir':money(mainCents+addedTotal(item.added))}</b></li>
  </ul>
  <h3>Adicionar serviço</h3>
  <label className="workspace-search-field"><Search size={18}/><input value={query} placeholder="Buscar por nome ou código" aria-label="Buscar serviço no catálogo" onChange={event=>{setQuery(event.target.value);setServiceId('')}}/></label>
  <select size={6} aria-label="Serviço" value={serviceId} disabled={!matches.length} onChange={event=>{setServiceId(event.target.value);setQuantity('1')}}><option value="" hidden/>{matches.map(service=><option key={service.id} value={service.id}>{service.description} · {money(service.unit_cents)}{service.by_meter?' por metro':''}</option>)}</select>
  {!catalog&&!error&&<p role="status">Carregando catálogo…</p>}
  {catalog&&!matches.length&&<p role="status">Nenhum serviço encontrado.</p>}
  {error&&<p className="feedback-error" role="alert">{error}</p>}
  <div className="finance-services-add">
   <label>{selected?.by_meter?'Metros':'Quantidade'}<input value={quantity} inputMode="decimal" maxLength={10} disabled={!selected} onChange={event=>setQuantity(event.target.value)}/></label>
   <button type="button" className="primary" disabled={busy||cents===null} onClick={()=>void add()}><Plus size={16}/> {cents===null?'Adicionar':'Adicionar '+money(cents)}</button>
   <button type="button" onClick={onClose}>Concluir</button>
  </div>
 </dialog>;
}
