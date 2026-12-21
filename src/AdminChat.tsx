import {useEffect,useRef,useState} from 'react';
import {MessageSquare,Send} from 'lucide-react';
import './adminChat.css';

type Ticket={id:number;title:string;kind:string;status:'open'|'in_progress'|'resolved';assigned_to:string};
type Message={id:number;user_id:number;author:string;text:string;created_at:string;feedback_id:number|null;feedback?:Ticket|null};

const when=(value:string)=>{
 const date=new Date(value);
 const today=new Date().toDateString()===date.toDateString();
 return today?date.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}):date.toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
};
const statusLabel={open:'Aberto',in_progress:'Em andamento',resolved:'Resolvido'};

// Chat interno dos administradores. Relatos novos aparecem aqui para alguém assumir.
export default function AdminChat({onOpenReports}:{onOpenReports?:()=>void}){
 const [messages,setMessages]=useState<Message[]>([]);
 const [tickets,setTickets]=useState<Record<number,Ticket>>({});
 const [me,setMe]=useState<{id:number;name:string}|null>(null);
 const [primary,setPrimary]=useState<number[]>([]);
 const [text,setText]=useState('');
 const [error,setError]=useState('');
 const [sending,setSending]=useState(false);
 const [busy,setBusy]=useState<number|null>(null);
 const last=useRef(0);
 const since=useRef('');
 const list=useRef<HTMLDivElement>(null);
 const stick=useRef(true);

 async function load(){
  try{
   const response=await fetch('/api/admin/chat?after='+last.current+(since.current?'&since='+encodeURIComponent(since.current):''));
   const result=await response.json();
   if(!response.ok)throw Error(result.error||'Falha ao carregar o chat.');
   setMe({id:result.me,name:result.me_name});setPrimary(result.primary||[]);
   since.current=result.now;
   const fresh:Record<number,Ticket>={};
   for(const message of result.messages as Message[])if(message.feedback)fresh[message.feedback.id]=message.feedback;
   for(const ticket of result.tickets as Ticket[])fresh[ticket.id]=ticket;
   if(Object.keys(fresh).length)setTickets(previous=>({...previous,...fresh}));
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

 async function act(ticket:Ticket,status:Ticket['status'],claim:boolean){
  setBusy(ticket.id);
  try{
   const response=await fetch('/api/feedback/'+ticket.id,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({status,claim})});
   const result=await response.json().catch(()=>({}));
   if(!response.ok)throw Error(result.error||'Falha ao atualizar o relato.');
   stick.current=true;await load();
  }catch(failure){setError(failure instanceof Error?failure.message:'Falha ao atualizar o relato.')}
  finally{setBusy(null)}
 }

 function card(id:number){
  const ticket=tickets[id];
  if(!ticket)return null;
  const mine=!!me&&ticket.assigned_to===me.name;
  return <div className={'chat-ticket '+ticket.status}>
   <div><b>#{ticket.id} · {ticket.kind==='problem'?'Problema':'Melhoria'}</b> <span className="chat-ticket-status">{statusLabel[ticket.status]}</span></div>
   <div className="chat-ticket-who">Responsável: <b>{ticket.assigned_to||'ninguém ainda'}</b></div>
   <div className="chat-ticket-actions">
    {ticket.status!=='resolved'&&!mine&&<button type="button" className="primary" disabled={busy===id} onClick={()=>void act(ticket,'in_progress',true)}>{ticket.assigned_to?'Assumir no lugar':'Eu assumo'}</button>}
    {ticket.status!=='resolved'&&mine&&<button type="button" disabled={busy===id} onClick={()=>void act(ticket,'resolved',false)}>Marcar resolvido</button>}
    {onOpenReports&&<button type="button" className="link" onClick={onOpenReports}>Ver relatos</button>}
   </div>
  </div>;
 }

 return <section className="panel admin-chat">
  <div className="panelhead"><div><h2><MessageSquare size={19}/> Chat dos administradores</h2><p>Visível só para administradores. Cada relato novo aparece aqui para alguém assumir.</p></div></div>
  <div className="admin-chat-list" ref={list} onScroll={event=>{const el=event.currentTarget;stick.current=el.scrollHeight-el.scrollTop-el.clientHeight<60}}>
   {!messages.length&&<p className="admin-chat-empty">Nenhuma mensagem ainda. Comece a conversa.</p>}
   {messages.map((message,index)=>{
    const system=message.user_id===0;
    const mine=!system&&message.user_id===me?.id;
    const grouped=index>0&&messages[index-1].user_id===message.user_id&&!system;
    return <div key={message.id} className={'admin-chat-msg'+(mine?' mine':'')+(system?' system':'')}>
     {!grouped&&!mine&&<b>{message.author}{primary.includes(message.user_id)&&<span className="chat-role">Administrador principal</span>}</b>}
     <div className="admin-chat-bubble">{message.text}{message.feedback_id&&card(message.feedback_id)}<small>{when(message.created_at)}</small></div>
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
