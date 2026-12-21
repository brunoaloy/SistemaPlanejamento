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
type Person={id:number;name:string;role:string};
export default function AdminChat({onOpenReports,online:appOnline}:{onOpenReports?:()=>void;online?:Person[]}){
 const [messages,setMessages]=useState<Message[]>([]);
 const [tickets,setTickets]=useState<Record<number,Ticket>>({});
 const [me,setMe]=useState<{id:number;name:string}|null>(null);
 const [primary,setPrimary]=useState<number[]>([]);
 const [admins,setAdmins]=useState<{id:number;name:string}[]>([]);
 const [chatOnline,setChatOnline]=useState<Person[]>([]);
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
   setMe({id:result.me,name:result.me_name});setPrimary(result.primary||[]);setAdmins(result.admins||[]);setChatOnline(result.online||[]);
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

 async function act(ticket:Ticket,status:Ticket['status'],claim:boolean,assignTo?:number){
  setBusy(ticket.id);
  try{
   const response=await fetch('/api/feedback/'+ticket.id,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(assignTo?{status,assign_to:assignTo}:{status,claim})});
   const result=await response.json().catch(()=>({}));
   if(!response.ok)throw Error(result.error||'Falha ao atualizar o relato.');
   stick.current=true;await load();
  }catch(failure){setError(failure instanceof Error?failure.message:'Falha ao atualizar o relato.')}
  finally{setBusy(null)}
 }

 const online=chatOnline.length?chatOnline:(appOnline||[]);
 const onlineIds=new Set(online.map(person=>person.id));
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
    {ticket.status!=='resolved'&&admins.length>1&&<select aria-label="Passar o relato para outro administrador" value="" disabled={busy===id} onChange={event=>{const target=Number(event.target.value);if(target)void act(ticket,'in_progress',true,target)}}><option value="">Passar para…</option>{admins.filter(admin=>admin.name!==ticket.assigned_to).map(admin=><option key={admin.id} value={admin.id}>{admin.name}{onlineIds.has(admin.id)?' (online)':''}</option>)}</select>}
    {onOpenReports&&<button type="button" className="link" onClick={onOpenReports}>Ver relatos</button>}
   </div>
  </div>;
 }

 return <section className="panel admin-chat">
  <div className="panelhead"><div><h2><MessageSquare size={19}/> Chat dos administradores</h2><p>Visível só para administradores. Cada relato novo aparece aqui para alguém assumir.</p></div>
   <div className="chat-online" title="Ativos nos últimos 3 minutos"><b>Online agora ({online.length})</b>{online.map(person=><span key={person.id} className="chat-online-person"><i/>{person.name}<small>{person.role}</small></span>)}{!online.length&&<span className="chat-online-person">ninguém</span>}{'Notification' in window&&Notification.permission==='default'&&<button type="button" className="link" onClick={()=>void Notification.requestPermission()}>Ativar avisos na área de trabalho</button>}</div></div>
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
