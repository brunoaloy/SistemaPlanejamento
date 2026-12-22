import {useEffect,useRef,useState} from 'react';
import {MessageSquare,X} from 'lucide-react';

type Unread={unread:number;latest:{id:number;author:string;text:string}|null};
const POLL=5000,TOAST=10000;

let audio:AudioContext|null=null;
// Dois toques curtos gerados pelo navegador; só tocam depois do primeiro clique na página.
export function playChatSound(){
 try{
  audio??=new AudioContext();
  void audio.resume();
  const start=audio.currentTime;
  [660,880].forEach((frequency,index)=>{
   const tone=audio!.createOscillator(),volume=audio!.createGain(),at=start+index*0.13;
   tone.frequency.value=frequency;
   volume.gain.setValueAtTime(0.0001,at);volume.gain.exponentialRampToValueAtTime(0.12,at+0.02);volume.gain.exponentialRampToValueAtTime(0.0001,at+0.12);
   tone.connect(volume).connect(audio!.destination);tone.start(at);tone.stop(at+0.13);
  });
 }catch{/* navegador sem áudio */}
}

// Avisa o administrador sobre mensagens novas do chat: contador, cartão na tela, título da aba e som.
export default function ChatNotifier({chatOpen,quiet,sound,onOpen,onCount}:{chatOpen:boolean;quiet:boolean;sound:boolean;onOpen:()=>void;onCount:(total:number)=>void}){
 const [toast,setToast]=useState<{title:string;text:string}|null>(null);
 const [unread,setUnread]=useState(0);
 const announced=useRef<number|null>(null);
 const current=useRef({chatOpen,quiet,sound,onOpen,onCount});
 current.current={chatOpen,quiet,sound,onOpen,onCount};

 useEffect(()=>{
  const controller=new AbortController();let timer:number|undefined;
  async function poll(){
   try{
    const response=await fetch('/api/admin/chat/unread',{signal:controller.signal});
    if(!response.ok)return;
    const data=await response.json() as Unread;
    const options=current.current;
    const reading=options.chatOpen&&document.visibilityState==='visible';
    const total=reading?0:data.unread;
    setUnread(total);options.onCount(total);
    const newest=data.latest?.id??0;
    const first=announced.current===null;
    const fresh=!first&&newest>announced.current!;
    announced.current=Math.max(announced.current??0,newest);
    if(!total)setToast(null);
    // Ao entrar só mostra o contador; o cartão e o som valem para o que chegar depois.
    if(fresh&&total&&data.latest&&!options.quiet){
     const title=total>1?`${total} mensagens novas no chat`:`Mensagem de ${data.latest.author}`;
     const text=total>1?`${data.latest.author}: ${data.latest.text}`:data.latest.text;
     setToast({title,text});
     if(options.sound)playChatSound();
     if('Notification' in window&&Notification.permission==='granted')try{
      const notification=new Notification(title,{body:text,tag:'chat-admins'});
      notification.onclick=()=>{window.focus();current.current.onOpen();notification.close()};
     }catch{/* navegador sem suporte */}
    }
   }catch{/* a próxima consulta tenta de novo */}
   finally{if(!controller.signal.aborted)timer=window.setTimeout(()=>void poll(),POLL)}
  }
  void poll();
  return ()=>{controller.abort();window.clearTimeout(timer);current.current.onCount(0)};
 },[]);
 useEffect(()=>{if(!toast)return;const timer=window.setTimeout(()=>setToast(null),TOAST);return ()=>window.clearTimeout(timer)},[toast]);
 useEffect(()=>{
  const title='Sistema de Planejamento';
  document.title=unread&&!quiet?`(${unread}) ${title}`:title;
  return ()=>{document.title=title};
 },[unread,quiet]);

 if(!toast||chatOpen||quiet)return null;
 return <div className="chat-toast" role="status">
  <button type="button" className="chat-toast-open" onClick={()=>{setToast(null);onOpen()}}><MessageSquare size={18} aria-hidden="true"/><span><b>{toast.title}</b><span>{toast.text}</span><small>Clique para abrir o chat</small></span></button>
  <button type="button" className="chat-toast-close" aria-label="Fechar aviso" onClick={()=>setToast(null)}><X size={16}/></button>
 </div>;
}
