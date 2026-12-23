import {useEffect,useState} from 'react';
import {RefreshCw} from 'lucide-react';
import {br} from './calendarDates';

type Item={order:string;date:string;team:string;note:string};
type Kind='missing'|'returns'|'extra'|'absences';
type Result={at:string;error:string}&Partial<Record<Kind,Item[]>>;
export type SheetSummary={at:string;error:string}&Record<Kind,number>;
const KINDS:[Kind,string][]=[['missing','Faltam no sistema'],['returns','Retornos só na planilha'],['extra','Só no sistema'],['absences','Indisponibilidades']];
const PAGE=50;
export const sheetTotal=(summary:SheetSummary)=>KINDS.reduce((sum,[kind])=>sum+summary[kind],0);

// Conferência diária com a planilha oficial, até o lançamento. Só mostra as diferenças; nada é corrigido aqui.
export default function SheetCheck({onHistory}:{onHistory:(order:string)=>void}){
 const [result,setResult]=useState<Result|null>(null),[loaded,setLoaded]=useState(false),[error,setError]=useState(''),[busy,setBusy]=useState(false),[kind,setKind]=useState<Kind|null>(null),[limit,setLimit]=useState(PAGE);
 async function load(run:boolean){
  setBusy(run);setError('');
  try{
   const response=await fetch('/api/sheet-check',run?{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}:undefined);
   const data=await response.json();if(!response.ok)throw Error(data.error||'Não foi possível conferir com a planilha.');
   setResult(data.result);setLimit(PAGE);
  }catch(failure){setError(failure instanceof Error?failure.message:'Não foi possível conferir com a planilha.')}
  finally{setBusy(false);setLoaded(true)}
 }
 useEffect(()=>{void load(false)},[]);
 const items=(name:Kind)=>result?.[name]||[],view=kind||KINDS.find(([name])=>items(name).length)?.[0]||'missing',rows=items(view),total=KINDS.reduce((sum,[name])=>sum+items(name).length,0);
 return <section className="sheet-check" id="conferencia-planilha"><div className="day-title"><h2>Conferência com a planilha</h2>
   <span className="muted">{result&&`Conferida em ${new Date(result.at).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'})}`}</span>
   <button type="button" disabled={busy} onClick={()=>void load(true)}><RefreshCw size={15}/> {busy?'Conferindo…':'Conferir agora'}</button></div>
  {(error||result?.error)&&<p className="warning" role="alert">{error||result?.error}</p>}
  {loaded&&!result&&!error&&<p className="muted">Ainda não houve conferência hoje. Ela roda sozinha de manhã.</p>}
  {result&&!result.error&&(total?<>
   <nav className="svc-tabs" aria-label="Tipo de diferença">{KINDS.map(([name,label])=><button key={name} type="button" aria-pressed={view===name} onClick={()=>{setKind(name);setLimit(PAGE)}}>{label} ({items(name).length})</button>)}</nav>
   {rows.length?<div className="tablewrap"><table><thead><tr><th>Data</th><th>Equipe</th><th>{view==='absences'?'Tipo':'Ordem'}</th><th>{view==='returns'?'Retorno na planilha':'Situação'}</th></tr></thead>
    <tbody>{rows.slice(0,limit).map(item=><tr key={item.order+item.date+item.team}><td>{br(item.date)}</td><td>{item.team}</td><td>{view==='absences'?item.order:<button type="button" className="order-detail-link" title="Histórico da ordem" onClick={()=>onHistory(item.order)}>{item.order}</button>}</td><td>{item.note}</td></tr>)}</tbody></table></div>:<p className="muted">Nenhuma diferença deste tipo.</p>}
   {rows.length>limit&&<button type="button" className="day-link" onClick={()=>setLimit(value=>value+PAGE)}>Mostrar mais {Math.min(PAGE,rows.length-limit)}</button>}
  </>:<p className="muted">Planilha e sistema estão iguais de hoje em diante.</p>)}
 </section>;
}
