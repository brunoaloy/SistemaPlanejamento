import {useEffect,useRef,useState} from 'react';
import {Bot,Check,ClipboardList,CornerUpLeft,MessageSquare,Send,X} from 'lucide-react';
import {chatGroups,chatText,inView,type ChatChannel,type ChatItem,type ChatView} from './chatGroups';

type Unread={unread:number;channels:Record<ChatChannel,number>;tickets:Record<string,number>;items:ChatItem[]};
const POLL=5000,TOAST=12000,TITLE='Sistema de Planejamento';

/** O que está aberto no chat e o que o aviso pediu para abrir. */
export const chatView:{view:ChatView|null;wanted:ChatView|null}={view:null,wanted:null};
const viewFor=(channel:ChatChannel,ticket:number|null):ChatView=>channel==='talk'?'talk':ticket||'all';

let audio:AudioContext|null=null;
// Toques gerados pelo navegador, só depois do primeiro clique na página: conversa sobe, chamado desce e urgente repete.
const TONES={talk:[660,880],ticket:[784,587],urgent:[988,784,988,784]};
export function playChatSound(kind:keyof typeof TONES='talk'){
 try{
  audio??=new AudioContext();
  void audio.resume();
  const start=audio.currentTime;
  TONES[kind].forEach((frequency,index)=>{
   const tone=audio!.createOscillator(),volume=audio!.createGain(),at=start+index*0.14;
   tone.frequency.value=frequency;
   volume.gain.setValueAtTime(0.0001,at);volume.gain.exponentialRampToValueAtTime(0.12,at+0.02);volume.gain.exponentialRampToValueAtTime(0.0001,at+0.13);
   tone.connect(volume).connect(audio!.destination);tone.start(at);tone.stop(at+0.14);
  });
 }catch{/* navegador sem áudio */}
}
// Com o sistema aberto em várias abas, só a primeira a chegar toca. A que está na tela tem preferência.
function soundOnce(id:number,kind:keyof typeof TONES){
 window.setTimeout(()=>{
  try{
   if(Number(localStorage.getItem('planejamento.chat-tocou')||0)>=id)return;
   localStorage.setItem('planejamento.chat-tocou',String(id));
  }catch{/* sem armazenamento, toca assim mesmo */}
  playChatSound(kind);
 },document.visibilityState==='visible'?0:250+Math.random()*400);
}

// Bolinha vermelha no ícone da aba enquanto houver mensagem sem ler.
let plainIcon='';
function markIcon(on:boolean){
 const link=document.querySelector<HTMLLinkElement>('link[rel~="icon"]');
 if(!link)return;
 plainIcon||=link.href;
 if(!on){if(link.href!==plainIcon)link.href=plainIcon;return}
 const image=new Image();
 image.onload=()=>{
  const canvas=document.createElement('canvas');canvas.width=canvas.height=64;
  const draw=canvas.getContext('2d');
  if(!draw||!link.dataset.alert)return;
  draw.drawImage(image,0,0,64,64);
  draw.beginPath();draw.arc(47,17,15,0,Math.PI*2);draw.fillStyle='#fff';draw.fill();
  draw.beginPath();draw.arc(47,17,12,0,Math.PI*2);draw.fillStyle='#dc2626';draw.fill();
  link.href=canvas.toDataURL('image/png');
 };
 image.src=plainIcon;
}

// Avisa o administrador sobre mensagens novas do chat: contador, cartões na tela, aba do navegador e som.
export default function ChatNotifier({chatOpen,quiet,sound,onOpen,onCount,onLatest}:{chatOpen:boolean;quiet:boolean;sound:boolean;onOpen:()=>void;onCount:(total:number)=>void;onLatest:(text:string)=>void}){
 const [items,setItems]=useState<ChatItem[]>([]);
 const [unread,setUnread]=useState(0);
 const [latest,setLatest]=useState('');
 const [reply,setReply]=useState<{key:string;text:string}|null>(null);
 const [message,setMessage]=useState('');
 const [held,setHeld]=useState(false),[visible,setVisible]=useState(()=>document.visibilityState==='visible');
 const announced=useRef<number|null>(null);
 const check=useRef<()=>void>(()=>undefined);
 const current=useRef({chatOpen,quiet,sound,onOpen,onCount,onLatest});
 current.current={chatOpen,quiet,sound,onOpen,onCount,onLatest};

 useEffect(()=>{
  const controller=new AbortController();let timer:number|undefined;
  async function read(){
   const response=await fetch('/api/admin/chat/unread',{signal:controller.signal});
   if(!response.ok)return;
   const data=await response.json() as Unread;
   const options=current.current;
   // O que está aberto na tela já está sendo lido; o resto continua avisando.
   const reading=options.chatOpen&&document.visibilityState==='visible'?chatView.view:null;
   const waiting=data.items.filter(item=>!inView(item,reading));
   const total=data.unread-(reading==='talk'?data.channels.talk:reading==='all'?data.channels.tickets:reading?data.tickets[reading]||0:0);
   const last=waiting[waiting.length-1];
   const text=last?`${last.author}: ${chatText(last.text.split('\n')[0].replace(/^#\d+ (?=\[)/,''))}`:'';
   setUnread(total);setLatest(text);options.onCount(total);options.onLatest(text);
   const before=announced.current;
   announced.current=Math.max(before??0,data.items[data.items.length-1]?.id??0);
   // Ao entrar só mostra o contador; o cartão e o som valem para o que chegar depois.
   const fresh=before===null?[]:waiting.filter(item=>item.id>before);
   setItems(previous=>[...previous.filter(item=>waiting.some(other=>other.id===item.id)),...(options.quiet?[]:fresh)]);
   if(!fresh.length||options.quiet)return;
   const news=chatGroups(fresh);
   if(options.sound)soundOnce(last.id,news.some(group=>group.urgent)?'urgent':news.some(group=>group.channel==='talk')?'talk':'ticket');
   if('Notification' in window&&Notification.permission==='granted'&&document.visibilityState!=='visible')for(const group of news)try{
    const notification=new Notification(group.title,{body:group.text,tag:'chat-'+group.key,...(group.avatar?{icon:group.avatar}:{})});
    notification.onclick=()=>{window.focus();go(viewFor(group.channel,group.ticket));notification.close()};
   }catch{/* navegador sem suporte */}
  }
  async function poll(){
   window.clearTimeout(timer);
   try{await read()}catch{/* a próxima consulta tenta de novo */}
   finally{if(!controller.signal.aborted){window.clearTimeout(timer);timer=window.setTimeout(()=>void poll(),POLL)}}
  }
  check.current=()=>void poll();
  const seen=()=>{setVisible(document.visibilityState==='visible');if(document.visibilityState==='visible')void poll()};
  document.addEventListener('visibilitychange',seen);
  void poll();
  return ()=>{controller.abort();window.clearTimeout(timer);document.removeEventListener('visibilitychange',seen);current.current.onCount(0);current.current.onLatest('')};
 },[]);

 const shown=quiet?[]:chatGroups(items);
 const newest=items[items.length-1]?.id;
 // O cartão só começa a contar o tempo quando a pessoa está com a página na tela, sem o mouse em cima e sem responder.
 useEffect(()=>{
  if(!newest||held||reply||!visible)return;
  const timer=window.setTimeout(()=>setItems([]),TOAST);
  return ()=>window.clearTimeout(timer);
 },[newest,held,reply,visible]);
 // Fora da página, o título da aba alterna entre o contador e a mensagem.
 useEffect(()=>{
  const link=document.querySelector<HTMLLinkElement>('link[rel~="icon"]');
  if(!unread||quiet){document.title=TITLE;if(link)delete link.dataset.alert;markIcon(false);return}
  if(link)link.dataset.alert='1';
  markIcon(true);
  const counter=`(${unread}) ${TITLE}`;let on=false;
  document.title=counter;
  const timer=visible?0:window.setInterval(()=>{on=!on;document.title=on?'💬 '+latest.slice(0,60):counter},1500);
  return ()=>{window.clearInterval(timer);document.title=TITLE};
 },[unread,latest,visible,quiet]);
 useEffect(()=>()=>{const link=document.querySelector<HTMLLinkElement>('link[rel~="icon"]');if(link)delete link.dataset.alert;markIcon(false)},[]);

 function go(view:ChatView){
  setItems([]);setReply(null);
  chatView.wanted=view;current.current.onOpen();
  window.dispatchEvent(new Event('chat-canal'));
 }
 const drop=(view:ChatView,last:number)=>setItems(list=>list.filter(item=>!inView(item,view)||item.id>last));
 async function markRead(channel:ChatChannel,last:number,ticket:number|null){
  const response=await fetch('/api/admin/chat/read',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({last_id:last,channel,...(ticket?{ticket}:{})})});
  if(!response.ok)throw Error('Não foi possível marcar como lida.');
  drop(viewFor(channel,ticket),last);check.current();
 }
 async function answer(channel:ChatChannel,last:number,ticket:number|null){
  const text=reply?.text.trim();
  if(!text)return;
  try{
   const response=await fetch('/api/admin/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:ticket&&!text.startsWith('#')?`#${ticket} ${text}`:text,channel})});
   if(!response.ok)throw Error((await response.json().catch(()=>({}))).error||'A resposta não foi enviada.');
   setReply(null);setMessage('');await markRead(channel,last,ticket);
  }catch(failure){setMessage(failure instanceof Error&&failure.message!=='Failed to fetch'?failure.message:'Sem conexão. A resposta continua aqui.')}
 }

 if(!shown.length)return null;
 return <div className="chat-toasts" role="status" onMouseEnter={()=>setHeld(true)} onMouseLeave={()=>setHeld(false)}>
  {shown.slice(-3).map(group=>{
   const writing=reply?.key===group.key;
   return <article key={group.key} className="chat-toast" data-kind={group.urgent?'urgent':group.channel}>
    <button type="button" className="chat-toast-open" onClick={()=>go(viewFor(group.channel,group.ticket))}>
     <span className="chat-toast-face" aria-hidden="true">{group.avatar?<img src={group.avatar} alt=""/>:group.bot?<Bot size={20}/>:group.initials}</span>
     <span className="chat-toast-text">
      <small>{group.channel==='talk'?<MessageSquare size={13} aria-hidden="true"/>:<ClipboardList size={13} aria-hidden="true"/>}{group.place}<time>{group.time}</time></small>
      <b>{group.title}{group.count>1&&<i>{group.count}</i>}</b><span>{group.text}</span>
     </span>
    </button>
    <button type="button" className="chat-toast-close" aria-label="Fechar aviso" onClick={()=>{setItems(list=>list.filter(item=>!group.ids.includes(item.id)));if(writing)setReply(null)}}><X size={16}/></button>
    {writing?<form className="chat-toast-reply" onSubmit={event=>{event.preventDefault();void answer(group.channel,group.last,group.ticket)}}>
     <input autoFocus maxLength={1900} value={reply.text} placeholder={'Responder a '+group.author.split(' ')[0]} aria-label="Sua resposta" onChange={event=>setReply({key:group.key,text:event.target.value})} onKeyDown={event=>{if(event.key==='Escape')setReply(null)}}/>
     <button className="primary" aria-label="Enviar resposta" disabled={!reply.text.trim()}><Send size={16}/></button>
    </form>:<div className="chat-toast-actions">
     {!group.bot&&<button type="button" onClick={()=>{setMessage('');setReply({key:group.key,text:''})}}><CornerUpLeft size={14}/> Responder</button>}
     <button type="button" onClick={()=>void markRead(group.channel,group.last,group.ticket).catch(()=>setMessage('Não foi possível marcar como lida.'))}><Check size={14}/> Marcar como lida</button>
    </div>}
    {writing&&message&&<p role="alert">{message}</p>}
   </article>;
  })}
 </div>;
}
