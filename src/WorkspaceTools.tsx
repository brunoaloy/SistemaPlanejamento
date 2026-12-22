import {useEffect,useRef,useState} from 'react';
import {Search,Bell,Maximize2,Minimize2,X,ArrowRight,Settings,LogOut} from 'lucide-react';
import './workspace.css';

type SearchResult={id:number;execution_order:string;team_code:string;scheduled_date:string;lookup?:{descricao?:string}};
type Destination={label:string;section:string};
const normalize=(value:string)=>value.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase();

export function WorkspaceTools({destinations,onNavigate,onOpenOrder,admin,feedbackCount,chatUnread,expanded,onExpand}:{
 destinations:Destination[];onNavigate:(section:string)=>void;onOpenOrder:(id:number)=>void;
 admin:boolean;feedbackCount:number;chatUnread:number;expanded:boolean;onExpand:()=>void;
}){
 const searchDialog=useRef<HTMLDialogElement>(null);
 const notifications=useRef<HTMLDialogElement>(null);
 const searchInput=useRef<HTMLInputElement>(null);
 const [query,setQuery]=useState('');
 const [results,setResults]=useState<SearchResult[]>([]);
 const [loading,setLoading]=useState(false);
 const [error,setError]=useState('');
 const [searchOpen,setSearchOpen]=useState(false);
 const [searched,setSearched]=useState('');
 const [pendingCount,setPendingCount]=useState(0);
 useEffect(()=>{
  let active=true;const controller=new AbortController();
  async function check(){
   try{const response=await fetch('/api/operations/pending?category=overdue&limit=10',{signal:controller.signal});
    if(response.ok){const data=await response.json();if(active)setPendingCount(data.total||0)}
   }catch{}
  }
  void check();const timer=window.setInterval(check,60000);
  return ()=>{active=false;controller.abort();window.clearInterval(timer)}
 },[]);
 const notificationCount=(admin?feedbackCount+chatUnread:0)+pendingCount;
 function openSearch(){setSearchOpen(true);searchDialog.current?.showModal();searchInput.current?.focus()}
 useEffect(()=>{
  const listener=(event:KeyboardEvent)=>{
   if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'){
    event.preventDefault();if(!searchDialog.current?.open&&!document.querySelector('dialog[open]'))openSearch();
   }
  };
  window.addEventListener('keydown',listener);
  return ()=>window.removeEventListener('keydown',listener);
 },[]);
 useEffect(()=>{
  const term=query.trim();
  if(!searchOpen||term.length<2){setResults([]);setSearched('');setLoading(false);setError('');return;}
  const controller=new AbortController();
  setLoading(true);setError('');
  const timer=window.setTimeout(async()=>{
   try{
    const response=await fetch('/api/program-services/page?'+new URLSearchParams({q:term,limit:'10',offset:'0'}),{signal:controller.signal});
    if(!response.ok)throw Error('Falha ao pesquisar serviços.');
    const data=await response.json();
    if(!controller.signal.aborted){setResults(data.services||[]);setSearched(term)}
   }catch(error){if(!controller.signal.aborted)setError(error instanceof Error?error.message:'Falha na pesquisa.')}
   finally{if(!controller.signal.aborted)setLoading(false)}
  },350);
  return ()=>{window.clearTimeout(timer);controller.abort()};
 },[query,searchOpen]);
 const matched=destinations.filter(item=>normalize(item.label).includes(normalize(query.trim())));
 function closeSearch(){searchDialog.current?.close();setSearchOpen(false)}
 return <div className="workspace-tools">
  <button type="button" className="workspace-search-trigger" onClick={openSearch} title="Busca global (Ctrl+K)"><Search size={16}/><span>Buscar</span><kbd>Ctrl K</kbd></button>
  <button type="button" className="workspace-icon-button" aria-label="Notificações" title="Notificações" onClick={()=>notifications.current?.showModal()}><Bell size={17}/>{notificationCount>0&&<span className="workspace-badge">{notificationCount>99?'99+':notificationCount}</span>}</button>
  <button type="button" className="workspace-icon-button" title={expanded?'Sair do modo ampliado':'Ampliar área de trabalho'} aria-label={expanded?'Sair do modo ampliado':'Ampliar área de trabalho'} aria-pressed={expanded} onClick={onExpand}>{expanded?<Minimize2 size={17}/>:<Maximize2 size={17}/>}</button>
  <dialog ref={searchDialog} className="workspace-dialog" onClose={()=>setSearchOpen(false)}>
   <div className="workspace-dialog-heading"><h2>Busca global</h2><button type="button" aria-label="Fechar pesquisa" onClick={closeSearch}><X size={18}/></button></div>
   <label className="workspace-search-field"><Search size={20}/><input ref={searchInput} autoFocus placeholder="Buscar ordem, equipe ou módulo" value={query} onChange={e=>setQuery(e.target.value)} aria-label="Pesquisar no sistema"/></label>
   <div className="workspace-results">
    {matched.length>0&&<><h3>Módulos</h3>{matched.map(item=><button key={item.section} type="button" onClick={()=>{closeSearch();onNavigate(item.section)}}><span>{item.label}</span><ArrowRight size={15}/></button>)}</>}
    {query.trim().length>=2&&<><h3>Ordens programadas</h3>{loading?<div className="workspace-skeleton" role="status" aria-label="Pesquisando"/>:error?<p role="alert">{error}</p>:searched===query.trim()&&(!results.length?<p>Nenhuma ordem encontrada.</p>:results.map(item=><button key={item.id} type="button" onClick={()=>{closeSearch();onOpenOrder(item.id)}}><span><b>{item.execution_order}</b><small>{item.team_code||'Sem equipe'} · {item.scheduled_date||'Sem data'}{item.lookup?.descricao?' · '+item.lookup.descricao:''}</small></span><ArrowRight size={15}/></button>))}</>}
   </div>
  </dialog>
  <dialog ref={notifications} className="workspace-dialog notification-dialog">
   <div className="workspace-dialog-heading"><h2>Notificações</h2><button type="button" aria-label="Fechar notificações" onClick={()=>notifications.current?.close()}><X size={18}/></button></div>
   {admin&&<button className="notification-line" onClick={()=>{notifications.current?.close();onNavigate('Chat dos admins')}}><Bell size={19}/><span><b>{chatUnread===1?'1 mensagem não lida':chatUnread+' mensagens não lidas'}</b><small>Chat dos administradores</small></span><ArrowRight size={16}/></button>}
   {admin&&<button className="notification-line" onClick={()=>{notifications.current?.close();onNavigate('Relatos')}}><Bell size={19}/><span><b>{feedbackCount} relato(s) pendente(s)</b><small>Gestão de problemas e melhorias</small></span><ArrowRight size={16}/></button>}
   <button className="notification-line" onClick={()=>{notifications.current?.close();onNavigate('Meus relatos')}}><span><b>Meus relatos</b><small>Acompanhar respostas e atualizações</small></span><ArrowRight size={16}/></button>
   <button className="notification-line" onClick={()=>{notifications.current?.close();onNavigate('Pendências')}}><span><b>{pendingCount} programação(ões) sem retorno</b><small>Acompanhar pendências de execução</small></span><ArrowRight size={16}/></button>
   {admin&&<button className="notification-line" onClick={()=>{notifications.current?.close();onNavigate('Central operacional')}}><span><b>Pendências operacionais</b><small>Consultar alertas e saúde do sistema</small></span><ArrowRight size={16}/></button>}
  </dialog>
 </div>
}

export function AccountMenu({name,role,onSettings,onLogout}:{name:string;role:string;onSettings:()=>void;onLogout:()=>void}){
 const menu=useRef<HTMLDialogElement>(null);
 return <>
  <button type="button" className="profile account-menu-trigger" onClick={()=>menu.current?.showModal()} title="Menu da conta">
   <span className="profile-avatar" aria-hidden="true">{name.slice(0,1).toUpperCase()||'?'}</span>
   <span className="profile-info"><b>{name}</b><small>{role}</small></span>
  </button>
  <dialog className="workspace-dialog account-dialog" ref={menu}>
   <div className="workspace-dialog-heading"><div><h2>{name}</h2><p>{role}</p></div><button aria-label="Fechar menu da conta" onClick={()=>menu.current?.close()}><X size={18}/></button></div>
   <button className="notification-line" onClick={()=>{menu.current?.close();onSettings()}}><Settings size={18}/> Minha conta e preferências</button>
   <button className="notification-line" onClick={()=>{menu.current?.close();onLogout()}}><LogOut size={18}/> Sair da conta</button>
  </dialog>
 </>
}
