import {useEffect,useRef,useState} from 'react';
import {Bot,Camera,ClipboardCheck,ClipboardList,MessageSquare,Send,Volume2,VolumeX} from 'lucide-react';
import {playChatSound} from './ChatNotifier';
import MissingReturns from './MissingReturns';
import './adminChat.css';

type Status='open'|'in_progress'|'resolved';
type Ticket={id:number;title:string;kind:string;status:Status;assigned_to:string};
type Message={id:number;user_id:number;author:string;text:string;created_at:string;feedback_id:number|null;feedback?:Ticket|null};
type BoardItem={id:number;title:string;kind:string;module:string;author:string;author_user_id:number|null;status:Status;assigned_to:string|null;created_at:string};
type Person={id:number;name:string;role:string};

const BOT_NAME='Bot do Sistema';
const statusLabel:Record<Status,string>={open:'Aberto',in_progress:'Em andamento',resolved:'Resolvido'};
const kindLabel=(kind:string)=>kind==='problem'?'Problema':'Melhoria';
const when=(value:string)=>{
 const date=new Date(value);
 const today=new Date().toDateString()===date.toDateString();
 return today?date.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}):date.toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
};
const initials=(name:string)=>name.split(/\s+/).filter(Boolean).slice(0,2).map(part=>part[0]).join('').toUpperCase()||'?';
const hue=(name:string)=>[...name].reduce((sum,char)=>sum+char.charCodeAt(0),0)%360;

// Reduz a foto escolhida para 256×256 (recorte central) em JPG antes de enviar.
async function squareJpeg(file:File){
 const url=URL.createObjectURL(file);
 try{
  const image=await new Promise<HTMLImageElement>((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(Error('Não foi possível ler a imagem.'));img.src=url});
  const side=Math.min(image.naturalWidth,image.naturalHeight);
  const canvas=document.createElement('canvas');canvas.width=canvas.height=256;
  canvas.getContext('2d')!.drawImage(image,(image.naturalWidth-side)/2,(image.naturalHeight-side)/2,side,side,0,0,256,256);
  return canvas.toDataURL('image/jpeg',0.85);
 }finally{URL.revokeObjectURL(url)}
}

// Chat interno dos administradores, com a caixa de chamados ao lado.
export default function AdminChat({onOpenReports,onOpenOrder,onReturn,sound,onSound,editorOpen=false,online:appOnline}:{sound:boolean;onSound:(on:boolean)=>void;onOpenReports?:()=>void;onReturn:(id:number)=>void;onOpenOrder:(id:number)=>void;editorOpen?:boolean;online?:Person[]}){
 const [panel,setPanel]=useState<'tickets'|'returns'>('tickets');
 const [missing,setMissing]=useState<number|null>(null);
 const [messages,setMessages]=useState<Message[]>([]);
 const [tickets,setTickets]=useState<Record<number,Ticket>>({});
 const [me,setMe]=useState<{id:number;name:string}|null>(null);
 const [primary,setPrimary]=useState<number[]>([]);
 const [admins,setAdmins]=useState<{id:number;name:string}[]>([]);
 const [chatOnline,setChatOnline]=useState<Person[]>([]);
 const [avatars,setAvatars]=useState<Record<number,number>>({});
 const [text,setText]=useState('');
 const [error,setError]=useState('');
 const [sending,setSending]=useState(false);
 const [busy,setBusy]=useState<number|null>(null);
 const [board,setBoard]=useState<BoardItem[]>([]);
 const [filter,setFilter]=useState<'active'|'mine'|'resolved'|'all'>('active');
 const last=useRef(0);
 const since=useRef('');
 const list=useRef<HTMLDivElement>(null);
 const stick=useRef(true);
 const picker=useRef<HTMLInputElement>(null);
 const epoch=useRef<string|null>(null);

 async function load(){
  try{
   const response=await fetch('/api/admin/chat?after='+last.current+(since.current?'&since='+encodeURIComponent(since.current):''));
   const result=await response.json();
   if(!response.ok)throw Error(result.error||'Falha ao carregar o chat.');
   // Alguém limpou o chat: descarta as mensagens antigas e recarrega desde o início.
   if(epoch.current!==null&&result.epoch!==epoch.current){epoch.current=result.epoch;last.current=0;setMessages([]);return load()}
   epoch.current=result.epoch;
   setMe({id:result.me,name:result.me_name});setPrimary(result.primary||[]);setAdmins(result.admins||[]);setChatOnline(result.online||[]);setAvatars(result.avatars||{});
   since.current=result.now;
   const fresh:Record<number,Ticket>={};
   for(const message of result.messages as Message[])if(message.feedback)fresh[message.feedback.id]=message.feedback;
   for(const ticket of result.tickets as Ticket[])fresh[ticket.id]=ticket;
   if(Object.keys(fresh).length){setTickets(previous=>({...previous,...fresh}));void loadBoard()}
   if(result.messages.length){
    last.current=result.messages[result.messages.length-1].id;
    setMessages(previous=>[...previous,...result.messages].slice(-500));
   }
   setError('');
  }catch(failure){setError(failure instanceof Error?failure.message:'Falha ao carregar o chat.')}
 }
 async function loadBoard(){
  try{
   const response=await fetch('/api/feedback');
   const result=await response.json();
   if(response.ok)setBoard(result.items||[]);
  }catch{/* tenta de novo na próxima atualização */}
 }
 useEffect(()=>{void load();void loadBoard();const timer=window.setInterval(()=>void load(),3000);const boardTimer=window.setInterval(()=>void loadBoard(),30000);return ()=>{window.clearInterval(timer);window.clearInterval(boardTimer)}},[]);
 // Marca como lidas as mensagens carregadas, só com a página visível.
 useEffect(()=>{
  const newest=messages[messages.length-1]?.id;
  if(!newest)return;
  const markRead=()=>{if(document.visibilityState==='visible')void fetch('/api/admin/chat/read',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({last_id:newest})}).catch(()=>undefined)};
  markRead();document.addEventListener('visibilitychange',markRead);
  return ()=>document.removeEventListener('visibilitychange',markRead);
 },[messages]);
 useEffect(()=>{if(stick.current&&list.current)list.current.scrollTop=list.current.scrollHeight},[messages]);

 async function send(){
  const value=text.trim();
  if(!value||sending)return;
  if(value.toLowerCase()==='/limpar'){void clearChat();return}
  setSending(true);
  try{
   const response=await fetch('/api/admin/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:value})});
   const result=await response.json();
   if(!response.ok)throw Error(result.error||'Falha ao enviar.');
   setText('');stick.current=true;await load();
  }catch(failure){setError(failure instanceof Error?failure.message:'Falha ao enviar.')}
  finally{setSending(false)}
 }

 async function clearChat(){
  if(!window.confirm('Apagar todas as mensagens do chat para todos os administradores? Os chamados não são apagados.'))return;
  try{
   const response=await fetch('/api/admin/chat/clear',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
   const result=await response.json().catch(()=>({}));
   if(!response.ok)throw Error(result.error||'Falha ao limpar o chat.');
   setText('');stick.current=true;await load();
  }catch(failure){setError(failure instanceof Error?failure.message:'Falha ao limpar o chat.')}
 }

 async function act(ticket:Ticket,status:Status,claim:boolean,assignTo?:number){
  setBusy(ticket.id);
  try{
   const response=await fetch('/api/feedback/'+ticket.id,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(assignTo?{status,assign_to:assignTo}:{status,claim})});
   const result=await response.json().catch(()=>({}));
   if(!response.ok)throw Error(result.error||'Falha ao atualizar o chamado.');
   stick.current=true;await load();await loadBoard();
  }catch(failure){setError(failure instanceof Error?failure.message:'Falha ao atualizar o chamado.')}
  finally{setBusy(null)}
 }

 async function changePhoto(file:File|undefined){
  if(!file)return;
  try{
   const image=await squareJpeg(file);
   const response=await fetch('/api/account/avatar',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({image})});
   const result=await response.json().catch(()=>({}));
   if(!response.ok)throw Error(result.error||'Falha ao enviar a foto.');
   await load();
  }catch(failure){setError(failure instanceof Error?failure.message:'Falha ao enviar a foto.')}
  finally{if(picker.current)picker.current.value=''}
 }

 const online=chatOnline.length?chatOnline:(appOnline||[]);
 const onlineIds=new Set(online.map(person=>person.id));
 const idByName=new Map(admins.map(admin=>[admin.name,admin.id]));
 const roleOf=(id:number)=>primary.includes(id)?'Administrador principal':admins.some(admin=>admin.id===id)?'Administrador':'';

 function avatar(id:number|null|undefined,name:string,size=32){
  const style={width:size,height:size,fontSize:Math.round(size*0.4),['--avatar-hue' as string]:hue(name)};
  if(id===0||name===BOT_NAME)return <span className="chat-avatar bot" style={style} title={BOT_NAME}><Bot size={Math.round(size*0.58)}/></span>;
  const version=id?avatars[id]:undefined;
  const body=version?<img src={`/api/avatars/${id}?v=${version}`} alt=""/>:initials(name);
  const dot=id&&onlineIds.has(id)?<i className="chat-avatar-dot" title="Online"/>:null;
  if(me&&id===me.id)return <button type="button" className="chat-avatar mine" style={style} title="Trocar minha foto de perfil" onClick={()=>picker.current?.click()}>{body}<span className="chat-avatar-edit"><Camera size={Math.round(size*0.4)}/></span>{dot}</button>;
  return <span className="chat-avatar" style={style} title={name}>{body}{dot}</span>;
 }

 function actions(ticket:Ticket){
  const id=ticket.id;
  const mine=!!me&&ticket.assigned_to===me.name;
  return <div className="chat-ticket-actions">
   {ticket.status!=='resolved'&&!mine&&<button type="button" className="primary" disabled={busy===id} onClick={()=>void act(ticket,'in_progress',true)}>{ticket.assigned_to?'Assumir no lugar':'Eu assumo'}</button>}
   {ticket.status!=='resolved'&&mine&&<button type="button" disabled={busy===id} onClick={()=>void act(ticket,'resolved',false)}>Marcar resolvido</button>}
   {ticket.status==='resolved'&&<button type="button" disabled={busy===id} onClick={()=>void act(ticket,'open',false)}>Reabrir</button>}
   {ticket.status!=='resolved'&&admins.length>1&&<select aria-label="Passar o chamado para outro administrador" value="" disabled={busy===id} onChange={event=>{const target=Number(event.target.value);if(target)void act(ticket,'in_progress',true,target)}}><option value="">Passar para…</option>{admins.filter(admin=>admin.name!==ticket.assigned_to).map(admin=><option key={admin.id} value={admin.id}>{admin.name}{onlineIds.has(admin.id)?' (online)':''}</option>)}</select>}
  </div>;
 }

 // Resumo do chamado dentro da mensagem do bot: situação atual, responsável e ações.
 function card(id:number){
  const ticket=tickets[id];
  if(!ticket)return null;
  return <div className={'chat-ticket '+ticket.status}>
   <div className="chat-ticket-line"><b>#{ticket.id}</b><span>{kindLabel(ticket.kind)}</span><span className="chat-status">{statusLabel[ticket.status]}</span>
    <span className="chat-ticket-owner">{ticket.assigned_to?<>{avatar(idByName.get(ticket.assigned_to),ticket.assigned_to,18)}{ticket.assigned_to}</>:<em>sem responsável</em>}</span></div>
   {actions(ticket)}
  </div>;
 }

 const matches=(item:BoardItem,value:typeof filter)=>value==='all'||(value==='resolved'?item.status==='resolved':item.status!=='resolved'&&(value==='active'||item.assigned_to===me?.name));
 const count=(value:typeof filter)=>board.filter(item=>matches(item,value)).length;
 const shown=board.filter(item=>matches(item,filter));

 return <section className="panel admin-chat">
  <input ref={picker} type="file" accept="image/*" hidden onChange={event=>void changePhoto(event.target.files?.[0])}/>
  <header className="admin-chat-head">
   <div><h2><MessageSquare size={19}/> Chat dos administradores</h2><p>Visível só para administradores. Clique na sua foto para trocá-la.</p></div>
   <div className="chat-online" title="Ativos no último minuto">
    <span className="chat-online-label">Online agora · {online.length}</span>
    {online.map(person=><span key={person.id} className="chat-online-person">{avatar(person.id,person.name,22)}<span>{person.name}<small>{person.role}</small></span></span>)}
    <button type="button" className="chat-sound" aria-pressed={sound} title={sound?'Desligar o som das mensagens':'Ligar o som das mensagens'} onClick={()=>{onSound(!sound);if(!sound)playChatSound()}}>{sound?<Volume2 size={15}/>:<VolumeX size={15}/>} {sound?'Som ligado':'Som desligado'}</button>
    {'Notification' in window&&Notification.permission==='default'&&<button type="button" className="link" onClick={()=>void Notification.requestPermission()}>Ativar avisos na área de trabalho</button>}
   </div>
  </header>
  <div className="admin-chat-body">
   <div className="admin-chat-main">
    <div className="admin-chat-list" ref={list} onScroll={event=>{const el=event.currentTarget;stick.current=el.scrollHeight-el.scrollTop-el.clientHeight<60}}>
     {!messages.length&&<p className="admin-chat-empty">Nenhuma mensagem ainda. Comece a conversa.</p>}
     {messages.map((message,index)=>{
      const bot=message.user_id===0;
      const previous=messages[index-1];
      const grouped=!bot&&!!previous&&previous.user_id===message.user_id&&new Date(message.created_at).getTime()-new Date(previous.created_at).getTime()<5*60000;
      const name=bot?BOT_NAME:message.author;
      const role=bot?'':roleOf(message.user_id);
      return <div key={message.id} className={'chat-row'+(bot?' bot':'')+(grouped?' grouped':'')+(message.user_id===me?.id?' mine':'')}>
       <div className="chat-row-avatar">{!grouped&&avatar(message.user_id,name)}</div>
       <div className="chat-row-body">
        {!grouped&&<div className="chat-row-head"><b>{name}</b>{bot?<span className="chat-tag bot">BOT</span>:role&&<span className={'chat-tag'+(role==='Administrador principal'?' principal':'')}>{role}</span>}<time>{when(message.created_at)}</time></div>}
        <div className="chat-row-text">{message.text}</div>
        {message.feedback_id?card(message.feedback_id):null}
       </div>
      </div>;
     })}
    </div>
    {error&&<p role="alert" className="warning">{error}</p>}
    <form className="admin-chat-form" onSubmit={event=>{event.preventDefault();void send()}}>
     {me&&avatar(me.id,me.name,36)}
     <textarea value={text} maxLength={2000} rows={2} placeholder="Escreva uma mensagem… (Enter envia, Shift+Enter quebra linha, /limpar apaga o chat)"
      onChange={event=>setText(event.target.value)}
      onKeyDown={event=>{if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();void send()}}}/>
     <button className="primary" type="submit" disabled={sending||!text.trim()}><Send size={15}/> Enviar</button>
    </form>
   </div>
   <aside className="chat-board" aria-label="Chamados e retornos">
    <div className="chat-board-tabs">
     <button type="button" aria-pressed={panel==='tickets'} onClick={()=>setPanel('tickets')}><ClipboardList size={16}/> Chamados <small>{count('active')}</small></button>
     <button type="button" aria-pressed={panel==='returns'} onClick={()=>setPanel('returns')}><ClipboardCheck size={16}/> Retornos <small>{missing??'…'}</small></button>
    </div>
    <MissingReturns visible={panel==='returns'} editorOpen={editorOpen} onOpenOrder={onOpenOrder} onReturn={onReturn} onCount={setMissing}/>
    {panel==='tickets'&&<><div className="chat-board-head">
     {onOpenReports&&<button type="button" className="link" onClick={onOpenReports}>Abrir Relatos</button>}
     <div className="chat-board-filters">{([['active','Em aberto'],['mine','Meus'],['resolved','Resolvidos'],['all','Todos']] as const).map(([value,label])=><button key={value} type="button" className={filter===value?'active':''} onClick={()=>setFilter(value)}>{label} <small>{count(value)}</small></button>)}</div>
    </div>
    <div className="chat-board-list">
     {!shown.length&&<p className="admin-chat-empty">Nenhum chamado aqui.</p>}
     {shown.map(item=>{const ticket:Ticket={id:item.id,title:item.title,kind:item.kind,status:item.status,assigned_to:item.assigned_to||''};
      return <div key={item.id} className={'chat-board-item '+item.status}>
       <div className="chat-board-title"><b>#{item.id}</b><span>{item.title}</span><span className="chat-status">{statusLabel[item.status]}</span></div>
       <div className="chat-board-meta">{kindLabel(item.kind)}{item.module?' · '+item.module:''} · {when(item.created_at)}</div>
       <div className="chat-board-people">
        <span><small>Enviado por</small>{avatar(item.author_user_id,item.author,20)}{item.author}</span>
        <span><small>Capturado por</small>{item.assigned_to?<>{avatar(idByName.get(item.assigned_to),item.assigned_to,20)}{item.assigned_to}</>:<em>ninguém ainda</em>}</span>
       </div>
       {actions(ticket)}
      </div>})}
    </div></>}
   </aside>
  </div>
 </section>;
}
