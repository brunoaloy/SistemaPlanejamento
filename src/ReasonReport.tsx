import {useEffect,useState,type ReactNode} from 'react';
import { useKept } from './shared/keep';
import ReasonOrders,{type ReasonPick} from './reports/ReasonOrders';

type Report={packages:string[];start:string;end:string;lost:number;scheduled:number;executed:number;teams:{team:string;scheduled:number;executed:number;lost:number}[];
 reasons:{key:string;reason:string;total:number;teams:Record<string,number>}[];previous:{lost:number;scheduled:number;reasons:Record<string,number>}};
const number=new Intl.NumberFormat('pt-BR'),share=(part:number,total:number)=>total?Math.round(part/total*100)+'%':'—';
const currentMonth=()=>{const now=new Date();return now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0')};

// Por que os serviços não saíram: motivos do mês por equipe, comparados com o mês anterior.
export default function ReasonReport({revision,onOpenOrder,packs,filter,onPackages}:{revision:number;onOpenOrder:(id:number)=>void;packs:string[];filter:ReactNode;onPackages:(names:string[])=>void}){
 const [pick,setPick]=useState<ReasonPick|null>(null);
 const [month,setMonth]=useKept('motivos.mes',currentMonth),[result,setResult]=useState<{id:string;data:Report}|null>(null),[error,setError]=useState('');
 const id=new URLSearchParams([['month',month],...packs.map(pack=>['pack',pack])]).toString();
 useEffect(()=>{
  const controller=new AbortController();setError('');
  fetch('/api/reports/reasons?'+id,{signal:controller.signal}).then(async response=>{const data=await response.json();if(!response.ok)throw Error(data.error||'Falha ao consultar os motivos.');onPackages(data.packages??[]);setResult({id,data})})
   .catch(failure=>{if(!controller.signal.aborted)setError(failure instanceof Error?failure.message:'Falha ao consultar os motivos.')});
  return ()=>controller.abort();
 },[id,revision,onPackages]);
 const data=result?.id===id?result.data:null,teams=data?.teams.filter(team=>team.lost)||[];
 return <><section className="panel weekly-report reason-report"><div className="panelhead"><h2>Motivos de não execução</h2></div>
  <div className="weekly-report-toolbar"><label>Mês<input type="month" value={month} onChange={event=>{if(event.target.value)setMonth(event.target.value)}}/></label>{filter}</div>
  {error&&<div className="notice" role="alert">{error}</div>}
  {!data&&!error&&<p role="status">Consultando o mês…</p>}
  {data&&(data.lost?<>
   <div className="weekly-report-metrics"><div><span>Não executadas ou a reprogramar</span><strong>{number.format(data.lost)}</strong></div><div><span>Do total programado</span><strong>{share(data.lost,data.scheduled)}</strong></div>
    <div><span>Mês anterior</span><strong>{share(data.previous.lost,data.previous.scheduled)}</strong></div><div><span>Principal motivo</span><strong>{data.reasons[0].reason}</strong></div></div>
   <div className="tablewrap" tabIndex={0}><table aria-label="Motivos por equipe"><thead><tr><th scope="col">Motivo</th><th scope="col">Total</th><th scope="col">% das perdas</th><th scope="col">Mês anterior</th>{teams.map(team=><th key={team.team} scope="col" title={team.team}>{team.team.replace('RS-OSO-','')||'Sem equipe'}</th>)}</tr></thead>
    <tbody>{data.reasons.map(item=><tr key={item.key}><th scope="row"><button type="button" className="reason-link" title={'Ver as ordens: '+item.reason} onClick={()=>setPick({title:item.reason,reasons:[item.reason],start:data.start,end:data.end,monthly:true,packs})}>{item.reason}</button></th><td><b>{number.format(item.total)}</b></td><td>{share(item.total,data.lost)}</td><td>{number.format(data.previous.reasons[item.key]||0)}</td>{teams.map(team=><td key={team.team} data-empty={!item.teams[team.team]||undefined}>{item.teams[team.team]||'–'}</td>)}</tr>)}</tbody>
    <tfoot><tr><th scope="row">Ordens perdidas / programadas</th><td>{number.format(data.lost)}</td><td>{share(data.lost,data.scheduled)}</td><td>{number.format(data.previous.lost)}</td>{teams.map(team=><td key={team.team}>{share(team.lost,team.scheduled)}</td>)}</tr></tfoot></table></div>
   <p>Uma ordem com dois motivos conta nos dois, por isso a soma pode passar de 100%. Se a mesma ordem foi programada duas vezes no mês, ela conta duas vezes.</p>
  </>:<p>Nenhum serviço não executado ou a reprogramar neste mês.</p>)}
 </section>
  {pick&&<ReasonOrders pick={pick} onClose={()=>setPick(null)} onOpenOrder={id=>{setPick(null);onOpenOrder(id)}}/>}
 </>;
}
