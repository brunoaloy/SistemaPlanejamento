import { useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Download, ListVideo, Play, X, Maximize } from 'lucide-react';
import { allSections, meetingSlides, packLabel, period, sections, type Section, type Slide } from './meeting';
import type { WeeklyReport } from './report';
import SlideView from './SlideView';
import ReasonOrders, { type ReasonPick } from './ReasonOrders';

type Screen = { report: WeeklyReport; pages: Slide[]; page: number };
const paginate = (page: number, count: number) =>
  String(page + 1).padStart(2, '0') + ' / ' + String(count).padStart(2, '0');

function Controls({ page, pages, jump }: { page: number; pages: Slide[]; jump: (p: number) => void }) {
  return (
    <div className="meeting-controls">
      <div aria-live="polite">
        {paginate(page, pages.length)} · {pages[page].title}
      </div>
      <button type="button" aria-label="Slide anterior" disabled={!page} onClick={() => jump(page - 1)}>
        <ChevronLeft />
      </button>
      <button
        type="button"
        aria-label="Próximo slide"
        disabled={page >= pages.length - 1}
        onClick={() => jump(page + 1)}
      >
        <ChevronRight />
      </button>
    </div>
  );
}

type Props = {
  report: WeeklyReport | null;
  dates: ReactNode;
  packs: ReactNode;
  status: ReactNode;
  allowExport: boolean;
  daily: boolean;
  onOpenOrder: (id: number) => void;
};
export default function MeetingRoom({
  report,
  dates,
  packs,
  status,
  allowExport,
  daily,
  onOpenOrder,
}: Props) {
  const [pick, setPick] = useState<ReasonPick | null>(null);
  const choose = (from: WeeklyReport) => (title: string, reasons: string[]) =>
    setPick({ title, reasons, start: from.start, end: from.end, packs: from.packs });
  const [selected, setSelected] = useState<Section[]>(allSections);
  const [preview, setPreview] = useState(0);
  const [playing, setPlaying] = useState<Screen | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState('');
  const slides = useMemo(() => (report ? meetingSlides(report, selected) : []), [report, selected]);
  const page = Math.max(0, Math.min(preview, slides.length - 1));
  const enabled = !!report && slides.length > 0;
  const options = useMemo(
    () =>
      report
        ? meetingSlides(report, allSections).filter((s, i, a) => a.findIndex(x => x.group === s.group) === i)
        : [],
    [report]
  );

  function toggle(section: Section) {
    const next = selected.includes(section) ? selected.filter(k => k !== section) : [...selected, section];
    const current = slides[page]?.group;
    setSelected(next);
    const idx = report ? meetingSlides(report, next).findIndex(s => s.group === current) : -1;
    setPreview(idx < 0 ? 0 : idx);
  }
  function checkbox(key: Section, label: string) {
    return (
      <label>
        <input type="checkbox" checked={selected.includes(key)} onChange={() => toggle(key)} />
        {label}
      </label>
    );
  }
  function fullscreen() {
    const el = dialog.current?.firstElementChild;
    if (el && document.fullscreenEnabled && !document.fullscreenElement)
      void el.requestFullscreen().catch(() => {
        /* O diálogo já ocupa toda a janela. */
      });
  }
  function start() {
    if (!report || !enabled || !dialog.current) return;
    setPlaying({ report, pages: slides, page: 0 });
    dialog.current.showModal();
    fullscreen();
  }
  function finish() {
    if (document.fullscreenElement === dialog.current?.firstElementChild && document.fullscreenElement)
      void document.exitFullscreen().catch(() => {});
    dialog.current?.close();
    setPlaying(null);
  }
  function go(to: number) {
    if (playing && to >= 0 && to < playing.pages.length) setPlaying({ ...playing, page: to });
  }
  async function download(original: boolean) {
    if (!report || !allowExport || saving || (original ? !selected.includes('finance') : !enabled)) return;
    setFailure('');
    setSaving(true);
    try {
      const library = await import('../weeklyReportDeck');
      const deck = !original
        ? await library.buildMeetingDeck(report, slides)
        : daily
          ? library.buildDailyDeck(report)
          : library.buildWeeklyDeck(report, await library.loadCheckoutArt());
      const fileName = !original
        ? 'Roteiro_' +
          report.start +
          '_' +
          report.end +
          (report.packs?.length ? '_' + packLabel(report.packs).replace(/[^\p{L}\p{N}-]+/gu, '_') : '') +
          '.pptx'
        : daily
          ? 'Resumo_Diario_' + report.start + '.pptx'
          : 'Planejamento_Semana_' + String(report.week).padStart(2, '0') + '_' + report.year + '.pptx';
      await deck.writeFile({ fileName, compression: true });
    } catch {
      setFailure('Não foi possível gerar o PowerPoint. Tente novamente.');
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="meeting-room">
      <div className="meeting-stage">
        <div className="meeting-preview">
          {enabled ? (
            <>
              <SlideView slide={slides[page]} report={report} onReason={choose(report)} />
              <Controls pages={slides} page={page} jump={setPreview} />
            </>
          ) : (
            <div className="meeting-placeholder">{status || 'Escolha uma seção no roteiro de slides.'}</div>
          )}
        </div>
        <div className="meeting-tools">
          <div>
            <h2>{daily ? 'Fechamento diário' : 'Check-out semanal'}</h2>
            {report && <div className="meeting-hint">{period(report)}</div>}
          </div>
          {dates}
          {packs}
          <div className="meeting-choices">
            {checkbox('finance', 'Incluir valores')}
            {checkbox('reasons', 'Motivos de não execução')}
          </div>
          <button className="meeting-start" type="button" onClick={start} disabled={!enabled}>
            <Play />
            Gerar e apresentar
          </button>
          {allowExport && (
            <>
              <button
                type="button"
                className="meeting-download"
                disabled={!enabled || saving}
                onClick={() => download(false)}
              >
                <Download />
                {saving ? 'Gerando…' : 'Baixar PowerPoint'}
              </button>
              {selected.includes('finance') && !report?.packs?.length && (
                <button
                  type="button"
                  className="meeting-legacy"
                  disabled={!report || saving}
                  onClick={() => download(true)}
                >
                  Baixar modelo original completo
                </button>
              )}
              {failure && <div role="alert">{failure}</div>}
            </>
          )}
        </div>
      </div>
      {report && (
        <details className="meeting-outline">
          <summary>
            <ListVideo />
            Roteiro de slides{' '}
            <span>
              {options.filter(item => selected.includes(item.group)).length} de {options.length} seções ·{' '}
              {slides.length} slides
            </span>
          </summary>
          <div className="meeting-cards">
            {options.map((item, i) => {
              const index = slides.findIndex(x => x.group === item.group);
              const active = slides[page]?.group === item.group;
              return (
                <div key={item.group} data-active={active}>
                  <button
                    type="button"
                    aria-label={'Ver ' + sections[item.group]}
                    disabled={index < 0}
                    onClick={() => setPreview(index)}
                  >
                    <div aria-hidden="true">
                      <SlideView slide={slides[index] || item} report={report} />
                    </div>
                  </button>
                  {checkbox(item.group, String(i + 1).padStart(2, '0') + '  ' + sections[item.group])}
                </div>
              );
            })}
          </div>
        </details>
      )}
      <dialog
        ref={dialog}
        className="meeting-player"
        aria-label="Apresentação"
        onCancel={e => {
          e.preventDefault();
          finish();
        }}
        onKeyDown={e => {
          if (!playing) return;
          if (['ArrowLeft', 'ArrowRight', 'PageDown', 'PageUp', 'Home', 'End', 'Escape'].includes(e.key)) {
            e.preventDefault();
            e.stopPropagation();
            if (e.key === 'Escape') finish();
            else
              go(
                e.key === 'Home'
                  ? 0
                  : e.key === 'End'
                    ? playing.pages.length - 1
                    : playing.page + (['ArrowLeft', 'PageUp'].includes(e.key) ? -1 : 1)
              );
          }
        }}
      >
        <div className="meeting-screen">
          {playing && (
            <>
              <SlideView
                slide={playing.pages[playing.page]}
                report={playing.report}
                onReason={choose(playing.report)}
              />
              <div className="meeting-dock">
                <Controls page={playing.page} pages={playing.pages} jump={go} />
                <button type="button" aria-label="Tela cheia" onClick={fullscreen}>
                  <Maximize />
                </button>
                <button type="button" aria-label="Sair da apresentação" onClick={finish}>
                  <X /> Sair
                </button>
              </div>
            </>
          )}
        </div>
      </dialog>
      {pick && (
        <ReasonOrders
          pick={pick}
          onClose={() => setPick(null)}
          onOpenOrder={id => {
            setPick(null);
            finish();
            onOpenOrder(id);
          }}
        />
      )}
    </div>
  );
}
