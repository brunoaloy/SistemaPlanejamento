import { useKept } from './shared/keep';
import {Fragment,useEffect,useRef,useState} from 'react';
import {ArrowDown,Bot,Camera,ClipboardCheck,ClipboardList,EyeOff,MessageSquare,Send,Volume2,VolumeX} from 'lucide-react';
import {chatView,playChatSound} from './ChatNotifier';
import {ImageDrafts,ImagePicker,ImageStrip,useImages} from './ImageAttach';
import MissingReturns from './MissingReturns';
import {saveAvatar} from './shared/avatar';
import './adminChat.css';

type Status='open'|'in_progress'|'resolved';
type Ticket={id:number;title:string;kind:string;status:Status;assigned_to:string;author?:string;module?:string;description?:string;resolution?:string;images?:number[]};
type Channel='tickets'|'talk';
type Command={name:string;sample:string;description:string};
type Message={id:number;channel:Channel;command?:string;user_id:number;author:string;text:string;created_at:string;feedback_id:number|null;feedback?:Ticket|null;images?:number[]};
type BoardItem={id:number;title:string;kind:string;module:string;author:string;author_user_id:number|null;status:Status;assigned_to:string|null;created_at:string;description?:string;resolution?:string|null;images?:number[]};
type Person={id:number;name:string;role:string};

const IMAGE_ONLY='(imagem)';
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


// Chat interno dos administradores, com a caixa de chamados ao lado.
// Números de ordem no texto viram botões que abrem o histórico da ordem.
const ORDER_NUMBER=/(?<!\d)(6\d{9})(?!\d)/;
function OrderText({text,onOrder}:{text:string;onOrder:(order:string)=>void}){
 return <>{text.split(ORDER_NUMBER).map((part,index)=>index%2?<button key={index} type="button" className="chat-order" title={'Ver a ordem '+part} onClick={()=>onOrder(part)}>{part}</button>:part)}</>;
}
// Texto longo aparece resumido, com botão para ver tudo.
function LongText({text,limit,onOrder}:{text:string;limit:number;onOrder:(order:string)=>void}){
 const [open,setOpen]=useState(false);
 const long=text.length>limit+40;
 const cut=text.slice(0,limit).replace(/\s+\S*$/,'');
 return <><OrderText text={long&&!open?cut+'…':text} onOrder={onOrder}/>{long&&<button type="button" className="chat-more" aria-expanded={open} onClick={()=>setOpen(!open)}>{open?'Ver menos':'Ver tudo'}</button>}</>;
}

export default function AdminChat({onOrder,onOpenReports,onOpenOrder,onReturn,sound,onSound,onPhoto,editorOpen=false,online:appOnline}:{onOrder:(order:string)=>void;sound:boolean;onSound:(on:boolean)=>void;onPhoto:()=>void;onOpenReports?:()=>void;onReturn:(id:number)=>void;onOpenOrder:(id:number)=>void;editorOpen?:boolean;online?:Person[]}){
 const [channel,setChannel]=useKept<Channel>('chat.channel','talk');
 const [unread,setUnread]=useState<Record<Channel,number>>({tickets:0,talk:0});
 const [commands,setCommands]=useState<Command[]>([]);
 const [picked,setPicked]=useState(0);
 // Respostas de comandos: só quem pediu vê, e somem ao sair do chat.
 const [replies,setReplies]=useState<Message[]>([]);
 const opened=useRef(false);
 const box=useRef<HTMLTextAreaElement>(null);
 const [panel,setPanel]=useKept<'tickets'|'returns'>('chat.panel','returns');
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
 const pictures=useImages();
 const [sending,setSending]=useState(false);
 const [busy,setBusy]=useState<number|null>(null);
 // Resposta sendo escrita para fechar um chamado; "place" separa o cartão do chat do quadro ao lado.
 const [answer,setAnswer]=useState<{place:string;id:number;text:string}|null>(null);
 const [board,setBoard]=useState<BoardItem[]>([]);
 const [filter,setFilter]=useKept<'active'|'mine'|'resolved'|'all'>('chat.filter','active');
 const last=useRef(0);
 const since=useRef('');
 const list=useRef<HTMLDivElement>(null);
 // Só deixa de acompanhar o fim quando a pessoa rola para cima; imagem ou cartão que cresce não conta.
 const stick=useRef(true),lastTop=useRef(0);
 const picker=useRef<HTMLInputElement>(null);
 const epoch=useRef<string|null>(null);
 // Até onde a pessoa já tinha lido ao abrir cada canal: a linha "Novas mensagens" fica ali.
 const [mark,setMark]=useState<Record<Channel,number>|null>(null);
 const [below,setBelow]=useState(0);

 async function load(){
  try{
   const response=await fetch('/api/admin/chat?after='+last.current+(since.current?'&since='+encodeURIComponent(since.current):''));
   const result=await response.json();
   if(!response.ok)throw Error(result.error||'Falha ao carregar o chat.');
   // Alguém limpou o chat: descarta as mensagens antigas e recarrega desde o início.
   if(epoch.current!==null&&result.epoch!==epoch.current){epoch.current=result.epoch;last.current=0;setMessages([]);return load()}
   epoch.current=result.epoch;
   setUnread(result.unread);setCommands(result.commands||[]);setMark(previous=>previous||result.seen);
   // Abre no canal que tem novidade; depois disso, quem escolhe é a pessoa.
   if(!opened.current){opened.current=true;if(chatView.wanted)open(chatView.wanted);else if(result.unread.tickets&&!result.unread.talk)open('tickets');chatView.wanted=null}
   setMe({id:result.me,name:result.me_name});setPrimary(result.primary||[]);setAdmins(result.admins||[]);setChatOnline(result.online||[]);setAvatars(result.avatars||{});
   since.current=result.now;
   const fresh:Record<number,Ticket>={};
   for(const message of result.messages as Message[])if(message.feedback)fresh[message.feedback.id]=message.feedback;
   for(const ticket of result.tickets as Ticket[])fresh[ticket.id]=ticket;
   if(Object.keys(fresh).length){setTickets(previous=>({...previous,...fresh}));void loadBoard()}
   if(result.messages.length){
    last.current=result.messages[result.messages.length-1].id;
    setMessages(previous=>[...previous,...result.messages].slice(-500));
    if(!stick.current){const fresh=(result.messages as Message[]).filter(message=>message.channel===chatView.channel&&message.user_id!==result.me).length;if(fresh)setBelow(count=>count+fresh)}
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
  const newest=messages.filter(message=>message.channel===channel).pop()?.id;
  if(!newest)return;
  const markRead=()=>{if(document.visibilityState==='visible')void fetch('/api/admin/chat/read',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({last_id:newest,channel})}).catch(()=>undefined)};
  markRead();document.addEventListener('visibilitychange',markRead);
  return ()=>document.removeEventListener('visibilitychange',markRead);
 },[messages,channel]);
 useEffect(()=>{if(stick.current&&list.current)list.current.scrollTop=list.current.scrollHeight},[messages,replies,channel,tickets]);

 // O aviso precisa saber qual canal está na tela e pode pedir para abrir o outro.
 useEffect(()=>{chatView.channel=channel;setBelow(0)},[channel]);
 useEffect(()=>{
  const go=()=>{if(chatView.wanted)open(chatView.wanted);chatView.wanted=null};
  window.addEventListener('chat-canal',go);
  return ()=>{window.removeEventListener('chat-canal',go);chatView.channel=null};
 },[]);
 function open(next:Channel){const from=chatView.channel;if(from&&from!==next)setMark(previous=>previous&&({...previous,[from]:last.current}));setChannel(next);setPanel(next==='tickets'?'tickets':'returns');stick.current=true}
 const typing=/^\/(\S*)$/.exec(text)?.[1].toLowerCase();
 const options=typing===undefined?[]:commands.filter(command=>command.name.startsWith(typing));
 function choose(command:Command){
  setPicked(0);
  if(command.sample){setText('/'+command.name+' ');box.current?.focus();return}
  void send('/'+command.name);
 }

 async function send(given?:string){
  const value=(given??text).trim();
  const images=given?[]:pictures.images;
  if((!value&&!images.length)||sending||pictures.working)return;
  if(value.toLowerCase()==='/limpar'){void clearChat();return}
  setSending(true);
  try{
   const response=await fetch('/api/admin/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:value,channel,images})});
   const result=await response.json();
   if(!response.ok)throw Error(result.error||'Falha ao enviar.');
   if(result.reply)setReplies(previous=>[...previous,{id:-Date.now(),channel,command:value,user_id:0,author:BOT_NAME,text:result.reply,created_at:result.at,feedback_id:null}].slice(-30));
   setText('');if(images.length)pictures.clear();stick.current=true;setBelow(0);setMark(previous=>previous&&({...previous,[channel]:last.current}));await load();
  }catch(failure){setError(failure instanceof Error?failure.message:'Falha ao enviar.')}
  finally{setSending(false)}
 }

 async function clearChat(){
  if(!window.confirm('Apagar as mensagens da Conversa para todos os administradores? O canal Chamados continua como está.'))return;
  try{
   const response=await fetch('/api/admin/chat/clear',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
   const result=await response.json().catch(()=>({}));
   if(!response.ok)throw Error(result.error||'Falha ao limpar o chat.');
   setText('');setReplies([]);open('talk');await load();
  }catch(failure){setError(failure instanceof Error?failure.message:'Falha ao limpar o chat.')}
 }

 async function act(ticket:Ticket,status:Status,claim:boolean,assignTo?:number,resolution?:string){
  setBusy(ticket.id);
  try{
   const response=await fetch('/api/feedback/'+ticket.id,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(assignTo?{status,assign_to:assignTo}:{status,claim,...(resolution?{resolution}:{})})});
   const result=await response.json().catch(()=>({}));
   if(!response.ok)throw Error(result.error||'Falha ao atualizar o chamado.');
   setAnswer(current=>current?.id===ticket.id?null:current);stick.current=true;await load();await loadBoard();
  }catch(failure){setError(failure instanceof Error?failure.message:'Falha ao atualizar o chamado.')}
  finally{setBusy(null)}
 }

 async function changePhoto(file:File|undefined){
  if(!file)return;
  try{
   await saveAvatar(file);
   onPhoto();await load();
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

 function actions(ticket:Ticket,place:string){
  const id=ticket.id;
  const mine=!!me&&ticket.assigned_to===me.name;
  if(answer?.id===id&&answer.place===place&&ticket.status!=='resolved'){
   const reply=answer.text.trim();
   return <form className="chat-answer" onSubmit={event=>{event.preventDefault();if(reply)void act(ticket,'resolved',false,undefined,reply)}}>
    <label>Resposta para {ticket.author||'quem abriu'}
     <textarea autoFocus rows={4} maxLength={4000} value={answer.text} placeholder="O que foi feito e o que a pessoa precisa conferir." onChange={event=>setAnswer({place,id,text:event.target.value})}/></label>
    <div className="chat-ticket-actions">
     <button type="submit" className="primary" disabled={busy===id||!reply}>Responder e resolver</button>
     {!reply&&<button type="button" disabled={busy===id} onClick={()=>void act(ticket,'resolved',false)}>Resolver sem resposta</button>}
     <button type="button" disabled={busy===id} onClick={()=>{if(!reply||window.confirm('Descartar a resposta que você escreveu?'))setAnswer(null)}}>Cancelar</button>
    </div>
   </form>;
  }
  return <div className="chat-ticket-actions">
   {ticket.status!=='resolved'&&!mine&&<button type="button" className="primary" disabled={busy===id} onClick={()=>void act(ticket,'in_progress',true)}>{ticket.assigned_to?'Assumir no lugar':'Eu assumo'}</button>}
   {ticket.status!=='resolved'&&mine&&<button type="button" disabled={busy===id} onClick={()=>{if(!answer?.text.trim()||window.confirm('Descartar a resposta que você estava escrevendo?'))setAnswer({place,id,text:ticket.resolution||''})}}>Resolver…</button>}
   {ticket.status==='resolved'&&<button type="button" disabled={busy===id} onClick={()=>void act(ticket,'open',false)}>Reabrir</button>}
   {ticket.status!=='resolved'&&admins.length>1&&<select aria-label="Passar o chamado para outro administrador" value="" disabled={busy===id} onChange={event=>{const target=Number(event.target.value);if(target)void act(ticket,'in_progress',true,target)}}><option value="">Passar para…</option>{admins.filter(admin=>admin.name!==ticket.assigned_to).map(admin=><option key={admin.id} value={admin.id}>{admin.name}{onlineIds.has(admin.id)?' (online)':''}</option>)}</select>}
  </div>;
 }

 function report(ticket:Ticket,limit:number){
  return <>
   {ticket.description&&<div className="chat-ticket-text"><LongText text={ticket.description} limit={limit} onOrder={onOrder}/></div>}
   <ImageStrip ids={ticket.images}/>
   {ticket.resolution&&<div className="chat-ticket-text answer"><b>Resposta</b> <LongText text={ticket.resolution} limit={limit} onOrder={onOrder}/></div>}
  </>;
 }

 // Resumo do chamado dentro da mensagem do bot: situação atual, responsável e ações.
 function card(id:number){
  const ticket=tickets[id];
  if(!ticket)return null;
  return <div className={'chat-ticket '+ticket.status}>
   <div className="chat-ticket-line"><b>#{ticket.id}</b><span>{kindLabel(ticket.kind)}</span><span className="chat-status">{statusLabel[ticket.status]}</span>
    <span className="chat-ticket-owner">{ticket.assigned_to?<>{avatar(idByName.get(ticket.assigned_to),ticket.assigned_to,18)}{ticket.assigned_to}</>:<em>sem responsável</em>}</span></div>
   {report(ticket,420)}
   {actions(ticket,'chat')}
  </div>;
 }

 const matches=(item:BoardItem,value:typeof filter)=>value==='all'||(value==='resolved'?item.status==='resolved':item.status!=='resolved'&&(value==='active'||item.assigned_to===me?.name));
 const visible=[...messages,...replies].filter(message=>message.channel===channel).sort((a,b)=>a.created_at.localeCompare(b.created_at)||(a.id<0?1:b.id<0?-1:a.id-b.id));
 // O cartão com os botões fica só na última novidade de cada chamado.
 const latestCard=new Map(visible.filter(message=>message.user_id===0&&message.feedback_id).map(message=>[message.feedback_id,message.id]));
 const firstNew=mark?visible.find(message=>message.id>mark[channel]&&message.user_id!==me?.id)?.id:undefined;
 const count=(value:typeof filter)=>board.filter(item=>matches(item,value)).length;
 const shown=board.filter(item=>matches(item,filter));

 return <section className="panel admin-chat">
  <input ref={picker} type="file" accept="image/*" hidden onChange={event=>void changePhoto(event.target.files?.[0])}/>
  <header className="admin-chat-head">
   <div><p>Visível só para administradores. Clique na sua foto para trocá-la.</p></div>
   <div className="chat-online" title="Ativos no último minuto">
    <span className="chat-online-label">{online.length} online</span>
    {online.map(person=><span key={person.id} className="chat-online-person" title={person.name+' · '+person.role}>{avatar(person.id,person.name,28)}</span>)}
    <button type="button" className="chat-sound" aria-pressed={sound} aria-label={sound?'Desligar o som das mensagens':'Ligar o som das mensagens'} title={sound?'Desligar o som das mensagens':'Ligar o som das mensagens'} onClick={()=>{onSound(!sound);if(!sound)playChatSound('talk')}}>{sound?<Volume2 size={16}/>:<VolumeX size={16}/>}</button>
    {'Notification' in window&&Notification.permission==='default'&&<button type="button" className="link" onClick={()=>void Notification.requestPermission()}>Ativar avisos na área de trabalho</button>}
   </div>
  </header>
  <div className="admin-chat-body">
   <div className="admin-chat-main">
    <div className="chat-channels" role="tablist" aria-label="Canais do chat">{([['tickets','Chamados',ClipboardList,'Fica guardado, não se apaga'],['talk','Conversa',MessageSquare,'Papo e comandos']] as const).map(([value,label,Icon,hint])=><button key={value} type="button" role="tab" aria-selected={channel===value} title={hint} onClick={()=>open(value)}><Icon size={17}/> {label}{channel!==value&&unread[value]>0&&<small aria-label={unread[value]+' não lidas'}>{unread[value]}</small>}</button>)}</div>
    <div className="admin-chat-list" ref={list} onScroll={event=>{const el=event.currentTarget;const end=el.scrollHeight-el.scrollTop-el.clientHeight<60;if(end||el.scrollTop<lastTop.current)stick.current=end;lastTop.current=el.scrollTop;if(stick.current&&below)setBelow(0)}}>
     {!visible.length&&<p className="admin-chat-empty">{channel==='tickets'?'Nenhum chamado ainda. Quando alguém abrir um, ele aparece aqui.':'Nenhuma mensagem ainda. Comece a conversa ou digite / para ver os comandos.'}</p>}
     {visible.map((message,index)=>{
      const bot=message.user_id===0;
      const previous=visible[index-1];
      const grouped=!bot&&!!previous&&previous.user_id===message.user_id&&new Date(message.created_at).getTime()-new Date(previous.created_at).getTime()<5*60000;
      const name=bot?BOT_NAME:message.author;
      const role=bot?'':roleOf(message.user_id);
      return <Fragment key={message.id}>{message.id===firstNew&&<div className="chat-new" role="separator"><span>Novas mensagens</span></div>}<div className={'chat-row'+(bot?' bot':'')+(message.command?' private':'')+(grouped?' grouped':'')+(message.user_id===me?.id?' mine':'')}>
       <div className="chat-row-avatar">{!grouped&&avatar(message.user_id,name)}</div>
       <div className="chat-row-body">
        {!grouped&&<div className="chat-row-head"><b>{name}</b>{bot?<span className="chat-tag bot">BOT</span>:role&&<span className={'chat-tag'+(role==='Administrador principal'?' principal':'')}>{role}</span>}<time>{when(message.created_at)}</time>{message.command&&<span className="chat-private"><EyeOff size={13}/> Só você vê · {message.command}</span>}</div>}
        {!(message.images?.length&&message.text===IMAGE_ONLY)&&<div className="chat-row-text"><OrderText text={message.text} onOrder={onOrder}/></div>}
        <ImageStrip ids={message.images}/>
        {message.feedback_id&&latestCard.get(message.feedback_id)===message.id?card(message.feedback_id):null}
       </div>
      </div></Fragment>;
     })}
     {below>0&&<button type="button" className="chat-below" onClick={()=>{stick.current=true;setBelow(0);if(list.current)list.current.scrollTop=list.current.scrollHeight}}><ArrowDown size={15}/> {below===1?'1 mensagem nova':below+' mensagens novas'}</button>}
    </div>
    {error&&<p role="alert" className="warning">{error}</p>}
    <ImageDrafts state={pictures} disabled={sending}/>
    <form className="admin-chat-form" onPaste={pictures.paste} onSubmit={event=>{event.preventDefault();void send()}}>
     {options.length>0&&<ul className="chat-commands" role="listbox" aria-label="Comandos">{options.map((command,index)=><li key={command.name}><button type="button" role="option" aria-selected={index===Math.min(picked,options.length-1)} onMouseEnter={()=>setPicked(index)} onClick={()=>choose(command)}><b>/{command.name}</b>{command.sample&&<i>{command.sample}</i>}<span>{command.description}</span></button></li>)}</ul>}
     {me&&avatar(me.id,me.name,36)}
     <textarea ref={box} value={text} maxLength={2000} rows={2} aria-label="Mensagem" placeholder={channel==='tickets'?'Comente um chamado. Comece com o número, como #11, para ligar a ele.':'Escreva uma mensagem ou digite / para ver os comandos.'}
      onChange={event=>{setText(event.target.value);setPicked(0)}}
      onKeyDown={event=>{
       if(options.length&&['ArrowDown','ArrowUp'].includes(event.key)){event.preventDefault();setPicked(index=>(Math.min(index,options.length-1)+(event.key==='ArrowDown'?1:options.length-1))%options.length);return}
       if(options.length&&event.key==='Escape'){event.preventDefault();setText('');return}
       if(options.length&&(event.key==='Tab'||event.key==='Enter'&&!event.shiftKey)){event.preventDefault();choose(options[Math.min(picked,options.length-1)]);return}
       if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();void send()}
      }}/>
     <ImagePicker state={pictures} disabled={sending}/>
     <button className="primary" type="submit" disabled={sending||pictures.working||(!text.trim()&&!pictures.images.length)}><Send size={15}/> Enviar</button>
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
     {shown.map(item=>{const ticket:Ticket={id:item.id,title:item.title,kind:item.kind,status:item.status,assigned_to:item.assigned_to||'',author:item.author,description:item.description,resolution:item.resolution||'',images:item.images};
      return <div key={item.id} className={'chat-board-item '+item.status}>
       <div className="chat-board-title"><b>#{item.id}</b><span>{item.title}</span><span className="chat-status">{statusLabel[item.status]}</span></div>
       <div className="chat-board-meta">{kindLabel(item.kind)}{item.module?' · '+item.module:''} · {when(item.created_at)}</div>
       <div className="chat-board-people">
        <span><small>Enviado por</small>{avatar(item.author_user_id,item.author,20)}{item.author}</span>
        <span><small>Capturado por</small>{item.assigned_to?<>{avatar(idByName.get(item.assigned_to),item.assigned_to,20)}{item.assigned_to}</>:<em>ninguém ainda</em>}</span>
       </div>
       {report(ticket,130)}
       {actions(ticket,'board')}
      </div>})}
    </div></>}
   </aside>
  </div>
 </section>;
}
