import PptxGenJS from 'pptxgenjs';
import { executionRate, reportDate, reportMoney, reportNumber } from './WeeklyReports';
import type { WeeklyReport } from './WeeklyReports';

const navy = '14263F';
const blue = '2B62CC';
const teal = '11785E';
const amber = 'A75F10';
const muted = '52627A';
const pale = 'EFF4FB';
const white = 'FFFFFF';
const font = 'Aptos';

type DeckSlide = ReturnType<PptxGenJS['addSlide']>;

export function buildWeeklyDeck(report: WeeklyReport) {
  const deck = new PptxGenJS();
  deck.layout = 'LAYOUT_WIDE';
  deck.author = 'Sistema de Planejamento';
  deck.title = `Planejamento semanal ${report.week}/${report.year}`;
  deck.subject = 'Programação, execução, indicadores e valor de referência';


  const period = `${reportDate(report.start)} a ${reportDate(report.end)}`;
  const week = `Semana ${report.week} de ${report.year}`;
  const { totals } = report;
  const dayLabels = report.days.map(day => reportDate(day.date).slice(0, 5));
  const format = (value: number) => reportNumber.format(value);
  const money = (cents: number) => reportMoney.format(cents / 100);
  const amountNote = 'Valor de referência por programação. Serviço sem correspondência e preço por metro sem metragem ficam fora da soma.';
  const orderedTeams = [...report.teams].sort((a,b) => b.scheduled-a.scheduled || a.team.localeCompare(b.team,'pt-BR'));
  let page = 0;

  function text(slide: DeckSlide, content: string, x: number, y: number, w: number, h: number, size: number, color = navy, bold = false) {
    slide.addText(content, { x, y, w, h, fontFace: font, fontSize: size, color, bold, margin: 0, valign: 'middle' });
  }
  function line(slide: DeckSlide, y: number, color = 'D7E1EF') {
    slide.addShape(deck.ShapeType.line, { x: .65, y, w: 12.03, h: 0, line: { color, width: 1 } });
  }
  function slide(title: string, subtitle = period) {
    const s = deck.addSlide();
    page++;
    s.background = { color: white };
    text(s, title, .65, .42, 12, .52, 29, navy, true);
    text(s, subtitle, .65, 1.02, 12, .32, 13, muted);
    line(s, 1.48);
    line(s, 6.94);
    text(s, 'Sistema de Planejamento', .65, 7, 5, .23, 10, muted);
    text(s, String(page), 12.25, 7, .4, .23, 10, muted);
    return s;
  }
  function table(s: DeckSlide, headers: string[], rows: string[][], widths: number[]) {
    const header = headers.map(value => ({ text: value, options: { bold: true, color: white, fill: { color: navy } } }));
    const body = rows.map((row,i) => row.map((value,j) => ({ text: value, options: {
      fill: { color: i % 2 ? pale : white }, align: j === 0 ? 'left' as const : 'right' as const,
    } })));
    s.addTable([header,...body], {
      x: .65, y: 1.68, w: 12, colW: widths, rowH: .35, fontFace: font, fontSize: 12,
      color: navy, border: { type: 'solid', color: 'E1E9F4', pt: .5 }, margin: [.06,.10,.06,.10],
    });
  }
  function columns(s: DeckSlide, series: {name:string;labels:string[];values:number[]}[], colors: string[], legend = false){
    s.addChart(deck.ChartType.bar, series, {
      x: .74, y: 1.74, w: 11.88, h: 4.72, barDir: 'col', barGrouping: 'clustered',
      chartColors: colors, showLegend: legend, legendPos: 'b', legendFontFace: font, legendFontSize: 12,
      catAxisLabelFontFace: font, catAxisLabelFontSize: 12, catAxisLabelColor: muted,
      valAxisLabelFontFace: font, valAxisLabelFontSize: 11, valAxisLabelColor: muted,
      valAxisMinVal: 0, showValue: true, dataLabelPosition: 'outEnd',
      dataLabelFormatCode: '#,##0', dataLabelColor: navy,
      valGridLine: { color: 'E1E9F4' },
    });
  }

  const cover = deck.addSlide();
  page++;
  cover.background = { color: navy };
  cover.addShape(deck.ShapeType.rect, { x: .75, y: 1.6, w: .12, h: 2.68, line: { transparency: 100 }, fill: { color: '68AAFF' } });
  text(cover, 'SISTEMA DE PLANEJAMENTO', 1.05, 1.67, 11, .28, 15, 'B6D5FF', true);
  text(cover, 'Planejamento semanal', 1.05, 2.17, 11.4, .9, 44, white, true);
  text(cover, week, 1.05, 3.3, 11, .45, 23, white, true);
  text(cover, period, 1.05, 3.91, 11, .35, 17, 'B6D5FF');

  const summary = slide('Indicadores da semana');
  const cards = [
    ['Programações', format(totals.scheduled)], ['Executadas', format(totals.executed)],
    ['Taxa de execução', executionRate(totals)], ['Atrasadas sem retorno', format(totals.overdue)],
    ['UPS programadas', format(totals.ups)], ['Valor de referência', money(totals.price_cents)],
    ['Demandas extras datadas', format(totals.extra)], ['Equipe-dias indisponíveis', format(totals.unavailable_days)],
  ];
  cards.forEach(([label,value],i) => {
    const x = .65+(i%4)*3.03;
    const y = 1.8+Math.floor(i/4)*1.66;
    summary.addShape(deck.ShapeType.rect, { x, y, w: 2.88, h: 1.47, line: { color: 'DFE8F4' }, fill: { color: pale } });
    text(summary,label,x+.14,y+.16,2.6,.34,13,muted,true);
    text(summary,value,x+.14,y+.59,2.6,.48,i===5?23:30,i===5?teal:navy,true);
  });
  text(summary, 'Taxa de execução = programações executadas ÷ programações da semana. Atrasos são dias anteriores ao de hoje ainda sem retorno.', .65, 5.22, 12, .34, 11, muted);
  text(summary, `${amountNote} Exclusões nesta semana: ${format(totals.without_total)}.`, .65, 5.63, 12, .44, 11, muted);
  text(summary, 'Cada equipe e data com indisponibilidade conta uma vez. Sobreaviso fica fora desse indicador.', .65, 6.14, 12, .26, 11, muted);

  const daily = slide('Programação e execução por dia', `${period} · contagem por data programada`);
  columns(daily, [
    { name: 'Programações', labels: dayLabels, values: report.days.map(day => day.scheduled) },
    { name: 'Executadas', labels: dayLabels, values: report.days.map(day => day.executed) },
  ], [blue,teal], true);

  const status = slide('Situação dos retornos', `${period} · ${format(totals.scheduled)} programações`);
  columns(status,[{
    name: 'Programações', labels: ['Executadas','Não executadas','Reprogramar','Sem retorno','Outro'],
    values: [totals.executed,totals.not_executed,totals.reschedule,totals.no_return,totals.other],
  }],[teal]);
  text(status,`${format(totals.overdue)} programações sem retorno estão em datas anteriores a hoje.`, .8, 6.52, 11.8, .24, 12, muted);

  const values = slide('UPS e valor de referência por dia');
  table(values, ['Data','Programações','UPS','Valor de referência','Fora da soma'],
    [...report.days.map(day => [reportDate(day.date),format(day.scheduled),format(day.ups),money(day.price_cents),format(day.without_total)]),
     ['Total da semana',format(totals.scheduled),format(totals.ups),money(totals.price_cents),format(totals.without_total)]],
    [2.35,2.15,1.65,3.05,2.80]);
  text(values,amountNote,.65,5.38,12,.38,12,muted);

  for (let start = 0; start < orderedTeams.length; start += 10) {
    const group = orderedTeams.slice(start, start+10);
    const s = slide('Resultados por equipe', `${period} · equipes ${start+1} a ${start+group.length} de ${orderedTeams.length}`);
    table(s, ['Equipe','Programadas','Executadas','Taxa','UPS','Valor de referência'],
      group.map(team => [team.team||'Sem equipe',format(team.scheduled),format(team.executed),executionRate(team),format(team.ups),money(team.price_cents)]),
      [2.65,1.80,1.75,1.15,1.45,3.20]);
    text(s,amountNote,.65,6.10,12,.34,11,muted);
  }

  const operations = slide('Demandas extras e indisponibilidades', `${period} · demandas pela data de conclusão registrada`);
  columns(operations, [
    { name: 'Demandas extras datadas', labels: dayLabels, values: report.days.map(day => day.extra) },
    { name: 'Demandas extras executadas', labels: dayLabels, values: report.days.map(day => day.extra_executed) },
    { name: 'Equipes indisponíveis', labels: dayLabels, values: report.days.map(day => day.unavailable_days) },
  ],[blue,teal,amber],true);
  text(operations,'Não entram demandas sem data de conclusão nem registros de sobreaviso.',.8,6.52,11.8,.24,11,muted);

  const operationalTeams = orderedTeams.filter(team => team.extra || team.unavailable_days);
  for(let start=0;start<operationalTeams.length;start+=10){
    const group=operationalTeams.slice(start,start+10);
    const s=slide('Ocorrências por equipe', `${period} · equipes com demandas datadas ou indisponibilidade`);
    table(s,['Equipe','Demandas extras datadas','Extras executadas','Dias indisponíveis'],
      group.map(team=>[team.team||'Sem equipe',format(team.extra),format(team.extra_executed),format(team.unavailable_days)]),
      [3.30,3.20,2.75,2.75]);
  }

  return deck;
}

