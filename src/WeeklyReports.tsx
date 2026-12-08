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

  return <section className="panel weekly-report">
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
  </section>;
}
