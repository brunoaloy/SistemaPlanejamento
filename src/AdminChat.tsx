import { keptValue, useKept } from './shared/keep';
import {Fragment,useEffect,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {ArrowDown,ArrowLeft,Bot,Camera,CheckCheck,ClipboardCheck,EyeOff,History,MessageSquare,Search,Send,Smile,SquareSlash,Volume2,VolumeX,X} from 'lucide-react';
import {chatView,playChatSound} from './ChatNotifier';
import {chatText,inView,onlyEmoji,stickerOf,stickerText,viewOf,type ChatView} from './chatGroups';
import ChatPicker,{Sticker} from './ChatPicker';
import {useMobile} from './mobile/useMobile';
import {ImageDrafts,ImagePicker,ImageStrip,useImages} from './ImageAttach';
import MissingReturns from './MissingReturns';
import {saveAvatar} from './shared/avatar';
import './adminChat.css';

type Status='open'|'in_progress'|'resolved';
type Ticket={id:number;title:string;kind:string;status:Status;assigned_to:string;author?:string;module?:string;description?:string;resolution?:string;images?:number[]};
type Channel='tickets'|'talk';
type Command={name:string;sample:string;description:string};
type Message={id:number;channel:Channel;command?:string;user_id:number;author:string;text:string;created_at:string;feedback_id:number|null;feedback?:Ticket|null;images?:number[];view?:ChatView};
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

const dayName=(value:string)=>{
 const date=new Date(value),now=new Date(),yesterday=new Date(now.getFullYear(),now.getMonth(),now.getDate()-1);
 return date.toDateString()===now.toDateString()?'Hoje':date.toDateString()===yesterday.toDateString()?'Ontem':date.toLocaleDateString('pt-BR',date.getFullYear()===now.getFullYear()?{day:'2-digit',month:'2-digit'}:{day:'2-digit',month:'2-digit',year:'numeric'});
};
const clock=(value:string)=>new Date(value).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});
const short=(value:string)=>dayName(value)==='Hoje'?clock(value):dayName(value);
const plain=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
/** Texto de um comentário sem o número do chamado, que já está no título. */
const bare=(message:{text:string;feedback_id:number|null})=>message.feedback_id?message.text.replace(new RegExp('^#'+message.feedback_id+'\\b\\s*'),''):message.text;

// Chat interno dos administradores: a lista à esquerda, o que estiver aberto à direita.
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
 const mobile=useMobile();
 const [view,setView]=useKept<ChatView>('chat.view','talk');
 // No celular a lista ocupa a tela; escolher um item mostra a conversa no lugar dela.
 const [home,setHome]=useKept('chat.home',true);
 const showing=!mobile||!home;
 const channel:Channel=view==='talk'||view==='returns'?'talk':'tickets';
 const [unread,setUnread]=useState<Record<Channel,number>>({tickets:0,talk:0});
 const [ticketUnread,setTicketUnread]=useState<Record<string,number>>({});
 const [readBy,setReadBy]=useState<{name:string;last_id:number}[]>([]);
 const [search,setSearch]=useState('');
 const [picking,setPicking]=useState(false);
 const [commands,setCommands]=useState<Command[]>([]);
 const [picked,setPicked]=useState(0);
 // Respostas de comandos: só quem pediu vê, e somem ao sair do chat.
 const [replies,setReplies]=useState<Message[]>([]);
 const opened=useRef(false);
 const box=useRef<HTMLTextAreaElement>(null);
 const [missing,setMissing]=useState<number|null>(null);
 const [messages,setMessages]=useState<Message[]>([]);
 const [tickets,setTickets]=useState<Record<number,Ticket>>({});
 const [me,setMe]=useState<{id:number;name:string}|null>(null);
 const [primary,setPrimary]=useState<number[]>([]);
 const [admins,setAdmins]=useState<{id:number;name:string}[]>([]);
 const [chatOnline,setChatOnline]=useState<Person[]>([]);
 const [avatars,setAvatars]=useState<Record<number,number>>({});
 // Um rascunho para cada conversa: trocar de chamado não leva o texto junto.
 const [drafts,setDrafts]=useKept<Record<string,string>>('chat.drafts',{});
 const text=drafts[view]||'';
 const setText=(value:string,place:ChatView=view)=>setDrafts(previous=>({...previous,[place]:value}));
 const [error,setError]=useState('');
 const pictures=useImages();
 const [sending,setSending]=useState(false);
 const [busy,setBusy]=useState<number|null>(null);
 // Resposta sendo escrita para fechar um chamado.
 const [answer,setAnswer]=useState<{id:number;text:string}|null>(null);
 const [board,setBoard]=useState<BoardItem[]>([]);
 const [filter,setFilter]=useKept<'active'|'mine'|'resolved'|'all'>('chat.filter','active');
 const last=useRef(0);
 const since=useRef('');
 const list=useRef<HTMLDivElement>(null);
 // Só deixa de acompanhar o fim quando a pessoa rola para cima; imagem ou cartão que cresce não conta.
 const stick=useRef(true),lastTop=useRef(0);
 const picker=useRef<HTMLInputElement>(null);
 const epoch=useRef<string|null>(null);
 // Até onde a pessoa já tinha lido ao abrir cada conversa: a linha "Novas mensagens" fica ali.
 const [mark,setMark]=useState<number|null>(null);
 const seen=useRef<Record<string,number>>({});
 const [below,setBelow]=useState(0);

 async function load(){
  try{
   const response=await fetch('/api/admin/chat?after='+last.current+(since.current?'&since='+encodeURIComponent(since.current):''));
   const result=await response.json();
   if(!response.ok)throw Error(result.error||'Falha ao carregar o chat.');
   // Alguém limpou o chat: descarta as mensagens antigas e recarrega desde o início.
   if(epoch.current!==null&&result.epoch!==epoch.current){epoch.current=result.epoch;last.current=0;setMessages([]);return load()}
   epoch.current=result.epoch;
   setUnread(result.unread);setTicketUnread(result.ticket_unread||{});setReadBy(result.read_by||[]);setCommands(result.commands||[]);seen.current=result.seen;
   // Abre onde tem novidade; depois disso, quem escolhe é a pessoa.
   if(!opened.current){
    opened.current=true;
    const news=(result.messages as Message[]).filter(message=>message.channel==='tickets'&&message.feedback_id&&result.ticket_unread?.[message.feedback_id]).pop();
    if(chatView.wanted)open(chatView.wanted);
    else if(news&&!result.unread.talk&&!mobile&&keptValue('chat.view')===undefined)open(viewOf(news));
    else setMark(seenIn(view));
    chatView.wanted=null;
   }
   setMe({id:result.me,name:result.me_name});setPrimary(result.primary||[]);setAdmins(result.admins||[]);setChatOnline(result.online||[]);setAvatars(result.avatars||{});
   since.current=result.now;
   const fresh:Record<number,Ticket>={};
   for(const message of result.messages as Message[])if(message.feedback)fresh[message.feedback.id]=message.feedback;
   for(const ticket of result.tickets as Ticket[])fresh[ticket.id]=ticket;
   if(Object.keys(fresh).length){setTickets(previous=>({...previous,...fresh}));void loadBoard()}
   if(result.messages.length){
    last.current=result.messages[result.messages.length-1].id;
    setMessages(previous=>[...previous,...result.messages].slice(-500));
    if(!stick.current){const fresh=(result.messages as Message[]).filter(message=>inView(message,chatView.view)&&message.user_id!==result.me).length;if(fresh)setBelow(count=>count+fresh)}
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
 // Marca como lidas as mensagens que estão na tela, só com a página visível.
 useEffect(()=>{
  const newest=showing?messages.filter(message=>inView(message,view)).pop()?.id:undefined;
  if(!newest)return;
  const markRead=()=>{if(document.visibilityState==='visible')void fetch('/api/admin/chat/read',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({last_id:newest,channel,...(typeof view==='number'?{ticket:view}:{})})}).catch(()=>undefined)};
  markRead();document.addEventListener('visibilitychange',markRead);
  return ()=>document.removeEventListener('visibilitychange',markRead);
 },[messages,view,showing]);
 useEffect(()=>{if(stick.current&&list.current)list.current.scrollTop=list.current.scrollHeight},[messages,replies,view,tickets,board,showing]);

 // Ocupa a altura que sobra na janela, com ou sem faixa de aviso em cima, para a caixa de escrever nunca ficar cortada.
 const frame=useRef<HTMLElement>(null),[height,setHeight]=useState(0);
 useLayoutEffect(()=>{
  const fit=()=>{
   const top=(frame.current?.getBoundingClientRect().top||0)+window.scrollY,bar=document.querySelector('.tabbar')?.getBoundingClientRect().height||0;
   setHeight(Math.max(mobile?360:440,Math.round(window.innerHeight-top-(bar?bar+10:22))));
  };
  fit();const watch=new ResizeObserver(fit);watch.observe(document.body);window.addEventListener('resize',fit);
  return ()=>{watch.disconnect();window.removeEventListener('resize',fit)};
 },[mobile]);
 // O aviso precisa saber o que está na tela e pode pedir para abrir outra conversa.
 useEffect(()=>{chatView.view=showing?view:null;setBelow(0)},[view,showing]);
 useEffect(()=>{
  const go=()=>{if(chatView.wanted&&opened.current){open(chatView.wanted);chatView.wanted=null}};
  window.addEventListener('chat-canal',go);
  return ()=>{window.removeEventListener('chat-canal',go);chatView.view=null};
 },[]);
 const seenIn=(place:ChatView)=>typeof place==='number'?Math.max(seen.current.tickets||0,seen.current['ticket:'+place]||0):seen.current[place==='all'?'tickets':'talk']||0;
 function open(next:ChatView){setMark(seenIn(next));setView(next);setHome(false);setPicked(0);setPicking(false);setError('');stick.current=true}
 const typing=/^\/(\S*)$/.exec(text)?.[1].toLowerCase();
 const options=typing===undefined?[]:commands.filter(command=>command.name.startsWith(typing));
 function choose(command:Command){
  setPicked(0);
  if(command.sample){setText('/'+command.name+' ');box.current?.focus();return}
  void send('/'+command.name);
 }

 async function send(given?:string){
  const place=view,typed=(given??text).trim();
  // Dentro de um chamado a mensagem já sai ligada a ele.
  const value=typeof place==='number'&&!typed.startsWith('/')?`#${place} ${bare({text:typed,feedback_id:place})}`.trim():typed;
  const images=given?[]:pictures.images;
  if((!typed&&!images.length)||sending||pictures.working)return;
  if(value.toLowerCase()==='/limpar'){void clearChat();return}
  setSending(true);
  try{
   const response=await fetch('/api/admin/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:value,channel,images})});
   const result=await response.json();
   if(!response.ok)throw Error(result.error||'Falha ao enviar.');
   if(result.reply)setReplies(previous=>[...previous,{id:-Date.now(),channel,view:place,command:value,user_id:0,author:BOT_NAME,text:result.reply,created_at:result.at,feedback_id:null}].slice(-30));
   // A figurinha vai sozinha e não apaga o que estava sendo escrito.
   if(!given||given.startsWith('/'))setText('',place);if(images.length)pictures.clear();stick.current=true;setBelow(0);setMark(last.current);await load();
  }catch(failure){setError(failure instanceof Error?failure.message:'Falha ao enviar.')}
  finally{setSending(false)}
 }

 // O emoji entra onde está o cursor.
 function addEmoji(emoji:string){
  const field=box.current,start=field?.selectionStart??text.length,end=field?.selectionEnd??start;
  if(text.length-(end-start)+emoji.length>1980)return;
  setText(text.slice(0,start)+emoji+text.slice(end));
  window.requestAnimationFrame(()=>field?.setSelectionRange(start+emoji.length,start+emoji.length));
 }

 async function clearChat(){
  if(!window.confirm('Apagar as mensagens da Conversa para todos os administradores? Os chamados continuam como estão.'))return;
  try{
   const response=await fetch('/api/admin/chat/clear',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
   const result=await response.json().catch(()=>({}));
   if(!response.ok)throw Error(result.error||'Falha ao limpar o chat.');
   setText('','talk');setReplies([]);open('talk');await load();
  }catch(failure){setError(failure instanceof Error?failure.message:'Falha ao limpar o chat.')}
 }

 async function act(ticket:Ticket,status:Status,claim:boolean,assignTo?:number,resolution?:string){
  setBusy(ticket.id);
  try{
   const response=await fetch('/api/feedback/'+ticket.id,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(assignTo?{status,assign_to:assignTo}:{status,claim,...(resolution?{resolution}:{})})});
   const result=await response.json().catch(()=>({}));
   if(!response.ok)throw Error(result.error||'Falha ao atualizar o chamado.');
   setAnswer(current=>current?.id===ticket.id?null:current);stick.current=true;await load();setMark(last.current);await loadBoard();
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
 // Você primeiro, depois os outros em ordem alfabética.
 const people=[...online].sort((a,b)=>Number(b.id===me?.id)-Number(a.id===me?.id)||a.name.localeCompare(b.name));
 const onlineIds=new Set(online.map(person=>person.id));
 const idByName=new Map(admins.map(admin=>[admin.name,admin.id]));
 const roleOf=(id:number)=>primary.includes(id)?'Administrador principal':admins.some(admin=>admin.id===id)?'Administrador':'';

 function avatar(id:number|null|undefined,name:string,size=32,plain=false){
  const style={width:size,height:size,fontSize:Math.round(size*0.4),['--avatar-hue' as string]:hue(name)};
  if(id===0||name===BOT_NAME)return <span className="chat-avatar bot" style={style} title={BOT_NAME}><Bot size={Math.round(size*0.58)}/></span>;
  const version=id?avatars[id]:undefined;
  const body=version?<img src={`/api/avatars/${id}?v=${version}`} alt=""/>:initials(name);
  const dot=id&&onlineIds.has(id)?<i className="chat-avatar-dot" title="Online"/>:null;
  if(me&&id===me.id&&!plain)return <button type="button" className="chat-avatar mine" style={style} title="Trocar minha foto de perfil" onClick={()=>picker.current?.click()}>{body}<span className="chat-avatar-edit"><Camera size={Math.round(size*0.4)}/></span>{dot}</button>;
  return <span className="chat-avatar" style={style} title={name}>{body}{dot}</span>;
 }

 function answerForm(ticket:Ticket){
  const id=ticket.id,reply=answer?.text.trim()||'';
  return <form className="chat-answer" onSubmit={event=>{event.preventDefault();if(reply)void act(ticket,'resolved',false,undefined,reply)}}>
    <label>Resposta para {ticket.author||'quem abriu'}
     <textarea autoFocus rows={4} maxLength={4000} value={answer?.text||''} placeholder="O que foi feito e o que a pessoa precisa conferir." onChange={event=>setAnswer({id,text:event.target.value})}/></label>
    <div className="chat-ticket-actions">
     <button type="submit" className="primary" disabled={busy===id||!reply}>Responder e resolver</button>
     {!reply&&<button type="button" disabled={busy===id} onClick={()=>void act(ticket,'resolved',false)}>Resolver sem resposta</button>}
     <button type="button" disabled={busy===id} onClick={()=>{if(!reply||window.confirm('Descartar a resposta que você escreveu?'))setAnswer(null)}}>Cancelar</button>
    </div>
   </form>;
 }
 function actions(ticket:Ticket){
  const id=ticket.id,mine=!!me&&ticket.assigned_to===me.name;
  return <div className="chat-ticket-actions">
   {ticket.status!=='resolved'&&!mine&&<button type="button" className="primary" disabled={busy===id} onClick={()=>void act(ticket,'in_progress',true)}>{ticket.assigned_to?'Assumir no lugar':'Eu assumo'}</button>}
   {ticket.status!=='resolved'&&mine&&<button type="button" className="primary" disabled={busy===id||answer?.id===id} onClick={()=>{if(!answer?.text.trim()||window.confirm('Descartar a resposta que você estava escrevendo em outro chamado?'))setAnswer({id,text:ticket.resolution||''})}}>Resolver</button>}
   {ticket.status==='resolved'&&<button type="button" disabled={busy===id} onClick={()=>void act(ticket,'open',false)}>Reabrir</button>}
   {ticket.status!=='resolved'&&admins.length>1&&<select aria-label="Passar o chamado para outro administrador" value="" disabled={busy===id} onChange={event=>{const target=Number(event.target.value);if(target)void act(ticket,'in_progress',true,target)}}><option value="">Passar para…</option>{admins.filter(admin=>admin.name!==ticket.assigned_to).map(admin=><option key={admin.id} value={admin.id}>{admin.name}{onlineIds.has(admin.id)?' (online)':''}</option>)}</select>}
  </div>;
 }

 const matches=(item:BoardItem,value:typeof filter)=>value==='all'||(value==='resolved'?item.status==='resolved':item.status!=='resolved'&&(value==='active'||item.assigned_to===me?.name));
 const visible=[...messages.filter(message=>inView(message,view)),...replies.filter(message=>message.view===view)].sort((a,b)=>a.created_at.localeCompare(b.created_at)||(a.id<0?1:b.id<0?-1:a.id-b.id));
 const firstNew=mark!==null?visible.find(message=>message.id>mark&&message.user_id!==me?.id)?.id:undefined;
 const count=(value:typeof filter)=>board.filter(item=>matches(item,value)).length;
 const newest=new Map<number,Message>();
 for(const message of messages)if(message.feedback_id)newest.set(message.feedback_id,message);
 const term=plain(search.trim().replace(/^#/,''));
 // A busca olha todos os chamados, não só os do filtro escolhido.
 const shown=board.filter(item=>term?plain([item.id,item.title,item.author,item.module,item.description].join(' ')).includes(term):matches(item,filter));
 const found=term.length>1?messages.filter(message=>message.channel==='talk'&&plain(chatText(message.text)).includes(term)).slice(-8).reverse():[];
 const waiting=(place:ChatView)=>showing&&place===view?0:place==='talk'?unread.talk:place==='all'?ticketUnread['0']||0:ticketUnread[place]||0;
 const others=admins.filter(admin=>admin.id!==me?.id);
 const partner=others.length===1?others[0]:null;
 const lastTalk=messages.filter(message=>message.channel==='talk').pop();
 const item=typeof view==='number'?board.find(entry=>entry.id===view):undefined;
 const known=typeof view==='number'?tickets[view]:undefined;
 const ticket:Ticket|undefined=item?{...item,assigned_to:item.assigned_to||'',resolution:item.resolution||'',...(known?{status:known.status,assigned_to:known.assigned_to,resolution:known.resolution}:{})}:known;
 const lastMine=view==='talk'?visible.filter(message=>message.user_id===me?.id).pop()?.id:undefined;
 const readers=lastMine?readBy.filter(person=>person.last_id>=lastMine):[];
 const answering=!!ticket&&answer?.id===ticket.id&&ticket.status!=='resolved';

 function row(place:ChatView,face:ReactNode,title:string,note:string,time='',status=''){
  const total=waiting(place);
  return <button key={place} type="button" className="chat-item" aria-current={showing&&view===place} data-unread={total>0} data-status={status} onClick={()=>open(place)}>
   {face}<span className="chat-item-text"><b>{title}</b><small>{note}</small></span>
   <span className="chat-item-end">{time&&<time>{time}</time>}{total>0&&<i aria-label={total+' não lidas'}>{total}</i>}</span>
  </button>;
 }

 // O bot só aparece como mensagem quando tem o que dizer; mudança de situação vira uma linha no meio.
 function bubble(message:Message,index:number){
  const bot=message.user_id===0,mine=message.user_id===me?.id,ticketView=typeof view==='number';
  const previous=visible[index-1];
  const name=bot?BOT_NAME:message.author;
  let body=bot?message.text:bare(message);
  if(bot&&ticketView&&!message.command)body=/^Novo relato #/.test(body)||/^Relato #\d+ de /.test(body)?body.split('\n').slice(1).join('\n'):body.replace(/ (?:o|no) relato #\d+/,text=>text.startsWith(' no')?' no chamado':' o chamado').replace(ticket&&!body.includes('\n')?': '+ticket.title:'\n\n','');
  if(message.images?.length&&(body===IMAGE_ONLY||!body))body='';
  const sticker=bot?null:stickerOf(body),big=!bot&&onlyEmoji(body);
  const line=bot&&!message.command&&!body.includes('\n')&&body.length<120&&view!=='all';
  const newDay=!previous?!ticketView||!item||dayName(item.created_at)!==dayName(message.created_at):dayName(previous.created_at)!==dayName(message.created_at);
  const grouped=!bot&&!newDay&&!!previous&&message.id!==firstNew&&previous.user_id===message.user_id&&new Date(message.created_at).getTime()-new Date(previous.created_at).getTime()<5*60000;
  const about=view==='all'&&message.feedback_id?message.feedback_id:null;
  return <Fragment key={message.id}>
   {newDay&&<div className="chat-day"><span>{dayName(message.created_at)}</span></div>}
   {message.id===firstNew&&<div className="chat-new" role="separator"><span>Novas mensagens</span></div>}
   {!body&&!message.images?.length?null:line?<p className="chat-event" id={'chat-m'+message.id}>{body} <time>{clock(message.created_at)}</time></p>
   :<div id={'chat-m'+message.id} className={'chat-msg'+(mine?' mine':'')+(bot?' bot':'')+(message.command?' private':'')+(grouped?' grouped':'')}>
    {!mine&&<span className="chat-msg-face">{!grouped&&avatar(message.user_id,name,34)}</span>}
    <div className="chat-msg-body">
     {!mine&&!grouped&&<small><b>{name}</b> {clock(message.created_at)}{message.command&&<span className="chat-private"><EyeOff size={13}/> Só você vê · {message.command}</span>}</small>}
     {about&&<button type="button" className="chat-about" onClick={()=>open(about)}>#{about} {tickets[about]?.title}</button>}
     {body&&(sticker?<Sticker id={sticker}/>:big?<div className="chat-big">{body}</div>:<div className="chat-bubble"><OrderText text={body} onOrder={onOrder}/></div>)}
     <ImageStrip ids={message.images}/>
     {mine&&(visible[index+1]?.user_id!==message.user_id||message.id===lastMine)&&<small>{clock(message.created_at)}{message.id===lastMine&&readers.length>0&&<em title={'Lido por '+readers.map(person=>person.name).join(', ')}><CheckCheck size={14} aria-hidden="true"/> Lido</em>}</small>}
    </div>
   </div>}
  </Fragment>;
 }

 // Quem abriu o chamado fala primeiro, com o texto e as imagens que mandou.
 function story(){
  if(!ticket)return null;
  const id=item?.author_user_id,author=ticket.author||'';
  return <>
   {item&&<div className="chat-day"><span>{dayName(item.created_at)}</span></div>}
   <div className={'chat-msg'+(id&&id===me?.id?' mine':'')}>
    {id!==me?.id&&<span className="chat-msg-face">{avatar(id,author,34)}</span>}
    <div className="chat-msg-body"><small><b>{author}</b> abriu o chamado{item&&' · '+clock(item.created_at)}</small>
     <div className="chat-bubble"><LongText key={ticket.id} text={ticket.description||ticket.title} limit={900} onOrder={onOrder}/></div><ImageStrip ids={ticket.images}/></div>
   </div>
  </>;
 }

 const soundLabel=sound?'Desligar o som das mensagens':'Ligar o som das mensagens';
 const title=view==='talk'?partner?.name||'Conversa dos administradores':view==='returns'?'Retornos faltando':view==='all'?'Histórico dos chamados':ticket?.title||'Chamado nº '+view;
 const online1=!!partner&&onlineIds.has(partner.id);
 const note=view==='talk'?(partner?(online1?'Online agora':'Fora do sistema agora'):'Só os administradores veem')
  :view==='returns'?'Serviços vencidos sem retorno'
  :view==='all'?'Tudo o que aconteceu, de todos os chamados'
  :ticket?[kindLabel(ticket.kind),item?.module,ticket.assigned_to?'com '+ticket.assigned_to:'sem responsável'].filter(Boolean).join(' · '):'';
 const face=(value:ReactNode,tone:string)=><span className="chat-face" data-tone={tone}>{value}</span>;
 const placeholder=typeof view==='number'?mobile?'Comentário interno':'Comentário interno: só os administradores veem':view==='all'?mobile?'#11 e o comentário':'Comece com o número, como #11, para comentar um chamado':mobile?'Mensagem':partner?`Mensagem para ${partner.name.split(' ')[0]}, ou / para comandos`:'Escreva uma mensagem, ou / para comandos';

 return <section ref={frame} className="panel admin-chat" data-home={mobile&&home} style={height?{height}:undefined}>
  <input ref={picker} type="file" accept="image/*" hidden onChange={event=>void changePhoto(event.target.files?.[0])}/>
  <aside className="chat-side" aria-label="Conversas">
   <div className="chat-side-top">
    <label className="chat-search"><Search size={17} aria-hidden="true"/><input type="search" value={search} onChange={event=>setSearch(event.target.value)} placeholder="Buscar mensagem ou chamado" aria-label="Buscar mensagem ou chamado"/>{search&&<button type="button" aria-label="Limpar busca" onClick={()=>setSearch('')}><X size={15}/></button>}</label>
   </div>
   <div className="chat-side-list">
    {!term&&<><h3>Conversa</h3>
     {row('talk',partner?avatar(partner.id,partner.name,42):face(<MessageSquare size={19}/>,'talk'),partner?.name||'Administradores',lastTalk?(lastTalk.user_id===me?.id?'Você: ':'')+(lastTalk.text===IMAGE_ONLY?'Imagem':chatText(lastTalk.text.split('\n')[0])):'Comece a conversa',lastTalk?short(lastTalk.created_at):'')}
     {row('returns',face(<ClipboardCheck size={19}/>,missing?'late':'ok'),'Retornos',missing===null?'Consultando…':missing?missing===1?'1 serviço faltando':missing+' serviços faltando':'Tudo em dia')}</>}
    {found.length>0&&<><h3>Mensagens</h3>{found.map(message=><button key={message.id} type="button" className="chat-item" onClick={()=>{open('talk');stick.current=false;window.setTimeout(()=>{const target=document.getElementById('chat-m'+message.id);target?.scrollIntoView({block:'center'});target?.classList.add('found');window.setTimeout(()=>target?.classList.remove('found'),2500)},120)}}>{avatarFace(message)}<span className="chat-item-text"><b>{message.author}</b><small>{chatText(message.text)}</small></span><span className="chat-item-end"><time>{short(message.created_at)}</time></span></button>)}</>}
    <h3>Chamados{onOpenReports&&<button type="button" className="link" onClick={onOpenReports}>Abrir Relatos</button>}</h3>
    {!term&&<div className="chat-board-filters">{([['active','Em aberto'],['mine','Meus'],['resolved','Resolvidos'],['all','Todos']] as const).map(([value,label])=><button key={value} type="button" className={filter===value?'active':''} aria-pressed={filter===value} onClick={()=>setFilter(value)}>{label} <small>{count(value)}</small></button>)}</div>}
    {!shown.length&&<p className="admin-chat-empty">{term?'Nenhum chamado com esse texto.':filter==='active'?'Nenhum chamado em aberto.':'Nenhum chamado aqui.'}</p>}
    {shown.map(entry=>row(entry.id,face(entry.id,entry.status),entry.title,entry.author.split(' ')[0]+' · '+(entry.status==='resolved'?'resolvido':entry.assigned_to?'com '+entry.assigned_to.split(' ')[0]:'sem responsável'),short(newest.get(entry.id)?.created_at||entry.created_at),entry.status))}
    {!term&&row('all',face(<History size={19}/>,'all'),'Histórico dos chamados','Tudo em uma linha do tempo')}
   </div>
   <div className="chat-side-foot">
    <div className="chat-people">
     <button type="button" className="chat-people-open" aria-label={online.length+' online. Ver quem está no sistema'}><span className="chat-stack">{people.slice(0,4).map(person=><Fragment key={person.id}>{avatar(person.id,person.name,32,true)}</Fragment>)}{people.length>4&&<span className="chat-avatar chat-stack-more">+{people.length-4}</span>}</span>{online.length} online</button>
     <div className="chat-people-list" role="group" aria-label="Quem está online"><b>Online agora</b><ul>{people.map(person=><li key={person.id}>{avatar(person.id,person.name,34)}<span><b>{person.name}{person.id===me?.id&&' (você)'}</b><small>{person.role}</small></span></li>)}</ul></div>
    </div>
    <button type="button" className="chat-round" aria-pressed={sound} aria-label={soundLabel} title={soundLabel} onClick={()=>{onSound(!sound);if(!sound)playChatSound('talk')}}>{sound?<Volume2 size={18}/>:<VolumeX size={18}/>}</button>
   </div>
   {'Notification' in window&&window.isSecureContext&&Notification.permission==='default'&&<button type="button" className="link chat-desktop" onClick={()=>void Notification.requestPermission()}>Ativar avisos na área de trabalho</button>}
  </aside>
  <div className="chat-main">
   <header className="chat-head">
    {mobile&&<button type="button" className="chat-round" aria-label="Voltar para a lista" onClick={()=>setHome(true)}><ArrowLeft size={20}/></button>}
    {view==='talk'?partner?avatar(partner.id,partner.name,42):face(<MessageSquare size={19}/>,'talk'):view==='returns'?face(<ClipboardCheck size={19}/>,missing?'late':'ok'):view==='all'?face(<History size={19}/>,'all'):face(view,ticket?.status||'open')}
    <div className="chat-head-text"><h2>{title}</h2><small data-online={view==='talk'&&online1}>{note}</small></div>
    {ticket&&actions(ticket)}
   </header>
   {ticket&&<ol className="chat-steps" aria-label="Situação do chamado">{(['open','in_progress','resolved'] as const).map((step,index)=><li key={step} data-done={index<=['open','in_progress','resolved'].indexOf(ticket.status)} aria-current={ticket.status===step?'step':undefined}>{statusLabel[step]}</li>)}</ol>}
   <MissingReturns visible={view==='returns'} editorOpen={editorOpen} onOpenOrder={onOpenOrder} onReturn={onReturn} onCount={setMissing}/>
   {view!=='returns'&&<>
    <div className="chat-list" ref={list} onScroll={event=>{const el=event.currentTarget;const end=el.scrollHeight-el.scrollTop-el.clientHeight<60;if(end||el.scrollTop<lastTop.current)stick.current=end;lastTop.current=el.scrollTop;if(stick.current&&below)setBelow(0)}}>
     {story()}
     {!visible.length&&!ticket&&<p className="admin-chat-empty">{view==='talk'?'Nenhuma mensagem ainda. Comece a conversa.':'Nenhum chamado ainda.'}</p>}
     {visible.map(bubble)}
     {ticket?.resolution&&<div className="chat-reply"><b>Resposta para {ticket.author||'quem abriu'}</b><LongText key={ticket.id} text={ticket.resolution} limit={900} onOrder={onOrder}/></div>}
     {below>0&&<button type="button" className="chat-below" onClick={()=>{stick.current=true;setBelow(0);if(list.current)list.current.scrollTop=list.current.scrollHeight}}><ArrowDown size={15}/> {below===1?'1 mensagem nova':below+' mensagens novas'}</button>}
    </div>
    {error&&<p role="alert" className="warning">{error}</p>}
    {answering&&ticket?answerForm(ticket):<>
     <ImageDrafts state={pictures} disabled={sending}/>
     <form className="admin-chat-form" onPaste={pictures.paste} onSubmit={event=>{event.preventDefault();void send()}}>
      {options.length>0&&<ul className="chat-commands" role="listbox" aria-label="Comandos">{options.map((command,index)=><li key={command.name}><button type="button" role="option" aria-selected={index===Math.min(picked,options.length-1)} onMouseEnter={()=>setPicked(index)} onClick={()=>choose(command)}><b>/{command.name}</b>{command.sample&&<i>{command.sample}</i>}<span>{command.description}</span></button></li>)}</ul>}
      {picking&&<ChatPicker onEmoji={addEmoji} onSticker={id=>{setPicking(false);void send(stickerText(id))}} onClose={()=>setPicking(false)}/>}
      <button type="button" className="chat-round chat-smile" aria-label="Emojis e figurinhas" title="Emojis e figurinhas" aria-expanded={picking} onClick={()=>setPicking(!picking)}><Smile size={20}/></button>
      <ImagePicker state={pictures} disabled={sending}/>
      <textarea ref={box} value={text} maxLength={1980} rows={1} aria-label="Mensagem" placeholder={placeholder}
       onChange={event=>{setText(event.target.value);setPicked(0)}}
       onKeyDown={event=>{
        if(options.length&&['ArrowDown','ArrowUp'].includes(event.key)){event.preventDefault();setPicked(index=>(Math.min(index,options.length-1)+(event.key==='ArrowDown'?1:options.length-1))%options.length);return}
        if(options.length&&event.key==='Escape'){event.preventDefault();setText('');return}
        if(options.length&&(event.key==='Tab'||event.key==='Enter'&&!event.shiftKey)){event.preventDefault();choose(options[Math.min(picked,options.length-1)]);return}
        if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();void send()}
       }}/>
      <button type="button" className="chat-round" aria-label="Ver comandos" title="Ver comandos" onClick={()=>{if(!text)setText('/');box.current?.focus()}}><SquareSlash size={19}/></button>
      <button className="chat-send" type="submit" aria-label="Enviar" title="Enviar" disabled={sending||pictures.working||(!text.trim()&&!pictures.images.length)}><Send size={18}/></button>
     </form>
    </>}
   </>}
  </div>
 </section>;

 function avatarFace(message:Message){return message.user_id===me?.id?<span className="chat-face" data-tone="talk">{initials(message.author)}</span>:avatar(message.user_id,message.user_id===0?BOT_NAME:message.author,42)}
}
