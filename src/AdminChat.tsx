import {useEffect,useRef,useState} from 'react';
import {MessageSquare,Send} from 'lucide-react';
import './adminChat.css';

type Message={id:number;user_id:number;author:string;text:string;created_at:string};

const when=(value:string)=>{
 const date=new Date(value);
 const today=new Date().toDateString()===date.toDateString();
 return today?date.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}):date.toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
};

// Chat interno, visível e utilizável só por administradores. Atualiza a cada 5 segundos.
export default function AdminChat(){
 const [messages,setMessages]=useState<Message[]>([]);
 const [me,setMe]=useState<number|null>(null);
 const [text,setText]=useState('');
 const [error,setError]=useState('');
 const [sending,setSending]=useState(false);
 const last=useRef(0);
 const list=useRef<HTMLDivElement>(null);
 const stick=useRef(true);

 async function load(){
  try{
   const response=await fetch('/api/admin/chat?after='+last.current);
   const result=await response.json();
   if(!response.ok)throw Error(result.error||'Falha ao carregar o chat.');
   setMe(result.me);
   if(result.messages.length){
    last.current=result.messages[result.messages.length-1].id;
    setMessages(previous=>[...previous,...result.messages].slice(-500));
   }
   setError('');
  }catch(failure){setError(failure instanceof Error?failure.message:'Falha ao carregar o chat.')}
 }
 useEffect(()=>{void load();const timer=window.setInterval(()=>void load(),5000);return ()=>window.clearInterval(timer)},[]);
 useEffect(()=>{if(stick.current&&list.current)list.current.scrollTop=list.current.scrollHeight},[messages]);

 async function send(){
  const value=text.trim();
  if(!value||sending)return;
  setSending(true);
  try{
   const response=await fetch('/api/admin/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:value})});
   const result=await response.json();
   if(!response.ok)throw Error(result.error||'Falha ao enviar.');
   setText('');stick.current=true;await load();
  }catch(failure){setError(failure instanceof Error?failure.message:'Falha ao enviar.')}
  finally{setSending(false)}
 }

 return <section className="panel admin-chat">
  <div className="panelhead"><div><h2><MessageSquare size={19}/> Chat dos administradores</h2><p>Visível só para administradores. As mensagens ficam salvas no sistema.</p></div></div>
  <div className="admin-chat-list" ref={list} onScroll={event=>{const el=event.currentTarget;stick.current=el.scrollHeight-el.scrollTop-el.clientHeight<60}}>
   {!messages.length&&<p className="admin-chat-empty">Nenhuma mensagem ainda. Comece a conversa.</p>}
   {messages.map((message,index)=>{
    const mine=message.user_id===me;
    const grouped=index>0&&messages[index-1].user_id===message.user_id;
    return <div key={message.id} className={'admin-chat-msg'+(mine?' mine':'')}>
     {!grouped&&!mine&&<b>{message.author}</b>}
     <div className="admin-chat-bubble">{message.text}<small>{when(message.created_at)}</small></div>
    </div>;
   })}
  </div>
  {error&&<p role="alert" className="warning">{error}</p>}
  <form className="admin-chat-form" onSubmit={event=>{event.preventDefault();void send()}}>
   <textarea value={text} maxLength={2000} rows={2} placeholder="Escreva uma mensagem… (Enter envia, Shift+Enter quebra linha)"
    onChange={event=>setText(event.target.value)}
    onKeyDown={event=>{if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();void send()}}}/>
   <button className="primary" type="submit" disabled={sending||!text.trim()}><Send size={15}/> Enviar</button>
  </form>
 </section>;
}
