import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import './operations.css';

type Event = {checked_at:string; state?:string; status?:string};
type Dashboard = {
  metrics:Record<string,number>;
  pending:{id:number;execution_order:string;team_code:string;scheduled_date:string}[];
  audit:{account:string;actor:string;changed_at:string;before_json:string;after_json:string}[];
  backup:{name:string;modified:string;bytes:number}|null;
  monitor:{snapshot:Event|null;events:Event[];recovery:Event[];unavailable?:boolean};
  database_bytes:number;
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

export default function OperationsCenter({onOpenOrder}:{onOpenOrder:(id:number)=>void}){
  const [data,setData]=useState<Dashboard|null>(null);
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(true);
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
  return <div className="operations-center">
    <section className="panel">
      <div className="panelhead"><div><h2>Pendências operacionais</h2><p>Indicadores atualizados na consulta.</p></div>
        <button onClick={()=>void load()} disabled={loading}><RefreshCw size={15}/> Atualizar</button></div>
      {error&&<p role="alert">{error}</p>}
      {loading&&<p role="status">Consultando indicadores…</p>}
      {data&&<div className="operations-grid">{Object.entries(labels).map(([key,label])=>
        <article key={key} className="operations-metric" data-pending={data.metrics[key]>0}>
          <span>{label}</span><strong>{data.metrics[key].toLocaleString('pt-BR')}</strong>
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
        <h3>Disponibilidade e recuperações recentes</h3>
        <div className="operations-events">{[...data.monitor.events,...data.monitor.recovery].sort((a,b)=>b.checked_at.localeCompare(a.checked_at)).slice(0,12).map((event,index)=>
          <div key={index}><span>{fmtDate(event.checked_at)}</span><b>{event.state||'Recuperação: '+event.status}</b></div>)}</div>
        {data.monitor.unavailable&&<p>Não foi possível consultar o monitor.</p>}
      </section>
      <section className="panel"><h2>Alterações de permissões</h2>
        {data.audit.length?<div className="operations-events">{data.audit.map((entry,index)=>
          <details key={index}><summary>{entry.account} · {entry.actor} · {fmtDate(entry.changed_at)}</summary>
            <p>Anterior: {entry.before_json}</p><p>Atual: {entry.after_json}</p></details>)}</div>:<p>Nenhuma alteração registrada desde a atualização.</p>}
      </section>
    </>}
  </div>;
}

