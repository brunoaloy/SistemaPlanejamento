import LaunchReview from './LaunchReview';
import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import './operations.css';

type Event = {checked_at:string; state?:string; status?:string};
type Dashboard = {
  daily?:{date:string;login:boolean;base:string|null;
    recurring:{module:string;kind:string;total:number}[];
    backup:{second_verified?:string;verified?:string;same_drive?:boolean;warning:string;running?:boolean;phase?:string}};
  metrics:Record<string,number>;
  pending:{id:number;execution_order:string;team_code:string;scheduled_date:string}[];
  audit:{account:string;actor:string;changed_at:string;before_json:string;after_json:string}[];
  backup:{name:string;modified:string;bytes:number}|null;
  monitor:{agent?:Event&{analysis:string};snapshot:Event|null;events:Event[];recovery:Event[];unavailable?:boolean};
  database_bytes:number;
  runtime?:{requests:number;errors:number;uptime_seconds:number;cpu_percent:number;p95_ms:number|null;features?:Record<string,{count:number;p95:number}>;working_set_bytes:number|null};
  security?:{sessions:{id:number;display_name:string;username:string;sessions:number;last_seen:string}[];events:{event:string;ip:string;created_at:string;username:string|null}[]};
};

const labels = {
  overdue:'Programações passadas sem retorno',
  unassigned:'Serviços a programar',
  unknown_team:'Equipes desconhecidas',
  missing_order:'Ordens ausentes da base',
  duplicates:'Grupos de possíveis duplicidades',
  unassigned_accounts:'Contas sem equipes vinculadas',
  feedback:'Relatos pendentes',
};
const fmtDate=(value:string)=>new Date(value).toLocaleString('pt-BR');

// Aviso para todas as telas abertas antes de uma manutenção. Não reinicia nada, só avisa.
function RestartNotice(){
  const [minutes,setMinutes]=useState(2);
  const [message,setMessage]=useState('');
  const [sending,setSending]=useState(false);
  async function send(value:number){
    setSending(true);
    try{
      const response=await fetch('/api/admin/restart-notice',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({minutes:value})});
      const result=await response.json();if(!response.ok)throw Error(result.error||'Falha ao enviar o aviso.');
      setMessage(value?'Aviso enviado. Aparece para todos em até 15 segundos.':'Aviso cancelado.');
    }catch(error){setMessage(error instanceof Error?error.message:'Falha ao enviar o aviso.')}
    finally{setSending(false)}
  }
  return <section className="panel restart-notice"><h2>Avisar sobre manutenção</h2>
    <p>Mostra uma contagem no topo da tela de todos, pedindo para salvar. Não reinicia o servidor.</p>
    <div className="appearance-control"><label>Reinício em <select value={minutes} onChange={event=>setMinutes(Number(event.target.value))}>{[1,2,5,10,15,30].map(value=><option key={value} value={value}>{value} min</option>)}</select></label>
      <button type="button" className="primary" disabled={sending} onClick={()=>void send(minutes)}>Avisar todos</button>
      <button type="button" disabled={sending} onClick={()=>void send(0)}>Cancelar aviso</button></div>
    {message&&<p role="status">{message}</p>}
  </section>;
}

function DailyHealth({data}:{data:Dashboard}){
 const day=data.daily;
 if(!day)return null;
 const copy=day.backup;
 const agent=data.monitor.agent;
 const phases:Record<string,string>={segunda_copia:'segunda cópia',banco:'banco de dados',destino:'destino da cópia',exportacao:'exportação e restauração',retencao:'retenção'};
 const items=[
  ['Autenticação',day.login?'Disponível':'Verificar login'],
  ['Contas conectadas',String(data.security?.sessions.length??'—')],
  ['Segunda cópia validada',copy.second_verified?fmtDate(copy.second_verified):'Sem confirmação'],
  ['Restauração do ZIP verificada',copy.verified?fmtDate(copy.verified):'Sem confirmação'],
  ['Última importação da base',day.base?fmtDate(day.base):'Sem registro'],
  ['Relatos em aberto',String(data.metrics.feedback)]
 ];
 return <section className="panel daily-health">
  <div className="panelhead"><div><h2>Saúde da operação</h2><p>{day.date.split('-').reverse().join('/')} · Indicadores do servidor e das integrações</p></div>
   <button type="button" onClick={()=>window.print()}>Imprimir resumo</button></div>
  {copy.warning&&<p role="alert" className="health-warning">{copy.warning} {copy.phase&&phases[copy.phase]&&'Etapa de '+phases[copy.phase]+'.'}</p>}
  {copy.same_drive&&!copy.second_verified&&<p className="health-warning">Banco e ZIP estão na mesma unidade. Configure uma pasta em outro dispositivo para proteger as cópias.</p>}
  {copy.running&&<p>Backup em andamento.</p>}
  <div className="operations-grid">{items.map(([name,value])=><article key={name} className="operations-metric"><span>{name}</span><strong>{value}</strong></article>)}</div>
  <h3>Relatos por área nos últimos 7 dias</h3>
  {day.recurring.length?<ul>{day.recurring.map(r=><li key={r.module+r.kind}>{r.module} · {r.total} {r.kind==='problem'?'problemas':'sugestões'}</li>)}</ul>:<p>Nenhuma área com dois ou mais relatos do mesmo tipo.</p>}
  <h3>Recomendações do agente local</h3>
  {agent?<><small>{fmtDate(agent.checked_at)}</small><p style={{whiteSpace:'pre-line'}}>{agent.status==='ok'?agent.analysis:'Análise indisponível ou em processamento.'}</p></>:<p>Aguardando a primeira análise.</p>}
  <p>Retornos atrasados: {data.metrics.overdue} · A programar: {data.metrics.unassigned} · Erros do servidor: {data.runtime?.errors??'—'} · P95: {data.runtime?.p95_ms??'—'} ms</p>
 </section>
}

export default function OperationsCenter({onOpenOrder}:{onOpenOrder:(id:number)=>void}){
  const [data,setData]=useState<Dashboard|null>(null);
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(true);
  const [ending,setEnding]=useState<number|null>(null);
  async function load(){
    setLoading(true);setError('');
    try{
      const response=await fetch('/api/admin/operations');
      const result=await response.json();
      if(!response.ok)throw Error(result.error||'Falha ao consultar a central.');
      setData(result);
    }catch(error){setError(error instanceof Error?error.message:'Falha ao consultar a central.')}
    finally{setLoading(false)}
  }
  useEffect(()=>{void load()},[]);
  async function endSessions(id:number,name:string){
    if(!window.confirm('Encerrar as sessões de '+name+'? O usuário precisará entrar novamente.'))return;
    setEnding(id);setError('');
    try{
      const response=await fetch('/api/admin/security/revoke',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({user_id:id})});
      const result=await response.json();if(!response.ok)throw Error(result.error||'Falha ao encerrar sessões.');
      await load();
    }catch(reason){setError(reason instanceof Error?reason.message:'Falha ao encerrar sessões.')}
    finally{setEnding(null)}
  }
  return <div className="operations-center">
    <RestartNotice/>
    <LaunchReview onOpenOrder={onOpenOrder} onChange={load}/>
    {data&&<DailyHealth data={data}/>}
    <section className="panel">
      <div className="panelhead"><div><h2>Pendências operacionais</h2><p>Indicadores atualizados na consulta.</p></div>
        <button onClick={()=>void load()} disabled={loading}><RefreshCw size={15}/> Atualizar</button></div>
      {error&&<p role="alert">{error}</p>}
      {loading&&<p role="status">Consultando indicadores…</p>}
      {data&&<div className="operations-grid">{Object.entries(labels).map(([key,label])=>
        <article key={key} className="operations-metric" data-pending={data.metrics[key]>0}>
          <span>{label}</span><strong>{data.metrics[key]?.toLocaleString('pt-BR')??'—'}</strong>
        </article>)}</div>}
    </section>
    {data&&<>
      <section className="panel"><h2>Programações sem retorno</h2>
        <p>Até 50 registros recentes. Abra a ordem para conferir os detalhes.</p>
        <div className="tablewrap"><table><thead><tr><th>Ordem</th><th>Equipe</th><th>Data</th></tr></thead>
          <tbody>{data.pending.map(item=><tr key={item.id}><td><button type="button" onClick={()=>onOpenOrder(item.id)}>{item.execution_order}</button></td><td>{item.team_code||'—'}</td><td>{item.scheduled_date.split('-').reverse().join('/')}</td></tr>)}</tbody></table></div>
        {!data.pending.length&&<p>Nenhuma pendência encontrada.</p>}
      </section>
      <section className="panel"><h2>Saúde do servidor</h2>
        <div className="operations-grid">
          <article className="operations-metric"><span>Banco de dados</span><strong>{(data.database_bytes/1048576).toFixed(1)} MB</strong></article>
          <article className="operations-metric"><span>Último backup</span><strong>{data.backup?fmtDate(data.backup.modified):'Sem backup'}</strong></article>
          <article className="operations-metric"><span>Última análise do monitor</span><strong>{data.monitor.snapshot?fmtDate(data.monitor.snapshot.checked_at):'Sem registro'}</strong></article>
        </div>
        {data.runtime&&<div className="operations-grid">
          <article className="operations-metric"><span>Memória do processo</span><strong>{data.runtime.working_set_bytes==null?'—':(data.runtime.working_set_bytes/1048576).toFixed(1)+' MB'}</strong></article>
          <article className="operations-metric"><span>CPU do processo (intervalo)</span><strong>{data.runtime.cpu_percent.toFixed(1)}%</strong></article>
          <article className="operations-metric"><span>Latência P95 (até 500 respostas)</span><strong>{data.runtime.p95_ms==null?'—':data.runtime.p95_ms+' ms'}</strong></article>
          <article className="operations-metric"><span>Requisições / erros 5xx desde o início</span><strong>{data.runtime.requests} / {data.runtime.errors}</strong></article>
        </div>}
        {!!data.runtime?.features&&<details><summary>Tempo de resposta por área · P95 das últimas 120 consultas</summary>
          {Object.entries(data.runtime.features).map(([key,item])=><p key={key}>{({calendar:'Calendário',reports:'Relatórios',services:'Base de dados','program-services':'Cadastro de serviços','my-day':'Meu dia','extra-demands':'Demandas extras',unavailabilities:'Indisponibilidades',dashboard:'Visão geral'} as Record<string,string>)[key]} · {item.p95} ms ({item.count} respostas)</p>)}
        </details>}
        <h3>Disponibilidade e recuperações recentes</h3>
        <div className="operations-events">{[...data.monitor.events,...data.monitor.recovery].sort((a,b)=>b.checked_at.localeCompare(a.checked_at)).slice(0,12).map((event,index)=>
          <div key={index}><span>{fmtDate(event.checked_at)}</span><b>{event.state||'Recuperação: '+event.status}</b></div>)}</div>
        {data.monitor.unavailable&&<p>Não foi possível consultar o monitor.</p>}
      </section>
      <section className="panel"><div className="panelhead"><div><h2>Segurança e sessões</h2><p>Autenticações e contas com sessões válidas.</p></div></div>
        {data.security&&<>
          <h3>Sessões ativas</h3>
          <div className="tablewrap"><table><thead><tr><th>Usuário</th><th>Login</th><th>Sessões</th><th>Última atividade</th><th>Ação</th></tr></thead><tbody>
            {data.security.sessions.map(user=><tr key={user.id}><td>{user.display_name}</td><td>{user.username}</td><td>{user.sessions}</td><td>{fmtDate(user.last_seen)}</td><td><button disabled={ending!==null} onClick={()=>void endSessions(user.id,user.display_name)}>Encerrar sessões</button></td></tr>)}
          </tbody></table></div>
          <h3>Histórico de autenticação</h3>
          <div className="tablewrap"><table><thead><tr><th>Data e hora</th><th>Evento</th><th>Login</th><th>IP</th></tr></thead><tbody>
            {data.security.events.map((event,index)=><tr key={index}><td>{fmtDate(event.created_at)}</td><td>{{login_sucesso:'Login realizado',login_falhou:'Tentativa malsucedida',login_bloqueado:'Limite de tentativas atingido',logout:'Saída',sessoes_encerradas:'Sessões encerradas'}[event.event]||event.event}</td><td>{event.username||'—'}</td><td>{event.ip}</td></tr>)}
            {!data.security.events.length&&<tr><td colSpan={4}>Sem registros desde a implantação.</td></tr>}
          </tbody></table></div>
        </>}
      </section>
      <section className="panel"><h2>Alterações de permissões</h2>
        {data.audit.length?<div className="operations-events">{data.audit.map((entry,index)=>
          <details key={index}><summary>{entry.account} · {entry.actor} · {fmtDate(entry.changed_at)}</summary>
            <p>Anterior: {entry.before_json}</p><p>Atual: {entry.after_json}</p></details>)}</div>:<p>Nenhuma alteração registrada desde a atualização.</p>}
      </section>
    </>}
  </div>;
}

