import { useEffect, useState } from 'react';
import { useKept } from './shared/keep';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { iso, monday, todayISO } from './calendarDates';
import { SearchableMultiFilter } from './shared/Filters';
import ReasonReport from './ReasonReport';
import DailyTable from './reports/DailyTable';
import MeetingRoom from './reports/MeetingRoom';
import Tracking from './reports/Tracking';
import type { DailyResult, WeeklyReport } from './reports/report';

type Props = {
  initialWeek: string;
  allowExport?: boolean;
  revision: number;
  onOpenOrder: (id: number) => void;
};
const modes = ['Diário', 'Semanal', 'Motivos do mês'] as const;
function isDailyReport(d: WeeklyReport): d is DailyResult {
  return (
    'orders' in d && Array.isArray(d.orders) && 'executed_extras' in d && Array.isArray(d.executed_extras)
  );
}
function move(day: string, step: number) {
  const date = new Date(day + 'T12:00:00');
  date.setDate(date.getDate() + step);
  return iso(date);
}

export default function WeeklyReports({ initialWeek, allowExport = true, revision, onOpenOrder }: Props) {
  const [mode, setMode] = useKept<(typeof modes)[number]>('relatorios.modo', 'Semanal');
  const [week, setWeek] = useKept('relatorios.semana', initialWeek);
  const [day, setDay] = useKept('relatorios.dia', todayISO);
  const [result, setResult] = useState<{ id: string; data?: WeeklyReport | DailyResult; error?: string }>();
  const [packs, setPacks] = useKept<string[]>('relatorios.pacotes', []);
  const [packages, setPackages] = useState<string[]>([]);
  const [retry, setRetry] = useState(0);
  const daily = mode === 'Diário',
    monthly = mode === 'Motivos do mês';
  const chosen = daily ? day : week;
  const start = daily ? day : iso(monday(new Date(week + 'T12:00:00')));
  const end = daily ? day : move(start, 6);
  const query = new URLSearchParams(daily ? { date: day } : { start, end });
  for (const pack of packs) query.append('pack', pack);
  const path = monthly ? '' : (daily ? 'daily?' : 'weekly?') + query;
  const id = [path, retry, revision].join('/');
  const current = result?.id === id ? result : null;
  const report = current?.data || null;
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch('/api/reports/' + path, { signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw Error(data.error || 'Falha ao consultar o relatório.');
        if (!data.plan || !data.extra_items || data.start !== start || data.end !== end)
          throw Error('Relatório incompleto. Atualize a página.');
        if (controller.signal.aborted) return;
        setPackages(data.packages ?? []);
        setResult({ id, data });
      } catch (error) {
        if (!controller.signal.aborted)
          setResult({
            id,
            error: error instanceof Error ? error.message : 'Falha ao consultar o relatório.',
          });
      }
    }
    void load();
    return () => controller.abort();
  }, [path, id, start, end]);
  const choose = daily ? setDay : setWeek;
  const dates = (
    <div className="meeting-dates">
      <button
        type="button"
        aria-label={daily ? 'Dia anterior' : 'Semana anterior'}
        onClick={() => choose(move(chosen, daily ? -1 : -7))}
      >
        <ChevronLeft />
      </button>
      <input
        aria-label={daily ? 'Dia do relatório' : 'Escolha um dia da semana'}
        type="date"
        value={chosen}
        onChange={e => {
          if (e.target.value) choose(e.target.value);
        }}
      />
      <button
        type="button"
        aria-label={daily ? 'Próximo dia' : 'Próxima semana'}
        onClick={() => choose(move(chosen, daily ? 1 : 7))}
      >
        <ChevronRight />
      </button>
    </div>
  );
  const filter = (
    <div className="meeting-packs">
      <SearchableMultiFilter
        label="Pacote / mês"
        value={packs}
        options={Array.from(new Set([...packages, ...packs]))}
        onChange={setPacks}
      />
      {packs.length > 0 && (
        <div>
          <span>{packs.join(', ')}</span>
          <button type="button" onClick={() => setPacks([])}>
            Limpar
          </button>
        </div>
      )}
    </div>
  );
  const status = current?.error ? (
    <div role="alert">
      {current.error}{' '}
      <button type="button" onClick={() => setRetry(n => n + 1)}>
        Tentar novamente
      </button>
    </div>
  ) : !report ? (
    <div role="status">Consultando programação…</div>
  ) : null;
  return (
    <div className="meeting">
      <div className="meeting-tabs" role="group" aria-label="Relatório">
        {modes.map(m => (
          <button type="button" aria-pressed={m === mode} key={m} onClick={() => setMode(m)}>
            {m}
          </button>
        ))}
      </div>
      {monthly ? (
        <ReasonReport
          revision={revision}
          onOpenOrder={onOpenOrder}
          packs={packs}
          filter={filter}
          onPackages={setPackages}
        />
      ) : (
        <>
          <MeetingRoom
            report={report}
            daily={daily}
            dates={dates}
            packs={filter}
            status={status}
            allowExport={allowExport}
            onOpenOrder={onOpenOrder}
          />
          {report && <Tracking key={path} report={report} />}
          {daily && report && isDailyReport(report) && (
            <DailyTable key={day} report={report} onOpenOrder={onOpenOrder} />
          )}
        </>
      )}
    </div>
  );
}
