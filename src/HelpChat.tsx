import {useEffect,useRef,useState} from 'react';
import type {FormEvent} from 'react';
import {ArrowRight,Bot,Clock3,MessageSquarePlus,Send} from 'lucide-react';
import {findTopics,plain,topics,type Topic} from './helpTopics';
import {sectionLabel} from './accounts/permissions';
import type {GuideRole} from './lessons';
import './helpChat.css';

type Answer={understood:boolean;text:string;orders:string[];team:string;section:string};
type Line={id:number;mine?:boolean;text:string;steps?:string[];section?:string;orders?:string[];more?:Topic[];ticket?:string};
const hello='Oi! Pergunte sobre uma ordem, uma equipe, um dia ou como fazer algo no sistema. Eu só consulto, não mudo nada.';
const examples:Record<GuideRole,string[]>={
 admin:['Equipes livres amanhã','Produção de hoje','Equipes abaixo da meta hoje','Demandas extras pendentes','Serviços de hoje','Retornos pendentes','Quem está de folga amanhã?','Desligamentos de hoje','Previsão do tempo'],
 planner:['Equipes livres amanhã','Como reprogramar em massa?','Serviços de hoje','Serviços de amanhã','Quem está de folga amanhã?','Como lanço uma folga?','Como programo várias ordens?'],
 supervisor:['Retornos pendentes','Serviços de hoje','Desligamentos de hoje','Como registro um retorno?','Previsão do tempo'],
 finance:['Como fecho uma ordem?','Serviços de hoje','Como acho uma ordem?'],
 viewer:['Serviços de hoje','Quem está de folga hoje?','Como acho uma ordem?'],
};

// Conversa da Ajuda: tarefas vêm do passo a passo; ordem, equipe, dia e pendências vêm do servidor.
export default function HelpChat({role,available,onNavigate,onOrder,onTicket}:{role:GuideRole;available:Topic[];onNavigate:(section:string)=>void;onOrder:(order:string)=>void;onTicket:(text:string)=>void}){
 const [lines,setLines]=useState<Line[]>([{id:0,text:hello}]),[text,setText]=useState(''),[busy,setBusy]=useState(false);
 const list=useRef<HTMLOListElement>(null),team=useRef(''),field=useRef<HTMLInputElement>(null);
 useEffect(()=>{const node=list.current;if(node&&lines.length>1)node.scrollTop=node.scrollHeight},[lines]);
 const say=(...added:Omit<Line,'id'>[])=>setLines(previous=>[...previous,...added.map((line,index)=>({...line,id:previous.length+index}))].slice(-60));
 const teach=(topic:Topic,more:Topic[]=[]):Omit<Line,'id'>=>({text:topic.title+':',steps:topic.steps,section:topic.section,more});
 async function ask(question:string){
  const value=question.trim();
  if(!value||busy)return;
  setText('');say({mine:true,text:value});
  const words=plain(value),every=findTopics(value,topics),found=every.filter(topic=>available.includes(topic));
  // Se a tarefa mais parecida não é deste perfil, é melhor dizer do que responder outra coisa.
  const lesson=()=>every[0]===found[0]?say(teach(found[0],found.slice(1,3))):say({text:`“${every[0].title}” não faz parte do seu acesso. Se precisar, fale com um administrador.`,more:found.slice(0,2)});
  // "Como faço..." é sempre passo a passo, mesmo citando equipe ou dia.
  if(/\b(como|passo a passo|ensina|onde (eu )?(clico|fica|mudo|troco|lanco))\b/.test(words)&&every.length&&!/\d{7}/.test(value)){lesson();return}
  if(/^(oi|ola|bom dia|boa tarde|boa noite|opa|e ai)\b/.test(words)&&words.length<20){say({text:hello});return}
  if(/^(obrigad[oa]|valeu|ok|certo|beleza)\b/.test(words)&&words.length<25){say({text:'De nada! Se precisar, é só perguntar.'});return}
  setBusy(true);
  try{
   const response=await fetch('/api/help/ask',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:value,team:team.current})});
   const answer=await response.json() as Answer&{error?:string};
   if(!response.ok)throw Error(answer.error||'Não foi possível consultar agora.');
   if(answer.understood){team.current=answer.team||team.current;say({text:answer.text,section:answer.section,orders:answer.orders})}
   else if(every.length)lesson();
   else say({text:'Não entendi. Tente com o número da ordem, a equipe (P001M) ou o dia. Se preferir, abra um chamado e os administradores respondem.',ticket:value});
  }catch(failure){say({text:failure instanceof Error&&failure.message!=='Failed to fetch'?failure.message:'Sem conexão com o servidor. Tente de novo.'})}
  finally{setBusy(false);field.current?.focus()}
 }
 function submit(event:FormEvent){event.preventDefault();void ask(text)}
 return <section className="help-chat" aria-label="Perguntar ao sistema">
  <ol ref={list} aria-live="polite">{lines.map(line=><li key={line.id} data-mine={line.mine||undefined}>
   {!line.mine&&<Bot size={18} aria-hidden="true"/>}
   <div><p>{line.text}</p>
    {line.steps&&<ol>{line.steps.map(step=><li key={step}>{step}</li>)}</ol>}
    {(line.section||line.orders?.length||line.ticket)&&<div className="help-actions">
     {line.orders?.map(order=><button key={order} type="button" onClick={()=>onOrder(order)}><Clock3 size={15}/> Histórico da {order}</button>)}
     {line.section&&<button type="button" onClick={()=>onNavigate(line.section!)}>Abrir {sectionLabel(line.section)} <ArrowRight size={15}/></button>}
     {line.ticket&&<button type="button" onClick={()=>onTicket(line.ticket!)}><MessageSquarePlus size={15}/> Abrir chamado</button>}
    </div>}
    {!!line.more?.length&&<div className="help-actions"><small>Veja também:</small>{line.more.map(topic=><button key={topic.id} type="button" onClick={()=>say({mine:true,text:topic.title},teach(topic))}>{topic.title}</button>)}</div>}
   </div></li>)}{busy&&<li><Bot size={18} aria-hidden="true"/><div><p>Consultando…</p></div></li>}</ol>
  <div className="help-examples">{examples[role].map(example=><button key={example} type="button" disabled={busy} onClick={()=>void ask(example)}>{example}</button>)}</div>
  <form onSubmit={submit}><input ref={field} value={text} maxLength={300} placeholder="Ex.: onde está a 6001234567?" aria-label="Sua pergunta" onChange={event=>setText(event.target.value)}/><button className="primary" disabled={busy||!text.trim()} aria-label="Enviar pergunta"><Send size={17}/></button></form>
 </section>;
}
