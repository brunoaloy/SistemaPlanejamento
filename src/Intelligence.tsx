import {useEffect,useState} from 'react';
import {Activity,BrainCircuit,ChartNoAxesCombined,RefreshCw,CalendarDays,ListChecks} from 'lucide-react';
import {todayISO,br} from './calendarDates';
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
export function OperationalIntelligence(){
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
   <section className="panel"><h2>Motivos de não execução</h2>{report.current.reasons.length?<div className="intelligence-reasons">{report.current.reasons.slice(0,12).map(reason=><div key={reason.label}><span>{reason.label}</span><strong>{reason.count}</strong></div>)}</div>:<p>Nenhum motivo registrado no período.</p>}</section>
  </>}
 </div>;
}

type Suggestion={id:number;revision:number;order:string;description:string;al:string;service_type:string;priority?:string;cents?:number|null};
type Group={team:string;load:number;capacity:number;unavailable:boolean;items:Suggestion[];current_cents?:number;suggested_cents?:number;target_cents?:number|null};
type Preview={date:string;limit:number;groups:Group[];candidates:number;skipped:number;incompatible:number;no_room:number};
export function SmartPlanning({teams,onChanged}:{teams:string[];onChanged:()=>void}){
 const [date,setDate]=useState(todayISO);
 const [limit,setLimit]=useState(10);
 const [selectedTeams,setSelectedTeams]=useState<string[]>([]);
 const [preview,setPreview]=useState<Preview|null>(null);
 const [selected,setSelected]=useState<number[]>([]);
 const [loading,setLoading]=useState(false);
 const [saving,setSaving]=useState<string|null>(null);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 function reset(){setPreview(null);setSelected([]);setNotice('');setError('')}
 async function generate(){
  reset();setLoading(true);
  try{
   const query=new URLSearchParams({date,limit:String(limit)});
   selectedTeams.forEach(team=>query.append('team',team));
   const result=await request<Preview>('/api/planning/suggestions?'+query);
   setPreview(result);
  }catch(error){setError(message(error))}
  finally{setLoading(false)}
 }
 async function apply(group:Group){
  if(!preview)return;
  const items=group.items.filter(item=>selected.includes(item.id)).map(({id,revision})=>({id,revision}));
  if(!items.length||!window.confirm('Programar '+items.length+' ordem(ns) para '+group.team+' em '+br(preview.date)+'?'))return;
  setSaving(group.team);setError('');
  try{
   const result=await request<{scheduled:number}>('/api/program-services/schedule-pending',{items,team_code:group.team,scheduled_date:preview.date,capacity_limit:preview.limit});
   setNotice(result.scheduled+' ordem(ns) programada(s) para '+group.team+'. Gere uma nova sugestão para revisar a capacidade.');
   setPreview(null);setSelected([]);onChanged();
  }catch(error){setError(message(error))}
  finally{setSaving(null)}
 }
 return <div className="intelligence-page"><section className="panel">
  <div className="panelhead"><div><h2><CalendarDays size={19}/> Sugestão de distribuição</h2><p>A sugestão respeita o tipo de cada ordem (EQUIPE PEP): TT só para equipes T, LV e PV só para equipes V e P, LM só para equipes O. A distribuição considera prioridade, proximidade das coordenadas, carga, meta financeira e disponibilidade. Revise a sugestão antes de programar.</p></div></div>
  <div className="intelligence-controls"><label>Data<input type="date" min={todayISO()} value={date} disabled={loading||!!saving} onChange={event=>{setDate(event.target.value);reset()}}/></label><label>Limite de serviços por equipe<input type="number" min={1} max={100} value={limit} disabled={loading||!!saving} onChange={event=>{setLimit(Number(event.target.value));reset()}}/></label><button className="primary" disabled={loading||!!saving||!selectedTeams.length||!date||limit<1||limit>100} onClick={()=>void generate()}>{loading?'Calculando…':'Gerar sugestão'}</button></div>
  <fieldset className="intelligence-team-select"><legend>Equipes aptas e autorizadas</legend>{teams.map(team=><label key={team}><input type="checkbox" disabled={loading||!!saving} checked={selectedTeams.includes(team)} onChange={event=>{setSelectedTeams(previous=>event.target.checked?[...previous,team]:previous.filter(code=>code!==team));reset()}}/>{team}</label>)}</fieldset>
  {!teams.length&&<p className="warning">Nenhuma equipe primária está vinculada ao seu perfil.</p>}
  {error&&<p role="alert" className="warning">{error}</p>}{notice&&<p role="status" className="notice">{notice}</p>}
 </section>
 {preview&&<section className="panel"><div className="panelhead"><div><h2>Prévia para {br(preview.date)}</h2><p>{preview.candidates} registros da fila avaliados · {preview.skipped} registros sem condição de lançamento · {preview.no_room} sem vaga no limite diário · {preview.incompatible} sem equipe compatível entre as selecionadas (TT só para equipes T; LV e PV só para V e P; PO só para P; LM só para O; tipos não identificados exigem revisão). Selecione as ordens que deseja confirmar.</p></div></div>
  <div className="intelligence-groups">{preview.groups.map(group=><article className="intelligence-group" key={group.team}><div className="intelligence-group-heading"><div><h3>{group.team}</h3><small>{group.unavailable?'Indisponível no dia':group.load+' serviços/demandas já programados · '+group.capacity+' vagas de referência'}</small>{group.current_cents!==undefined&&<small>Programado {money(group.current_cents)} · Sugestão {money(group.suggested_cents||0)}{group.target_cents?(' · Meta '+money(group.target_cents)):''}</small>}</div>
   <button className="primary" disabled={!!saving||!group.items.some(item=>selected.includes(item.id))} onClick={()=>void apply(group)}>{saving===group.team?'Programando…':'Confirmar selecionadas'}</button></div>
   {group.items.length?<><label className="intelligence-select-all"><input type="checkbox" checked={group.items.every(item=>selected.includes(item.id))} disabled={!!saving} onChange={event=>setSelected(previous=>event.target.checked?[...new Set([...previous,...group.items.map(item=>item.id)])]:previous.filter(id=>!group.items.some(item=>item.id===id)))}/> Selecionar todas desta equipe</label>
    {group.items.map(item=><label className="intelligence-order" key={item.id}><input type="checkbox" checked={selected.includes(item.id)} disabled={!!saving} onChange={event=>setSelected(previous=>event.target.checked?[...previous,item.id]:previous.filter(id=>id!==item.id))}/><span><b>{item.order}</b>{item.service_type&&<em className="service-type">{item.service_type}</em>}{item.priority&&<em className="service-type">{item.priority}</em>}{item.cents!=null&&<small>{money(item.cents)}</small>}<small>{item.description||'Descrição indisponível'}{item.al?' · '+item.al:''}</small></span></label>)}</>:<p>Nenhuma sugestão para esta equipe.</p>}
  </article>)}</div>
 </section>}
 </div>;
}

type AgentData={snapshot:{checked_at:string;status:string;summary:{contagens?:Record<string,number>;revisoes?:{indicador:string;ocorrencias:number;sugestao:string}[]}}|null;analysis:{checked_at:string;status:string;model:string;analysis:string}|null;pending:boolean;model:string;unavailable?:boolean};
const stamp=(value:string)=>new Date(value).toLocaleString('pt-BR');
const agentLabels:Record<string,string>={usuarios_com_sessao_ativa_15min:'Usuários ativos (15 min)',programacoes_cadastradas_hoje:'Programações hoje',retornos_registrados_hoje:'Retornos hoje',programacoes_sem_ordem_na_base:'Ordens sem correspondência',programacoes_com_equipe_desconhecida:'Equipes desconhecidas',grupos_de_programacoes_repetidas:'Duplicidades potenciais',programacoes_passadas_sem_retorno:'Programações sem retorno',siga_concluidas_sem_foto:'SIGA concluído sem foto',siga_ordens_com_varias_atividades:'SIGA com várias atividades',siga_fotos_sem_arquivo:'Fotos sem arquivo',siga_concluidas_sem_retorno:'SIGA concluído sem retorno',programacoes_sem_tipo_compativel:'Fila sem tipo identificado',fila_sem_equipe_ou_data:'Serviços a programar',desligamentos_sem_si:'Desligamentos sem SI',demandas_extras_pendentes_vencidas:'Demandas extras atrasadas'};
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

