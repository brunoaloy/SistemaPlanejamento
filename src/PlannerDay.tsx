import {Fragment} from 'react';
import {ArrowRight,ClipboardCheck} from 'lucide-react';

type DayCell={total:number;off?:string;extra?:number;shutdown?:boolean;cents?:number;unpriced?:number};
export type PlannerDayData={today:string;days:string[];unscheduled:number;schedule:{team:string;planner?:string;days:DayCell[]}[]};
const number=new Intl.NumberFormat('pt-BR');
const reais=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL',maximumFractionDigits:0});
// Soma de um dia; os valores só vêm para quem pode vê-los.
export const sumDay=(schedule:PlannerDayData['schedule'],index:number)=>schedule.reduce((sum,team)=>({total:sum.total+team.days[index].total,extra:sum.extra+(team.days[index].extra||0),cents:sum.cents+(team.days[index].cents||0),unpriced:sum.unpriced+(team.days[index].unpriced||0)}),{total:0,extra:0,cents:0,unpriced:0});
const weekday=new Intl.DateTimeFormat('pt-BR',{weekday:'long'});
const shortDay=new Intl.DateTimeFormat('pt-BR',{day:'2-digit',month:'2-digit'});
const dateOf=(value:string)=>new Date(value+'T12:00:00');
const dayName=(day:string,today:string)=>{const name=day===today?'hoje':weekday.format(dateOf(day)).replace('-feira','');return name[0].toUpperCase()+name.slice(1)};

// Meu dia do programador: quantos serviços cada equipe dele tem por dia.
export default function PlannerDay({data,onOpenDay,onOpenPending}:{data:PlannerDayData;onOpenDay:(day:string)=>void;onOpenPending:()=>void}){
 const {days,schedule,today}=data;
 if(!schedule.length)return <section className="panel"><p className="my-day-empty">Nenhuma equipe vinculada à sua conta. Peça a um administrador para vincular em Usuários &gt; Permissões.</p></section>;
 const totals=days.map((_,index)=>sumDay(schedule,index));
 const values=schedule[0].days[0].cents!==undefined;
 // As demandas extras entram na contagem; o valor continua sendo só dos serviços, como no Calendário.
 const amount=(day:DayCell)=><>{!!day.extra&&<small className="planner-extra">{day.extra===1?'inclui 1 extra':`inclui ${day.extra} extras`}</small>}{values&&day.total>(day.extra||0)&&<small className="planner-value" title={day.unpriced?`${day.unpriced} sem valor no catálogo ou por metro`:undefined}>{day.unpriced===day.total-(day.extra||0)?'sem valor':reais.format((day.cents||0)/100)}</small>}</>;
 return <>
  <section className="panel planner-week">
   <div className="my-day-head"><h3>{values?'Serviços e valor programado por equipe':'Programação por equipe'}</h3></div>
   <div className="tablewrap"><table>
    <thead><tr><th scope="col">Equipe</th>{days.map(day=><th key={day} scope="col" data-today={day===today}><button type="button" title="Abrir no calendário" onClick={()=>onOpenDay(day)}>{dayName(day,today)}<small>{shortDay.format(dateOf(day))}</small></button></th>)}</tr></thead>
    <tbody>{schedule.map((team,position)=><Fragment key={team.team}>{team.planner!==undefined&&team.planner!==schedule[position-1]?.planner&&<tr className="planner-owner"><th scope="rowgroup">{team.planner||'Sem programador'}</th>{days.map((day,index)=><td key={day} data-today={day===today}>{(sum=><>{number.format(sum.total)}{amount(sum)}</>)(sumDay(schedule.filter(item=>item.planner===team.planner),index))}</td>)}</tr>}<tr><th scope="row">{team.team}</th>{team.days.map((day,index)=><td key={days[index]} data-today={days[index]===today} data-empty={!day.total&&!day.shutdown}>{number.format(day.total)}{amount(day)}{day.shutdown&&<small className="planner-shutdown">Desligamento</small>}{day.off&&<small>{day.off}</small>}</td>)}</tr></Fragment>)}</tbody>
    <tfoot><tr><th scope="row">Total</th>{totals.map((total,index)=><td key={days[index]} data-today={days[index]===today}>{number.format(total.total)}{amount(total)}</td>)}</tr></tfoot>
   </table></div>
  </section>
  {data.unscheduled>0&&<section className="panel my-day-notes"><button type="button" onClick={onOpenPending}><ClipboardCheck size={17}/><span>{data.unscheduled===1?'1 ordem das suas equipes sem data':number.format(data.unscheduled)+' ordens das suas equipes sem data'}</span><ArrowRight size={15}/></button></section>}
 </>;
}