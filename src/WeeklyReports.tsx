import { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import type { GoalProgress } from './teamGoals';
import ReasonReport from './ReasonReport';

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

type DailyOrder = { id:number; team:string; order:string; description:string; status:string; cents:number|null };
type DailyExtra = { id:number; team:string; order:string; occurrence:string };
type DailyResult = WeeklyReport & { orders:DailyOrder[]; executed_extras:DailyExtra[] };
type DailyFilter = 'scheduled'|'executed'|'no_return'|'without_total'|'executed_without_total'|'extra_executed';

const dailyColumns: {key:DailyFilter; label:string}[] = [
  { key:'scheduled', label:'Programadas' },
  { key:'executed', label:'Executadas' },
  { key:'no_return', label:'Sem retorno' },
  { key:'without_total', label:'Prog. sem total' },
  { key:'executed_without_total', label:'Executadas sem valor' },
  { key:'extra_executed', label:'Extras concluídas' },
];
const matchesDailyFilter = (order:DailyOrder, filter:DailyFilter) => {
  if(filter==='scheduled')return true;
  if(filter==='no_return')return !order.status;
  if(filter==='without_total')return order.cents===null;
  return order.status==='Executado'&&(filter==='executed'||order.cents===null);
};

function DailyReport({revision,onOpenOrder,allowExport}:{revision:number;allowExport:boolean;onOpenOrder:(id:number)=>void}){
  const [day,setDay]=useState(todayKey);
  const [result,setResult]=useState<DailyResult|null>(null);
  const [selection,setSelection]=useState<{team:string|null;filter:DailyFilter}|null>(null);
  const detailRef=useRef<HTMLDivElement>(null);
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
  },[day,retry,revision]);

  useEffect(()=>{
    if(selection)detailRef.current?.focus();
  },[selection]);

  function countCell(team:string|null, metrics:WeeklyMetrics, filter:DailyFilter, label:string){
    const count=metrics[filter];
    if(!count)return '0';
    return <button type="button" className="daily-count" aria-label={label+' em '+(team===null?'todas as equipes':team||'Sem equipe')+' ('+reportNumber.format(count)+')'}
      aria-pressed={selection?.team===team&&selection.filter===filter}
      onClick={()=>setSelection({team,filter})}>{reportNumber.format(count)}</button>;
  }

  const selectedOrders=selection&&selection.filter!=='extra_executed'&&report
    ? report.orders.filter(row=>(selection.team===null||row.team===selection.team)&&matchesDailyFilter(row,selection.filter)) : [];
  const selectedExtras=selection?.filter==='extra_executed'&&report
    ? report.executed_extras.filter(row=>selection.team===null||row.team===selection.team) : [];

  function teamRow(team:string,metrics:WeeklyMetrics,total=false){
    const target=total?undefined:report?.goals.find(goal=>goal.team===team)?.target_cents;
    const key=total?null:team;
    return <tr key={team}>
      <th scope="row">{team||'Sem equipe'}</th><td>{total?'—':reportSector(team)}</td>
      {dailyColumns.slice(0,2).map(({key:filter,label})=><td key={filter}>{countCell(key,metrics,filter,label)}</td>)}
      <td>{reportNumber.format(metrics.ups)}</td><td>{reportNumber.format(metrics.executed_ups)}</td>
      <td>{reportMoney.format(metrics.price_cents/100)}</td><td>{reportMoney.format(metrics.executed_price_cents/100)}</td>
      <td>{target===undefined?'—':reportMoney.format(target/100)}</td>
      <td>{target===undefined?'—':metrics.executed_price_cents>=target?'Atingida':reportMoney.format((target-metrics.executed_price_cents)/100)}</td>
      {dailyColumns.slice(2).map(({key:filter,label})=><td key={filter}>{countCell(key,metrics,filter,label)}</td>)}
    </tr>;
  }

  async function exportDaily(){
    if(!allowExport||!report||exporting)return;
    setExporting(true);
    setError('');
    try{
      const { buildDailyDeck }=await import('./weeklyReportDeck');
      await buildDailyDeck(report).writeFile({fileName:`Resumo_Diario_${report.start}.pptx`,compression:true});
    }catch(error){setError(error instanceof Error?error.message:'Falha ao gerar o PowerPoint diário.');}
    finally{setExporting(false);}
  }

  return <section className="panel weekly-report daily-report">
    <div className="panelhead"><h2>Fechamento diário por equipe</h2></div>
    <div className="weekly-report-toolbar">
      <label>Data do relatório<input type="date" value={day} disabled={exporting} onChange={event=>{if(event.target.value){setSelection(null);setDay(event.target.value);}}}/></label>
      {allowExport&&<button type="button" className="primary" disabled={!report||exporting} onClick={exportDaily}>
        <Download size={16}/> {exporting?'Gerando resumo…':'Exportar PowerPoint diário'}
      </button>}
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
        <table aria-label="Fechamento diário por equipe">
          <thead><tr>{[...productionHeadings.slice(0,-1),'Meta diária','Falta para a meta',...dailyColumns.slice(2).map(column=>column.label)].map(heading=><th key={heading} scope="col">{heading}</th>)}</tr></thead>
          <tbody>{report.teams.map(team=>teamRow(team.team,team))}</tbody>
          <tfoot>{teamRow('Total do dia',report.totals,true)}</tfoot>
        </table>
      </div>
      <p>A meta é comparada ao valor produzido pelos serviços executados. As demandas extras concluídas são contadas pela data de conclusão.</p>
      {selection&&<div className="daily-detail" ref={detailRef} tabIndex={-1} aria-labelledby="daily-detail-heading">
        <div className="panelhead">
          <h3 id="daily-detail-heading">{dailyColumns.find(column=>column.key===selection.filter)?.label} · {selection.team===null?'Todas as equipes':selection.team||'Sem equipe'}</h3>
          <button type="button" onClick={()=>setSelection(null)}>Fechar lista</button>
        </div>
        {selectedOrders.length>0&&<div className="tablewrap"><table aria-label="Ordens selecionadas">
          <thead><tr><th scope="col">Ordem</th><th scope="col">Equipe</th><th scope="col">Descrição</th><th scope="col">Retorno</th><th scope="col">Valor</th></tr></thead>
          <tbody>{selectedOrders.map(row=><tr key={row.id}>
            <td><button className="order-detail-link" type="button" onClick={()=>onOpenOrder(row.id)}>{row.order}</button></td>
            <td>{row.team||'Sem equipe'}</td><td>{row.description||'—'}</td>
            <td>{row.status||'Sem retorno'}</td><td>{row.cents===null?'Sem valor':reportMoney.format(row.cents/100)}</td>
          </tr>)}</tbody>
        </table></div>}
        {selectedExtras.length>0&&<div className="tablewrap"><table aria-label="Demandas extras concluídas">
          <thead><tr><th scope="col">Ordem</th><th scope="col">Equipe</th><th scope="col">Ocorrência</th></tr></thead>
          <tbody>{selectedExtras.map(row=><tr key={row.id}><td>{row.order||'—'}</td><td>{row.team||'Sem equipe'}</td><td>{row.occurrence||'—'}</td></tr>)}</tbody>
        </table></div>}
        {!selectedOrders.length&&!selectedExtras.length&&<p>Nenhum registro para esta seleção.</p>}
      </div>}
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

export default function WeeklyReports({ initialWeek, revision, onOpenOrder, allowExport=true }: { initialWeek: string; allowExport?:boolean; revision:number; onOpenOrder:(id:number)=>void }) {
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
  }, [start, end, retry, revision]);

  async function exportPowerPoint() {
    if (!allowExport || !report || exporting) return;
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
  <DailyReport allowExport={allowExport} revision={revision} onOpenOrder={onOpenOrder}/>
  <section className="panel weekly-report">
    <div className="panelhead"><h2>Relatório semanal Check-out</h2></div>
    <div className="weekly-report-toolbar">
      <label>Escolha um dia da semana<input type="date" value={day} disabled={exporting} onChange={event => { if (event.target.value) setDay(event.target.value); }}/></label>
      <strong>{reportDate(start)} a {reportDate(end)}</strong>
      {allowExport&&<button type="button" className="primary" onClick={exportPowerPoint} disabled={!report || exporting}>
        <Download size={16}/> {exporting ? 'Gerando apresentação…' : 'Exportar PowerPoint'}
      </button>}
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
  <ReasonReport revision={revision}/>
  </>;
}
