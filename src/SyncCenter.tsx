import {useState} from 'react';
import {programSheetActive} from './launch';
import {RefreshCw,CheckCircle2,AlertTriangle,Database,ClipboardList,CalendarX} from 'lucide-react';

type BaseChange={execution_order:string;kind:string;differences?:Record<string,{old:string;new:string}>};
type BasePreview={preview_id:string;items:BaseChange[];counts:{new_count:number;changed_count:number;same_count:number;invalid_count:number;duplicate_count:number}};
type AncillaryChange={key:string;kind:'extras'|'unavailability';line:number;action:'insert'|'update';data:Record<string,string>;before?:Record<string,string>};
type AncillaryPreview={token:string;changes:AncillaryChange[];issues:{kind:string;line:number;message:string}[];identical:number};
type ProgramPreview={token:string;items:{kind:string;order:string;message:string}[];review:{order:string;message:string}[]};
const labels:Record<string,string>={unavailability:'Indisponibilidade',extras:'Demanda extra',start_date:'Data início',end_date:'Data fim',team_code:'Equipe',completion_date:'Conclusão',execution_order:'Ordem',locality:'Localidade',occurrence:'Ocorrência',status:'Status',si:'SI',observation:'Observação',description:'Descrição',reason_observation:'Motivo / observação',type:'Tipo'};
const label=(key:string)=>labels[key]||key.replaceAll('_',' ');
async function post<T>(path:string,body:object={}):Promise<T>{
 const response=await fetch('/api/google-sheets/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const data=await response.json();if(!response.ok)throw Error(data.error||'Falha ao sincronizar os dados.');return data;
}
export default function SyncCenter({onSynced}:{onSynced:()=>Promise<void>}){
 const [base,setBase]=useState<BasePreview|null>(null);
 const [ancillary,setAncillary]=useState<AncillaryPreview|null>(null);
 const [selectedBase,setSelectedBase]=useState<string[]>([]);
 const [selectedAncillary,setSelectedAncillary]=useState<string[]>([]);
 const [progress,setProgress]=useState('');
 const [error,setError]=useState('');
 const [results,setResults]=useState<string[]>([]);
 const [review,setReview]=useState<{order?:string;message:string;line?:number;kind?:string}[]>([]);
 const [reviewPage,setReviewPage]=useState(0);
 const [page,setPage]=useState(0);
 const [kind,setKind]=useState<'base'|'ancillary'>('base');
 const busy=!!progress;
 const baseUpdates=base?.items.filter(item=>item.kind==='update')||[];
 const others=ancillary?.changes.filter(item=>item.action==='update')||[];
 const rows=kind==='base'?baseUpdates:others;
 const pageCount=Math.max(1,Math.ceil(rows.length/25));
 async function preview(){
  setProgress('Consultando a Base de Dados e as abas de ocorrências…');setError('');setBase(null);setAncillary(null);setResults([]);setSelectedBase([]);setSelectedAncillary([]);setReview([]);setReviewPage(0);setPage(0);
  try{
   const [first,second]=await Promise.allSettled([post<BasePreview>('preview'),post<AncillaryPreview>('ancillary/preview')]);
   if(first.status==='fulfilled')setBase(first.value);else setError('Base de Dados: '+String(first.reason.message||first.reason));
   if(second.status==='fulfilled'){setAncillary(second.value);setReview(second.value.issues)}else setError(previous=>[previous,'Ocorrências: '+String(second.reason.message||second.reason)].filter(Boolean).join(' · '));
  }finally{setProgress('')}
 }
 async function synchronize(){
  if(!base&&!ancillary)return;
  if(!window.confirm('Confirmar a importação das novas linhas, das alterações selecionadas'+(programSheetActive()?' e das programações compatíveis':'')+'? Conflitos serão mantidos para revisão.'))return;
  const done:string[]=[];setError('');setResults([]);setProgress('Atualizando Base de Dados…');
  try{
   if(base&&(base.counts.new_count||selectedBase.length)){
    const result=await post<{inserted:number;updated:number}>('commit',{preview_id:base.preview_id,approved_updates:selectedBase});
    done.push('Base de Dados: '+result.inserted+' novas ordens · '+result.updated+' atualizadas.');setBase(null);
   }else if(base)done.push('Base de Dados: nenhuma alteração selecionada.');
   setResults([...done]);
   if(base&&programSheetActive()){
    setProgress('Conferindo programação e retornos…');
    const plan=await post<ProgramPreview>('program-sync/preview');
    const result=await post<{inserted:number;updated:number;review:number}>('program-sync/commit',{token:plan.token});
    done.push('Cadastro: '+result.inserted+' novos · '+result.updated+' atualizados · '+result.review+' para revisão.');
    setReview(previous=>[...previous,...plan.review]);setResults([...done]);
   }
   if(ancillary){
    setProgress('Atualizando indisponibilidades e demandas extras…');
    const result=await post<{inserted:number;updated:number;review:number}>('ancillary/commit',{token:ancillary.token,approved_updates:selectedAncillary});
    done.push('Ocorrências: '+result.inserted+' novas · '+result.updated+' atualizadas · '+result.review+' para revisão.');
    setAncillary(null);
   }
   setResults(done);setBase(null);
  }catch(reason){setError(reason instanceof Error?reason.message:'Falha na atualização.');setResults([...done]);setBase(null);setAncillary(null)}
  finally{setProgress('');await onSynced()}
 }
 return <div className="sync-center">
  <section className="panel"><div className="panelhead"><div><h2><RefreshCw size={19}/> Atualizar dados da manutenção</h2><p>Consulte as alterações das planilhas oficiais antes de sincronizar.</p></div><button className="primary" disabled={busy} onClick={()=>void preview()}><RefreshCw size={15}/> Buscar alterações</button></div>
   <div className="sync-sources">
    <div><Database size={18}/><b>Base de Dados</b><small>{base?base.counts.new_count+' novas · '+baseUpdates.length+' diferenças':'Aguardando consulta'}</small></div>
    <div><ClipboardList size={18}/><b>Cadastro de serviços</b><small>{programSheetActive()?'Sincronização após a Base de Dados, até 03/01/2027':'Programação feita só no sistema'}</small></div>
    <div><CalendarX size={18}/><b>Indisponibilidades e demandas extras</b><small>{ancillary?ancillary.changes.filter(item=>item.action==='insert').length+' novas · '+others.length+' diferenças':'Aguardando consulta'}</small></div>
   </div>
   {progress&&<p role="status" className="notice"><RefreshCw size={16}/>{progress}</p>}
   {error&&<p className="warning" role="alert"><AlertTriangle size={16}/>{error}</p>}
   {!!results.length&&<div className="sync-results" role="status">{results.map(item=><p key={item}><CheckCircle2 size={16}/>{item}</p>)}</div>}
  </section>
  {(base||ancillary)&&<section className="panel"><div className="panelhead"><div><h2>Revisar alterações existentes</h2><p>Novas linhas serão importadas. Marque os registros existentes cujas diferenças deseja aplicar.</p></div></div>
   <div className="pending-tabs"><button aria-selected={kind==='base'} onClick={()=>{setKind('base');setPage(0)}}>Base de Dados ({baseUpdates.length})</button><button aria-selected={kind==='ancillary'} onClick={()=>{setKind('ancillary');setPage(0)}}>Ocorrências ({others.length})</button></div>
   <div className="tablewrap sync-review"><table><thead><tr><th>Aplicar</th><th>Registro</th><th>Alterações</th></tr></thead><tbody>
    {kind==='base'?baseUpdates.slice(page*25,page*25+25).map(item=><tr key={item.execution_order}><td><input type="checkbox" aria-label={'Atualizar ordem '+item.execution_order} checked={selectedBase.includes(item.execution_order)} disabled={busy} onChange={event=>setSelectedBase(previous=>event.target.checked?[...previous,item.execution_order]:previous.filter(key=>key!==item.execution_order))}/></td><td>{item.execution_order}</td><td>{Object.entries(item.differences||{}).map(([field,value])=><div key={field}><b>{field}</b> {value.old||'—'} → {value.new||'—'}</div>)}</td></tr>):
     others.slice(page*25,page*25+25).map(item=><tr key={item.key}><td><input type="checkbox" aria-label={'Atualizar linha '+item.line} checked={selectedAncillary.includes(item.key)} disabled={busy} onChange={event=>setSelectedAncillary(previous=>event.target.checked?[...previous,item.key]:previous.filter(key=>key!==item.key))}/></td><td>{label(item.kind)} · linha {item.line}</td><td>{Object.entries(item.data).map(([field,value])=><div key={field}><b>{label(field)}</b> {item.before?.[field]||'—'} → {value||'—'}</div>)}</td></tr>)}
    {!rows.length&&<tr><td colSpan={3}>Nenhuma diferença para aprovação.</td></tr>}
   </tbody></table></div>
   <div className="pending-pagination"><span>{kind==='base'?selectedBase.length:selectedAncillary.length} selecionadas</span><button disabled={busy||!rows.length} onClick={()=>kind==='base'?setSelectedBase(baseUpdates.map(item=>item.execution_order)):setSelectedAncillary(others.map(item=>item.key))}>Selecionar todas</button><button disabled={page<=0} onClick={()=>setPage(x=>x-1)}>Anterior</button><b>{page+1} de {pageCount}</b><button disabled={page>=pageCount-1} onClick={()=>setPage(x=>x+1)}>Próxima</button></div>
   <div className="confirmrow"><button className="primary" disabled={busy} onClick={()=>void synchronize()}><RefreshCw size={16}/> Confirmar e sincronizar</button></div>
  </section>}
  {review.length>0&&<section className="panel"><h2>Pendências de revisão ({review.length})</h2><div className="tablewrap sync-review"><table><thead><tr><th>Ordem / linha</th><th>Motivo</th></tr></thead><tbody>{review.slice(reviewPage*25,reviewPage*25+25).map((item,index)=><tr key={index}><td>{item.order||(item.kind?label(item.kind)+' · ':'')+(item.line||'—')}</td><td>{item.message}</td></tr>)}</tbody></table></div><div className="pending-pagination"><span>{review.length} pendências</span><button disabled={reviewPage===0} onClick={()=>setReviewPage(x=>x-1)}>Anterior</button><b>{reviewPage+1} de {Math.ceil(review.length/25)}</b><button disabled={(reviewPage+1)*25>=review.length} onClick={()=>setReviewPage(x=>x+1)}>Próxima</button></div></section>}
 </div>;
}
