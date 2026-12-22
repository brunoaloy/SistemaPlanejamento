import {Fragment} from 'react';
import {ArrowRight,ClipboardCheck} from 'lucide-react';

export type PlannerDayData={today:string;days:string[];unscheduled:number;schedule:{team:string;planner?:string;days:{total:number;off:string}[]}[]};
const number=new Intl.NumberFormat('pt-BR');
const weekday=new Intl.DateTimeFormat('pt-BR',{weekday:'long'});
const shortDay=new Intl.DateTimeFormat('pt-BR',{day:'2-digit',month:'2-digit'});
const dateOf=(value:string)=>new Date(value+'T12:00:00');
const dayName=(day:string,today:string)=>{const name=day===today?'hoje':weekday.format(dateOf(day)).replace('-feira','');return name[0].toUpperCase()+name.slice(1)};

// Meu dia do programador: quantos serviços cada equipe dele tem por dia.
export default function PlannerDay({data,onOpenDay,onOpenPending}:{data:PlannerDayData;onOpenDay:(day:string)=>void;onOpenPending:()=>void}){
 const {days,schedule,today}=data;
 if(!schedule.length)return <section className="panel"><p className="my-day-empty">Nenhuma equipe vinculada à sua conta. Peça a um administrador para vincular em Usuários &gt; Permissões.</p></section>;
 const totals=days.map((_,index)=>schedule.reduce((sum,team)=>sum+team.days[index].total,0));
 return <>
  <section className="panel planner-week">
   <div className="my-day-head"><h3>Programação por equipe</h3></div>
   <div className="tablewrap"><table>
    <thead><tr><th scope="col">Equipe</th>{days.map(day=><th key={day} scope="col" data-today={day===today}><button type="button" title="Abrir no calendário" onClick={()=>onOpenDay(day)}>{dayName(day,today)}<small>{shortDay.format(dateOf(day))}</small></button></th>)}</tr></thead>
    <tbody>{schedule.map((team,position)=><Fragment key={team.team}>{team.planner!==undefined&&team.planner!==schedule[position-1]?.planner&&<tr className="planner-owner"><th scope="rowgroup">{team.planner||'Sem programador'}</th>{days.map((day,index)=><td key={day} data-today={day===today}>{number.format(schedule.filter(item=>item.planner===team.planner).reduce((sum,item)=>sum+item.days[index].total,0))}</td>)}</tr>}<tr><th scope="row">{team.team}</th>{team.days.map((day,index)=><td key={days[index]} data-today={days[index]===today} data-empty={!day.total}>{number.format(day.total)}{day.off&&<small>{day.off}</small>}</td>)}</tr></Fragment>)}</tbody>
    <tfoot><tr><th scope="row">Total</th>{totals.map((total,index)=><td key={days[index]} data-today={days[index]===today}>{number.format(total)}</td>)}</tr></tfoot>
   </table></div>
  </section>
  {data.unscheduled>0&&<section className="panel my-day-notes"><button type="button" onClick={onOpenPending}><ClipboardCheck size={17}/><span>{data.unscheduled===1?'1 ordem das suas equipes sem data':number.format(data.unscheduled)+' ordens das suas equipes sem data'}</span><ArrowRight size={15}/></button></section>}
 </>;
}