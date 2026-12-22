import {useEffect,useState} from 'react';
import {ArrowRight,CalendarDays,CheckCircle2,ClipboardCheck,Inbox,MessageSquare} from 'lucide-react';
import {br} from './calendarDates';
import PlannerDay,{sumDay,type PlannerDayData} from './PlannerDay';

type Missing={id:number;execution_order:string;team_code:string;scheduled_date:string;days_late:number;siga_status:string};
type TeamDay={team:string;total:number;returned:number};
type MyDayData={
 plan:PlannerDayData|null;
 today:string;missing_total:number;missing_siga_done:number;missing:Missing[];teams:TeamDay[];
 extra_today:number;next_date:string;next_total:number;next_empty:string[];unscheduled:number;
 unavailable:{team:string;type:string}[];tickets:number|null;
};
const number=new Intl.NumberFormat('pt-BR');
const money=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const longDay=new Intl.DateTimeFormat('pt-BR',{weekday:'long',day:'numeric',month:'long'});
const weekday=new Intl.DateTimeFormat('pt-BR',{weekday:'long'});
const dateOf=(value:string)=>new Date(value+'T12:00:00');
const plural=(total:number,one:string,many:string)=>`${number.format(total)} ${total===1?one:many}`;
export function greeting(name:string){const hour=new Date().getHours();return (hour<12?'Bom dia':hour<18?'Boa tarde':'Boa noite')+', '+name.split(' ')[0]}
export function todayLabel(){const text=longDay.format(new Date());return text[0].toUpperCase()+text.slice(1)}

// Tela inicial: só o que pede ação hoje, com o botão de resolver ao lado.
export default function MyDay({canReturn,chatUnread,editorOpen,onNavigate,onOpenOrder,onReturn,onOpenDay}:{
 canReturn:boolean;chatUnread:number;editorOpen:boolean;
 onNavigate:(section:string)=>void;onOpenOrder:(id:number)=>void;onReturn:(id:number)=>void;onOpenDay:(day:string)=>void;
}){
 const [data,setData]=useState<MyDayData|null>(null);
 const [planner,setPlanner]=useState<PlannerDayData|null>(null);
 const [error,setError]=useState('');
 const [revision,setRevision]=useState(0);
 // Atualiza a cada minuto e assim que a janela de lançamento fecha.
 useEffect(()=>{
  if(editorOpen)return;
  const controller=new AbortController();
  async function load(){
   try{
    const response=await fetch('/api/my-day',{signal:controller.signal});
    const result=await response.json();
    if(!response.ok)throw Error(result.error||'Não foi possível carregar o seu dia.');
    if(result.schedule)setPlanner(result);else setData(result);setError('');
   }catch(failure){if(!controller.signal.aborted)setError(failure instanceof Error?failure.message:'Não foi possível carregar o seu dia.')}
  }
  void load();const timer=window.setInterval(()=>void load(),60000);
  return ()=>{controller.abort();window.clearInterval(timer)};
 },[editorOpen,revision]);

 const total=data?.teams.reduce((sum,team)=>sum+team.total,0)??0;
 const returned=data?.teams.reduce((sum,team)=>sum+team.returned,0)??0;
 const nextName=data?weekday.format(dateOf(data.next_date)).replace('-feira',''):'';
 const plan=data?.plan?.schedule[0]?.days[0].cents===undefined?null:data?.plan;
 const [valueToday,valueNext]=[0,1].map(index=>plan?sumDay(plan.schedule,index):null);
 const notes=!data?[]:[
  ...(chatUnread?[{icon:MessageSquare,text:plural(chatUnread,'mensagem nova no chat','mensagens novas no chat'),action:()=>onNavigate('Chat dos admins')}]:[]),
  ...(data.tickets?[{icon:Inbox,text:plural(data.tickets,'chamado aberto','chamados abertos'),action:()=>onNavigate('Relatos')}]:[]),
  ...(data.unscheduled?[{icon:ClipboardCheck,text:plural(data.unscheduled,'ordem sem equipe ou data','ordens sem equipe ou data'),action:()=>onNavigate('Pendências')}]:[]),
 ];

 return <div className="my-day">

  {error&&<div className="notice" role="alert">{error}<button type="button" onClick={()=>setRevision(value=>value+1)}>Tentar novamente</button></div>}
  {!data&&!planner&&!error&&<div className="my-day-numbers" role="status" aria-label="Carregando">{[0,1,2].map(item=><div key={item} className="workspace-skeleton" style={{height:116}}/>)}</div>}
  {planner&&<PlannerDay data={planner} onOpenDay={onOpenDay} onOpenPending={()=>onNavigate('Pendências')}/>}
  {data&&<>
   <section className="my-day-numbers" data-values={!!valueToday} aria-label="Resumo">
    <button type="button" data-tone={data.missing_total?'warning':'success'} onClick={()=>onNavigate('Pendências')}>
     <span>Retornos para lançar</span><strong>{number.format(data.missing_total)}</strong>
     <small>{data.missing_siga_done?plural(data.missing_siga_done,'já concluído no SIGA','já concluídos no SIGA'):data.missing_total?'De dias anteriores':'Tudo em dia'}</small>
    </button>
    <button type="button" onClick={()=>onOpenDay(data.today)}>
     <span>Serviços de hoje</span><strong>{number.format(total)}</strong>
     <small>{total?plural(returned,'com retorno','com retorno'):'Nenhum programado'}{data.extra_today>0&&<><br/>{plural(data.extra_today,'demanda extra incluída','demandas extras incluídas')}</>}</small>
    </button>
    <button type="button" onClick={()=>onOpenDay(data.next_date)}>
     <span>Programados para {nextName}</span><strong>{number.format(data.next_total)}</strong>
     <small>{data.next_empty.length?plural(data.next_empty.length,'equipe sem serviço','equipes sem serviço'):'Todas as equipes com serviço'}</small>
    </button>
    {valueToday&&valueNext&&<button type="button" className="my-day-value" onClick={()=>onOpenDay(data.today)}>
     <span>Valor programado hoje</span><strong>{money.format(valueToday.cents/100)}</strong>
     <small>{nextName[0].toUpperCase()+nextName.slice(1)}: {money.format(valueNext.cents/100)}{valueToday.unpriced>0&&<><br/>{plural(valueToday.unpriced,'serviço de hoje sem valor','serviços de hoje sem valor')}</>}</small>
    </button>}
   </section>
   {data.plan&&<PlannerDay data={{...data.plan,unscheduled:0}} onOpenDay={onOpenDay} onOpenPending={()=>onNavigate('Pendências')}/>}
   <div className="my-day-columns">
    <section className="panel my-day-list">
     <div className="my-day-head"><h3>Retornos para lançar</h3>{data.missing_total>data.missing.length&&<button type="button" className="my-day-link" onClick={()=>onNavigate('Pendências')}>Ver todos <ArrowRight size={15}/></button>}</div>
     {data.missing.length?<ul>{data.missing.map(item=><li key={item.id}>
      <div><b>{item.execution_order}</b><small>{item.team_code||'Sem equipe'} · {br(item.scheduled_date)}</small></div>
      {item.siga_status==='concluído'?<span className="my-day-tag" data-tone="success">Concluído no SIGA</span>:<span className="my-day-tag">{plural(item.days_late,'dia','dias')}</span>}
      <button type="button" onClick={()=>canReturn?onReturn(item.id):onOpenOrder(item.id)}>{canReturn?'Lançar':'Abrir'}</button>
     </li>)}</ul>:<p className="my-day-empty"><CheckCircle2 size={20}/> Nenhum retorno atrasado.</p>}
    </section>
    <div className="my-day-side">
     <section className="panel my-day-teams">
      <div className="my-day-head"><h3>Equipes hoje</h3><button type="button" className="my-day-link" onClick={()=>onOpenDay(data.today)}><CalendarDays size={15}/> Calendário</button></div>
      {data.teams.length?<ul>{data.teams.map(team=><li key={team.team}><span>{team.team}</span><i aria-hidden="true"><b style={{width:team.returned/team.total*100+'%'}}/></i><small>{team.returned} de {team.total}</small></li>)}</ul>:<p className="my-day-empty">Nenhum serviço programado para hoje.</p>}
      {data.teams.length>0&&<p className="my-day-foot">Serviços com retorno lançado.</p>}
      {data.unavailable.length>0&&<p className="my-day-foot">Indisponíveis: {data.unavailable.map(item=>`${item.team} (${item.type})`).join(', ')}.</p>}
     </section>
     {notes.length>0&&<section className="panel my-day-notes"><div className="my-day-head"><h3>Também precisa de atenção</h3></div>
      {notes.map(({icon:Icon,text,action})=><button key={text} type="button" onClick={action}><Icon size={17}/><span>{text}</span><ArrowRight size={15}/></button>)}
     </section>}
    </div>
   </div>
  </>}
 </div>;
}
