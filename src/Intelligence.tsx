import {useEffect,useState} from 'react';
import {Activity,BrainCircuit,ChartNoAxesCombined,RefreshCw,ListChecks} from 'lucide-react';
import {br} from './calendarDates';
import ReasonOrders,{type ReasonPick} from './reports/ReasonOrders';
import './intelligence.css';

type Metrics = {scheduled:number;executed:number;not_executed:number;reschedule:number;no_return:number;overdue:number;ups:number;executed_ups:number;price_cents:number;executed_price_cents:number;executed_without_total:number;without_total:number;extra:number;extra_executed:number;extra_pending:number;shutdown:number;shutdown_executed:number};
type TeamMetrics=Metrics&{team:string;reference_target_cents:number|null};
type Report={start:string;end:string;reference_days:number;current:{totals:Metrics;days:(Metrics&{date:string})[];teams:TeamMetrics[];reasons:{label:string;count:number}[]};previous:{start:string;end:string;totals:Metrics}};
const number=new Intl.NumberFormat('pt-BR',{maximumFractionDigits:2});
const currency=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const money=(cents:number)=>currency.format(cents/100);
const percent=(numerator:number,denominator:number)=>denominator?number.format(numerator/denominator*100)+'%':'—';
const message=(error:unknown)=>error instanceof Error?error.message:'Não foi possível concluir a operação.';
async function request<T>(path:string,body?:object,signal?:AbortSignal):Promise<T>{
 const response=await fetch(path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal}:{signal});
 const data=await response.json();
 if(!response.ok)throw Error(data.error||'Falha ao consultar o sistema.');
 return data;
}
function dateKey(date:Date){return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-')}
function period(kind:'today'|'week'|'month'){
 const date=new Date(),start=new Date(date),end=new Date(date);
 if(kind==='week'){start.setDate(date.getDate()-(date.getDay()+6)%7);end.setDate(start.getDate()+6)}
 if(kind==='month'){start.setDate(1);end.setMonth(date.getMonth()+1,0)}
 return {start:dateKey(start),end:dateKey(end)};
}
export function OperationalIntelligence({onOpenOrder}:{onOpenOrder:(id:number)=>void}){
 const [pick,setPick]=useState<ReasonPick|null>(null);
 const [range,setRange]=useState(()=>period('week'));
 const [report,setReport]=useState<Report|null>(null);
 const [error,setError]=useState('');
 const [loading,setLoading]=useState(false);
 async function load(selected=range){
  setLoading(true);setError('');
  try{setReport(await request<Report>('/api/intelligence?'+new URLSearchParams(selected)))}
  catch(error){setError(message(error))}
  finally{setLoading(false)}
 }
 useEffect(()=>{void load()},[]);
 const totals=report?.current.totals;
 const previous=report?.previous.totals;
 const teams=report?.current.teams||[];
 const max=Math.max(1,...(report?.current.days.map(day=>day.scheduled)||[]));
 return <div className="intelligence-page">
  <section className="panel intelligence-filters">
   <div className="panelhead"><div><h2><ChartNoAxesCombined size={19}/> Produtividade e metas</h2><p>Compare o período selecionado com o período imediatamente anterior.</p></div></div>
   <div className="intelligence-controls">{(['today','week','month'] as const).map(kind=><button key={kind} type="button" disabled={loading} onClick={()=>{const selected=period(kind);setRange(selected);void load(selected)}}>{kind==='today'?'Hoje':kind==='week'?'Semana atual':'Mês atual'}</button>)}
    <label>Início<input type="date" value={range.start} onChange={event=>setRange(previous=>({...previous,start:event.target.value}))}/></label>
    <label>Fim<input type="date" value={range.end} onChange={event=>setRange(previous=>({...previous,end:event.target.value}))}/></label>
    <button className="primary" disabled={loading||!range.start||!range.end||range.end<range.start} onClick={()=>void load()}><RefreshCw size={15}/> Consultar</button>
   </div>
   {loading&&<p role="status">Calculando indicadores…</p>}{error&&<p role="alert" className="warning">{error}</p>}
  </section>
  {report&&totals&&previous&&<>
   <section className="intelligence-metrics">
    {[
     ['Ordens programadas',number.format(totals.scheduled),number.format(previous.scheduled)+' no período anterior'],
     ['Ordens executadas',number.format(totals.executed),number.format(previous.executed)+' no período anterior'],
     ['Taxa de execução',percent(totals.executed,totals.scheduled),percent(previous.executed,previous.scheduled)+' no período anterior'],
     ['UPS executadas',number.format(totals.executed_ups),number.format(totals.ups)+' UPS programadas'],
     ['Valor produzido',money(totals.executed_price_cents),money(previous.executed_price_cents)+' anteriores'],
     ['Reprogramadas',number.format(totals.reschedule),number.format(totals.overdue)+' atrasadas sem retorno'],
     ['Demandas extras',number.format(totals.extra),number.format(totals.extra_executed)+' executadas · '+number.format(totals.extra_pending)+' pendentes'],
     ['Desligamentos',number.format(totals.shutdown),number.format(totals.shutdown_executed)+' executados'],
     ['Sem valor total',number.format(totals.without_total),number.format(totals.executed_without_total)+' executadas sem total'],
    ].map(([label,value,detail])=><article className="panel intelligence-metric" key={label}><small>{label}</small><strong>{value}</strong><span>{detail}</span></article>)}
   </section>
   <section className="panel"><div className="panelhead"><div><h2>Programação e execução por dia</h2><p>{br(report.start)} a {br(report.end)}</p></div></div>
    <div className="intelligence-chart" role="region" aria-label="Programações e execuções por data" tabIndex={0}>{report.current.days.map(day=><div className="intelligence-day" key={day.date} title={br(day.date)+' · '+day.scheduled+' programados · '+day.executed+' executados'}>
      <b>{day.executed}/{day.scheduled}</b><div className="intelligence-bars"><i style={{height:day.scheduled/max*100+'%'}}/><i style={{height:day.executed/max*100+'%'}}/></div><small>{br(day.date).slice(0,5)}</small>
    </div>)}</div>
    <div className="intelligence-legend"><span><i/> Programado</span><span><i/> Executado</span></div>
   </section>
   <section className="panel"><div className="panelhead"><div><h2>Desempenho por equipe</h2><p>Meta de referência para {report.reference_days} dias (22 dias no mês completo). Valores de serviços sem preço ou metragem ficam fora da soma.</p></div></div>
    <div className="tablewrap"><table><thead><tr><th>Equipe</th><th>Programadas</th><th>Executadas</th><th>Taxa</th><th>UPS prog.</th><th>UPS exec.</th><th>Deslig. prog. / exec.</th><th>Valor programado</th><th>Valor produzido</th><th>Meta</th><th>Resultado da meta</th></tr></thead>
     <tbody>{teams.map(team=><tr key={team.team}><td><b>{team.team||'Sem equipe'}</b></td><td>{team.scheduled}</td><td>{team.executed}</td><td>{percent(team.executed,team.scheduled)}</td><td>{number.format(team.ups)}</td><td>{number.format(team.executed_ups)}</td><td>{team.shutdown} / {team.shutdown_executed}</td><td>{money(team.price_cents)}</td><td>{money(team.executed_price_cents)}{team.executed_without_total?'*':''}</td><td>{team.reference_target_cents==null?'—':money(team.reference_target_cents)}</td><td>{team.reference_target_cents?percent(team.executed_price_cents,team.reference_target_cents):'—'}</td></tr>)}</tbody>
    </table></div>
   </section>
   <section className="panel"><h2>Motivos de não execução</h2>{report.current.reasons.length?<div className="intelligence-reasons">{report.current.reasons.slice(0,12).map(reason=><div key={reason.label}><button type="button" className="reason-link" title={'Ver as ordens: '+reason.label} onClick={()=>setPick({title:reason.label,reasons:[reason.label],start:report.start,end:report.end})}>{reason.label}</button><strong>{reason.count}</strong></div>)}</div>:<p>Nenhum motivo registrado no período.</p>}</section>
  </>}
  {pick&&<ReasonOrders pick={pick} onClose={()=>setPick(null)} onOpenOrder={id=>{setPick(null);onOpenOrder(id)}}/>}
 </div>;
}

type AgentData={snapshot:{checked_at:string;status:string;summary:{contagens?:Record<string,number>;revisoes?:{indicador:string;ocorrencias:number;sugestao:string}[]}}|null;analysis:{checked_at:string;status:string;model:string;analysis:string}|null;pending:boolean;model:string;unavailable?:boolean};
const stamp=(value:string)=>new Date(value).toLocaleString('pt-BR');
const agentLabels:Record<string,string>={usuarios_com_sessao_ativa_15min:'Usuários ativos (15 min)',programacoes_cadastradas_hoje:'Programações hoje',retornos_registrados_hoje:'Retornos hoje',programacoes_sem_ordem_na_base:'Ordens sem correspondência',programacoes_com_equipe_desconhecida:'Equipes desconhecidas',grupos_de_programacoes_repetidas:'Duplicidades potenciais',programacoes_passadas_sem_retorno:'Programações sem retorno',programacoes_sem_tipo_compativel:'Fila sem tipo identificado',fila_sem_equipe_ou_data:'Serviços a programar',desligamentos_sem_si:'Desligamentos sem SI',demandas_extras_pendentes_vencidas:'Demandas extras atrasadas'};
export function AgentPanel(){
 const [data,setData]=useState<AgentData|null>(null);
 const [error,setError]=useState('');
 const [busy,setBusy]=useState(false);
 async function analyze(){
  setBusy(true);setError('');
  try{await request('/api/admin/agent/run',{});setData(previous=>previous?{...previous,pending:true}:previous)}
  catch(error){setError(message(error))}
  finally{setBusy(false)}
 }
 useEffect(()=>{
  const controller=new AbortController();
  async function load(){try{const result=await request<AgentData>('/api/admin/agent',undefined,controller.signal);if(!controller.signal.aborted)setData(result)}catch(error){if(!controller.signal.aborted)setError(message(error))}}
  void load();const interval=window.setInterval(load,15000);
  return ()=>{controller.abort();window.clearInterval(interval)};
 },[]);
 const analyzing=data?.pending||data?.analysis?.status==='processando';
 return <div className="intelligence-page">
  <section className="panel"><div className="panelhead"><div><h2><BrainCircuit size={20}/> Agente moderador local</h2><p>Monitoramento de dados a cada hora e análise de indicadores pelo modelo local {data?.model||'qwen2.5:1.5b'}. As sugestões são revisadas pela equipe.</p></div><button className="primary" disabled={busy||!!analyzing} onClick={()=>void analyze()}><Activity size={16}/> {analyzing?'Análise em andamento':'Solicitar nova análise'}</button></div>
   {error&&<p role="alert" className="warning">{error}</p>}{data?.unavailable&&<p role="alert">Monitor indisponível.</p>}
   {data?.snapshot?<div className="intelligence-controls"><span>Última coleta: <b>{stamp(data.snapshot.checked_at)}</b></span><span>Estado: <b>{data.snapshot.status}</b></span></div>:<p>Aguardando primeira coleta do monitor.</p>}
   {data?.snapshot?.summary.contagens&&<div className="intelligence-metrics">{Object.entries(data.snapshot.summary.contagens).map(([key,value])=><article className="panel intelligence-metric" key={key}><small>{agentLabels[key]||key}</small><strong>{number.format(value)}</strong></article>)}</div>}
  </section>
  <section className="panel"><h2><ListChecks size={18}/> Ocorrências detectadas</h2>{data?.snapshot?.summary.revisoes?.length?<div className="agent-findings">{data.snapshot.summary.revisoes.map(item=><div key={item.indicador}><b>{agentLabels[item.indicador]||item.indicador} · {item.ocorrencias}</b><p>{item.sugestao}</p></div>)}</div>:<p>{data?.snapshot?.status==='ok'?'Nenhuma ocorrência encontrada nos controles atuais.':'Aguardando análise de regras.'}</p>}</section>
  <section className="panel"><h2><BrainCircuit size={18}/> Análise do Ollama</h2>{data?.analysis?<><p className="muted">{stamp(data.analysis.checked_at)} · {data.analysis.model} · {data.analysis.status}</p><div className="agent-answer">{data.analysis.analysis||'Gerando sugestões…'}</div></>:<p>Aguardando a primeira resposta do modelo.</p>}</section>
 </div>
}

