
import { useEffect, useMemo, useState } from 'react';
import SheetNotice from './SheetNotice';
import { Download, Plus, Search, Trash2 } from 'lucide-react';

const types=['OPEX','CAPEX','OBRAS'] as const;
type BudgetType=typeof types[number];
type CatalogItem={ id:string; type:BudgetType; name:string; unit:string; unit_cents:number };
type BudgetLine={key:number; item:CatalogItem; quantity:string; teams:string[]};

const currency=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const percent=new Intl.NumberFormat('pt-BR',{style:'percent',maximumFractionDigits:2});
const formatMoney=(cents:number)=>currency.format(cents/100);
const searchKey=(text:string)=>text.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLocaleLowerCase('pt-BR');
const readQuantity=(quantity:string)=>{
  const valueText=quantity.trim();
  const clean=/^\d{1,3}(?:\.\d{3})+,\d+$/.test(valueText)?valueText.replaceAll('.',''):valueText;
  if(!/^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(clean))return 0;
  const value=Number(clean.replace(',','.'));
  return Number.isFinite(value)&&value>0?value:0;
};

export function budgetTotals(lines:BudgetLine[], teams:string[], override:string){
  const values=lines.map(line=>readQuantity(line.quantity)*line.item.unit_cents);
  const theoretical=values.reduce((sum,value)=>sum+value,0);
  const overrideInvalid=override.trim()!==''&&!readQuantity(override);
  const cents=Math.round(override.trim()?(readQuantity(override)*100):theoretical);
  const assigned=lines.map(line=>teams.length===1?teams:line.teams.filter(team=>teams.includes(team)));
  const valid=lines.length>0&&!overrideInvalid&&cents>0&&Number.isSafeInteger(cents)&&theoretical>0
    &&values.every(value=>Number.isFinite(value))&&lines.every((line,i)=>readQuantity(line.quantity)>0&&assigned[i].length>0);
  if(!valid)return {values,theoretical,cents,valid,parts:[],assigned};
  const weights=new Map<string,number>();
  assigned.forEach((group,index)=>group.forEach(team=>weights.set(team,(weights.get(team)||0)+values[index]/group.length)));
  let paid=0;
  const parts=[...weights].map(([team,weight],index)=>{
    const ratio=weight/theoretical;
    const value=index===weights.size-1?cents-paid:Math.min(cents-paid,Math.round(cents*ratio));
    paid+=value;
    return {team,ratio,cents:value};
  });
  return {values,theoretical,cents,valid,parts,assigned};
}

export default function ServiceBudget({teamCodes,allowExport=true}:{teamCodes:string[];allowExport?:boolean}){
  const [catalog,setCatalog]=useState<CatalogItem[]|null>(null);
  const [error,setError]=useState('');
  const [savedAt,setSavedAt]=useState('');
  const [exportError,setExportError]=useState('');
  const [retry,setRetry]=useState(0);
  const [type,setType]=useState<BudgetType>('OPEX');
  const [query,setQuery]=useState('');
  const [itemId,setItemId]=useState('');
  const [order,setOrder]=useState('');
  const [override,setOverride]=useState('');
  const [teams,setTeams]=useState<string[]>([]);
  const [lines,setLines]=useState<BudgetLine[]>([]);
  const [nextKey,setNextKey]=useState(1);
  const selected=catalog?.find(item=>item.id===itemId);
  const totals=budgetTotals(lines,teams,override);

  useEffect(()=>{
    const request=new AbortController();
    setError('');
    async function load(){
      try{
        const response=await fetch('/api/measurement/budget',{signal:request.signal});
        const data=await response.json();
        if(!response.ok)throw Error(data.error||'Falha ao carregar os catálogos de orçamento.');
        if(!request.signal.aborted){setCatalog(data.items);setSavedAt(data.saved_at||'')}
      }catch(error){
        if(!request.signal.aborted)setError(error instanceof Error?error.message:'Falha ao consultar o orçamento.');
      }
    }
    void load();
    return ()=>request.abort();
  },[retry]);

  const options=useMemo(()=>{
    const term=searchKey(query.trim());
    return catalog?.filter(item=>item.type===type&&searchKey(item.name).includes(term))??[];
  },[catalog,type,query]);
  const optionNames=useMemo(()=>{
    const names=new Map<string,number>();
    for(const item of catalog??[])if(item.type===type)names.set(item.name,(names.get(item.name)??0)+1);
    return names;
  },[catalog,type]);

  function addItem(){
    if(!selected||selected.type!==type)return;
    setLines(previous=>[...previous,{key:nextKey,item:selected,quantity:'1',teams:teams.length===1?teams:[]}]);
    setNextKey(value=>value+1);
    setItemId('');
    setQuery('');
  }
  function updateLine(key:number,update:Partial<Pick<BudgetLine,'quantity'|'teams'>>){
    setLines(previous=>previous.map(line=>line.key===key?{...line,...update}:line));
  }
  function toggleTeam(team:string,checked:boolean){
    setTeams(previous=>checked?[...previous,team]:previous.filter(value=>value!==team));
    if(!checked)setLines(previous=>previous.map(line=>({...line,teams:line.teams.filter(value=>value!==team)})));
  }

  async function exportBudget(){
    if(!allowExport)return;
    if(!totals.valid)return;
    setExportError('');
    try{
      const {utils,writeFile}=await import('xlsx');
      const book=utils.book_new();
      utils.book_append_sheet(book,utils.aoa_to_sheet([
        ['Tipo',type],['Ordem / PEP',order.trim()],['Total teórico',Math.round(totals.theoretical)/100],['Total do orçamento',totals.cents/100],[],
        ['Serviço','Unidade','Quantidade','Preço unitário','Subtotal','Equipes'],
        ...lines.map((line,index)=>[line.item.name,line.item.unit,readQuantity(line.quantity),line.item.unit_cents/100,Math.round(totals.values[index])/100,totals.assigned[index].join(', ')]),
      ]),'Orçamento');
      utils.book_append_sheet(book,utils.aoa_to_sheet([
        ['Equipe','Participação','Valor'],
        ...totals.parts.map(part=>[part.team,percent.format(part.ratio),part.cents/100]),
      ]),'Rateio');
      writeFile(book,'Orcamento-'+(order.trim().replace(/[^a-z0-9-]/gi,'')||type)+'.xlsx');
    }catch(error){setExportError(error instanceof Error?error.message:'Falha ao exportar o orçamento.');}
  }

  return <section className="panel measurement-panel">
    <div className="measurement-toolbar">
      <label>Tipo<select value={type} onChange={e=>{
        const value=e.target.value as BudgetType;
        if(lines.length&&!window.confirm('Trocar o tipo e limpar os serviços deste orçamento?'))return;
        setType(value);setLines([]);setOverride('');setItemId('');setQuery('');
      }}>{types.map(value=><option key={value}>{value}</option>)}</select></label>
      <label>Ordem / PEP <input value={order} onChange={e=>setOrder(e.target.value)} placeholder="Opcional"/></label>
      <label>Valor previsto para rateio <input value={override} onChange={e=>setOverride(e.target.value)} placeholder="Usar o total do catálogo" inputMode="decimal" maxLength={18}/></label>
      {override.trim()!==''&&!readQuantity(override)&&<p role="status">Informe um valor previsto positivo.</p>}
    </div>
    <fieldset className="measurement-teams">
      <legend>Equipes do orçamento</legend>
      <div>{teamCodes.map(team=><label key={team}><input type="checkbox" checked={teams.includes(team)} onChange={e=>toggleTeam(team,e.target.checked)}/>{team}</label>)}</div>
    </fieldset>
    <SheetNotice savedAt={savedAt}/>
    {error&&<div className="notice" role="alert">{error}<button type="button" onClick={()=>setRetry(v=>v+1)}>Tentar novamente</button></div>}
    {!catalog&&!error&&<p role="status">Carregando os catálogos da planilha…</p>}
    <div className="measurement-toolbar measurement-service-picker">
      <label>Buscar serviço<span className="search"><Search size={15} aria-hidden="true"/>
        <input type="search" value={query} onChange={e=>{setQuery(e.target.value);setItemId('');}} placeholder="Buscar pelo nome"/></span></label>
      <label>Serviço<select value={itemId} onChange={e=>setItemId(e.target.value)} disabled={!options.length}>
        <option value="">Selecione um serviço</option>
        {options.map(item=><option key={item.id} value={item.id}>{item.name}{(optionNames.get(item.name)??0)>1?' · '+item.unit+' · '+formatMoney(item.unit_cents):''}</option>)}
      </select></label>
      <button type="button" onClick={addItem} disabled={!selected}><Plus size={16}/> Adicionar serviço</button>
    </div>
    {catalog&&!options.length&&<p role="status">Nenhum serviço encontrado no catálogo {type}.</p>}
    {lines.length>0&&<div className="tablewrap" tabIndex={0} role="region" aria-label="Itens do orçamento">
      <table>
        <thead><tr>{['Serviço','Unidade','Quantidade','Preço unitário','Subtotal','Equipes do item','Ação'].map(h=><th scope="col" key={h}>{h}</th>)}</tr></thead>
        <tbody>{lines.map((line,index)=><tr key={line.key}>
          <th scope="row">{line.item.name}</th>
          <td>{line.item.unit}</td>
          <td><input className="measurement-quantity" aria-label={'Quantidade do item '+(index+1)} inputMode="decimal" value={line.quantity}
            maxLength={16} onChange={e=>updateLine(line.key,{quantity:e.target.value})}/></td>
          <td>{formatMoney(line.item.unit_cents)}</td><td>{formatMoney(Math.round(totals.values[index]))}</td>
          <td>{teams.length>1?<details><summary>{line.teams.length?line.teams.join(', '):'Selecionar equipes'}</summary>
            <div className="budget-line-teams">{teams.map(team=><label key={team}><input type="checkbox" checked={line.teams.includes(team)}
              onChange={e=>updateLine(line.key,{teams:e.target.checked?[...line.teams,team]:line.teams.filter(value=>value!==team)})}/>{team}</label>)}</div>
          </details>:teams[0]||'—'}</td>
          <td><button type="button" aria-label={'Remover item '+(index+1)} onClick={()=>setLines(previous=>previous.filter(item=>item.key!==line.key))}><Trash2 size={15}/></button></td>
        </tr>)}</tbody>
      </table>
    </div>}
    <div className="weekly-report-metrics">
      <div><span>Total teórico dos serviços</span><strong>{formatMoney(Math.round(totals.theoretical))}</strong></div>
      <div><span>Total do orçamento</span><strong>{formatMoney(totals.cents)}</strong></div>
    </div>
    {totals.parts.length>0&&<div className="tablewrap" role="region" aria-label="Rateio por equipe">
      <table><thead><tr><th scope="col">Equipe</th><th scope="col">Participação</th><th scope="col">Valor rateado</th></tr></thead>
      <tbody>{totals.parts.map(part=><tr key={part.team}><th scope="row">{part.team}</th><td>{percent.format(part.ratio)}</td><td>{formatMoney(part.cents)}</td></tr>)}</tbody></table>
    </div>}
    {lines.length>0&&!totals.valid&&<p className="measurement-note">Preencha quantidades positivas e vincule cada item a pelo menos uma equipe para calcular o rateio.</p>}
    {exportError&&<p className="notice" role="alert">{exportError}</p>}
    {allowExport&&<div className="confirmrow"><button type="button" className="primary" disabled={!totals.valid} onClick={exportBudget}><Download size={16}/> Exportar orçamento</button></div>}
  </section>;
}
