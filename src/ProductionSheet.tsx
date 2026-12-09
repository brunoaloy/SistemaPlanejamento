
import { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { br } from './calendarDates';

type TeamProduction = {
  team:string; entries:number; produced_cents:number; monthly_goal_cents:number|null;
  period_goal_cents:number|null; monthly_ratio:number|null; period_ratio:number|null;
};
type ProductionResult = { start:string; end:string; teams:TeamProduction[]; source_url:string };

const brl=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const number=new Intl.NumberFormat('pt-BR');
const percent=new Intl.NumberFormat('pt-BR',{style:'percent',maximumFractionDigits:2});
const money=(cents:number|null)=>cents===null?'—':brl.format(cents/100);

export default function ProductionSheet(){
  const [result,setResult]=useState<ProductionResult|null>(null);
  const [start,setStart]=useState('');
  const [end,setEnd]=useState('');
  const [period,setPeriod]=useState<{start:string;end:string}|null>(null);
  const [team,setTeam]=useState('');
  const [retry,setRetry]=useState(0);
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(true);

  useEffect(()=>{
    const request=new AbortController();
    setError('');
    setLoading(true);
    async function load(){
      try{
        const query=period?'?'+new URLSearchParams(period):'';
        const response=await fetch('/api/measurement/production'+query,{signal:request.signal});
        const data:ProductionResult&{error?:string}=await response.json();
        if(!response.ok)throw Error(data.error||'Falha ao carregar a Produção.');
        if(request.signal.aborted)return;
        setResult(data);
        setTeam(current=>data.teams.some(row=>row.team===current)?current:'');
        if(!period){setStart(data.start);setEnd(data.end);}
      }catch(error){
        if(!request.signal.aborted)setError(error instanceof Error?error.message:'Falha ao consultar a Produção.');
      }finally{
        if(!request.signal.aborted)setLoading(false);
      }
    }
    void load();
    return ()=>request.abort();
  },[period,retry]);

  const rows=result?.teams.filter(row=>!team||row.team===team)??[];
  const produced=rows.reduce((sum,row)=>sum+row.produced_cents,0);
  const goal=rows.some(row=>row.period_goal_cents!==null)?rows.reduce((sum,row)=>sum+(row.period_goal_cents??0),0):null;
  const count=rows.reduce((sum,row)=>sum+row.entries,0);

  return <section className="panel measurement-panel">
    <form className="weekly-report-toolbar measurement-toolbar" onSubmit={event=>{event.preventDefault();if(start&&end&&end>=start)setPeriod({start,end});}}>
      <label>Início<input type="date" required value={start} max={end||undefined} onChange={e=>setStart(e.target.value)}/></label>
      <label>Fim<input type="date" required value={end} min={start||undefined} onChange={e=>setEnd(e.target.value)}/></label>
      <label>Equipe<select value={team} onChange={e=>setTeam(e.target.value)}>
        <option value="">Todas as equipes</option>
        {result?.teams.map(row=><option key={row.team} value={row.team}>{row.team}</option>)}
      </select></label>
      <button type="submit" className="primary" disabled={loading||!start||!end||end<start}>Consultar período</button>
    </form>
    {loading&&<p role="status">Consultando a produção da planilha…</p>}
    {error&&<div className="notice" role="alert">{error}<button type="button" onClick={()=>setRetry(v=>v+1)}>Tentar novamente</button></div>}
    {result&&<>
      <div className="weekly-report-metrics">
        <div><span>Produção da planilha</span><strong>{money(produced)}</strong></div>
        <div><span>Meta do período</span><strong>{money(goal)}</strong></div>
        <div><span>Registros de produção</span><strong>{number.format(count)}</strong></div>
      </div>
      <div className="panelhead measurement-period">
        <p>{br(result.start)} a {br(result.end)}</p>
        <a href={result.source_url} target="_blank" rel="noreferrer">Abrir aba de origem <ExternalLink size={13} aria-hidden="true"/></a>
      </div>
      <div className="tablewrap" tabIndex={0} role="region" aria-label="Produção por equipe">
        <table>
          <thead><tr>{['Equipe','Meta mensal','Meta do período','Produção','% do período','% da meta mensal'].map(h=><th scope="col" key={h}>{h}</th>)}</tr></thead>
          <tbody>{rows.map(row=><tr key={row.team}>
            <th scope="row">{row.team}</th>
            <td>{money(row.monthly_goal_cents)}</td><td>{money(row.period_goal_cents)}</td>
            <td><strong>{money(row.produced_cents)}</strong></td>
            <td>{row.period_ratio===null?'—':percent.format(row.period_ratio)}</td>
            <td>{row.monthly_ratio===null?'—':percent.format(row.monthly_ratio)}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <p className="measurement-note">A produção vem da base já rateada da planilha. A meta proporcional segue os dias corridos, conforme a fórmula da aba PRODUÇÃO.</p>
    </>}
  </section>;
}
