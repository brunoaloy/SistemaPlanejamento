import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import type { GoalProgress } from './teamGoals';

export type WeeklyMetrics = {
  scheduled: number; executed: number; not_executed: number; reschedule: number;
  no_return: number; other: number; overdue: number; ups: number; price_cents: number;
  executed_ups:number; executed_price_cents:number; executed_without_total:number;
  without_total: number; extra: number; extra_executed: number; extra_pending:number; extra_other:number; unavailable_days: number;
};

export type WeeklyReport = {
  start: string; end: string; week: number; year: number; totals: WeeklyMetrics;
  days: (WeeklyMetrics & { date: string })[];
  reasons: { label:string;count:number }[];
  goal_workdays:number;
  goals: {team:string;target_cents:number;days:Record<string,GoalProgress>}[];
  teams: (WeeklyMetrics & { team: string;reasons:string[];components:string[];occurrences:string[] })[];
};

export const reportNumber = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 4 });
export const reportMoney = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const reportDate = (value: string) => value.split('-').reverse().join('/');
export const executionRate = (metrics: WeeklyMetrics) => metrics.scheduled
  ? new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 }).format(metrics.executed / metrics.scheduled)
  : '—';

export const productionHeadings=['Equipe','Setor','Programadas','Executadas','UPS prog.','UPS exec.','Valor programado','Valor produzido','Prog. sem total'];

export function reportSector(team:string){
  const code=/^RS-OSO-([PVTO])\d+M$/.exec(team)?.[1];
  return ({P:'PODA',V:'LV',T:'TAT',O:'LM'} as Record<string,string>)[code||''] || (team?'Outros':'Sem equipe');
}

export function productionRow(team:string,metrics:WeeklyMetrics,total=false){
  return [
    team||'Sem equipe',total?'—':reportSector(team),
    reportNumber.format(metrics.scheduled),reportNumber.format(metrics.executed),
    reportNumber.format(metrics.ups),reportNumber.format(metrics.executed_ups),
    reportMoney.format(metrics.price_cents/100),reportMoney.format(metrics.executed_price_cents/100),
    reportNumber.format(metrics.without_total),
  ];
}

function todayKey(){
  const date=new Date();
  return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
}

function DailyReport(){
  const [day,setDay]=useState(todayKey);
  const [result,setResult]=useState<WeeklyReport|null>(null);
  const [error,setError]=useState('');
  const [exporting,setExporting]=useState(false);
  const [retry,setRetry]=useState(0);
  const report=result?.start===day?result:null;

  useEffect(()=>{
    const request=new AbortController();
    setResult(null);
    setError('');
    async function load(){
      try{
        const response=await fetch('/api/reports/daily?'+new URLSearchParams({date:day}),{signal:request.signal});
        const data=await response.json();
        if(!response.ok)throw Error(data.error||'Falha ao consultar o resumo diário.');
        if(!request.signal.aborted)setResult(data);
      }catch(error){
        if(!request.signal.aborted)setError(error instanceof Error?error.message:'Falha ao consultar o resumo diário.');
      }
    }
    void load();
    return ()=>request.abort();
  },[day,retry]);

  async function exportDaily(){
    if(!report||exporting)return;
    setExporting(true);
    setError('');
    try{
      const { buildDailyDeck }=await import('./weeklyReportDeck');
      await buildDailyDeck(report).writeFile({fileName:`Resumo_Diario_${report.start}.pptx`,compression:true});
    }catch(error){setError(error instanceof Error?error.message:'Falha ao gerar o PowerPoint diário.');}
    finally{setExporting(false);}
  }

  return <section className="panel weekly-report daily-report">
    <div className="panelhead"><h2>Resumo diário por equipe</h2></div>
    <div className="weekly-report-toolbar">
      <label>Data do relatório<input type="date" value={day} disabled={exporting} onChange={event=>{if(event.target.value)setDay(event.target.value);}}/></label>
      <button type="button" className="primary" disabled={!report||exporting} onClick={exportDaily}>
        <Download size={16}/> {exporting?'Gerando resumo…':'Exportar PowerPoint diário'}
      </button>
    </div>
    {error&&<div className="notice" role="alert">{error} <button type="button" onClick={()=>setRetry(value=>value+1)}>Tentar novamente</button></div>}
    {!report&&!error&&<p role="status">Consultando o dia selecionado…</p>}
    {report&&<>
      <div className="weekly-report-metrics">
        <div><span>Programadas</span><strong>{reportNumber.format(report.totals.scheduled)}</strong></div>
        <div><span>Executadas</span><strong>{reportNumber.format(report.totals.executed)}</strong></div>
        <div><span>UPS executadas</span><strong>{reportNumber.format(report.totals.executed_ups)}</strong></div>
        <div><span>Valor produzido</span><strong>{reportMoney.format(report.totals.executed_price_cents/100)}</strong></div>
      </div>
      <div className="tablewrap">
        <table aria-label="UPS e valores por equipe no dia selecionado">
          <thead><tr>{productionHeadings.map(heading=><th key={heading} scope="col">{heading}</th>)}</tr></thead>
          <tbody>{report.teams.map(team=><tr key={team.team}>{productionRow(team.team,team).map((value,i)=>
            i===0?<th key={i} scope="row">{value}</th>:<td key={i}>{value}</td>)}</tr>)}</tbody>
          <tfoot><tr>{productionRow('Total do dia',report.totals,true).map((value,i)=>
            i===0?<th key={i} scope="row">{value}</th>:<td key={i}>{value}</td>)}</tr></tfoot>
        </table>
      </div>
      <p>O valor produzido soma as ordens com retorno Executado. {report.totals.executed_without_total} executada(s) ficaram fora do valor produzido por falta de valor ou metragem.</p>
    </>}
  </section>;
}

function weekRange(value: string) {
  const monday = new Date(value + 'T12:00:00Z');
  monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
  const sunday = new Date(monday);
  sunday.setUTCDate(sunday.getUTCDate() + 6);
  return [monday.toISOString().slice(0, 10), sunday.toISOString().slice(0, 10)];
}

export default function WeeklyReports({ initialWeek }: { initialWeek: string }) {
  const [day, setDay] = useState(initialWeek);
  const [start, end] = weekRange(day || initialWeek);
  const [result, setResult] = useState<WeeklyReport | null>(null);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [retry, setRetry] = useState(0);
  const report = result?.start === start ? result : null;

  useEffect(() => {
    const request = new AbortController();
    setError('');
    setResult(null);
    async function load() {
      try {
        const response = await fetch('/api/reports/weekly?' + new URLSearchParams({ start, end }), { signal: request.signal });
        const data = await response.json();
        if (!response.ok) throw Error(data.error || 'Falha ao consultar o relatório.');
        if (!request.signal.aborted) setResult(data);
      } catch (error) {
        if (!request.signal.aborted) setError(error instanceof Error ? error.message : 'Falha ao consultar o relatório.');
      }
    }
    void load();
    return () => request.abort();
  }, [start, end, retry]);

  async function exportPowerPoint() {
    if (!report || exporting) return;
    setExporting(true);
    setError('');
    try {
      const { buildWeeklyDeck, loadCheckoutArt } = await import('./weeklyReportDeck');
      const art = await loadCheckoutArt();
      await buildWeeklyDeck(report, art).writeFile({
        fileName: `Planejamento_Semana_${String(report.week).padStart(2, '0')}_${report.year}.pptx`, compression: true,
      });
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Falha ao gerar o PowerPoint.');
    } finally {
      setExporting(false);
    }
  }

  return <>
  <DailyReport/>
  <section className="panel weekly-report">
    <div className="panelhead"><h2>Relatório semanal Check-out</h2></div>
    <div className="weekly-report-toolbar">
      <label>Escolha um dia da semana<input type="date" value={day} disabled={exporting} onChange={event => { if (event.target.value) setDay(event.target.value); }}/></label>
      <strong>{reportDate(start)} a {reportDate(end)}</strong>
      <button type="button" className="primary" onClick={exportPowerPoint} disabled={!report || exporting}>
        <Download size={16}/> {exporting ? 'Gerando apresentação…' : 'Exportar PowerPoint'}
      </button>
    </div>
    {error && <div className="notice" role="alert">{error} <button type="button" onClick={() => setRetry(value => value + 1)}>Tentar novamente</button></div>}
    {!report && !error && <p role="status">Consultando programação da semana…</p>}
    {report && <div className="weekly-report-metrics">
      <div><span>Programações</span><strong>{reportNumber.format(report.totals.scheduled)}</strong></div>
      <div><span>Executadas / programadas</span><strong>{executionRate(report.totals)}</strong></div>
      <div><span>UPS programadas</span><strong>{reportNumber.format(report.totals.ups)}</strong></div>
      <div><span>Valor de referência</span><strong>{reportMoney.format(report.totals.price_cents / 100)}</strong></div>
    </div>}
  </section>
  </>;
}
