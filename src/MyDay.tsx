import {useEffect,useState} from 'react';
import {ArrowRight,CheckCircle2,Cloud,CloudLightning,CloudRain,CloudSun,Sun,Users} from 'lucide-react';
import {br} from './calendarDates';
import Fold from './mobile/Fold';
import PlannerDay,{type PlannerDayData} from './PlannerDay';
import {teamKind,teamLetter} from './teamKinds';
import Efficiency,{efficiencyAlert,type EfficiencyData} from './Efficiency';
import SheetCheck,{sheetTotal,type SheetSummary} from './SheetCheck';

type Missing={id:number;execution_order:string;team_code:string;scheduled_date:string;days_late:number;description:string};
type Row={team:string;today:number;returned:number;next:number;week:number;week_returned:number;off:string;next_off:string;shutdown:boolean;next_shutdown:boolean;goal_cents?:number|null;cents?:number};
type WeatherDay={min:number;max:number;kind:keyof typeof SKY;when:string[];periods:Record<string,string>};
type Weather={city:string;today:WeatherDay;tomorrow:WeatherDay|null};
type Overview={efficiency?:EfficiencyData|null;value?:{cents:number;unpriced:number}[];weather?:Weather|null;rows:Row[];goal?:{cents:number;teams:number};next_date:string;shutdowns_without_si:{date:string;teams:string[];orders:string[]}[];extras_waiting:number;received:number;given_back:number;unscheduled:number;today:string};
type MyDayData=Overview&{
 review_count?:number;backup_warning?:string;login_ready?:boolean;sheet_check?:SheetSummary|null;
 plan:PlannerDayData|null;
 missing_total:number;missing_since:string;missing:Missing[];next_total:number;tickets:number|null;extra_today:number;
};
type PlannerData=Overview&PlannerDayData;
const number=new Intl.NumberFormat('pt-BR');
const money=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const reais=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL',maximumFractionDigits:0});
const longDay=new Intl.DateTimeFormat('pt-BR',{weekday:'long',day:'numeric',month:'long'});
const weekday=new Intl.DateTimeFormat('pt-BR',{weekday:'long'});
const percent=(cents:number,goal:number)=>Math.floor(cents/goal*100)+'%';
const dateOf=(value:string)=>new Date(value+'T12:00:00');
const plural=(total:number,one:string,many:string)=>`${number.format(total)} ${total===1?one:many}`;
const capital=(text:string)=>text[0].toUpperCase()+text.slice(1);
export function greeting(name:string){const hour=new Date().getHours();return (hour<12?'Bom dia':hour<18?'Boa tarde':'Boa noite')+', '+name.split(' ')[0]}
export function todayLabel(){return capital(longDay.format(new Date()))}
// O próximo dia útil só é "amanhã" quando é mesmo o dia seguinte.
function nextLabel(data:Overview){return dateOf(data.next_date).getTime()-dateOf(data.today).getTime()<30*3600000?'amanhã':weekday.format(dateOf(data.next_date)).replace('-feira','')}

const SKY={sun:[Sun,'Sol'],part:[CloudSun,'Poucas nuvens'],cloud:[Cloud,'Nublado'],rain:[CloudRain,'Chuva'],storm:[CloudLightning,'Chuva com trovoada']} as const;
const PERIODS:Record<string,[string,string]>={manha:['Manhã','de manhã'],tarde:['Tarde','à tarde'],noite:['Noite','à noite'],dia:['Dia','']};
const sky=(day:WeatherDay)=>[SKY[day.kind][1],day.when.map(name=>PERIODS[name]?.[1]).join(' e ')].filter(Boolean).join(' ');
const detail=(title:string,day:WeatherDay)=>`${title}: ${day.min}° a ${day.max}°\n`+Object.entries(day.periods).map(([name,text])=>`${PERIODS[name]?.[0]||name}: ${text}`).join('\n');

// Previsão do INMET, só para consulta. Some da faixa se o servidor não conseguir buscar.
function WeatherCell({weather}:{weather:Weather}){
 const {today,tomorrow}=weather,Icon=SKY[today.kind][0];
 return <div className="day-weather" data-kind={today.kind} title={[detail(`Hoje em ${weather.city}`,today),tomorrow&&detail('Amanhã',tomorrow),'Fonte: INMET'].filter(Boolean).join('\n\n')}>
  <Icon size={30} aria-hidden="true"/><div><b>{today.min}° a {today.max}° · {weather.city}</b><span>{sky(today)}</span>{tomorrow&&<small>Amanhã: {tomorrow.min}° a {tomorrow.max}°, {sky(tomorrow).toLowerCase()}</small>}</div></div>;
}

function Progress({label,done,total,tone}:{label:string;done:number;total:number;tone:string}){
 const share=total?Math.round(done/total*100):0;
 return <div className="day-progress" title={total?`${done} de ${total} com retorno`:'Nada programado'}><span>{label}</span><i aria-hidden="true"><b data-tone={tone} style={{width:share+'%'}}/></i><span>{total?share+'%':'—'}</span></div>;
}

// Tela inicial: o tamanho do dia, as equipes e o que pede uma decisão agora.
export default function MyDay({canPlan,canReturn,chatUnread,editorOpen,onNavigate,onOpenOrder,onReturn,onOpenDay,onHandoffs,onHistory,onProgram,admin}:{
 canPlan:boolean;canReturn:boolean;chatUnread:number;editorOpen:boolean;
 onNavigate:(section:string)=>void;onOpenOrder:(id:number)=>void;onReturn:(id:number)=>void;onOpenDay:(day:string)=>void;onHandoffs:()=>void;onHistory:(order:string)=>void;onProgram:(orders:string[])=>void;admin:boolean;
}){
 const [result,setResult]=useState<MyDayData|PlannerData|null>(null);
 const [error,setError]=useState('');
 const [revision,setRevision]=useState(0);
 // Atualiza a cada minuto e assim que a janela de lançamento fecha.
 useEffect(()=>{
  if(editorOpen)return;
  const controller=new AbortController();
  async function load(){
   try{
    const response=await fetch('/api/my-day',{signal:controller.signal});
    const loaded=await response.json();
    if(!response.ok)throw Error(loaded.error||'Não foi possível carregar o seu dia.');
    setResult(loaded);setError('');
   }catch(failure){if(!controller.signal.aborted)setError(failure instanceof Error?failure.message:'Não foi possível carregar o seu dia.')}
  }
  void load();const timer=window.setInterval(()=>void load(),60000);
  return ()=>{controller.abort();window.clearInterval(timer)};
 },[editorOpen,revision]);
 const alert=error&&<div className="notice" role="alert">{error}<button type="button" onClick={()=>setRevision(value=>value+1)}>Tentar novamente</button></div>;
 if(!result)return <div className="day">{alert||<div className="workspace-skeleton" role="status" aria-label="Carregando" style={{height:96}}/>}</div>;

 const planner='schedule' in result?result:null,data='schedule' in result?null:result;
 const plan=planner||data?.plan||null,next=nextLabel(result),rows=result.rows;
 const today=rows.reduce((sum,row)=>sum+row.today,0),tomorrow=rows.reduce((sum,row)=>sum+row.next,0);
 const values=result.value||null;
 const owners=new Map(plan?.schedule.map(row=>[row.team,row.planner]));
 const idle=rows.filter(row=>!row.next&&!row.next_off&&!row.next_shutdown).map(row=>row.team);
 // Equipe parada a semana toda não ocupa uma linha inteira.
 const quiet=rows.filter(row=>!row.week&&!row.next&&!row.off&&!row.next_off&&!row.shutdown&&!row.next_shutdown),busy=rows.filter(row=>!quiet.includes(row));
 const names=(teams:string[])=>teams.slice(0,3).join(', ')+(teams.length>3?` e mais ${teams.length-3}`:'');
 const sheet=data?.sheet_check,differences=sheet?sheetTotal(sheet):0;
 const efficiency=result.efficiency,uncovered=efficiencyAlert(efficiency),unregistered=admin&&efficiency?.totals.missing||0;
 const show=(id:string)=>{const target=document.getElementById(id);target?.closest('details')?.setAttribute('open','');target?.scrollIntoView({behavior:'smooth'})};
 const showEfficiency=()=>show('meta-eficiencia');
 const todo=[
  ...(data?.backup_warning?[{title:'Conferir backup',text:data.backup_warning,link:'Abrir central',action:()=>onNavigate('Central operacional')}]:[]),
  ...(data?.login_ready===false?[{title:'O login parou de funcionar',text:'Ninguém consegue entrar. Reinicie o servidor.',link:'Abrir central',action:()=>onNavigate('Central operacional')}]:[]),
  ...(admin&&data?.review_count?[{title:plural(data.review_count,'programação para conferir','programações para conferir'),text:'Há retorno de execução em outra programação nos serviços dos próximos 7 dias.',link:'Conferir ordens',action:()=>onNavigate('Central operacional')}]:[]),
  ...(data?.missing_total?[{title:plural(data.missing_total,'retorno atrasado','retornos atrasados'),text:canReturn&&data.missing[0]?'OS '+data.missing[0].execution_order+' · '+data.missing[0].team_code+' · '+br(data.missing[0].scheduled_date):'Desde '+br(data.missing_since),link:canReturn&&data.missing[0]?'Registrar retorno':'Ver retornos',action:()=>canReturn&&data.missing[0]?onReturn(data.missing[0].id):onNavigate('Pendências')}]:[]),
  ...(uncovered?[{title:plural(uncovered,'circuito da meta sem programação','circuitos da meta sem programação'),text:'Meta de eficiência do mês',link:canPlan?'Programar':'Ver meta',action:showEfficiency}]:[]),
  ...(unregistered?[{title:plural(unregistered,'defeito da meta a cadastrar','defeitos da meta a cadastrar'),text:'Estão na lista e não estão na Base de Dados',link:'Ver quais',action:showEfficiency}]:[]),
  ...(result.received?[{title:plural(result.received,'ordem recebida','ordens recebidas'),text:'Voltaram das equipes V e P para você resolver',link:'Ver recebidas',action:onHandoffs}]:[]),
  ...(result.given_back?[{title:plural(result.given_back,'ordem devolvida','ordens devolvidas'),text:'Poste resolvido, prontas para programar',link:'Programar',action:onHandoffs}]:[]),
  ...(idle.length?[{title:plural(idle.length,'equipe sem programação','equipes sem programação')+' '+next,text:names(idle),link:canPlan?'Programar':'Ver dia',action:()=>onOpenDay(result.next_date)}]:[]),
  ...(result.shutdowns_without_si.length?[{title:plural(result.shutdowns_without_si.length,'desligamento sem SI','desligamentos sem SI'),text:`${br(result.shutdowns_without_si[0].date)} · ${names(result.shutdowns_without_si[0].teams)}`,link:canPlan?'Regularizar':'Ver dia',action:()=>onOpenDay(result.shutdowns_without_si[0].date)}]:[]),
  ...(result.extras_waiting?[{title:plural(result.extras_waiting,'demanda extra a programar','demandas extras a programar'),text:'Sem equipe ou sem data',link:canPlan?'Programar':'Ver lista',action:()=>onNavigate('Demandas Extras')}]:[]),
  ...(result.unscheduled?[{title:plural(result.unscheduled,'ordem na fila','ordens na fila'),text:'Cadastradas sem equipe ou data',link:'Abrir fila',action:()=>onNavigate('Pendências')}]:[]),
  ...(sheet&&(sheet.error||differences)?[{title:sheet.error?'Conferência com a planilha falhou':plural(differences,'diferença com a planilha','diferenças com a planilha'),text:sheet.error?'Confira o acesso à planilha':'Da conferência automática de hoje',link:'Conferir',action:()=>show('conferencia-planilha')}]:[]),
  ...(data?.tickets?[{title:plural(data.tickets,'chamado aberto','chamados abertos'),text:'Problemas e melhorias',link:'Responder',action:()=>onNavigate('Relatos')}]:[]),
  ...(chatUnread?[{title:plural(chatUnread,'mensagem nova','mensagens novas'),text:'Chat dos admins',link:'Abrir chat',action:()=>onNavigate('Chat dos admins')}]:[]),
 ];
 return <div className="day">
  {alert}
  {todo.length>0&&<div className="day-priority" role="region" aria-label="Prioridade do dia">
   <div><small>Primeiro, hoje</small><b>{todo[0].title}</b><span>{todo[0].text}</span></div>
   <button type="button" className="primary" onClick={todo[0].action}>{todo[0].link}<ArrowRight size={16}/></button>
  </div>}
  <section className="day-band" aria-label="Resumo">
   {data&&<button type="button" data-tone={data.missing_total?'warning':undefined} onClick={()=>onNavigate('Pendências')}><strong>{number.format(data.missing_total)}</strong><span>{data.missing_total===1?'retorno pendente':'retornos pendentes'}</span></button>}
   <button type="button" onClick={()=>onOpenDay(result.today)}><strong>{number.format(today)}</strong><span>{today===1?'serviço hoje':'serviços hoje'}</span></button>
   <button type="button" onClick={()=>onOpenDay(result.next_date)}><strong>{number.format(tomorrow)}</strong><span>para {next}</span></button>
   {values&&<button type="button" className="day-money" title={`${capital(next)}: ${money.format(values[1].cents/100)}${values[0].unpriced?`. ${plural(values[0].unpriced,'serviço de hoje sem valor','serviços de hoje sem valor')}`:''}`} onClick={()=>onOpenDay(result.today)}><strong>{reais.format(values[0].cents/100)}</strong><span>programados hoje</span></button>}
   {result.goal&&<button type="button" className="day-money" title={`Soma da meta diária de ${plural(result.goal.teams,'equipe','equipes')}. Equipe de folga, sem serviço no dia, não entra.`} onClick={()=>onOpenDay(result.today)}><strong>{reais.format(result.goal.cents/100)}</strong><span>meta do dia{values&&` · ${percent(values[0].cents,result.goal.cents)}`}</span></button>}
   {result.weather&&<WeatherCell weather={result.weather}/>}
  </section>
  {efficiency&&<Fold title="Meta de eficiência"><Efficiency initial={efficiency} admin={admin} canPlan={canPlan} onProgram={onProgram} onHistory={onHistory} onChanged={()=>setRevision(value=>value+1)}/></Fold>}
  <div className="day-main">
   <Fold title={planner?'Sua programação':'Programação das equipes'}>
   <section className="day-teams"><h2>{planner?'Sua programação':'Programação das equipes'}</h2>
    {!rows.length&&<p className="muted">Nenhuma equipe vinculada à sua conta. Peça a um administrador para vincular em Usuários.</p>}
    <ul>{busy.map((row,index)=>{const owner=owners.get(row.team),value=row.cents;return <li key={row.team} data-owner={owner!==undefined&&(index===0||owner!==owners.get(busy[index-1].team))||undefined}>
     <span className="day-icon" data-kind={teamLetter(row.team)} aria-hidden="true"><Users size={22}/></span>
     <div className="day-name"><b>{row.team}</b><small>{[teamKind(row.team),owner].filter(Boolean).join(' · ')}</small></div>
     <div className="day-counts"><b>Hoje: {plural(row.today,'serviço','serviços')}</b><small>{capital(next)}: {row.next_off&&!row.next?row.next_off:plural(row.next,'serviço','serviços')}</small></div>
     <div className="day-extra">{row.shutdown&&<span data-tone="shutdown">Desligamento</span>}{row.off&&<span>{row.off}</span>}{(!!value||!!row.goal_cents)&&<b title="Valor programado hoje">{reais.format((value||0)/100)}</b>}{!!row.goal_cents&&<small title={`Meta diária: ${reais.format(row.goal_cents/100)}`}>{percent(value||0,row.goal_cents)} de {reais.format(row.goal_cents/100)}</small>}</div>
     <div className="day-bars"><Progress label="Hoje" done={row.returned} total={row.today} tone="today"/><Progress label="Semana" done={row.week_returned} total={row.week} tone="week"/></div>
    </li>})}</ul>
    {quiet.length>0&&<p className="day-quiet"><b>Sem programação na semana:</b> {quiet.map(row=>row.team).join(', ')}.</p>}
   </section>
   </Fold>
   <aside className="day-todo"><h2>Para resolver hoje</h2>
    {todo.length>1?<ul>{todo.slice(1).map(item=><li key={item.title}><i aria-hidden="true"/><div><b>{item.title}</b><small>{item.text}</small></div><button type="button" onClick={item.action}>{item.link} <ArrowRight size={15}/></button></li>)}</ul>:<p className="day-clear"><CheckCircle2 size={20}/> {todo.length?'Sem outras pendências.':'Tudo em dia.'}</p>}
   </aside>
  </div>
  {data&&data.missing.length>0&&<Fold title="Retornos pendentes"><section className="day-returns"><div className="day-title"><h2>Retornos pendentes</h2>{data.missing_total>data.missing.length&&<button type="button" className="day-link" onClick={()=>onNavigate('Pendências')}>Ver todos os {number.format(data.missing_total)} <ArrowRight size={15}/></button>}</div>
   <ul>{data.missing.map(item=><li key={item.id}><b>{item.execution_order}</b><span className="day-pill" data-kind={teamLetter(item.team_code)}>{item.team_code||'Sem equipe'}</span><span className="day-service">{item.description||'Sem descrição'}</span><time dateTime={item.scheduled_date} data-late={item.days_late>3||undefined}>{br(item.scheduled_date)}</time>
    <button type="button" className="day-link" onClick={()=>canReturn?onReturn(item.id):onOpenOrder(item.id)}>{canReturn?'Registrar retorno':'Abrir ordem'} <ArrowRight size={15}/></button></li>)}</ul></section></Fold>}
  {plan&&plan.schedule.length>0&&<Fold title="Próximos dias"><section><h2>Próximos dias</h2><PlannerDay data={{...plan,unscheduled:0}} onOpenDay={onOpenDay} onOpenPending={()=>onNavigate('Pendências')}/></section></Fold>}
  {sheet!==undefined&&<Fold title="Conferência com a planilha"><SheetCheck onHistory={onHistory}/></Fold>}
 </div>;
}
