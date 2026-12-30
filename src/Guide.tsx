import {useEffect,useMemo,useRef,useState} from 'react';
import {ArrowRight,Check,CircleHelp,GraduationCap,Search,X} from 'lucide-react';
import Tutorial from './Tutorial';
import {lessons,type GuideRole} from './lessons';
import {plain,topics} from './helpTopics';
import HelpChat from './HelpChat';

type Progress={done:number;total:number;show:boolean};

export default function Guide({role,canPlan,canReturn,quiet,isAllowed,onNavigate,onOrder}:{
 role:GuideRole;canPlan:boolean;canReturn:boolean;quiet:boolean;isAllowed:(section:string)=>boolean;onNavigate:(section:string)=>void;onOrder:(order:string)=>void;
}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [query,setQuery]=useState(''),[tab,setTab]=useState<'chat'|'topics'>('chat');
 const [progress,setProgress]=useState<Progress|null>(null);
 // Aula aberta agora; o convite aparece uma vez por entrada no sistema, até completar as cinco.
 const [playing,setPlaying]=useState<number|null>(null),[invited,setInvited]=useState(false);
 const course=useMemo(()=>lessons[role].map(lesson=>({...lesson,steps:lesson.steps.filter(step=>!step.section||isAllowed(step.section))})).filter(lesson=>lesson.steps.length),[role,isAllowed]);
 useEffect(()=>{
  const controller=new AbortController();
  fetch('/api/account/tutorial',{signal:controller.signal}).then(async response=>{if(!response.ok)return;const state=await response.json() as Progress;setProgress(state);setInvited(state.show)}).catch(()=>undefined);
  return ()=>controller.abort();
 },[]);
 async function save(action:'done'|'later'|'dismiss'){
  setInvited(false);
  try{
   const response=await fetch('/api/account/tutorial',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action})});
   if(response.ok)setProgress(await response.json());
  }catch{/* na próxima entrada a aula aparece de novo */}
 }
 const next=Math.min(progress?.done??0,course.length-1);
 const available=topics.filter(topic=>isAllowed(topic.section)&&(!topic.roles||topic.roles.includes(role))&&(topic.needs!=='plan'||canPlan)&&(topic.needs!=='return'||canReturn));
 const found=available.filter(topic=>plain(topic.title+' '+topic.steps.join(' ')).includes(plain(query.trim())));
 const go=(section:string)=>{dialog.current?.close();onNavigate(section)};
 return <>
  <button type="button" className="workspace-icon-button" title="Ajuda" aria-label="Ajuda" onClick={()=>{setQuery('');dialog.current?.showModal()}}><CircleHelp size={17}/></button>
  <dialog ref={dialog} className="workspace-dialog guide-dialog">
   <div className="workspace-dialog-heading"><h2>Ajuda</h2><button type="button" aria-label="Fechar ajuda" onClick={()=>dialog.current?.close()}><X size={18}/></button></div>
   <div className="guide-tabs" role="tablist" aria-label="Tipo de ajuda">{([['chat','Perguntar'],['topics','Passo a passo']] as const).map(([value,label])=><button key={value} type="button" role="tab" aria-selected={tab===value} onClick={()=>setTab(value)}>{label}</button>)}</div>
   <div hidden={tab!=='chat'}><HelpChat role={role} available={available} onNavigate={go} onOrder={order=>{dialog.current?.close();onOrder(order)}} onTicket={text=>{dialog.current?.close();window.dispatchEvent(new CustomEvent('abrir-chamado',{detail:text}))}}/></div>
   <div hidden={tab!=='topics'}>
   <label className="workspace-search-field"><Search size={18}/><input value={query} placeholder="O que você quer fazer?" aria-label="Pesquisar na ajuda" onChange={event=>setQuery(event.target.value)}/></label>
   <div className="guide-topics">
    {found.map(topic=><details key={topic.id} name="guide-topic"><summary>{topic.title}</summary>
     <ol>{topic.steps.map(text=><li key={text}>{text}</li>)}</ol>
     <button type="button" onClick={()=>go(topic.section)}>Ir para a tela <ArrowRight size={15}/></button>
    </details>)}
    {!found.length&&<p className="muted">Nada encontrado. Tente outra palavra ou use Relatar problema ou melhoria.</p>}
   </div>
   <h3 className="guide-course-title"><GraduationCap size={18}/> Aulas</h3>
   <ol className="guide-course">{course.map((lesson,index)=><li key={lesson.title}><button type="button" onClick={()=>{dialog.current?.close();setInvited(false);setPlaying(index)}}><span data-done={index<(progress?.done??0)||undefined}>{index<(progress?.done??0)?<Check size={14}/>:index+1}</span>{lesson.title}</button></li>)}</ol>
   </div>
  </dialog>
  {invited&&playing===null&&!quiet&&course.length>0&&<section className="guide-card" role="region" aria-label="Convite para a aula" aria-live="polite">
   <small>Aula {next+1} de {course.length}</small>
   <h2>{course[next].title}</h2>
   <p>{next===0?'Bem-vindo! Nas suas primeiras entradas, o sistema mostra uma aula curta por vez, direto na tela. Leva cerca de um minuto.':'Vamos continuar de onde você parou? Leva cerca de um minuto.'}</p>
   <div className="guide-actions"><button type="button" className="tutorial-later" onClick={()=>{if(window.confirm('Não mostrar mais as aulas ao entrar? Elas continuam no botão de ajuda.'))void save('dismiss')}}>Não mostrar mais</button><button type="button" onClick={()=>void save('later')}>Agora não</button><button type="button" className="primary" onClick={()=>setPlaying(next)}>Começar</button></div>
  </section>}
  {playing!==null&&course[playing]&&<Tutorial key={playing} lesson={course[playing]} number={playing+1} total={course.length} onNavigate={onNavigate}
   onLater={()=>{setPlaying(null);if(playing===next&&progress?.show)void save('later')}} onFinish={()=>{setPlaying(null);if(playing===next&&progress?.show)void save('done')}}/>}
 </>;
}
