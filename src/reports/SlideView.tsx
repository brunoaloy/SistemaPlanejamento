import { Waves } from 'lucide-react';
import { type Slide, period } from './meeting';
import type { WeeklyReport } from './report';

type Props = {
  slide: Slide;
  report: WeeklyReport;
  /** Com ele, os motivos de não execução viram links para as ordens. */
  onReason?: (title: string, reasons: string[]) => void;
};
export default function SlideView({ slide, report, onReason }: Props) {
  const cover = slide.group === 'cover';
  return (
    <div className="slide-frame">
      <div data-daily={report.start === report.end} className={'slide-view' + (cover ? ' slide-cover' : '')}>
        <div className="slide-place">
          <Waves aria-hidden /> Litoral Norte {!cover && ' · ' + period(report)}
        </div>
        <div className="slide-title">{slide.title}</div>
        {cover ? (
          <>
            <div className="slide-date">{slide.note}</div>
            <div className="slide-credit">
              Manutenção · {report.teams.filter(team => team.scheduled || team.extra).length} equipes com
              atividade
            </div>
          </>
        ) : (
          <>
            <div className="slide-body">
              {slide.facts && (
                <div className="slide-facts">
                  {slide.facts.map(([k, v]) => (
                    <div key={k}>
                      {k}
                      <div>{v}</div>
                    </div>
                  ))}
                </div>
              )}
              {slide.bars?.length ? (
                <div className="slide-bars">
                  {slide.bars.map((b, i) => (
                    <div className="slide-bar" key={i}>
                      <div title={b.name}>
                        {b.reasons && onReason ? (
                          <button
                            type="button"
                            className="reason-link"
                            title={'Ver as ordens: ' + b.name}
                            onClick={() => onReason(b.name, b.reasons!)}
                          >
                            {b.name}
                          </button>
                        ) : (
                          b.name
                        )}
                      </div>
                      <div>{b.value}</div>
                      <div className="slide-track">
                        <div style={{ width: Math.min(100, b.ratio * 100) + '%' }} />
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
              {!!slide.rows?.length && slide.columns && (
                <div
                  className="slide-grid"
                  style={{
                    gridTemplateColumns: '1.25fr repeat(' + (slide.columns.length - 1) + ', minmax(0,1fr))',
                  }}
                >
                  {[slide.columns, ...slide.rows].map((row, i) => (
                    <div key={i} className="slide-row">
                      {row.map((value, j) => (
                        <div key={j} title={value}>
                          {value}
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              )}
              {(slide.rows?.length === 0 || slide.bars?.length === 0) && (
                <div className="slide-empty">
                  {slide.group === 'reasons'
                    ? 'Nenhum motivo de não execução registrado.'
                    : 'Nenhum registro neste período.'}
                </div>
              )}
            </div>
            <div className="slide-note">{slide.note}</div>
          </>
        )}
      </div>
    </div>
  );
}
