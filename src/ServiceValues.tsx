
import { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';

type CatalogService = { id:string; description:string; codes:string; unit:string; unit_cents:number; by_meter:boolean };

// O catálogo também contém orçamentos de ordens específicas, identificadas por GEO ou código do equipamento.
const specificOrder=/\b(?:GEOS?|(?:DEL|REV|VET)[ _-]?\d+|(?:RG|CF|IT)\d{4,}[A-Z0-9]*|\d{5,})\b/i;

export function serviceValueOptions(services:CatalogService[]){
  return services.filter(service=>!specificOrder.test(service.id)).map(service=>({
    ...service,
    description:service.description.replace(/\s*\(\s*corrente de moto\s*\)\s*$/i,''),
  }));
}

const money=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const searchKey=(value:string)=>value.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLocaleLowerCase('pt-BR');

export function calculateServiceValue(unitCents:number,quantity:string,byMeter:boolean){
  const match=/^(\d+)(?:[,.](\d+))?$/.exec(quantity.trim());
  if(!match||(!byMeter&&match[2]))return null;
  const fraction=match[2]||'';
  const scale=10n**BigInt(fraction.length);
  const units=BigInt(match[1]+fraction);
  if(units===0n)return null;
  const cents=(BigInt(unitCents)*units+scale/2n)/scale;
  return cents<=BigInt(Number.MAX_SAFE_INTEGER)?Number(cents):null;
}

export default function ServiceValues(){
  const [catalog,setCatalog]=useState<CatalogService[]|null>(null);
  const [error,setError]=useState('');
  const [retry,setRetry]=useState(0);
  const [query,setQuery]=useState('');
  const [selectedId,setSelectedId]=useState('');
  const [quantity,setQuantity]=useState('1');

  useEffect(()=>{
    const request=new AbortController();
    setError('');
    async function load(){
      try{
        const response=await fetch('/api/service-prices',{signal:request.signal});
        const data=await response.json();
        if(!response.ok)throw Error(data.error||'Falha ao consultar o catálogo de valores.');
        if(!request.signal.aborted)setCatalog(serviceValueOptions(data.services));
      }catch(error){
        if(!request.signal.aborted)setError(error instanceof Error?error.message:'Falha ao consultar o catálogo de valores.');
      }
    }
    void load();
    return ()=>request.abort();
  },[retry]);

  const selected=catalog?.find(service=>service.id===selectedId);
  const matches=useMemo(()=>{
    const term=searchKey(query.trim());
    return catalog?.filter(item=>searchKey(item.description+' '+item.codes).includes(term))||[];
  },[catalog,query]);
  const options=selected&&!matches.includes(selected)?[selected,...matches]:matches;
  const total=selected?calculateServiceValue(selected.unit_cents,quantity,selected.by_meter):null;

  return <section className="panel service-values">
    <div className="values-inputs">
      <div className="values-field">
        <label htmlFor="value-service-search">Buscar no catálogo</label>
        <div className="search"><Search size={16}/><input type="search" id="value-service-search" placeholder="Nome ou código do serviço" value={query}
          onChange={event=>setQuery(event.target.value)} disabled={!catalog?.length}/></div>
      </div>
      <label className="values-field">
        Serviço
        <select value={selectedId} onChange={event=>{setSelectedId(event.target.value);setQuantity('1');}} disabled={!options.length}>
          <option value="">Selecione um serviço</option>
          {options.map(item=><option key={item.id} value={item.id}>{item.description}</option>)}
        </select>
      </label>
      {catalog&&catalog.length>0&&!matches.length&&<p role="status">Nenhum serviço encontrado para essa busca.</p>}
      <label className="values-field values-quantity">
        {selected?.by_meter?'Metragem (m)':'Quantidade'}
        <input type="text" value={quantity} inputMode={selected?.by_meter?'decimal':'numeric'} maxLength={24}
          disabled={!selected} onChange={event=>setQuantity(event.target.value)}
          aria-invalid={Boolean(selected&&quantity&&total===null)||undefined}/>
      </label>
      {selected&&quantity&&total===null&&<p role="status">{selected.by_meter
        ? 'Informe uma metragem positiva, por exemplo 12,5.'
        : 'Informe uma quantidade inteira maior que zero.'}</p>}
      {!catalog&&!error&&<p role="status">Carregando catálogo de valores…</p>}
      {catalog?.length===0&&<p role="status">Nenhum serviço com preço disponível no catálogo.</p>}
      {error&&<div className="notice" role="alert">{error} <button type="button" onClick={()=>setRetry(value=>value+1)}>Tentar novamente</button></div>}
    </div>
    <div className="values-result">
      <h2>Rendimento estimado</h2>
      <output aria-live="polite">{total===null?'—':money.format(total/100)}</output>
      {selected&&<dl>
        <div><dt>Preço de referência</dt><dd>{money.format(selected.unit_cents/100)} por {selected.by_meter?'metro':'serviço'}</dd></div>
        <div><dt>Unidade no catálogo</dt><dd>{selected.unit}</dd></div>
      </dl>}
    </div>
  </section>;
}
