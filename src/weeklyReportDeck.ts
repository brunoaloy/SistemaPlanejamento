import PptxGenJS from 'pptxgenjs';
import { period, reportTitle, type Slide } from './reports/meeting';
import { goalPercent, goalStatus } from './teamGoals';
import { executionRate, reportDate, reportMoney, reportNumber, productionHeadings, productionRow, reportSector } from './reports/report';
import type { WeeklyMetrics, WeeklyReport } from './reports/report';

const blue = '0B4F6C';
const ink = '1F2937';
const muted = '6B7280';
const white = 'FFFFFF';
const body = 'Calibri';
const serif = 'Cambria';
const tones = [
  ['B4C7E7', '1E4E6B'], ['C5E0B4', '17693A'], ['F8CBAD', '9B2D22'], ['FFE699', '9A6410'],
] as const;
const chartColors = ['4472C4','ED7D31','A5A5A5','FFC000','5B9BD5','70AD47'];

type DeckSlide = ReturnType<PptxGenJS['addSlide']>;
type Artwork = { opening:string;closing:string };
type TableValue = string | {text:string;color:string;fill:string};

async function artwork(name:string){
  const response=await fetch(`/relatorios/${name}`);
  if(!response.ok)throw Error('O arquivo de identidade visual do Check-out está indisponível.');
  const blob=await response.blob();
  return new Promise<string>((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(String(reader.result));
    reader.onerror=()=>reject(Error('Não foi possível ler a arte do Check-out.'));
    reader.readAsDataURL(blob);
  });
}

export async function loadCheckoutArt():Promise<Artwork>{
  const [opening,closing]=await Promise.all([artwork('checkout-abertura.jpg'),artwork('checkout-encerramento.jpg')]);
  return {opening,closing};
}

function abbreviate(text:string,limit:number){
  return text.length>limit?text.slice(0,limit-1)+'…':text;
}

function examples(items:string[],limit:number){
  if(!items.length)return '—';
  return `${abbreviate(items[0],limit)}${items.length>1?` (+${items.length-1})`:''}`;
}

function table(s:DeckSlide,head:string[],rows:TableValue[][],widths:number[],x=.55,y=1.17,rowH=.36,fontSize=11){
  const header=head.map(value=>({text:value,options:{bold:true,color:white,fill:{color:blue}}}));
  const bodyRows=rows.map((row,i)=>row.map(value=>typeof value==='string'
    ? {text:value,options:{fill:{color:i%2?'EFF2F6':white}}}
    : {text:value.text,options:{color:value.color,fill:{color:value.fill},bold:true}}));
  s.addTable([header,...bodyRows],{x,y,w:widths.reduce((sum,w)=>sum+w,0),colW:widths,rowH,
    color:ink,fontFace:body,fontSize,border:{type:'solid',color:'52606E',pt:.65},margin:[.04,.07,.04,.07]});
}

const productionWidths=[1.65,.75,1.10,1.08,1.02,1.02,1.98,1.98,1.19];

export function buildDailyDeck(report:WeeklyReport){
  const deck=new PptxGenJS();
  deck.layout='LAYOUT_WIDE';
  deck.author='Sistema de Planejamento';
  deck.title=`Resumo diário por equipe · ${reportDate(report.start)}`;
  const { totals }=report;
  const number=(value:number)=>reportNumber.format(value);
  const money=(cents:number)=>reportMoney.format(cents/100);
  for(let start=0;start<report.teams.length;start+=14){
    const s=deck.addSlide();
    s.background={color:white};
    s.addText('UPS e valores por equipe — LITORAL NORTE',{x:.55,y:.20,w:12.2,h:.52,fontFace:serif,fontSize:26,color:ink,bold:true,margin:0});
    s.addText(`${reportDate(report.start)} · ${number(totals.executed)} serviços executados · ${money(totals.executed_price_cents)} produzidos`,
      {x:.55,y:.76,w:12.2,h:.30,fontFace:body,fontSize:12,color:muted,margin:0});
    const rows=report.teams.slice(start,start+14).map(team=>productionRow(team.team,team));
    if(start+14>=report.teams.length)rows.push(productionRow('Total do dia',totals,true));
    table(s,productionHeadings,rows,productionWidths,.55,1.20,.32,10);
    s.addText(`Total do dia: ${number(totals.executed_ups)} UPS executadas. O valor produzido soma as ordens com retorno Executado.`,
      {x:.55,y:6.36,w:12.2,h:.25,fontFace:body,fontSize:11,color:muted,margin:0});
    s.addText(`${number(totals.executed_without_total)} executada(s) fora do valor produzido por falta de valor ou metragem.`,
      {x:.55,y:6.65,w:12.2,h:.25,fontFace:body,fontSize:10,color:muted,margin:0});
  }
  return deck;
}

export function buildWeeklyDeck(report:WeeklyReport,art:Artwork){
  const deck=new PptxGenJS();
  deck.layout='LAYOUT_WIDE';
  deck.author='Sistema de Planejamento';
  deck.title=`Check-out Litoral Norte · Semana ${report.week}/${report.year}`;
  const {totals}=report;
  const teams=[...report.teams].sort((a,b)=>a.team.localeCompare(b.team,'pt-BR'));
  const period=`${reportDate(report.start)} a ${reportDate(report.end)}`;
  const caption=`Semana ${report.week}/${report.year} · ${period}`;
  const format=(value:number)=>reportNumber.format(value);
  const money=(cents:number)=>reportMoney.format(cents/100);
  const rate=(amount:number,max:number)=>max?new Intl.NumberFormat('pt-BR',{style:'percent',maximumFractionDigits:2}).format(amount/max):'—';
  const awaiting=(row:WeeklyMetrics)=>row.no_return+row.reschedule+row.other;
  const priceNote='Valor de referência por programação. Preços por metro sem metragem e serviços sem correspondência ficam fora da soma.';
  const sectorTotals=new Map<string,{scheduled:number;executed:number;extra:number;extraExecuted:number}>();
  for(const team of teams){
    const name=reportSector(team.team);
    const group=sectorTotals.get(name)||{scheduled:0,executed:0,extra:0,extraExecuted:0};
    group.scheduled+=team.scheduled;
    group.executed+=team.executed;
    group.extra+=team.extra;
    group.extraExecuted+=team.extra_executed;
    sectorTotals.set(name,group);
  }
  const sectors=Array.from(sectorTotals.entries()).filter(([,v])=>v.scheduled||v.extra);
  const reasons=report.reasons.slice(0,5).map(item=>({...item,label:abbreviate(item.label,27)}));
  const otherReasons=report.reasons.slice(5).reduce((sum,item)=>sum+item.count,0);
  if(otherReasons)reasons.push({label:'Demais motivos',count:otherReasons});

  function text(s:DeckSlide,value:string,x:number,y:number,w:number,h:number,size:number,color=ink,bold=false,fontFace=body,align:'left'|'center'='left'){
    s.addText(value,{x,y,w,h,fontSize:size,color,bold,fontFace,align,margin:0,valign:'middle'});
  }

  function slide(title:string,subtitle=caption){
    const s=deck.addSlide();
    s.background={color:white};
    text(s,title,.55,.20,12.20,.52,26,ink,true,serif);
    text(s,subtitle,.55,.76,12.20,.31,12,muted);
    return s;
  }

  function photo(data:string){
    const s=deck.addSlide();
    s.addImage({data,x:0,y:0,w:13.333,h:7.5});
    return s;
  }

  function metric(s:DeckSlide,label:string,value:string,x:number,y:number,w:number,h:number,tone:readonly [string,string],dark=false){
    s.addShape(deck.ShapeType.roundRect,{x,y,w,h,rectRadius:.06,
      line:{color:dark?tone[0]:'768393',width:dark?0:.75},fill:{color:tone[0]}});
    text(s,value,x+.09,y+.11,w-.18,h*.45,22,tone[1],true,serif,'center');
    text(s,label,x+.09,y+h*.56,w-.18,h*.30,11,dark?'CBDCE8':tone[1],false,body,'center');
  }

  function metricRow(s:DeckSlide,values:[string,string][],y:number,dark=false){
    values.forEach(([label,value],i)=>metric(s,label,value,.55+i*3.07,y,2.91,.84,
      dark?['0E5E80',white]:tones[i],dark));
  }

  function reasonChart(s:DeckSlide,x:number,y:number,w:number,h:number,pie=false){
    if(!reasons.length){
      text(s,'Nenhum motivo de não execução registrado.',x,y,w,h,13,muted,false,body,'center');
      return;
    }
    s.addChart(pie?deck.ChartType.pie:deck.ChartType.doughnut,[{name:'Não executados',labels:reasons.map(r=>r.label),values:reasons.map(r=>r.count)}],{
      x,y,w,h,chartColors,showLegend:true,legendPos:'r',legendFontFace:body,legendFontSize:10,
      showValue:true,showPercent:false,dataLabelPosition:'bestFit',dataLabelColor:ink,
    });
  }

  photo(art.opening);

  const section=deck.addSlide();
  section.background={color:blue};
  text(section,'S E C C I O N A L',.74,2.52,11.85,.26,16,'A9CBE0');
  text(section,'LITORAL NORTE',.74,2.9,11.85,.77,52,white,true,serif);
  text(section,`${caption} · ${teams.filter(team=>team.team).length} equipes · ${format(totals.scheduled)} programações`,.74,3.89,11.85,.32,15,'CBDCE8');
  const scheduledCards:[string,string][]=[
    ['Programados',format(totals.scheduled)],['Executados',format(totals.executed)],
    ['Não executados',format(totals.not_executed)],['Aguardando / outros',format(awaiting(totals))],
  ];
  metricRow(section,scheduledCards,4.47,true);

  const summary=slide('Resumo — LITORAL NORTE',`${caption} · serviços programados`);
  metricRow(summary,scheduledCards,1.20);
  text(summary,'Demandas extras com data de conclusão',.55,2.13,12,.26,12,muted);
  metricRow(summary,[
    ['Demandas datadas',format(totals.extra)],['Executadas',format(totals.extra_executed)],
    ['Outras situações',format(totals.extra_other)],['Aguardando',format(totals.extra_pending)],
  ],2.48);
  text(summary,'Motivos de não execução',.56,3.51,6,.30,14,blue,false,body,'center');
  text(summary,'Programados e executados por setor',6.77,3.51,6,.30,14,blue,false,body,'center');
  reasonChart(summary,.56,3.86,6,3.34);
  if(sectors.length){
    summary.addChart(deck.ChartType.bar,[
      {name:'Programados',labels:sectors.map(([k])=>k),values:sectors.map(([,v])=>v.scheduled)},
      {name:'Executados',labels:sectors.map(([k])=>k),values:sectors.map(([,v])=>v.executed)},
    ],{x:6.78,y:3.86,w:5.98,h:3.34,barDir:'col',barGrouping:'clustered',chartColors:['70AD47','5B9BD5'],
      showLegend:true,legendPos:'b',legendFontFace:body,legendFontSize:10,catAxisLabelFontSize:10,
      valAxisMinVal:0,showValue:true,dataLabelPosition:'outEnd',dataLabelFormatCode:'#,##0'});
  }else{
    text(summary,'Sem programações nesta semana.',6.78,3.86,5.98,3.34,13,muted,false,body,'center');
  }

  function teamStatus(start:number){
    const group=teams.slice(start,start+14);
    const status=slide('Status por equipe — LITORAL NORTE',`${caption} · equipes ${start+1} a ${start+group.length} de ${teams.length}`);
    table(status,['Equipe','Set.','Prog','Exec','Não','Agu','Disponibilidade','Observação','Nº componente','Ocorrência'],
      group.map(team=>[
        team.team||'Sem equipe',reportSector(team.team),format(team.scheduled),format(team.executed),format(team.not_executed),
        format(awaiting(team)),team.unavailable_days?`${team.unavailable_days} dia(s)`:'Disponível',
        examples(team.reasons,28),examples(team.components,18),examples(team.occurrences,17),
      ]),[1.55,.70,.56,.56,.56,.65,1.52,2.20,1.74,2.16],.55,1.20,.36,10);
    text(status,'“Agu” reúne as programações sem retorno, a reprogramar ou com outro status. Observação e códigos exibem o item mais frequente.',.55,6.92,12.22,.25,10,muted);
  }

  teamStatus(0);

  const detail=slide('Setor × serviços programados — LITORAL NORTE');
  metric(detail,'Programados',format(totals.scheduled),.55,1.20,2.57,.79,tones[0]);
  metric(detail,'Executados',format(totals.executed),3.25,1.20,2.57,.79,tones[1]);
  metric(detail,'Aproveitamento',executionRate(totals),5.95,1.20,2.57,.79,tones[1]);
  metric(detail,'Pendentes / outros',format(awaiting(totals)),8.65,1.20,2.57,.79,tones[3]);
  text(detail,'Não executados',.52,2.16,6,.30,14,blue,true,body,'center');
  reasonChart(detail,.55,2.56,6,3.98,true);
  table(detail,['Setor','Prog','Exec','Taxa'],
    sectors.map(([key,value])=>[key,format(value.scheduled),format(value.executed),rate(value.executed,value.scheduled)]),
    [2.18,.96,.96,1.76],6.7,2.48,.32,10);
  table(detail,['Demandas extras','Datadas','Exec','Taxa'],
    sectors.filter(([,v])=>v.extra).map(([key,value])=>[key,format(value.extra),format(value.extraExecuted),rate(value.extraExecuted,value.extra)]),
    [2.18,.96,.96,1.76],6.7,5.08,.30,10);

  for(let start=0;start<teams.length;start+=14){
    const group=teams.slice(start,start+14);
    const values=slide('UPS e valores por equipe — LITORAL NORTE',
      `${caption} · ${format(totals.executed)} serviços executados · ${money(totals.executed_price_cents)} produzidos`);
    table(values,productionHeadings,group.map(team=>productionRow(team.team,team)),productionWidths,.55,1.20,.33,10);
    text(values,`Total da semana: ${format(totals.executed_ups)} UPS executadas. O valor produzido considera as ordens com retorno Executado.`,.55,6.27,12.2,.26,11,muted);
    text(values,`${format(totals.executed_without_total)} executada(s) fora do valor produzido por falta de valor ou metragem.`,.55,6.58,12.2,.25,10,muted);
  }

  for(let start=14;start<teams.length;start+=14)teamStatus(start);

  const days=slide('Programação diária — LITORAL NORTE');
  table(days,['Data','Prog','Exec','UPS','Valor de referência','Extras','Equipes indisponíveis'],
    [...report.days.map(day=>[reportDate(day.date),format(day.scheduled),format(day.executed),format(day.ups),money(day.price_cents),format(day.extra),format(day.unavailable_days)]),
     ['Total da semana',format(totals.scheduled),format(totals.executed),format(totals.ups),money(totals.price_cents),format(totals.extra),format(totals.unavailable_days)]],
    [2.08,1.05,1.05,1.58,2.58,1.04,2.82],.55,1.20,.40,11);
  text(days,priceNote,.55,5.15,12.2,.35,11,muted);
  text(days,`${format(totals.overdue)} programações em dias anteriores a hoje seguem sem retorno.`,.55,5.58,12.2,.28,11,muted);

  const goals=report.goals;
  const goalCounts={met:0,below:0,partial:0};
  for(const goal of goals){
    for(const day of report.days){
      const {tone}=goalStatus(goal.target_cents,goal.days[day.date]);
      if(tone!=='none')goalCounts[tone]++;
    }
  }
  for(let start=0;start<goals.length;start+=12){
    const group=goals.slice(start,start+12);
    const progress=slide('Metas diárias por equipe — LITORAL NORTE',`${caption} · ${goalCounts.met} dias atingidos · ${goalCounts.below} abaixo · ${goalCounts.partial} parciais`);
    table(progress,['Equipe','Meta diária',`Meta (${report.goal_workdays} dias)`,...report.days.map(day=>reportDate(day.date).slice(0,5)),'Atingidos'],
      group.map(goal=>{
        let met=0;
        const days=report.days.map(day=>{
          const value=goal.days[day.date];
          const {tone}=goalStatus(goal.target_cents,value);
          if(tone==='none')return '—';
          const text=`${money(value.cents)}\n${goalPercent(value.cents,goal.target_cents)}`;
          if(tone==='met'){met++;return {text,color:'17693A',fill:'DDEFD6'};}
          if(tone==='partial')return {text:text+'*',color:'79500A',fill:'FFF1C6'};
          return {text,color:'9B2D22',fill:'FBE2DE'};
        });
        return [goal.team,money(goal.target_cents),money(goal.target_cents*report.goal_workdays),...days,format(met)];
      }),[1.54,1.27,1.45,1.01,1.01,1.01,1.01,1.01,1.01,1.01,.90],.55,1.20,.40,9);
    text(progress,'Cada dia mostra o valor programado e o percentual da meta. Verde: atingida. Vermelho: abaixo. Âmbar (*): parcial. Travessão: sem programação.',.55,6.43,12.2,.30,10,muted);
    text(progress,`A meta mensal é a diária multiplicada por ${report.goal_workdays} dias trabalhados. O atingimento usa o valor de referência programado.`,.55,6.82,12.2,.26,10,muted);
  }

  const closing=photo(art.closing);
  metric(closing,'UPS programadas',format(totals.ups),.62,5.95,2.65,1.00,['06473F',white],true);
  metric(closing,'Serviços executados',format(totals.executed),3.44,5.95,2.65,1.00,['06473F',white],true);
  return deck;
}

// A arte é local. O PPTX recebe uma imagem incorporada e texto editável.
async function litoralCover(){
 const image=new Image();
 image.src=new URL('./reports/litoral.svg',import.meta.url).href;
 await image.decode();
 const canvas=document.createElement('canvas');
 canvas.width=1600;
 canvas.height=900;
 canvas.getContext('2d')!.drawImage(image,0,0,canvas.width,canvas.height);
 return canvas.toDataURL('image/png');
}

export async function buildMeetingDeck(report:WeeklyReport,pages:Slide[]){
 const deck=new PptxGenJS();
 deck.layout='LAYOUT_WIDE';
 deck.author='Sistema de Planejamento';
 deck.title=reportTitle(report)+' · '+period(report);
 for(const page of pages){
  const s=deck.addSlide();
  const cover=page.group==='cover';
  s.background={color:cover?'0B3448':'F3F7FA'};
  function label(value:string,x:number,y:number,w:number,h:number,size:number,bold=false,color=ink){
   s.addText(value,{x,y,w,h,fontFace:body,fontSize:size,bold,color,margin:0,fit:'shrink'});
  }
  if(cover){
   s.addImage({data:await litoralCover(),x:0,y:0,w:13.3333,h:7.5});
   label('LITORAL NORTE',.8,.8,5,.5,17,true,white);
   s.addText(page.title.replace(' ','\n'),{x:.8,y:1.95,w:6.1,h:2.7,fontFace:serif,fontSize:55,color:white,margin:0,fit:'shrink'});
   label(page.note,.8,4.8,7,page.note.includes('\n')?.9:.6,20,true,white);
   label('Manutenção · '+report.teams.filter(x=>x.extra||x.scheduled).length+' equipes com atividade',.8,6,6,.5,15,false,white);
   continue;
  }
  label('LITORAL NORTE   /   '+period(report),.65,.36,12,.42,14,true,blue);
  label(page.title,.65,.9,12,.64,30,true);
  if(page.rows?.length&&page.columns){
   const widths=page.columns.map(()=>12/page.columns!.length);
   table(s,page.columns,page.rows,widths,.65,1.9,.53,15);
  }
  page.facts?.forEach(([name,value],idx)=>{
   const x=.7+idx%2*6.05,y=2.2+Math.floor(idx/2)*1.95;
   label(name,x,y,5.8,.4,18,false,muted);
   label(value,x,y+.5,5.8,.72,31,true,blue);
  });
  page.bars?.forEach((bar,i)=>{
   const y=page.bars!.length<=2?2.5+i*1.55:1.8+i*.88;
   label(abbreviate(bar.name,56),.65,y,7.55,.42,16,true);
   label(bar.value,8.32,y,4.4,.42,16,true,blue);
   const rect=(w:number,color:string)=>s.addShape(deck.ShapeType.rect,{x:.65,y:y+.5,w,h:.12,fill:{color},line:{transparency:100}});
   rect(12,'DDE7EF');
   if(bar.ratio>0)rect(Math.min(1,bar.ratio)*12,'137D75');
  });
  if(!page.rows?.length&&!page.facts?.length&&!page.bars?.length)label('Nenhum registro neste período.',.65,3,12,.65,20);
  label(page.note,.65,6.42,12,.75,14,false,muted);
 }
 return deck;
}
