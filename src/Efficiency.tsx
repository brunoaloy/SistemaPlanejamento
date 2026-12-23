import {useEffect,useState} from 'react';
import {AlertTriangle,CalendarCheck,CheckCircle2,Clock3,FilePlus2,X} from 'lucide-react';
import {br} from './calendarDates';

type State='open'|'back'|'outside'|'planned'|'waiting'|'done';
type Tone='open'|'outside'|'missing'|'planned'|'done';
type Entry={order:string;state:State;date:string;team:string;returns:number;reason:string;service:string;pole:string;type:string};
type Target={id:number;circuit:string;component:string;quantity:number;kind:string;team_type:string;planned_date:string;si:string;included:string[];tone:Tone;found:number;done:number;planned:number;unscheduled:number;outside:number;missing:number;mine:boolean;owners:string[];next:{date:string;team:string}|null;defects:Entry[];removed:Entry[]};
export type EfficiencyData={months:string[];month:string;targets:Target[];totals:Record<'quantity'|'done'|'planned'|'unscheduled'|'outside'|'missing',number>;reasons:{reason:string;total:number}[]};

const TONES={open:[AlertTriangle,'Sem programação'],outside:[Clock3,'Fora do mês'],missing:[FilePlus2,'Falta cadastrar'],planned:[CalendarCheck,'Programado'],done:[CheckCircle2,'Finalizado']} as const;
const STATES:Record<State,string>={open:'Sem programação',back:'Voltou, sem nova data',outside:'Programado fora do mês',planned:'Programado',waiting:'Aguardando retorno',done:'Executado'};
const monthName=(month:string)=>new Date(month+'-15T12:00:00').toLocaleDateString('pt-BR',{month:'long',year:'numeric'});
const defects=(total:number)=>`${total} ${total===1?'defeito':'defeitos'}`;
export const efficiencyAlert=(data?:EfficiencyData|null)=>data?data.targets.filter(item=>item.unscheduled&&item.mine).length:0;

function status(item:Target){
 return [item.unscheduled&&`${item.unscheduled} sem programação`,item.outside&&`${item.outside} fora do mês`,item.missing&&`${item.missing} a cadastrar`,item.planned&&`${item.planned} ${item.planned===1?'programado':'programados'}`,item.done&&`${item.done} ${item.done===1?'feito':'feitos'}`].filter(Boolean).join(' · ');
}

// Meta de eficiência do mês: circuitos que faltam pouco para terminar. Vermelho enquanto houver defeito sem data.
export default function Efficiency({initial,admin,canPlan,onProgram,onHistory,onChanged}:{onChanged:()=>void;initial:EfficiencyData;admin:boolean;canPlan:boolean;onProgram:(orders:string[])=>void;onHistory:(order:string)=>void}){
 const [data,setData]=useState(initial),[month,setMonth]=useState(''),[chosen,setChosen]=useState<number|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [pasting,setPasting]=useState(false),[text,setText]=useState(''),[year,setYear]=useState(()=>new Date().getFullYear()+(new Date().getMonth()===11?1:0));
 const [draft,setDraft]=useState<{quantity:string;order:string}>({quantity:'',order:''});
 // O Meu dia já traz o mês atual a cada minuto; outro mês é buscado aqui.
 useEffect(()=>{
  if(!month||month===initial.month){setData(initial);return}
  const controller=new AbortController();
  fetch('/api/efficiency?month='+month,{signal:controller.signal}).then(async response=>{const result=await response.json();if(!response.ok)throw Error(result.error);setData(result);setError('')}).catch(failure=>{if(!controller.signal.aborted)setError(failure instanceof Error?failure.message:'Não foi possível abrir o mês.')});
  return ()=>controller.abort();
 },[initial,month]);
 async function send(path:string,body:object){
  setBusy(true);setError('');
  try{
   const response=await fetch('/api/efficiency/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
   const result=await response.json();if(!response.ok)throw Error(result.error||'Não foi possível salvar a meta.');
   setData(result);setMonth(result.month);onChanged();return true;
  }catch(failure){setError(failure instanceof Error?failure.message:'Não foi possível salvar a meta.');return false}
  finally{setBusy(false)}
 }
 const target=data.targets.find(item=>item.id===chosen)||null,totals=data.totals,surplus=data.targets.reduce((sum,item)=>sum+Math.max(0,item.found-item.quantity),0);
 const pending=target?.defects.filter(item=>item.state==='open'||item.state==='back').map(item=>item.order)||[];
 const choose=(item:Target)=>{setChosen(item.id===chosen?null:item.id);setDraft({quantity:String(item.quantity),order:''})};
 if(!data.months.length&&!admin)return null;
 return <section className="eff" id="meta-eficiencia" aria-label="Meta de eficiência">
  <div className="day-title"><h2>Meta de eficiência</h2>
   {data.months.length>0&&<select aria-label="Mês da meta" value={data.month} onChange={event=>{setMonth(event.target.value);setChosen(null)}}>{data.months.map(value=><option key={value} value={value}>{monthName(value)}</option>)}</select>}
   {admin&&<button type="button" onClick={()=>setPasting(!pasting)} aria-expanded={pasting}>{data.months.length?'Atualizar lista':'Colar a lista do mês'}</button>}</div>
  {error&&<p className="warning" role="alert">{error}</p>}
  {pasting&&<form className="eff-paste" onSubmit={event=>{event.preventDefault();void send('import',{text,year}).then(ok=>{if(ok){setPasting(false);setText('')}})}}>
   <label>Copie a lista da planilha, com o cabeçalho, e cole aqui<textarea rows={6} value={text} onChange={event=>setText(event.target.value)} required/></label>
   <label>Ano<input type="number" min={2026} max={2100} value={year} onChange={event=>setYear(Number(event.target.value))} required/></label>
   <button type="submit" className="primary" disabled={busy||!text.trim()}>{busy?'Salvando…':'Salvar lista'}</button><button type="button" onClick={()=>setPasting(false)}>Cancelar</button>
   <small className="muted">Linhas que já existem são atualizadas. Nenhuma é apagada.</small></form>}
  {data.targets.length>0&&<>
   <p className="eff-total"><b>{defects(totals.quantity)} na meta:</b> {([['done','feito','feitos'],['planned','programado','programados'],['unscheduled','sem programação','sem programação'],['outside','fora do mês','fora do mês'],['missing','a cadastrar','a cadastrar']] as const).filter(([name])=>totals[name]||name==='done').map(([name,one,many])=><span key={name} data-tone={name}>{totals[name]} {totals[name]===1?one:many}</span>)}{surplus>0&&<small className="muted" title="A Base de Dados tem mais defeitos nestes componentes do que a lista pede. Abra o circuito para conferir.">(a base tem {surplus} a mais que a lista)</small>}</p>
   <ul className="eff-grid">{data.targets.map(item=>{const [Icon,label]=TONES[item.tone],size=Math.max(item.quantity,item.found);return <li key={item.id}><button type="button" data-tone={item.tone} aria-expanded={item.id===chosen} onClick={()=>choose(item)}>
     <span className="eff-name"><b>{item.circuit}</b><em><Icon size={14} aria-hidden="true"/>{label}</em></span>
     <span className="eff-kind">{item.quantity} {item.kind||'defeitos'} · {item.component}</span>
     <i aria-hidden="true">{(['done','planned','outside','unscheduled','missing'] as const).map(name=>item[name]>0&&<s key={name} data-tone={name} style={{width:item[name]/size*100+'%'}}/>)}</i>
     <span className="eff-state">{status(item)}</span>
     <span className="eff-next">{item.next?`Próxima: ${br(item.next.date)}, ${item.next.team.replace('RS-OSO-','')}`:item.owners.join(' e ')}</span>
    </button></li>})}</ul>
   {target&&<div className="eff-detail"><div className="day-title"><h3>{target.circuit} · componente {target.component}</h3>
     {canPlan&&pending.length>0&&<button type="button" className="primary" onClick={()=>onProgram(pending)}>Programar {pending.length}</button>}
     <button type="button" className="eff-close" aria-label="Fechar detalhes" onClick={()=>setChosen(null)}><X size={16}/></button></div>
    <p className="muted">Na lista: {target.quantity} {target.kind}{target.team_type&&`, equipe ${target.team_type}`}{target.planned_date&&`, data ${br(target.planned_date)}`}{target.si&&`, SI ${target.si}`}.</p>
    {target.missing>0&&<p className="eff-note">{target.missing===1?'Falta 1 defeito':`Faltam ${target.missing} defeitos`} na Base de Dados. {admin?'Cadastre na base com este circuito e componente, ou ligue abaixo a ordem que já existe.':'Os administradores já foram avisados para cadastrar.'}</p>}
    {target.found>target.quantity&&<p className="eff-note">A base tem {defects(target.found)} neste componente e a lista pede {target.quantity}. {admin?'Tire da meta os que não contam ou corrija a quantidade.':'Fale com um administrador se algum não contar.'}</p>}
    {target.defects.length>0&&<div className="tablewrap"><table><thead><tr><th>Ordem</th><th>Serviço</th><th>Poste</th><th>Situação</th><th>Data</th><th>Equipe</th><th>Reprogramada</th><th>Último motivo</th>{admin&&<th/>}</tr></thead>
     <tbody>{target.defects.map(item=><tr key={item.order}><td><button type="button" className="order-detail-link" title="Histórico da ordem" onClick={()=>onHistory(item.order)}>{item.order}</button></td><td>{item.service||'Sem descrição'}</td><td>{item.pole||'—'}</td><td><span className="eff-pill" data-tone={item.state}>{STATES[item.state]}</span></td><td>{item.date?br(item.date):'—'}</td><td>{item.team||'—'}</td><td>{item.returns?item.returns+(item.returns===1?' vez':' vezes'):'—'}</td><td>{item.reason||'—'}</td>
      {admin&&<td><button type="button" className="day-link" disabled={busy} onClick={()=>void send('target',target.included.includes(item.order)?{id:target.id,included:target.included.filter(order=>order!==item.order)}:{id:target.id,excluded:[...target.removed.map(entry=>entry.order),item.order]})}>Tirar da meta</button></td>}</tr>)}</tbody></table></div>}
    {admin&&target.removed.length>0&&<p className="muted">Fora da meta: {target.removed.map(item=><button key={item.order} type="button" className="day-link" disabled={busy} title="Voltar para a meta" onClick={()=>void send('target',{id:target.id,excluded:target.removed.filter(entry=>entry.order!==item.order).map(entry=>entry.order)})}>{item.order} (voltar)</button>)}</p>}
    {admin&&<form className="eff-edit" onSubmit={event=>{event.preventDefault();const orders=draft.order.split(/[\s,;]+/).filter(Boolean);void send('target',{id:target.id,quantity:Number(draft.quantity),included:[...target.included,...orders]}).then(ok=>{if(ok)setDraft(value=>({...value,order:''}))})}}>
     <label>Quantidade da meta<input type="number" min={1} max={9999} value={draft.quantity} onChange={event=>setDraft({...draft,quantity:event.target.value})} required/></label>
     <label>Ligar ordens da base<input value={draft.order} placeholder="Números das ordens" onChange={event=>setDraft({...draft,order:event.target.value})}/></label>
     <button type="submit" disabled={busy}>Salvar</button>
     <button type="button" className="danger" disabled={busy} onClick={()=>{if(window.confirm(`Tirar ${target.circuit}, componente ${target.component}, da meta de ${monthName(data.month)}?\n\nAs ordens e a programação não mudam.`))void send('target',{id:target.id,remove:true}).then(ok=>{if(ok)setChosen(null)})}}>Tirar da lista</button></form>}
   </div>}
   {data.reasons.length>0&&<p className="eff-reasons"><b>Motivos de não execução:</b> {data.reasons.slice(0,6).map(item=>`${item.reason} (${item.total})`).join(', ')}</p>}
  </>}
 </section>;
}
